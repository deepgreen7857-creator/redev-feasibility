// 사업성 화면 App(탭 이동·저장·갱신)과 조서 CSV·기초조사 서류 내려받기 — 시작(boot)은 app-boot.js
'use strict';

const App = {
  current: 'overview',
  persist: debounce(saveState, 400),

  show(tab) {
    if (!Tabs[tab]) tab = 'overview';
    this.current = tab;
    $$('.panel').forEach(p => { p.hidden = p.id !== 'tab-' + tab; });
    $$('#tabs a').forEach(a => a.classList.toggle('active', a.dataset.tab === tab));
    Tabs[tab].render();
    this.kpis();
    // 3단계에 들어올 때 2단계 구역이 조서를 불러온 구역과 다르면 다시 불러옴
    if (tab === 'survey') Tabs.survey.autoImport();
  },

  go(tab) {
    history.replaceState(null, '', '#' + tab);
    this.show(tab);
    window.scrollTo(0, 0);
  },

  update(rerender) {
    this.persist();
    this.kpis();
    const t = Tabs[this.current];
    rerender ? t.render() : t.refresh();
  },

  // 도로명으로 잡혀 지번이 비었으면, 그 위치의 연속지적 필지에서 지번을 찾아 대표 지번으로 채움
  async fillParcelFromPt() {
    if (S.meta.parcel || !S.meta.addrPt || !VWorld.enabled) return false;
    try {
      const f = await VWorld.parcelAt(S.meta.addrPt[1], S.meta.addrPt[0]);
      const pp = (f && f.properties) || {}, addr = String(pp.addr || pp.jibun || '');
      const m = addr.match(/(\S+[동리가])\s+((산\s*)?\d+(-\d+)?)/); if (!m) return false;
      S.meta.parcel = `${m[1]} ${m[2].replace(/\s+/g, '')}`; S.meta.repInfo = null;
      App.update(true); App.persist();
      Tabs.overview.loadRep({ lat: S.meta.addrPt[1], lon: S.meta.addrPt[0] });
      return true;
    } catch (e) { return false; }
  },

  // 1단계 끝 '할 일 확인' 칸: 사업 유형·구역명·대표 지번 세 가지가 됐는지 보여 줌
  ovCheck(warn) {
    const ck = document.getElementById('ovCheck'); if (!ck) return;
    const nm = S.meta.name && S.meta.name !== '새 정비사업', rep = !!S.meta.parcel || !!S.area.geojson, roadOnly = !S.meta.parcel && !!S.meta.addrPt && !S.area.geojson;
    const row = (ok, t, how) => `<li class="${ok ? 'ok' : 'todo'}"><b>${ok ? '✓' : '○'}</b> ${t}${ok ? '' : ` <span class="note">— ${how}</span>`}</li>`;
    const all = nm && rep;
    ck.classList.toggle('warn', !!warn && !rep);
    ck.innerHTML = `<p style="margin:0 0 4px"><b>${all ? '1단계 끝 — [다음: 구역계]로 넘어가세요' : '1단계에서 할 일'}</b></p><ul>
      ${row(true, `사업 유형: ${TYPES[S.meta.type].label}`, '')}
      ${row(nm, '구역명', '위 2번 칸에 씁니다')}
      ${row(rep, S.meta.parcel ? `대표 지번: ${esc(S.meta.parcel)}` : '대표 지번', roadOnly ? '위치(주소)는 도로명으로 잡혔지만 지번이 비어 있습니다 <button type="button" class="btn small primary" onclick="App.fillParcelFromPt().then(ok => { if (!ok) alert(\'이 위치에서 지번을 찾지 못했습니다. 위 3번에서 지번(예: ○○동 123-4)으로 검색해 [대표 지번으로 설정]을 누르세요.\'); })">이 위치에서 대표 지번 찾기</button>' : '위 3번에서 주소를 검색하고 찾은 위치의 <b>[대표 지번으로 설정]</b>까지 눌러야 합니다(지번을 써 두기만 하면 반영되지 않음)')}
      </ul>${warn && !rep ? '<p class="warn" style="margin:6px 0 0">대표 지번을 정하지 않았습니다. 정하면 2단계에서 [이 필지로 구역 만들기]로 바로 구역이 그려집니다. 그래도 넘어가려면 [다음]을 한 번 더 누르세요(지도에서 필지를 직접 골라야 함).</p>' : ''}`;
  },

  kpis() {
    this.ovCheck();
    const rp = REGION_PRESETS[S.criteria.region];
    const rs = $('#regionSelect');
    if (rs) rs.value = S.criteria.region;
    if ($('#critSummary')) $('#critSummary').textContent = `${rp ? rp.label : '사용자'} 조례 기준${S.criteria.regionManual ? ' (직접 선택)' : ''}`;
    if ($('#regionLaw')) $('#regionLaw').textContent = rp ? `적용: ${rp.law}` : '';
    const sv = Calc.survey(S);
    const r = Calc.result(S);
    const site = Calc.siteArea(S);
    $('#kpis').innerHTML = `
      <div><span>사업 유형</span><strong>${TYPES[S.meta.type].label}</strong></div>
      <div><span>구역 면적</span><strong>${fmt(site)}㎡</strong><em>${fmt(site / PY)}평</em></div>
      <div><span>노후도</span><strong>${fmtPct(sv.oldRatio)}</strong><em>${sv.old}/${sv.count}동</em></div>
      <div><span>종후자산</span><strong>${fmtEok(r.rev.total)}</strong></div>
      <div><span>총사업비</span><strong>${fmtEok(r.cost.total)}</strong></div>
      <div class="hl"><span>비례율</span><strong class="${ratioClass(r.ratio)}">${fmtPct(r.ratio)}</strong></div>`;
  },

  // 홈: 초기화 안내 창을 띄움
  home() {
    const d = $('#homeDialog');
    if (d.open) return;
    d.showModal();
  },

  // 모든 입력·지도 표시를 지우고 첫 화면으로
  fullReset() {
    if ($('#map').classList.contains('map-full')) MapView.toggleFull();
    if (MapView.picking) MapView.setPicking(false);
    if (typeof RefOverlay !== 'undefined') RefOverlay.remove(true);
    if (MapView.roughLayer) { MapView.roughLayer.remove(); MapView.roughLayer = null; }
    if (MapView.marker) { MapView.marker.remove(); MapView.marker = null; }
    ['#jibunList', '#jibunBase', '#anchorTarget', '#ovSearchInput', '#searchInput'].forEach(s => { const e = $(s); if (e) e.value = ''; });
    ['#jibunMsg', '#jibunReport', '#pickMsg', '#surveySyncMsg', '#refMsg', '#exportMsg', '#ovSearchMsg', '#searchResults'].forEach(s => { const e = $(s); if (e) e.innerHTML = ''; });
    if (window.JbsProject) window.JbsProject.clear();   // 처음으로 = 사업명도 비움(shared/project.js)
    this.replaceState(defaultState());
    this.go('overview');
  },

  replaceState(next) {
    S = adoptZoneKey(next, migrate(mergeDefaults(defaultState(), next)));
    if ($('#surveySyncMsg')) $('#surveySyncMsg').textContent = '';   // 다른 작업의 불러오기 결과 문구는 지움
    Tabs.survey.declinedKey = '';
    MapView.sampleAsked = false;   // 예시를 다시 불러오면 다시 물어봄
    saveState();
    bindInputs();
    if (MapView.map) MapView.load();
    this.show(this.current);
  },
};

