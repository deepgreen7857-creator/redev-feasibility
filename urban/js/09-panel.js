// /urban 정비계획 화면 코드 9/12 — 오른쪽 설명 칸 ①: 단계 이동·구역 현황·요건판정·계획·작성 안내·도면
// 원래 urban.js 한 파일(4,203줄)을 2026-11-08 기능별로 나눔. 불러오는 순서: urban/index.html (01→12). 파일 지도: CLAUDE.md '/urban 파일 지도'
// 모든 파일이 같은 전역 변수(S·Z·D·P 등)를 함께 씀 — 다른 파일 것을 쓸 때는 그 파일보다 뒤에 불러오는지 확인(node tools/check-urban-order.js)
//@@HEADER-END
'use strict';
/* ===== 우측 패널 ===== */
const side = document.getElementById('side');
// /arch·검토서 바로가기: 지금 보고 있는 안(S.region)을 ?urban= 으로 넘김(그린 구역계가 없으면 그냥 도구 첫 화면)
const toolHref = t => { const z = Z.zones[S.region]; return `../${t}/` + (z && z.geojson ? `?urban=${encodeURIComponent(S.region)}` : ''); };
function syncToolLinks() { document.querySelectorAll('a[data-tool]').forEach(a => { a.href = toolHref(a.dataset.tool); }); }
let toolBusy = false;
// 이동 전에 지금 안을 저장하고, 주변 도로(경계 도로 폭·소유구분)를 아직 안 불러왔으면 불러온 뒤 이동 — /arch가 도로 변을 정할 때 씀
document.addEventListener('click', async e => {
  const a = e.target.closest && e.target.closest('a[data-tool]'); if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
  const id = S.region, z = Z.zones[id], url = toolHref(a.dataset.tool);
  saveZ();
  if (!z || !z.geojson || INFRA.ready(id) || !VWorld.enabled) { a.href = url; return; }
  e.preventDefault();
  if (toolBusy) return; toolBusy = true;
  toast(`${id}안 주변 도로를 불러오는 중… 끝나면 이동합니다`, 60000);
  try {
    if (!INFRA.loading[id]) await INFRA.fetchRoads(id);
    for (let k = 0; k < 120 && INFRA.loading[id]; k++) await new Promise(r => setTimeout(r, 500));
  } finally { toolBusy = false; }
  if (!INFRA.ready(id)) toast('주변 도로를 다 불러오지 못했습니다 — 도로 자료 없이 이동합니다', 2500);
  saveZ(); location.href = url;
});
function render() {
  syncToolLinks();
  drawMap();
  if (S.tab === 'rules') { renderRules(); return; }
  const a = analyze(S.region);
  if (!a) {
    const R = D.regions[S.region];
    if (!D.map) side.innerHTML = `<h2>${regName()}</h2><p>아직 그린 구역계가 없습니다. 도면 위 <b>구역계 그리기</b>를 눌러 꼭짓점을 찍어 보세요.</p>`;
    else if (R.geojson) side.innerHTML = `<h2>${regName()}</h2>${jobHtml()}${JOB.active && JOB.zone === S.region ? '' : '<p class="empty-guide">아직 필지·건축물을 불러오지 않았습니다. <b>필지·건축물 다시 불러오기</b>를 눌러 주세요.</p>'}`;
    else side.innerHTML = `<h2>${regName()} · 구역계가 없습니다</h2><div class="empty-guide"><ol>
      <li>지도 위 검색 칸에 주소나 지번을 넣어 대상지로 이동합니다. 예: 용현동 340</li>
      <li><b>구역계 그리기</b>를 누르고 지도에서 꼭짓점을 찍습니다. 첫 점을 다시 누르면 완성됩니다.</li>
      <li>완성하면 그 안의 필지·건축물·토지특성을 자동으로 불러와 요건판정부터 사업성까지 보여 줍니다.</li></ol>
      <p>안을 여러 개(A·B·C…) 그려 같은 기준으로 비교할 수 있습니다. 사업성 검토 화면에 그린 구역이 있으면 위의 <b>사업성 검토 구역 가져오기</b>로, 경위도(WGS84) GeoJSON 파일은 <b>GeoJSON 불러오기</b>로 넣을 수 있습니다.</p></div>`;
    return;
  }
  if (D.map && AUTO.ensure(a)) drawMap();   // 구역계·도로가 들어오면 추천 출입구 자동 배치 → 지도 다시
  ({ zone: renderZone, req: renderReq, plan: renderPlan, arch: renderArch, biz: renderBiz })[S.tab](a);
  if (D.map && S.tab !== 'biz') { const h2 = side.querySelector('h2'), h = AUTO.card(a); if (h2 && h) { h2.insertAdjacentHTML('afterend', h); AUTO.wire(); } }
  if (JOB.active && JOB.zone === S.region) side.insertAdjacentHTML('afterbegin', jobHtml());
  stepNav();
}
// 각 탭 맨 아래 '다음 단계' 버튼(2026-11-04 사용자 요구: 기반시설을 정한 뒤 다음으로 넘어가는 버튼). 지금 정한 값은 저장된 상태로 넘어감
function stepNav() {
  // 화면 탭 순서 = 위 '정비계획 순서'(주출입구 → 정비기반시설 → 교통성 …)와 같게: 출입구·개략 배치가 정비기반시설보다 앞
  const ORDER = [['zone', '구역계·현황'], ['req', '요건판정'], ['arch', '출입구·개략 배치'], ['plan', '정비기반시설'], ['biz', '사업성']];
  const i = ORDER.findIndex(([k]) => k === S.tab); if (i < 0) return;
  const prev = ORDER[i - 1], next = ORDER[i + 1];
  const nextLabel = S.tab === 'arch' ? '출입구 정함 → 다음: 정비기반시설(도로 확폭·공원)' : next ? `다음: ${next[1]} →` : '';
  side.insertAdjacentHTML('beforeend', `<div class="stepnav" style="display:flex;justify-content:space-between;gap:8px;margin:18px 0 6px;padding-top:12px;border-top:1px solid var(--line)">
    ${prev ? `<button type="button" class="btn ghost" data-stepgo="${prev[0]}">← ${prev[1]}</button>` : '<span></span>'}
    ${S.tab === 'plan' ? `<button type="button" class="btn" style="background:var(--ink);color:var(--paper);border-color:var(--ink)" data-handoffnav="traffic" ${handoffReady() ? '' : 'disabled'}>기반시설 확정 → 다음: 3 교통성 검토(계획값을 넘김)</button>` : next ? `<button type="button" class="btn" style="background:var(--ink);color:var(--paper);border-color:var(--ink)" data-stepgo="${next[0]}">${nextLabel}</button>` : S.tab === 'biz' ? `<a class="btn" style="background:var(--ink);color:var(--paper);text-decoration:none" data-tool="arch" href="${toolHref('arch')}">다음: 자세한 배치(/arch) →</a>` : ''}</div>`);
  side.querySelectorAll('[data-handoffnav]').forEach(b => b.onclick = () => { const a = analyze(S.region); if (a) handoff(a, b.dataset.handoffnav); });
  side.querySelectorAll('[data-stepgo]').forEach(b => b.onclick = () => {
    saveZ(); try { saveP(); } catch (e) { /* 무시 */ }
    const t = document.querySelector(`nav.steps button[data-tab="${b.dataset.stepgo}"]`); if (t) t.click();
    if (b.dataset.stepgo === 'arch' && S.region) setTimeout(() => { const g = document.getElementById('gateBox'); if (g) g.scrollIntoView({ behavior: 'smooth', block: 'start' }); else window.scrollTo({ top: 0, behavior: 'smooth' }); }, 300);
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}
const kpi = (l, v, f) => `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="f">${f || ''}</div></div>`;
const kpiNA = l => `<div class="kpi na"><div class="l">${l}</div><div class="v" style="color:#8a8f98">해당없음</div><div class="f">재개발사업 적용요건</div></div>`;
// 지금 안이 재건축인지: 사업성 검토 화면에서 가져온 구역이고 그 화면 사업 유형이 재건축
function isReconZone(key) {
  const z = Z.zones[key], p = loadProject(), st = p && (p.state || p);
  if (!z || !z.geojson || !st || !st.meta || st.meta.type !== 'reconstruction' || !st.area || !st.area.geojson) return false;
  if (z.from === 'project') return true;
  // 직접 다시 불러온 구역이어도 사업성 검토(재건축) 구역과 절반 이상 겹치면 재건축으로 봄
  try { const a = st.area.geojson, g = a.type === 'Feature' ? a : turf.feature(a), x = turf.intersect(g, z.geojson); return !!x && turf.area(x) >= 0.5 * Math.min(turf.area(g), turf.area(z.geojson)); } catch (e) { return false; }
}
// 화면 제목·내보내기에 구역명(있으면)을 붙임: "용현1구역 · A안"
const regName = () => esc((Z.title ? Z.title + ' · ' : '') + D.regions[S.region].name);
function syncTitle() { document.title = (Z.title ? Z.title + ' — ' : '') + 'jbslab 정비계획 검토'; }
function renderZone(a) {
  const rows = a.bs.slice().sort((x, y) => (x.year || 9999) - (y.year || 9999)).map(b => {
    const p = b.pid != null ? D.parcels[b.pid] : null;
    return `<tr><td>${esc(p ? p.jibun : '(필지 연결 안 됨)')}</td><td>${esc(b.use)}${b.src ? ` <span class="u">${esc(b.src)}</span>` : ''}</td><td>${esc(b.struct)}</td><td class="r">${b.year || '–'}</td><td class="r">${fmt(b.floor)}</td><td>${b.unknown ? '<span class="pill warn">확인</span>' : b.old ? '<span class="pill bad">노후</span>' : '<span class="pill ok">비노후</span>'}</td><td>${esc(b.why)}</td><td>${p ? `<button class="acc ${p.access === true ? 'ok' : p.access === false ? 'bad' : ''} ${p.manual ? 'man' : ''}" data-pid="${p.id}" title="${esc(p.accSrc)} · 누르면 충족 → 미충족 → 자동">${p.access == null ? '미확인' : p.access ? '충족' : '미충족'}${p.manual ? ' · 지정' : ''}</button>` : '–'}</td><td>${b.lic}</td></tr>`;
  }).join('');
  const recon = D.map && isReconZone(S.region);
  if (D.map && a.needUnits) setTimeout(() => autoLedger(S.region), 0);   // 공동주택 세대수가 비었으면 대장으로 한 번 채움
  side.innerHTML = `<h2>${regName()} 현황분석 ${D.map ? `<span class="badge v">공부 조회 ${esc(D.regions[S.region].at)}</span>` : '<span class="badge a">예시 데이터</span>'}</h2>
  <div class="kpis">
    ${kpi('구역 면적', fmt(a.area) + '㎡', D.map ? '그린 구역계 면적(도로 포함)' : '구역계 폴리곤 면적(도로 포함)')}
    ${kpi('편입 필지', a.ps.length + '필지', `${D.map ? '대장 면적×편입비율' : '조서 면적'} 합 ${fmt(a.landArea)}㎡`)}
    ${kpi('건축물', a.N + '동', `연면적 ${fmt(a.fa)}㎡` + (a.ghostN ? `<br>공부 정보 없는 GIS 건물 ${a.ghostN}동 ${({ out: '제외', unknown: '포함(연도 미확인)', old: '포함(기존무허가·노후)' })[ghostMode()]}` : ''))}
    ${kpi('노후도(동수)', oldText(a), `${a.oldN} / ${a.N}동${a.unknownN ? ` · 사용승인 연도 미확인 ${a.unknownN}동` : ''}${a.estN ? ` · ${a.estN}동은 같은 단지 주동 연도로 추정` : ''}`)}
    ${kpi('노후도(연면적)', pct(a.oldFaRatio), `${fmt(a.oldFa)} / ${fmt(a.fa)}㎡`)}
    ${recon ? kpiNA('과소필지') : kpi('과소필지', pct(a.smallRatio), `분할제한면적 미만 ${a.smallN} / ${a.ps.length}필지`)}
    ${recon ? kpiNA('주택접도율') : kpi('주택접도율', accText(a), `폭4m·4m 이상 접도 ${a.accN} / ${a.N}동${a.accU ? ` · 미확인 ${a.accU}동` : ''}`)}
    ${recon ? kpiNA('호수밀도') : kpi('호수밀도', a.density.toFixed(1) + '동/ha', `${a.du}동 ÷ ${(a.area / 10000).toFixed(2)}ha`)}
    ${kpi('토지등소유자(추정)', fmt(a.owners) + '명', D.map ? '소유자 정보 없음: 사유지 1필지 1인, 공동주택은 세대별' + (a.needUnits ? ` · 세대수 미확인 ${a.needUnits}동` : '') : '1필지 1인, 다세대는 호수별')}
  </div>
  ${a.ghostN ? `<div class="ghost-note"><b>공부 정보 없는 GIS 건물 ${a.ghostN}동</b> — 무허가건축물일 수 있음
    <div class="seg" role="group" aria-label="공부 없는 건물 처리" style="margin-top:6px">
      <button type="button" data-gm="out" aria-pressed="${ghostMode() === 'out'}">빼기</button><button type="button" data-gm="unknown" aria-pressed="${ghostMode() === 'unknown'}">넣기(연도 미확인)</button><button type="button" data-gm="old" aria-pressed="${ghostMode() === 'old'}">기존무허가로 넣기(노후)</button></div>
    <div class="u">GIS건물통합정보에 용도·면적·사용승인일이 모두 비어 있고 건축물대장에도 없는 건물입니다. 무허가건물·부속건물·가설건축물이거나 GIS 오류일 수 있습니다. 기존무허가건축물(1989.1.24. 당시 있던 무허가건물)은 건축물로 보아 노후도에 넣고 노후로 셉니다. 그 뒤 생긴 신발생 무허가건물은 넣지 않습니다. 오래된 주거지면 대부분 기존무허가일 가능성이 높지만, 부속 창고·화장실 등이 섞이므로 무허가건축물관리대장(구청)·항공사진(1989년 전후)·재산세 과세대장으로 확인해 고르세요. 연면적 정보가 없어 연면적 노후도에는 영향이 없습니다.</div></div>` : ''}
  <h3>건축물 현황 (준공 오래된 순)</h3>
  <div class="tscroll"><table><thead><tr><th>지번</th><th>용도</th><th>구조</th><th class="r">사용승인</th><th class="r">연면적㎡</th><th>판정</th><th>근거</th><th>접도</th><th>허가</th></tr></thead><tbody>${rows || '<tr><td colspan="9">건축물이 없습니다.</td></tr>'}</tbody></table></div>
  <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn ghost" id="copyTbl">표 복사(엑셀 붙여넣기용)</button></div>
  <p class="note">접도는 ${D.real ? "토지특성 <b>도로접면</b>으로 추정합니다. 광대로·중로·소로·세로(가)는 폭 4m 이상 도로에 접한 것으로, 세로(불)·맹지는 미충족으로 봅니다. 세로(가)는 '폭 8m 미만·자동차 통행 가능' 도로라 4m가 안 될 수 있으니, 현장과 다르면 접도 칸이나 도면(색 구분 '접도')의 필지를 눌러 직접 지정하세요." : '예시 구역의 도로 폭으로 판정합니다. 접도 칸을 눌러 직접 지정해 볼 수 있습니다.'}</p>
  ${D.map ? '<p class="note">자료: 필지는 브이월드 연속지적도와 토지특성(대장 면적·지목·공시지가·용도지역·도로접면), 건축물은 GIS건물통합정보이고, 공동주택은 건축물대장 표제부로 바꿔 세대수를 넣습니다(용도 옆 \'대장\' 표시).</p>' : ''}
  <p class="note">노후·불량 판정은 인천 정비조례 제3조②를 사용승인 연도에 적용한 값입니다.${D.real ? ' 공동주택의 지하층이 주거용인지는 대장만으로 알 수 없어 RC 30년으로 보고, 지하층이 있으면 근거에 표시합니다. 호수밀도의 "세대수가 가장 많은 층"은 세대수 ÷ 지상층수로 어림합니다.' : ''}</p>`;
  side.querySelectorAll('button.acc').forEach(bt => bt.onclick = () => cycleAccess(+bt.dataset.pid));
  side.querySelectorAll('[data-gm]').forEach(b => b.onclick = () => { P.ghostMode = b.dataset.gm; P.ghostIn = P.ghostMode !== 'out'; saveP(); render(); });
  document.getElementById('copyTbl').onclick = async () => {
    const head = '지번\t용도\t구조\t사용승인\t연면적\t판정\t근거\t접도\t허가';
    const body = a.bs.map(b => { const p = b.pid != null ? D.parcels[b.pid] : null; return [p ? p.jibun : '', b.use, b.struct, b.year || '', b.floor, b.unknown ? '확인' : b.old ? '노후' : '비노후', b.why, !p || p.access == null ? '미확인' : p.access ? '충족' : '미충족', b.lic].join('\t'); }).join('\n');
    try { await navigator.clipboard.writeText(head + '\n' + body); toast('표를 복사했습니다'); } catch (e) { toast('복사가 막혀 있습니다. 표를 직접 선택해 복사해 주세요'); }
  };
}
const PILL = { ok: ['ok', '충족'], bad: ['bad', '미충족'], unk: ['warn', '확인 필요'] };
// 관련 평가 대상(개략) — 교통영향평가·환경영향평가·소규모 환경영향평가·전략환경영향평가. 기준값은 shared/criteria(검토서 도구와 같은 표)
function evalSection(a) {
  const T = CRIT.traffic || {}, E = CRIT.environment || {};
  if (!CRIT.traffic && !CRIT.environment) return '<h3>관련 평가 대상 (개략)</h3><p class="hint">기준표(shared/criteria)를 불러오는 중…</p>';
  const green = Object.entries(a.zoneArea || {}).some(([z, v]) => /녹지/.test(z) && v > 0);
  const row = (name, it, hit, how, link) => {
    if (!it) return `<tr><td>${name}</td><td><span class="pill warn">기준 없음</span></td><td class="wrap u">기준표에 항목이 없습니다</td><td></td></tr>`;
    const chk = /확인필요/.test(it['상태'] || '') || it['값'] == null;
    const st = it['값'] == null ? '<span class="pill warn">확인 필요</span>' : hit ? '<span class="pill info">대상</span>' : '<span class="pill ok">대상 아님</span>';
    return `<tr><td>${name}${link ? `<br><a class="u" href="${link}">검토서 도구 →</a>` : ''}</td><td>${st}</td><td class="wrap">${how}${chk ? ' <b class="warn">※ 기준 확인 필요</b>' : ''}</td><td class="wrap u">${esc(it['근거'] || '')}${it['상태'] ? `<br>${esc(it['상태'])}` : ''}</td></tr>`;
  };
  const tia = T.tia_redev_site_area, eia = E.eia_redev_area, sm = E.small_eia_urban, se = E.strategic_eia;
  const smV = sm ? (green ? (sm['녹지지역_값'] || sm['값']) : sm['값']) : 0;
  return `<h3>관련 평가 대상 (개략)</h3>
  <p class="hint">구역 면적 ${fmt(a.area)}㎡ 기준의 1차 판정입니다. 기준값은 교통성·환경성 검토서 도구와 같은 표(shared/criteria)를 씁니다. 실제 대상 여부는 사업계획 면적·조례·협의로 확정합니다.</p>
  <div class="tscroll"><table class="gi-tbl"><thead><tr><th>평가</th><th>판정</th><th>내용</th><th>근거</th></tr></thead><tbody>
  ${row('교통영향평가', tia, tia && a.area >= tia['값'], tia ? `정비사업 부지면적 ${fmt(tia['값'])}㎡ 이상 → 이 안 ${fmt(a.area)}㎡${tia['제출시기'] ? `. 제출: ${esc(tia['제출시기'])}` : ''}` : '', '../traffic/')}
  ${row('환경영향평가', eia, eia && a.area >= eia['값'], eia ? `도시정비사업 ${fmt(eia['값'])}㎡ 이상 → 이 안 ${fmt(a.area)}㎡` : '', '../env/')}
  ${row('소규모 환경영향평가', sm, sm && a.area >= smV && !(eia && a.area >= eia['값']), sm ? `도시지역 ${fmt(sm['값'])}㎡ 이상(녹지지역 ${fmt(sm['녹지지역_값'] || 0)}㎡) — 환경영향평가 대상이면 제외${green ? '. 구역에 녹지지역이 있어 녹지 기준 적용' : ''}${sm['협의시기'] ? `. 협의: ${esc(sm['협의시기'])}` : ''}` : '', '../env/')}
  ${row('전략환경영향평가', se, se && se['값'] != null && a.area >= se['값'], se && se['값'] != null ? `정비구역 지정 — 환경영향평가 대상 규모(${fmt(se['값'])}㎡) 이상일 때만 → 이 안 ${fmt(a.area)}㎡${se['협의시기'] ? `. 협의: ${esc(se['협의시기'])}` : ''}` : '정비계획이 별표 2 대상인지 원문 확인 전', '../env/')}
  </tbody></table></div>`;
}
function renderReq(a) {
  const j = judge(a, P.type);
  const item = o => `<div class="chk ${o.req ? 'req' : ''}"><span class="pill ${PILL[o.st][0]}">${PILL[o.st][1]}</span><div><div class="t">${o.t}</div><div class="s">${o.basis || ''}${o.s ? ' · ' + o.s : ''}</div></div><div class="num">${o.v}</div></div>`;
  const list = j.items.map(o => o.group ? `<div class="chk"><span class="pill ${PILL[o.st][0]}">${PILL[o.st][1]}</span><div style="grid-column:2/4"><div class="t">${o.t}</div><div class="checks" style="margin-top:6px">${o.items.map(item).join('')}</div></div></div>` : item(o)).join('');
  const keys = D.keys.filter(k => analyze(k));
  const cmp = keys.map(k => { const x = analyze(k), jj = judge(x, P.type); return `<tr class="${k === S.region ? 'hl' : ''}"><td>${esc(D.regions[k].name)}</td><td class="r">${fmt(x.area)}</td><td class="r">${oldText(x)}</td><td class="r">${pct(x.oldFaRatio)}</td><td class="r">${pct(x.smallRatio)}</td><td class="r">${accText(x)}</td><td class="r">${x.density.toFixed(1)}</td><td>${jj.pass === true ? '<span class="pill ok">입안 가능</span>' : jj.pass === false ? '<span class="pill bad">요건 미달</span>' : '<span class="pill warn">확인 필요</span>'}</td></tr>`; }).join('');
  const temp = JOB.active && JOB.zone === S.region;
  const vtxt = temp ? '자료를 채우는 중이라 아래 판정은 임시입니다 — 끝나면 확정됩니다' : j.pass === true ? '인천 정비조례 제5조 요건을 충족합니다' : j.pass === false ? '요건을 충족하지 못합니다 — 아래 미충족 항목을 보세요' : '확인이 필요한 항목이 있어 판정을 끝내지 못했습니다';
  side.innerHTML = `<h2>${regName()} 입안대상지역 요건판정</h2>
  <div class="field" style="max-width:260px;margin-bottom:10px"><label for="ptype">사업 유형</label><select id="ptype"><option value="redev">재개발사업</option><option value="improve">주거환경개선사업</option></select></div>
  <div class="verdict ${temp ? 'warn' : j.pass === true ? 'ok' : j.pass === false ? 'bad' : 'warn'}">${vtxt}</div>
  <div class="checks">${list}</div>
  <h3>구역 확장 한도 (영 별표1 제5호, 정비조례 제5조③)</h3>
  <p style="margin:0">도시계획위원회 심의로 입안대상지역 면적의 ${Math.round(RULES.expansion * 100)}%까지 확장할 수 있습니다. 이 안 기준 상한은 <b style="font-family:var(--f-mono)">${fmt(a.area * RULES.expansion)}㎡</b> (추가 ${fmt(a.area * (RULES.expansion - 1))}㎡)입니다.</p>
  <h3>구역계 안별 비교</h3>
  <div class="tscroll"><table><thead><tr><th>안</th><th class="r">면적㎡</th><th class="r">노후(동)</th><th class="r">노후(연면적)</th><th class="r">과소필지</th><th class="r">접도율</th><th class="r">호수밀도</th><th>판정</th></tr></thead><tbody>${cmp}</tbody></table></div>
  <p class="note">정비구역 지정은 조례 요건 외에 2030 정비기본계획(구역 경계설정 기준 등)도 따릅니다(제5조④). 기본계획 변경 고시문 대조 전입니다.</p>
  ${evalSection(a)}`;
  const sel = document.getElementById('ptype'); sel.value = P.type; sel.onchange = () => { const was = JbsFeas.infraOf(null, P.type).avg; P.type = sel.value; if (num(P.infraRatio) === was || num(P.infraRatio) === 25) P.infraRatio = JbsFeas.infraOf(null, P.type).avg; saveP(); render(); };   // 기반시설 비율을 손대지 않았으면 유형별 고시 평균으로(2026-12-09)
}
// 공통 가정값(shared/feas.js) 입력칸 — 사업성 검토 첫 화면과 같은 값
const feasField = (k, unit, attrs = 'step="any"') => `<div class="field"><label for="feas_${k}">${JbsFeas.LABEL[k] || k}</label><input id="feas_${k}" data-feas="${k}" type="number" value="${JbsFeas.get()[k] ?? ''}" ${attrs}><span class="u">${unit}</span></div>`;
const field = (id, label, val, unit, attrs = '') => `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="number" value="${val}" ${attrs}><span class="u">${unit}</span></div>`;
function bindNum(ids) { ids.forEach(id => { const e = document.getElementById(id); if (!e) return; e.addEventListener('change', () => { const v = parseFloat(e.value); if (!isNaN(v)) { P[id] = v; saveP(); render(); } }); }); }
// 토지이용계획표의 정비기반시설·종교용지 행
//  정비기반시설 계 = 도로 + 공원 + 녹지 + 그 밖의 정비기반시설(공용주차장·공공공지·광장 등) — 도정법 제2조제4호·영 제3조
//  학교용지·공공청사·종교용지는 정비기반시설이 아니라 따로 줄을 둠(무상귀속 대상 아님)
//  도로 = 계 − 공원 − 녹지 − 그 밖의 정비기반시설 → 경계 도로 확폭·직접 지정한 도로·존치하는 기존 도로를 모두 담아 하위 합이 계와 같게 함
// 본 화면(사업성)이 '정비계획(/urban) 계획값'으로 대지면적을 잡을 수 있게 계획값을 저장
function saveUrbanOut(a, pl) {
  const inf = pl.infra; if (!inf || !a.area) return;
  const other = inf.schoolArea + (inf.pubB || 0) + (inf.relArea || 0), infraA = inf.total - other;
  // /arch(개략 건축계획)가 건축 불가 영역으로 쓰도록 기반시설 도형 저장: 도로(확폭·지정·존치), 공원·녹지, 학교용지, 종교용지(존치·대체), 공동주택 획지
  try {
    const r7 = g => g && g.geometry ? { type: g.geometry.type, coordinates: JSON.parse(JSON.stringify(g.geometry.coordinates, (k, v) => typeof v === 'number' ? Math.round(v * 1e7) / 1e7 : v)) } : null;
    const keep = (P.keepInnerRoads && inf.inner) ? inf.inner.filter(q => q.geom).map(q => r7({ geometry: q.geom })) : [];
    const all = JSON.parse(localStorage.getItem('jbs-urban-infra-v1') || '{}');
    all[a.key] = { at: new Date().toLocaleString('sv-SE').slice(0, 16), road: r7(inf.roadGeom), park: r7(inf.parkGeom), school: r7(inf.schoolGeom), rel: r7(inf.relGeom), green: inf.drawing ? r7(inf.drawing.green) : null, other: inf.drawing ? r7(inf.drawing.other) : null, pub: inf.drawing ? r7(inf.drawing.pub) : null, fromDrawing: inf.drawing ? inf.drawing.name : null, relKeep: !inf.relC, keepRoads: keep, lots: (inf.lots || []).map(l => ({ no: l.no, area: Math.round(l.area), geom: r7(l.geom) })) };
    localStorage.setItem('jbs-urban-infra-v1', JSON.stringify(all));
  } catch (e) { /* 무시 */ }
  try { localStorage.setItem('jbs-urban-out', JSON.stringify({ title: Z.title || '', region: a.key, at: new Date().toLocaleString('sv-SE').slice(0, 16), area: a.area, infra: infraA, other, site: pl.site, units: pl.units, short: inf.short, keepArea: inf.keepArea })); } catch (e) { /* 무시 */ }
}
function luRows(a, pl) {
  const inf = pl.infra, A = a.area || 1, pc = v => (v / A * 100).toFixed(1) + '%';
  const tr = (t, v, cls = '') => `<tr${cls ? ` class="${cls}"` : ''}><td>${t}</td><td class="r">${fmt(v)}</td><td class="r">${pc(v)}</td></tr>`;
  if (!inf) return tr('정비기반시설 계', A * pl.infraPct / 100);
  const infraA = inf.total - (inf.relArea || 0) - inf.schoolArea - (inf.pubB || 0);
  const roadT = Math.max(0, infraA - inf.parkArea - (inf.green || 0) - inf.other);
  const manual = inf.items.filter(it => it.kind === 'manual').reduce((t, it) => t + it.area, 0), widen = inf.roadArea - manual;
  const kept = P.keepInnerRoads ? inf.innerFull : 0;
  const parts = inf.drawing ? [`정비기반시설도(${esc(inf.drawing.name)}) 도로 ${fmt(inf.roadArea)}`] : [widen > 0.5 ? `경계 도로 확폭 ${fmt(widen)}` : '', manual > 0.5 ? `직접 지정 ${fmt(manual)}` : '', kept > 0.5 ? `기존 도로 존치 ${fmt(kept)}` : ''].filter(Boolean);
  const notInfra = '<br><span class="u">정비기반시설 아님(무상귀속 대상 아님) — 공동주택 획지에서 뺌</span>';
  let h = (inf.schoolArea ? tr('학교용지' + notInfra, inf.schoolArea) : '')
    + ((inf.pubB || 0) ? tr('공공청사 등' + notInfra, inf.pubB) : '')
    + (inf.relArea ? tr('종교용지(존치·대체)' + notInfra, inf.relArea) : '')
    + tr(inf.drawing ? '정비기반시설 계 (정비기반시설도)' : '정비기반시설 계 (제안)', infraA)
    + tr(`&nbsp;└ 도로(신설·존치)<br><span class="u">${parts.join(' · ') || '도로로 잡은 면적 없음'}</span>`, roadT)
    + tr('&nbsp;└ 공원', inf.parkArea)
    + tr('&nbsp;└ 녹지<br><span class="u">완충·경관·연결녹지 등 — 아래 \'녹지 면적\'에 입력</span>', inf.green || 0)
    + (inf.other ? tr('&nbsp;└ 그 밖의 정비기반시설<br><span class="u">공용주차장·공공공지·광장 등</span>', inf.other) : '');
  // 확보 목표와 맞춰 보기: 모자라면 그만큼은 구역 안 도로로 더 잡아야 하므로 참고 줄로 보여 줌(면적 계산에는 넣지 않음)
  if (inf.short > 1) {
    const inf2 = infraA + inf.short, site2 = Math.max(0, pl.site - inf.short);
    h += `<tr class="note-row"><td colspan="3" class="wrap"><b class="warn">확보 목표 ${fmt(inf.keepArea)}㎡보다 신설 ${fmt(inf.newArea)}㎡가 ${fmt(inf.short)}㎡ 모자람</b> — 이만큼은 구역 안 도로(✂ 구역계 자르기로 '도로로 지정')나 경계 도로 넓히기로 더 잡아야 합니다. 부족분까지 도로로 잡으면 정비기반시설 ${fmt(inf2)}㎡(${pc(inf2)}) · 도로 ${fmt(roadT + inf.short)}㎡ · 공동주택 획지 ${fmt(site2)}㎡(${pc(site2)})가 됩니다.</td></tr>`;
  }
  return h;
}
// 용도지역 상향 입지요건(2030 기본계획 변경 고시 제2026-96호 [기준2]) — 계획 용도지역이 현황보다 높을 때 경계 도로 폭(개발 후)으로 1차 확인
function zoneUpCheck(a, pl) {
  const Zu = RULES.zoneUp; if (!Zu) return '';
  const rank = z => /준주거/.test(z) ? 4 : /제3종/.test(z) ? 3 : /제2종/.test(z) ? 2 : /제1종/.test(z) ? 1 : 0;
  const cur = Object.entries(a.zoneArea || {}).sort((x, y) => y[1] - x[1]).map(([z]) => z)[0] || '';
  if (!(rank(P.zone) > rank(cur) && rank(cur) > 0)) return '';
  const need = (Zu.min_road_m || {})[P.zone], inf = pl.infra, z = Z.zones[a.key] || {};
  const ws = ((z.roads && z.roads.edge) || []).map(r => ({ j: r.jibun, w: Math.max(r.w, num(((inf && inf.entry && inf.entry.per) || {})[r.pnu] && inf.entry.per[r.pnu].pw)) }));
  const best = ws.sort((x, y) => y.w - x.w)[0];
  const ok = need && best && best.w >= need;
  const pc = (Zu.public_contribution || {})[`${cur.replace('일반주거지역', '')}→${P.zone.replace('일반주거지역', '')}`];
  return `<div class="field" style="grid-column:1/-1"><span class="u"><b>용도지역 상향 입지요건</b>(${esc(cur)} → ${esc(P.zone)}): ${esc(Zu[P.zone] || '')}. ${need ? `경계 도로 계획 폭 최대 ${best ? `${esc(best.j)} ${fmt(best.w, 1)}m` : '–'} → ${ok ? `<b class="good">${need}m 이상 충족</b>` : `<b class="warn">${need}m 이상 도로 없음</b>`}` : ''}. 연접 용도지역은 지도로 직접 확인하세요.${pc ? ` 공공기여 ${Math.round(pc * 100)}% 이상(법정의무시설·부가차로 포함).` : ''}</span></div>`;
}
// 교통성 검토서 결과(site.constraints.traffic.확폭_검토_도로 [{도로:'○○ 도로', 현재_m, 필요_m}]) → 경계 도로 계획 폭에 한 번에 적용
//  도로 이름은 site-store가 '(지번) 도로'로 만든 것 → z.roads.edge의 jibun으로 찾아 edgeOpt[pnu].pw
function trafficWidenInfo() {
  if (!window.JbsSite) return null;
  const site = JbsSite.list().find(x => x.source === 'urban:' + S.region), tr = site && site.constraints && site.constraints.traffic;
  if (!tr) return null;
  const z = Z.zones[S.region], edges = (z && z.roads && z.roads.edge) || [];
  const rows = (tr.확폭_검토_도로 || []).map(r => { const jb = String(r.도로 || '').replace(/\s*도로$/, '').trim(); const e = edges.find(x => String(x.jibun) === jb); return { name: r.도로, now: r.현재_m, need: r.필요_m, pnu: e && e.pnu }; });
  return { at: tr.at || site.updated || '', rows, entry: tr.진입_가능_도로 || [] };
}
function trafficWidenBox() {
  const t = trafficWidenInfo(); if (!t) return '';
  if (!t.rows.length) return `<p class="note" style="background:#f3f8f3;border:1px solid #cfe3cf;border-radius:6px;padding:6px 8px">교통성 검토서(${esc(t.at)}): 확폭이 필요한 진입도로 없음${t.entry.length ? ` · 진입 가능 도로 ${esc(t.entry.join(', '))}` : ''}.</p>`;
  const inf = (Z.zones[S.region] || {}).infra || {}, eo = inf.edgeOpt || {};
  const applied = t.rows.every(r => r.pnu && eo[r.pnu] && num(eo[r.pnu].pw) >= num(r.need));
  return `<div style="background:#fff7e6;border:1px solid #f0c36d;border-radius:6px;padding:8px 10px;margin:6px 0">
    <b>교통성 검토서 결과(${esc(t.at)})</b> — 확폭 검토 도로: ${t.rows.map(r => `${esc(r.name)} 현재 ${r.now}m → 필요 ${r.need}m${r.pnu ? '' : ' <span class="warn">(경계 도로 목록에서 못 찾음)</span>'}`).join(' · ')}
    <div style="margin-top:6px"><button type="button" class="btn sm" data-trwiden="1" ${applied ? 'disabled' : ''}>${applied ? '적용됨 — 계획 폭에 반영되어 있습니다' : '추천 폭 적용(이 도로들 계획 폭을 필요 폭으로)'}</button> <span class="u">적용 뒤 아래 표에서 도로별로 다시 고칠 수 있습니다. /arch는 [정비계획 기반시설 불러오기]로 새 획지를 받습니다.</span></div></div>`;
}
function renderPlan(a) {
  const pl = plan(a), far = pl.far;
  saveUrbanOut(a, pl);
  const pressBadge = RULES.status.far === 'press' ? '<span class="badge p">고시문 대조 필요</span>' : '<span class="badge v">원문 대조</span>';
  const inf = pl.infra, prop = !!inf;
  const ip = pl.infraPct;
  side.innerHTML = `<h2>${regName()} 정비계획 (토지이용·밀도)</h2>
  ${D.map ? infraSection(a, pl) : ''}
  <div class="form">
    <div class="field"><label for="zone">용도지역(계획)</label><select id="zone">${Object.keys(RULES.far).map(k => `<option>${k}</option>`).join('')}</select><span class="u">현황: ${Object.entries(a.zoneArea).map(([z, v]) => esc(z.replace('일반주거지역', '')) + ' ' + fmt(v) + '㎡').join(', ')}</span>${Object.keys(a.zoneTouch || {}).length ? ` <span class="note">(경계에 ${Object.entries(a.zoneTouch).map(([z, n]) => esc(z) + ' ' + n + '필지').join(', ')} 일부 걸침 — 토지특성 용도지역2)</span>` : ''}${industrialNote(a)}</div>
    ${prop ? '' : field('infraRatio', '정비기반시설 비율(도로·공원·학교 등)', P.infraRatio, D.map ? '구역 면적 대비 % · 직접 입력' : '구역 면적 대비 %, 예시 가정', 'min=0 max=60 step=1')}
    <div class="field"><label for="farMode">적용 용적률</label><select id="farMode"><option value="base">기준용적률 ${far.base}%</option><option value="allowed">허용용적률 ${far.allowed}%</option><option value="max">상한용적률 ${far.max}%</option>${pl.farCalc ? `<option value="calc">산식(공공시설 제공) ${pl.farCalc.v}%</option>` : ''}<option value="custom">직접 입력</option></select><span class="u">2030 기본계획 · ${pressBadge}</span></div>
    ${P.farMode === 'custom' ? field('farCustom', '계획 용적률', P.farCustom, `% (상한 ${far.max}% 이내로 제한)`) : ''}
    ${zoneUpCheck(a, pl)}
  </div>
  <h3>토지이용계획표 (개략)</h3>
  <div class="tscroll"><table class="ledger"><thead><tr><th>구분</th><th class="r">면적㎡</th><th class="r">비율</th></tr></thead><tbody>
    <tr><td>정비구역</td><td class="r">${fmt(a.area)}</td><td class="r">100.0%</td></tr>
    <tr><td>공동주택 획지(대지)</td><td class="r">${fmt(pl.site)}</td><td class="r">${(pl.site / a.area * 100).toFixed(1)}%</td></tr>
    ${luRows(a, pl)}
  </tbody></table></div>
  <h3>건축물 밀도계획</h3>
  <div class="kpis">
    ${kpi('계획 용적률', pl.farUse + '%', `${P.zone.replace('일반주거지역', '')} · 기준 ${far.base} / 허용 ${far.allowed} / 상한 ${far.max}`)}
    ${kpi('지상 연면적(용적률 산정)', fmt(pl.gfa) + '㎡', `획지 ${fmt(pl.site)}㎡ × ${pl.farUse}%`)}
    ${kpi('국민주택규모 의무(참고)', '증가분의 ' + RULES.natHousing.redevelopment * 100 + '%', '법적상한까지 완화 시 · 정비조례 제27조')}
  </div>
  ${pl.farCalc ? (() => { const c = pl.farCalc, f2 = RULES.far[P.zone]; return `<p class="note"><b>상한용적률 산식</b>(2030 기본계획 변경 고시 제2026-96호): 허용 ${f2.allowed}% + [1.5 × 공공시설 제공 ${fmt(c.pa)}㎡${c.pb ? ` + 1.0 × 학교·공공청사 부지 ${fmt(c.pb)}㎡` : ''} ÷ 획지 ${fmt(c.site)}㎡ × 기준 ${f2.base}%] = <b>${c.raw.toFixed(1)}%</b>${c.capped ? ` → 상한 ${f2.max}%로 제한` : ''}. 공공시설 제공 면적 = 새로 설치하는 공공시설 ${fmt(c.newPub)}㎡ − 용도폐지되는 설치된 기존 공공시설 ${fmt(c.fac)}㎡(사용 중 면적). 존치 시설과 미집행 결정선은 빼지 않습니다(기본계획 원문은 '기정 도시계획시설 차감' — 인천시 산정 사례로 확인 필요). ${c.pa < 1 ? '<b class="warn">새 공공시설이 용도폐지되는 기존 시설보다 작아 산식 인센티브가 없음</b>' : ''}${!c.capped ? (() => { const needPa = Math.max(0, (f2.max - f2.allowed) / (1.5 * f2.base) * c.site - (c.pb / 1.5)); return ` 상한 ${f2.max}%까지 받으려면 공공시설 제공 약 ${fmt(needPa)}㎡(새 공공시설 약 ${fmt(needPa + c.fac)}㎡, 지금보다 ${fmt(Math.max(0, needPa + c.fac - c.newPub))}㎡ 더) 필요 — 획지가 줄어드는 만큼은 반영 안 한 개략값.`; })() : ''} 허용용적률 인센티브(9개 항목, 최대 20%·지역업체 참여 시 40%)를 다 받는다고 가정한 값입니다.</p>`; })() : ''}
  ${D.map ? todoSection(a, pl) : ''}
  <p class="note">허용용적률은 인센티브 항목을, 상한용적률은 공공시설 부지 제공 등 공공기여를 전제로 합니다. 이 화면은 인센티브 배점과 공공기여 산식을 아직 계산하지 않고 단계만 고릅니다.</p>`;
  const z = document.getElementById('zone');
  z.value = P.zone; z.onchange = () => { setPlanZone(a, z.value); render(); };
  const f = document.getElementById('farMode'); f.value = P.farMode; f.onchange = () => { P.farMode = f.value; saveP(); render(); };
  bindNum(['infraRatio', 'farCustom', 'sideRoadW', 'schoolArea', 'otherInfra', 'greenInfra', 'pubBldg', 'valMult', 'roadWork', 'parkWork']);
  bindInfra(a);
}