// ---------- CSV 조서 ----------
const CSV_SPEC = {
  lands: {
    file: '토지조서',
    cols: [['지번', 'jibun'], ['지목', 'jimok'], ['면적', 'area', 1], ['소유구분', 'ownerType'], ['소유자', 'owner'], ['공시지가', 'price', 1]],
    make: () => ({ id: uid(), jibun: '', jimok: '대', area: 0, ownerType: '사유지', owner: '', price: 0 }),
  },
  buildings: {
    file: '건축물조서',
    cols: [['지번', 'jibun'], ['용도', 'use'], ['구조', 'structure'], ['사용승인연도', 'year', 1], ['연면적', 'floorArea', 1], ['세대수', 'units', 1]],
    make: () => ({ id: uid(), jibun: '', use: '단독주택', structure: '조적', year: 0, floorArea: 0, units: 1 }),
  },
  // 조합원 명단: 종전자산은 만원 단위 (제목에 "(원)"이 있으면 원 단위로 보고 바꿈)
  members: {
    file: '조합원명단',
    cols: [['조합원', 'name'], ['종전자산', 'prior', 1], ['신청평형', 'want']],
    make: () => ({ id: uid(), name: '', prior: 0, want: '' }),
    sample: ['조합원1', '45000', '84㎡'],
  },
};

// "84", "84타입", "84㎡A" → 분양수입 표의 조합원 평형 이름(예: "84㎡")
function matchWant(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  const names = S.sales.filter(r => r.cat === '조합원').map(r => r.name);
  if (names.includes(s)) return s;
  const n = (s.match(/\d+/) || [])[0];
  return (n && names.find(x => (x.match(/\d+/) || [])[0] === n)) || s;
}

async function csvAction(kind, act) {
  const spec = CSV_SPEC[kind];
  if (act === 'template' || act === 'export') {
    const rows = [spec.cols.map(c => c[0])];
    if (act === 'export') S[kind].forEach(r => rows.push(spec.cols.map(c => r[c[1]])));
    else rows.push(spec.sample || (kind === 'lands' ? ['123-4', '대', '165.3', '사유지', '홍길동', '6500000'] : ['123-4', '단독주택', '조적', '1985', '120.5', '1']));
    if (kind === 'members') rows[0] = ['조합원', '종전자산(만원)', '신청평형'];
    download(`${spec.file}${act === 'template' ? '_양식' : ''}.csv`, toCSV(rows), 'text/csv;charset=utf-8');
    return;
  }
  const rows = (await pickTableFile() || []).filter(r => r.some(v => String(v).trim()));
  if (!rows.length) return;
  if (rows.length < 2) { alert('데이터 행이 없습니다.'); return; }
  const header = rows[0].map(h => String(h).trim());
  const idx = spec.cols.map(c => header.findIndex(h => h.replace(/\s|\(.*\)/g, '').startsWith(c[0])));
  if (idx[0] < 0) { alert(`첫 줄에 '${spec.cols.map(c => c[0]).join(', ')}' 제목이 있어야 합니다. 양식을 받아 확인하세요.`); return; }
  // 종전자산이 원 단위면 만원으로
  const won = kind === 'members' && idx[1] >= 0 && /\(원\)|원\s*$/.test(header[idx[1]]) && !/만원/.test(header[idx[1]]);
  const items = rows.slice(1).map(r => {
    const o = spec.make();
    spec.cols.forEach((c, k) => { if (idx[k] >= 0) o[c[1]] = c[2] ? num(r[idx[k]]) : String(r[idx[k]] || '').trim() || o[c[1]]; });
    if (won) o.prior = Math.round(o.prior / 10000);
    if (kind === 'members') o.want = matchWant(o.want);
    return o;
  });
  const replace = !S[kind].length || confirm(`${items.length}행을 불러옵니다. 기존 ${S[kind].length}행을 지우고 바꿀까요?\n(취소를 누르면 뒤에 추가합니다)`);
  if (replace) S[kind].splice(0, S[kind].length, ...items); else S[kind].push(...items);
  App.update(true);
}

// ---------- 조서: 지번순 정렬, 엑셀 저장, 인쇄 ----------
// "123-4" < "123-10" < "산1" 순서
function jibunKey(j) {
  const s = String(j || '').trim(), san = s.startsWith('산') ? 1 : 0;
  const m = s.replace(/^산/, '').match(/(\d+)(?:-(\d+))?/);
  return m ? [san, +m[1], +(m[2] || 0)] : [2, 0, 0];
}
// 조서 면적의 출처: 토지대장 / 연속지적(대장 조회 전·실패) / 직접 수정 / 직접 입력
function landAreaSrc(l) {
  if (num(l.ledgerArea) > 0 && l.inRatio != null && Math.abs(num(l.area) - Math.round(l.ledgerArea * l.inRatio * 10) / 10) > 0.05) return '직접 수정';
  return l.areaSrc || (l.pnu ? '' : '직접 입력');
}

function landNote(l) {
  const led = num(l.ledgerArea), cad = num(l.cadArea);
  const gap = led > 0 && cad > 0 ? Math.abs(led - cad) / led * 100 : 0;
  const thisYear = String(new Date().getFullYear());
  return [
    gap > 1 ? `공부-도면 면적 차이 ${fmt(gap, 1)}%` : '',
    l.pnu && (l.ledgerFail || l.areaSrc === '연속지적' || (l.baseYear && String(l.baseYear) !== thisYear)) ? '대장 면적 확인 필요(분할·합병 여부)' : '',
    num(l.area) > 0 && num(l.area) < (num(S.criteria.smallLot) || 90) ? '과소필지' : '',
    l.enclosed ? '갇힌 필지' : '',
    l.boundary ? `경계 필지(${l.boundary}%)` : '',
    l.partial ? `일부 편입${l.wholeArea ? `(전체 ${fmt(l.wholeArea, 1)}㎡${l.cutBy ? ', ' + l.cutBy : ''})` : ''}` : '',
  ].filter(Boolean).join(', ');
}

function sortByJibun() {
  const cmp = (a, b) => { const x = jibunKey(a.jibun), y = jibunKey(b.jibun); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };
  S.lands.sort(cmp);
  S.buildings.sort(cmp);
  App.update(true);
}

function surveyRows() {
  const year = new Date().getFullYear();
  const lands = S.lands.map((l, i) => ({
    '연번': i + 1, '소재지': l.addr || S.meta.location || '', '지번': l.jibun, '지목': l.jimok,
    '면적(㎡)': num(l.area), '소유구분': l.ownerType, '소유자': l.owner || '',
    '공시지가(원/㎡)': num(l.price), '공시가격(원)': Math.round(num(l.area) * num(l.price)),
    '비고': landNote(l),
  }));
  const bldgs = S.buildings.map((b, i) => ({
    '연번': i + 1, '지번': b.jibun, '건물명': b.name || '', '용도': b.use, '구조': b.structure,
    '지상층': num(b.floors) || '', '사용승인일': b.aprDate || (num(b.year) ? String(b.year) : ''),
    '경과연수': isFinite(Calc.age(S, b)) ? Calc.age(S, b) : '',
    '노후도래일': Calc.oldDate(S, b) ? Calc.oldDate(S, b).toLocaleDateString('sv-SE') : '',
    '연면적(㎡)': num(b.floorArea), '호·세대수': num(b.units) || '', '전유 호수': num(b.hoCount) || '',
    '노후여부': Calc.isOld(S, b, year) ? '노후' : (num(b.year) ? '' : '판정불가'),
    '비고': [b.ledger ? '건축물대장' : '', b.yearSrc ? `${b.yearSrc} 기준 연도 추정` : '', BldgRows.isGhost(b) ? '공부 정보 없음(노후도 동수 제외)' : '', b.noLedger ? '대장 없음' : '', b.purpose || '', b.noInfo && !num(b.year) ? '건축물대장 확인' : '', b.needUnits && !num(b.units) ? '세대수 확인' : '', b.guessed ? '용도 추정' : ''].filter(Boolean).join(', '),
  }));
  return { lands, bldgs };
}

// ---------- 구역지정 서류 (생성 모드) ----------
// 구역계로 만든 토지·건축물 조서를 법정서식 자료(Forms의 zone)로 바꿈. 소유자는 브이월드에서 오지 않으므로 빈칸(직접 입력한 소유자만)
function zoneDocsData() {
  const dongOf = l => { const a = String((l && l.addr) || '').trim().split(/\s+/); return a.length > 1 ? a[a.length - 2] : ''; };
  const landOf = b => S.lands.find(l => (b.pnu && l.pnu === b.pnu) || l.jibun === b.jibun);
  const APT = ['아파트', '연립주택', '다세대주택'];
  const parcels = S.lands.map(l => ({
    jibun: l.jibun, dong: dongOf(l), jimok: l.ledgerJimok || l.jimok || '',
    ledgerArea: num(l.ledgerArea) > 0 ? num(l.ledgerArea) : '', area: num(l.area),
    zoning: l.zoning || '', jiga: num(l.price), ownerType: l.ownerType === '국공유지' ? '국공유지' : '사유지',
    ownerName: l.owner || '', landUse: l.landUse || '', note: landNote(l),
  }));
  const buildings = S.buildings.map(b => {
    const apt = APT.includes(b.use);
    return {
      jibun: b.jibun, dong: dongOf(landOf(b)), bname: b.name || '', use: b.use || '', structure: b.structureName || b.structure || '',
      dongs: 1, units: apt ? (num(b.hoCount) || '') : num(b.units), households: apt ? num(b.units) : '',
      year: b.year || '', archArea: num(b.archArea) || '', floorArea: num(b.floorArea), floors: num(b.floors), basement: num(b.basement),
      source: b.ledger ? '건축물대장' : b.auto ? 'GIS건물통합정보' : '직접 입력', aprDate: b.aprDate || '',
      noLedger: !!b.noLedger, old: Calc.isOld(S, b), age: Calc.age(S, b),   // 기초조사서(허가유무·노후·경과연수)
      note: [b.noLedger ? '대장 없음 – 무허가 등 확인' : '', b.needUnits && !num(b.units) ? '세대수 확인 필요' : '', !b.ledger && b.auto ? '건축물대장 확인 전(GIS 기준)' : ''].filter(Boolean).join(' · '),
    };
  });
  const units = (S.exposUnits || []).map(u => ({ dong: dongOf(landOf(u)), jibun: u.jibun, bldgName: u.bldNm || '', use: u.purpose || '', dongNo: u.dong || '', ho: u.ho || '', floor: u.floor || '', excl: u.area }));
  const sv = Calc.survey(S);
  const years = [...new Set(S.lands.map(l => l.baseYear).filter(Boolean))];
  const T = TYPES[S.meta.type];
  return {
    // 근거법: urban 도시정비법(재개발·재건축) / small 빈집법(가로주택) — 서식 제목·내려받는 서류가 다름
    act: T.act, typeLabel: T.label, lawName: T.law,
    reqTitle: T.act === 'small' ? `「빈집 및 소규모주택 정비에 관한 특례법 시행령」 ${T.label} 대상 지역(가로구역) 요건 검토`
      : `「도시정비법 시행령」 별표 1 정비계획 입안대상지역 요건 검토 (${T.label})`,
    name: S.meta.name, location: S.meta.location, baseYear: years.join('·'), parcels, buildings, units,
    req: Calc.requirements(S, sv), baseDate: sv.base.toLocaleDateString('sv-SE'), siteArea: Calc.siteArea(S),
    ledgerDone: S.lands.filter(l => l.ledgerEmpty === true || S.buildings.some(b => b.ledger && b.pnu === l.pnu)).map(l => l.jibun),
  };
}

// 서식 내려받기. kind: land 토지조서 | bldg 건축물조서 | survey 기초조사·확인 내역서 | owners 토지등소유자 명부
//   | consent 동의총괄표 | req 요건 검토 | 없으면 전부 한 엑셀로
const ZONE_DOC_NAMES = { maps: '기초조사 현황도', land: '토지조서', bldg: '건축물조서', survey: '기초조사·확인 내역서', owners: '토지등소유자 명부', consent: '동의총괄표', req: '요건 검토' };
//  서식은 공부 기준이어야 하므로, 토지대장 면적·건축물대장을 아직 안 받은 필지가 있으면 먼저 자동으로 조회한 뒤 만듦
let zoneDocsBusy = false;
// 서식 버튼: 서식마다 [한글] [엑셀]. full = 3단계(요건 검토 포함), short = 2단계
//   acts: 그 근거법 사업에서만 보임 (기초조사서·현황도·동의총괄표는 도시정비법 정비구역 지정 서류라 가로주택에는 없음)
//   form: 근거법별 서식 이름 (빈집법 서식은 아직 미등록이라 참고 양식)
const DOC_ITEMS = [
  { kind: 'land', label: '토지조서', form: { urban: '별지 제4호', small: '참고 양식' } },
  { kind: 'bldg', label: '건축물조서', form: { urban: '별지 제4호', small: '참고 양식' }, tip: '집합건축물 호별 내역 포함' },
  { kind: 'survey', label: '기초조사·확인 내역서', form: { urban: '별지 제5호' }, acts: ['urban'] },
  { kind: 'owners', label: '토지등소유자 명부', form: { urban: '별지 제9호', small: '참고 양식' }, tip: '소유자 칸은 등기부 열람으로 기재' },
  { kind: 'consent', label: '동의총괄표', form: { urban: '별지 제6호' }, tip: '동의자 칸은 빈칸', acts: ['urban'] },
  { kind: 'req', label: '요건 검토', form: { urban: '시행령 별표 1', small: '가로구역 요건' }, full: true, noHwp: true },
  { kind: 'maps', label: '기초조사 현황도', form: { urban: '별지 제5호 15번' }, tip: 'A4 13장(토지이용·용도지역·지목·건축물 노후 등), 인쇄 창에서 PDF로 저장', pdf: true, acts: ['urban'] },
];
const docAct = () => (TYPES[S.meta.type] || TYPES.redevelopment).act;
let docActShown = '';
function renderDocButtons() {
  const act = docActShown = docAct();
  $$('.doc-grid').forEach(g => {
    const full = g.dataset.docs === 'full';
    g.innerHTML = DOC_ITEMS.filter(d => (full || !d.full) && (!d.acts || d.acts.includes(act))).map(d => `
      <div class="doc-item" title="${esc(d.form[act] + (d.tip ? ' · ' + d.tip : ''))}">
        <span class="doc-name">${esc(d.label)} <small>${esc(d.form[act])}</small></span>
        ${d.pdf ? `<button type="button" class="btn small primary" data-zdoc="${d.kind}" data-fmt="pdf">PDF</button>`
    : `${d.noHwp ? '' : `<button type="button" class="btn small primary" data-zdoc="${d.kind}" data-fmt="hwpx">한글</button>`}
        <button type="button" class="btn small" data-zdoc="${d.kind}" data-fmt="xlsx">엑셀</button>`}
      </div>`).join('') + `<div class="doc-item"><span class="doc-name">전체 한 번에</span><button type="button" class="btn small btn-zone-docs" data-fmt="xlsx">엑셀</button></div>`;
  });
  refreshDocButtons();
}
// 지역이 바뀌면 그 지역 서식으로 (한글 서식이 없는 지역·아직 못 만드는 서식은 한글 버튼을 끔)
//  사업 유형(근거법)이 바뀌면 서식 목록을 다시 그림
function refreshDocButtons() {
  if (typeof ZoneHwp === 'undefined') return;
  const act = docAct();
  if (act !== docActShown) { renderDocButtons(); return; }
  const T = TYPES[S.meta.type] || TYPES.redevelopment;
  const rp = REGION_PRESETS[S.criteria.region], form = ZoneHwp.formFor(S.criteria.region, act);
  $$('.zone-docs-title').forEach(e => { e.textContent = act === 'urban' ? '구역지정 서류' : `${T.label} 서류`; });
  $$('.zone-docs-law').forEach(e => {
    e.textContent = `${T.label} · 「${T.law}」 · ` + (form ? `${form.law} 서식` : `${rp ? rp.label : '이 지역'} ${act === 'small' ? '빈집법' : '조례'} 한글 서식 미등록 — 엑셀(참고 양식)만`);
  });
  $$('[data-zdoc][data-fmt="hwpx"]').forEach(b => {
    const ok = !!form && ZoneHwp.has(b.dataset.zdoc);
    b.disabled = !ok;
    b.title = !form ? '이 지역·사업 유형의 서식이 아직 없습니다' : ok ? '' : '한글 서식 준비 중';
  });
}

// fmt: 'hwpx' 자치단체 한글 서식(사업지 지역 조례 시행규칙) | 'xlsx' 엑셀
//  한글 서식은 지역마다 다르므로 S.criteria.region의 서식을 씀. 그 지역 서식이 없으면 알림
async function saveZoneDocs(kind, fmt = 'xlsx') {
  if (zoneDocsBusy) return;
  if (!S.lands.length) { alert('토지조서가 비어 있습니다. 2단계에서 구역을 정하고 구역 안 필지·건축물을 불러오세요.'); return; }
  if (!window.XLSX || typeof Forms === 'undefined') { alert('엑셀·서식 모듈을 불러오지 못했습니다. 새로고침 후 다시 시도하세요.'); return; }
  const region = S.criteria.region, rp = REGION_PRESETS[region];
  if (fmt === 'hwpx') {
    if (!ZoneHwp.formFor(region, docAct())) {
      const T = TYPES[S.meta.type];
      alert(`${rp ? rp.label : '이 지역'} ${T.label}(「${T.law}」) 한글 서식이 아직 등록되어 있지 않습니다.\n지금은 인천광역시 도시정비 조례 시행규칙 서식만 있습니다. 엑셀로 받거나, 그 서식 파일을 보내 주시면 추가합니다.`);
      return;
    }
    if (!ZoneHwp.has(kind)) { alert('이 서식은 아직 한글로 만들 수 없습니다. 엑셀로 받아 주세요.'); return; }
  }
  if (Tabs.survey.stale() && !confirm('조서가 지금 구역이 아니라 예전 구역 기준입니다. 그래도 저장할까요?\n(3단계에 들어가면 지금 구역 기준으로 다시 불러올 수 있습니다)')) return;
  const say = t => $$('.zone-docs-msg').forEach(e => { e.textContent = t; });
  zoneDocsBusy = true;
  try {
    // 1) 토지대장 면적을 아직 안 받은 필지
    if (VWorld.enabled && Tabs.survey.ledgerTodo().some(l => !l.ledgerFail)) {
      await MapView.fillLedger(Tabs.survey.ledgerTodo(), say);
    }
    // 2) 건축물대장을 아직 조회하지 않은 필지 (조회했는데 대장이 없는 필지는 건너뜀)
    const needBldg = S.lands.some(l => /^\d{19}$/.test(String(l.pnu || '')) && l.ledgerEmpty !== true && !S.buildings.some(b => b.ledger && b.pnu === l.pnu));
    if (Ledger.enabled && needBldg) {
      const src = $('#ledgerMsg');
      const mo = new MutationObserver(() => say(src.textContent));
      mo.observe(src, { childList: true, characterData: true, subtree: true });
      say('건축물대장 조회 중…');
      try { await Ledger.fill(); } finally { mo.disconnect(); }
    }
    App.update(true);
  } finally { zoneDocsBusy = false; }

  if (fmt === 'pdf') {   // 기초조사 현황도: 인쇄 창 → PDF로 저장
    try { await SurveyMaps.pdf(say); } catch (e) { say('현황도를 만들지 못했습니다: ' + e.message); }
    return;
  }
  const DOC_FILE = { land: '토지조서(별지제4호)', bldg: '건축물조서(별지제4호)', survey: '기초조사확인내역서(별지제5호)', consent: '동의총괄표(별지제6호)', owners: '토지등소유자명부(별지제9호)' };
  if (fmt === 'hwpx') {
    try { await ZoneHwp.make(zoneDocsData(), kind, region, `${S.meta.name || '정비구역'}_${DOC_FILE[kind] || kind}.hwpx`); }
    catch (e) { say('한글 서식을 만들지 못했습니다: ' + e.message); return; }
  } else if (kind) Forms.exportZoneDoc(zoneDocsData(), kind);
  else Forms.exportZoneDocs(zoneDocsData(), `${S.meta.name || '정비구역'}_${docAct() === 'small' ? '사업서류' : '구역지정서류'}.xlsx`);
  const names = ls => ls.slice(0, 5).map(l => l.jibun).join(', ') + (ls.length > 5 ? ` 외 ${ls.length - 5}필지` : '');
  const failed = Tabs.survey.ledgerTodo();
  const gis = S.buildings.filter(b => b.auto && !b.ledger && !b.noLedger).length;
  const msg = [`${kind ? ZONE_DOC_NAMES[kind] : '서류 전체'}를 ${fmt === 'hwpx' ? `한글(${ZoneHwp.formFor(region, docAct()).law} 서식)` : '엑셀'}로 저장했습니다 (토지 ${S.lands.length}필지 · 건축물 ${S.buildings.length}동, 토지대장·건축물대장 기준).`];
  if (!kind || kind === 'owners') msg.push('토지등소유자 명부의 소유자 칸은 등기부등본 등 열람으로 채워 주세요.');
  if (failed.length) msg.push(`${names(failed)}: 토지대장 조회에 실패해 지도(연속지적) 면적으로 들어갔습니다. 분할·합병된 필지인지 토지대장을 확인하세요.`);
  if (gis) msg.push(`건축물 ${gis}동은 건축물대장 조회에 실패해 GIS 자료로 들어갔습니다. 잠시 뒤 다시 받아 보세요.`);
  say(msg.join(' '));
}

function saveSurveyXlsx() {
  if (!window.XLSX) { alert('엑셀 라이브러리를 불러오지 못했습니다. 새로고침 후 다시 시도하세요.'); return; }
  const { lands, bldgs } = surveyRows();
  const sv = Calc.survey(S);
  const wb = XLSX.utils.book_new();
  const head = t => [[`${S.meta.name || '정비사업'} ${t}`], [`위치: ${S.meta.location || '-'}`, '', `작성일: ${new Date().toLocaleDateString('sv-SE')}`], []];
  const sheet = (title, rows, widths) => {
    const ws = XLSX.utils.aoa_to_sheet(head(title));
    XLSX.utils.sheet_add_json(ws, rows, { origin: 'A4' });
    ws['!cols'] = widths.map(w => ({ wch: w }));
    return ws;
  };
  XLSX.utils.book_append_sheet(wb, sheet('토지조서', lands, [5, 28, 10, 6, 10, 9, 12, 14, 16, 10]), '토지조서');
  XLSX.utils.book_append_sheet(wb, sheet('건축물조서', bldgs, [5, 10, 16, 12, 12, 7, 12, 8, 12, 11, 9, 9, 8, 18]), '건축물조서');
  // 전유부(호별 목록): 건축물대장으로 채운 집합건물만
  const units = (S.exposUnits || []).slice().sort((a, b) => {
    const x = jibunKey(a.jibun), y = jibunKey(b.jibun);
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || a.dong.localeCompare(b.dong) || a.ho.localeCompare(b.ho, 'ko', { numeric: true });
  }).map((u, i) => ({ '연번': i + 1, '지번': u.jibun, '건물명': u.bldNm, '동': u.dong, '호': u.ho, '층': u.floor, '전유면적(㎡)': u.area, '전유면적(평)': Math.round(u.area / PY * 100) / 100, '용도': u.purpose }));
  if (units.length) XLSX.utils.book_append_sheet(wb, sheet('호별 목록(건축물대장 전유부)', units, [5, 10, 16, 8, 14, 6, 11, 11, 14]), '호별목록(전유부)');
  const sum = [
    ['구분', '값'], ['필지 수', sv.landCount], ['토지 면적(㎡)', Math.round(sv.landArea * 10) / 10], ['국공유지 면적(㎡)', Math.round(sv.publicArea * 10) / 10],
    [`과소필지(${num(S.criteria.smallLot) || 90}㎡ 미만)`, sv.small], ['공부 정보 없는 지도 건물(동수 제외)', S.criteria.ghostIn ? 0 : sv.ghost], ['건축물 동수', sv.count], ['노후·불량건축물', sv.old], ['노후도(동수, %)', Math.round(sv.oldRatio * 10) / 10],
    ['노후도(연면적, %)', Math.round(sv.oldAreaRatio * 10) / 10], ['사용승인연도 없음(판정 불가)', sv.unknown],
    ['노후 기준', `철근콘크리트·철골 ${S.criteria.rcYears}년, 기타 ${S.criteria.otherYears}년`],
    ['노후도 기준일', sv.base.toLocaleDateString('sv-SE')],
    ['1년 안에 노후 도래', sv.soon1], ['3년 안에 노후 도래', sv.soon3],
    ...(isFinite(sv.req) ? [[`노후도 ${sv.req}% 요건`, sv.needMore ? (sv.reachDate ? `${sv.needMore}동 부족, ${sv.reachDate.toLocaleDateString('sv-SE')} 충족 예상` : `${sv.needMore}동 부족`) : '충족']] : []),
  ];
  const ws3 = XLSX.utils.aoa_to_sheet(sum); ws3['!cols'] = [{ wch: 26 }, { wch: 30 }];
  XLSX.utils.book_append_sheet(wb, ws3, '요약');
  XLSX.writeFile(wb, `${S.meta.name || '정비사업'}_토지건축물조서.xlsx`);
}

function printSurvey() {
  const { lands, bldgs } = surveyRows();
  const table = (title, rows) => {
    if (!rows.length) return `<h2>${title}</h2><p>입력된 행이 없습니다.</p>`;
    const keys = Object.keys(rows[0]);
    const cell = v => (typeof v === 'number' ? fmt(v, Number.isInteger(v) ? 0 : 1) : esc(v));
    return `<h2>${title}</h2><table><thead><tr>${keys.map(k => `<th>${esc(k)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${keys.map(k => `<td>${cell(r[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  };
  let sheet = $('#printSheet');
  if (!sheet) { sheet = document.createElement('div'); sheet.id = 'printSheet'; document.body.append(sheet); }
  sheet.innerHTML = `<div class="survey-print"><h1>${esc(S.meta.name || '정비사업')} 토지·건축물조서</h1><p>위치: ${esc(S.meta.location || '-')} · 작성일 ${new Date().toLocaleDateString('sv-SE')}</p>${table('토지조서', lands)}<div class="pb"></div>${table('건축물조서', bldgs)}</div>`;
  let st = $('#pageStyle');
  if (!st) { st = document.createElement('style'); st.id = 'pageStyle'; document.head.append(st); }
  st.textContent = '@page { size: A4 landscape; margin: 10mm; }';
  document.body.classList.add('print-sheet');
  const done = () => { document.body.classList.remove('print-sheet'); sheet.innerHTML = ''; st.textContent = ''; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 100);
}

// ---------- 시작 ----------