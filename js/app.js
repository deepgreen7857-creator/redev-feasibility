'use strict';

// ---------- 입력 바인딩 ----------
// data-bind="경로", data-type="number", data-scale="10000"(억원 입력 → 만원 저장), data-rerender
function bindInputs(root = document) {
  $$('[data-bind]', root).forEach(inp => {
    const p = inp.dataset.bind;
    const isNum = inp.dataset.type === 'number';
    const scale = num(inp.dataset.scale) || 1;
    const v = getPath(S, p);
    if (inp.type === 'radio') inp.checked = inp.value === v;
    else if (inp.type === 'checkbox') inp.checked = !!v;
    else if (document.activeElement !== inp) inp.value = isNum ? (v ? +(v / scale).toFixed(4) : (inp.tagName === 'SELECT' ? v : '')) : (v ?? '');
    if (inp._bound) return;
    inp._bound = true;
    const ev = inp.tagName === 'SELECT' || inp.type === 'radio' || inp.type === 'checkbox' ? 'change' : 'input';
    inp.addEventListener(ev, () => {
      if (inp.type === 'radio' && !inp.checked) return;
      const val = inp.type === 'checkbox' ? inp.checked : isNum ? num(inp.value) * scale : inp.value;
      setPath(S, p, val);
      // 2026-11-08: 같은 값에 묶인 다른 칸(예: 맨 위 사업명 ↔ 1단계 구역명)도 바로 맞춤 — 예전엔 한쪽만 바뀌어 이름이 달라 보였음
      if (inp.type !== 'radio' && inp.type !== 'checkbox') $$('[data-bind]').forEach(o => { if (o !== inp && o.dataset.bind === p && o.type !== 'radio' && o.type !== 'checkbox') o.value = inp.value; });
      App.update(!!inp.dataset.rerender);
    });
  });
}

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// 인천광역시 도시계획 조례 제65조①(2026. 7. 13. 시행본, 법제처 원문 2026-11-04 확인) — 정비기본계획 표와 함께 안내용
const INCHEON_ORD_FAR = { '제1종일반주거지역': '200%', '제2종일반주거지역': '250%', '제3종일반주거지역': '300%', '준주거지역_순수공동주택': '500%, 순수 주거용 공동주택은 300%', '역세권_준주거지역_순수공동주택': '500%, 순수 주거용 공동주택은 300%' };
// 주소 검색·구역 지정 결과로 개요의 위치·용도지역을 자동 기록
const Auto = {
  async zoning(lat, lon, bbox) {
    if (!VWorld.enabled || S.meta.zoningManual) return;
    try {
      const z = await VWorld.zoningAt(lat, lon);
      const list = bbox ? await VWorld.zoningsInBox(bbox) : (z ? [z] : []);
      if (z) S.meta.zoning = z;
      S.meta.zoningList = list;
      App.update();
    } catch (e) { console.warn('용도지역 조회 실패', e); }
  },
  // 구역 안 필지 주소로 "○○동 123 일대". force: 구역을 새로 그렸을 때 (이전 검색 위치를 덮어씀)
  async locationFromParcel(lat, lon, force) {
    if (!VWorld.enabled || S.meta.locationManual || (S.meta.location && !force)) return;
    try {
      const f = await VWorld.parcelAt(lat, lon);
      const addr = f && f.properties && f.properties.addr;
      if (addr) { S.meta.location = addr + ' 일대'; this.region(addr); App.update(); }
    } catch (e) { console.warn('위치 조회 실패', e); }
  },
  // 주소가 인천·서울이면 그 지역 조례 기준으로 (직접 고른 경우 제외)
  region(addr) {
    if (S.criteria.regionManual) return;
    const r = /^인천/.test(addr) ? 'incheon' : /^서울/.test(addr) ? 'seoul' : '';
    if (r && r !== S.criteria.region) { applyRegion(S.criteria, r); bindInputs(); }
  },
  location(r) {
    if (!S.meta.locationManual) S.meta.location = r.label;
    this.region(r.label || '');
    S.area.center = [r.lat, r.lon];
    S.area.zoom = r.precise ? 18 : 16;
    App.update();
    return this.zoning(r.lat, r.lon);
  },
};

function ratioClass(r) {
  if (!isFinite(r)) return '';
  return r >= 100 ? 'good' : r >= 90 ? 'warn' : 'bad';
}

// ---------- 탭 ----------
const Tabs = {
  overview: {
    render() {
      this.refresh();
    },
    // 대표 지번의 토지이용계획(지목·면적·공시지가 + 용도지역·지구·구역)을 불러와 개요에 살짝 띄움
    async loadRep(r) {
      if (!VWorld.enabled) return;
      const key = S.meta.parcel;
      try {
        const f = await VWorld.parcelAt(r.lat, r.lon);
        const pnu = f && f.properties && f.properties.pnu;
        if (!pnu || S.meta.parcel !== key) return;
        const [lc, uses] = await Promise.all([VWorld.landChar(pnu).catch(() => null), VWorld.landUse(pnu)]);
        if (S.meta.parcel !== key) return;
        S.meta.repInfo = { pnu, parcel: key, jimok: lc ? lc.ledgerJimok : '', area: lc ? lc.ledgerArea : 0, jiga: lc ? lc.jiga : 0, year: lc ? lc.baseYear : '', zoning: lc ? lc.zoning : '', uses };
        App.persist(); this.repInfo();
      } catch (e) { console.warn('대표 지번 토지이용계획 조회 실패', e); }
    },
    repInfo() {
      const box = $('#repInfo'); if (!box) return;
      const ri = S.meta.repInfo;
      if (!ri || ri.parcel !== S.meta.parcel) { box.hidden = true; return; }
      const rel = { '포함': 0, '저촉': 1, '접함': 2 };
      const uses = (ri.uses || []).slice().sort((a, b) => (rel[a.rel] ?? 3) - (rel[b.rel] ?? 3));
      box.hidden = false;
      box.innerHTML = `<div style="border:1px solid #d9dee3;border-radius:8px;padding:10px 12px;margin:8px 0 12px;background:#f8fafb">
        <b>대표 지번 토지이용계획</b> <small class="note">(브이월드·토지이음 자료${ri.year ? `, 공시지가 ${esc(ri.year)}년` : ''})</small>
        <div style="margin:6px 0">${[ri.jimok && `지목 <b>${esc(ri.jimok)}</b>`, ri.area && `면적 <b>${fmt(ri.area, 1)}㎡</b>`, ri.jiga && `공시지가 <b>${fmt(ri.jiga)}원/㎡</b>`].filter(Boolean).join(' · ') || '토지특성 정보 없음'}</div>
        ${uses.length ? `<div style="display:flex;flex-wrap:wrap;gap:4px">${uses.map(u => `<span style="border:1px solid ${u.rel === '포함' ? '#9db4c8' : '#e3c08d'};background:${u.rel === '포함' ? '#eef4f9' : '#fdf6ea'};border-radius:12px;padding:1px 8px;font-size:13px">${esc(u.name)}${u.rel && u.rel !== '포함' ? ` <small>(${esc(u.rel)})</small>` : ''}</span>`).join('')}</div>` : `<div class="note">${ri.zoning ? `용도지역: ${esc(ri.zoning)}` : '지역·지구 정보를 받지 못했습니다'}</div>`}
      </div>`;
    },
    refresh() {
      // 2026-11-08: 대표 지번·구역 없이 '자동'으로 남은 위치·용도지역은 예전 값이라 비움(직접 쓴 값은 둠)
      if (!S.meta.parcel && !S.area.geojson) {
        if (S.meta.location && !S.meta.locationManual) S.meta.location = '';
        if (S.meta.zoning && !S.meta.zoningManual) { S.meta.zoning = ''; S.meta.zoningList = []; }
      }
      this.repInfo();
      // 용도지역 목록에 없는 값(자동으로 받은 세부 용도지역 등)도 고를 수 있게
      const sel = $('#zoningSelect');
      const opts = ['', ...ZONINGS];
      if (S.meta.zoning && !opts.includes(S.meta.zoning)) opts.push(S.meta.zoning);
      if (sel.options.length !== opts.length) {
        sel.innerHTML = '';
        opts.forEach(z => sel.add(new Option(z || '주소를 검색하면 자동으로 채워집니다', z)));
      }
      bindInputs($('#tab-overview'));
      $('#zoningBadge').hidden = !S.meta.zoning || S.meta.zoningManual;
      $('#locBadge').hidden = !S.meta.location || S.meta.locationManual;
      const others = (S.meta.zoningList || []).filter(z => z !== S.meta.zoning);
      $('#zoningListNote').textContent = others.length ? `구역에 ${others.join(', ')}도 걸쳐 있습니다.` : '';
      const fz = FAR_BY_ZONING[S.meta.zoning];
      // 계획 용적률 자동: 직접 고치지 않았으면 용도지역의 허용 용적률(인천 2030 기본계획, 그 밖은 서울시 조례 참고값)
      const sugg = (() => {
        const i = S.criteria.region === 'incheon' && S.meta.zoning && typeof Quick !== 'undefined' ? (Quick.far().by_zone || {})[Quick.zoneKey(S.meta.zoning)] : null;
        return i ? i.allowed : fz ? fz.seoul : 0;
      })();
      if (!S.plan.farManual && sugg && num(S.plan.far) !== sugg) { S.plan.far = sugg; bindInputs($('#tab-overview')); }
      if ($('#farBadge')) $('#farBadge').hidden = !!S.plan.farManual || !sugg;
      // 인천이면 2030 기본계획(빠른 사업성과 같은 표) 기준·허용·상한, 그 밖은 서울시 조례 참고값
      const inc = S.criteria.region === 'incheon' && S.meta.zoning && typeof Quick !== 'undefined' ? (Quick.far().by_zone || {})[Quick.zoneKey(S.meta.zoning)] : null;
      $('#farHint').innerHTML = inc
        ? `참고: 인천 2030 정비기본계획 기준 ${inc.base}% · 허용 ${inc.allowed}% · 상한 ${inc.max}%${(() => { const o = INCHEON_ORD_FAR[Quick.zoneKey(S.meta.zoning)]; return o ? ` (인천 도시계획 조례 제65조 ${o})` : ''; })()}. 허용 용적률에서 공공시설 제공 등으로 상한까지 올릴 수 있습니다. ${S.plan.farManual ? `<button type="button" class="link-btn" data-far="${inc.allowed}">자동(허용 ${inc.allowed}%)으로 되돌리기</button>` : ''}`
        : fz
        ? `참고: 서울시 조례 ${fz.seoul}%, 법정 상한 ${fz.max}%. 정비계획으로 높아질 수 있습니다. ${S.plan.farManual ? `<button type="button" class="link-btn" data-far="${fz.seoul}">자동(${fz.seoul}%)으로 되돌리기</button>` : ''}`
        : '';
      const fb = $('#farHint [data-far]');
      if (fb) fb.onclick = () => { S.plan.far = num(fb.dataset.far); S.plan.farManual = false; App.update(); };
      // 1단계는 계획 조건만. 면적은 2단계(구역계)에서 구역을 정해야 생김
      $('#planStats').innerHTML = `
        <div><span>사업 유형</span><strong>${TYPES[S.meta.type].label}</strong><em>${TYPES[S.meta.type].law}</em></div>
        <div><span>계획 용적률</span><strong>${fmt(num(S.plan.far))}%</strong><em>${esc(S.meta.zoning || '용도지역 미정')}</em></div>
        <div><span>연면적 배율</span><strong>${num(S.plan.gfaManual) > 0 ? '설계 연면적 사용 중(2단계)' : '× ' + fmt(num(S.plan.gfaFactor), 2)}</strong><em>${num(S.plan.gfaManual) > 0 ? '' : '지하·공용 포함'}</em></div>`;
    },
  },

  area: {
    // 검색한 주소의 필지로 바로 구역 만들기(처음 쓰는 사람용) + 기준 동 주소 자동
    parcelParts() {
      const pa = String(S.meta.parcel || ''); if (!pa) return null;
      const m = pa.match(/^(.*?[동리가])\s+((산\s*)?\d+(-\d+)?)\s*$/); if (!m) return null;
      let base = m[1].trim();
      if (!/[시도]\s/.test(base)) { const pre = (String(S.meta.location || '').match(/^(\S+[시도]\s+\S+[구군시])/) || [])[1]; if (pre) base = pre + ' ' + base; }
      return { base, jibun: m[2].replace(/\s+/g, '') };
    },
    // 2026-11-08 사용자 요구 '처음부터 구역계 지정이 매끄럽지 않아': 구역이 없으면 방법 세 가지만 먼저 보이고 나머지는 접어 둠
    chooser(pp, label, make) {
      const box = $('#addrParcelBox'); box.hidden = false;
      const opt = (id, t, d, dis) => `<button type="button" class="zk-opt" id="${id}"${dis ? ' disabled style="opacity:.55"' : ''}><b>${t}</b><small>${d}</small></button>`;
      box.innerHTML = `<div class="zk-choose"><h3>어떻게 구역을 정할까요?</h3>
        ${pp ? `<p class="note" style="margin:0 0 2px">대표 지번: <b>${label}</b> <span class="note">(지도에 빨간 선)</span></p>` : `<p class="note warn" style="margin:0 0 2px">대표 지번이 없습니다 — ①·③은 <a href="#" id="zkGoOv">1단계에서 대표 지번</a>을 먼저 정하세요.</p>`}
        ${opt('zkOne', '① 한 단지·한 필지', '재건축 아파트처럼 대표 지번 필지 하나가 구역', !pp)}
        ${opt('zkList', '② 지번 목록(엑셀·파일)이 있음', '토지조서·고시문 지번을 붙여넣거나 파일로')}
        ${opt('zkPick', '③ 지도에서 필지를 눌러 넣고 빼기', '대표 지번에서 시작해 누를 때마다 넣기·빼기', !pp)}
        <p class="note" style="margin:8px 0 0">대략 그리기·면적으로 추정 등은 아래 '고급'에 있습니다.</p></div>`;
      const on = (id, fn) => { const b = $('#' + id); if (b) b.onclick = e => { e.preventDefault(); fn(); }; };
      on('zkGoOv', () => App.go('overview'));
      if (make) { on('zkOne', () => make(false)); on('zkPick', () => make(true)); }
      on('zkList', () => { const d = $('#zkJibun'); if (d) { d.open = true; d.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } const t = $('#jibunList'); if (t) setTimeout(() => t.focus(), 300); });
    },
    // 지도 아래 막대: 구역 면적·필지 수·[구역 지정 완료 → 빠른 사업성] — 오른쪽 상자 안을 스크롤하지 않아도 보이게
    zoneBar() {
      const bar = $('#zoneBar'); if (!bar) return;
      if (!S.area.geojson) { bar.className = 'zone-bar'; bar.innerHTML = '<span>구역이 아직 없습니다 — 오른쪽 <b>어떻게 구역을 정할까요?</b>에서 방법을 고르세요.</span>'; return; }
      const nL = S.lands.length, sig = this.zoneSig(), done = S.area.confirmedSig && S.area.confirmedSig === sig, holes = this.zoneHoles();
      const area = Calc.siteArea(S);
      const stat = `<span class="zb-stat">구역 면적 <b>${fmt(area)}㎡</b> (${fmt(area / 3.305785)}평) · 필지 <b>${fmt(nL)}</b>개${holes ? ` · <span class="warn">빈칸 ${holes}곳</span>` : ''}</span>`;
      let act;
      if (MapView.picking) act = `<span class="note">지도에서 더하거나 뺄 필지를 누르세요</span><button class="btn small on" id="zbPickEnd">필지 넣고 빼기 끝내기</button>`;
      else if (done) act = `<span class="good">✓ 구역 지정 완료</span><button class="btn small" id="zbReopen">필지 다시 고치기</button><button class="btn small primary" id="zbNext">다음: 빠른 사업성 →</button>`;
      // 2026-12-09: 구역을 그린 뒤 [필지에 맞추기]·[경계 도로 정리]가 '구역 만들기' 탭의 닫힌 '고급' 안에만 있어 찾기 어렵던 것 → 막대에도
      else act = (S.area.roughGeo ? '' : `<button class="btn small" id="zbSnap" title="그린 선에 50% 이상 들어간 필지로 구역계를 다시 그립니다">필지에 맞추기</button>`)
        + `<button class="btn small" id="zbRoad" title="경계에 걸친 도로·작은 필지를 하나씩 보며 중심선까지·도로 전체·빼기·선대로 중에 고릅니다">경계 도로 정리</button>`
        + `<button class="btn small" id="zbAdd">필지 더 넣기·빼기</button><button class="btn small primary" id="zbDone">구역 지정 완료 → 빠른 사업성</button>`;
      bar.className = 'zone-bar' + (done ? ' done' : '');
      bar.innerHTML = stat + `<span class="zb-act">${act}</span>`;
      const on = (id, fn) => { const b = $('#' + id); if (b) b.onclick = fn; };
      on('zbPickEnd', () => { MapView.setPicking(false); this.refresh(); });
      on('zbAdd', () => { const pz = $('#pickZone'); if (pz) pz.checked = true; MapView.setPicking(true); this.refresh(); });
      on('zbReopen', () => { S.area.confirmedSig = ''; App.persist(); const pz = $('#pickZone'); if (pz) pz.checked = true; MapView.setPicking(true); this.refresh(); });
      on('zbNext', () => App.go('quick'));
      on('zbSnap', () => { const b = $('#btnSnapZone'); if (b) b.click(); });
      on('zbRoad', () => { const b = $('#btnRoadCut'); if (b) b.click(); });
      on('zbDone', async () => {
        if (holes && !(await askYes(`구역 안에 빈칸이 ${holes}곳 있습니다. 그대로 구역 지정을 마칠까요?\n빈칸은 [필지 더 넣기·빼기]로 채울 수 있습니다.`, '그대로 마치기', '돌아가기'))) return;
        S.area.confirmedSig = sig; S.area.confirmedAt = new Date().toLocaleString('sv-SE').slice(0, 16); App.persist(); App.go('quick');
      });
    },
    addrParcel() {
      const box = $('#addrParcelBox'); if (!box) return;
      const pp = this.parcelParts();
      if (pp && $('#jibunBase') && !$('#jibunBase').value) $('#jibunBase').value = pp.base;
      this.repMark(pp);
      if (!pp) { if (!S.area.geojson) this.chooser(null, '', null); else box.hidden = true; return; }
      const label = `${esc(pp.base)} ${esc(pp.jibun)}`;
      const BOX = 'border:1px solid #c8322b;border-radius:8px;padding:10px 12px;margin-bottom:12px;background:#fff7f3';
      // 대표 지번(1단계에서 정함)으로 구역 만들기: 이 필지 하나로 / 이 필지에서 시작해 지도에서 필지 더하기
      const make = async (thenAdd) => {
        $('#jibunBase').value = pp.base; $('#jibunList').value = pp.jibun;
        box.innerHTML = `<div style="${BOX}"><b>대표 지번(${label}) 필지로 구역을 만드는 중…</b></div>`;
        const pz = $('#pickZone'); if (pz) pz.checked = true;
        await MapView.zoneFromJibuns([pp.jibun], pp.base, { fillHoles: $('#optFillHoles').checked, bridge: $('#optBridge').checked, edgeRoad: ($('#optEdgeRoad') || {}).value || 'none' });
        if (thenAdd && S.area.geojson) MapView.setPicking(true);
        this.refresh();
      };
      if (!S.area.geojson) { this.chooser(pp, label, make); return; }
      // 구역은 있는데 대표 지번이 그 안에 없으면(다른 곳의 예전 구역) 어떻게 할지 물음
      let outside = false;
      const pt = S.meta.addrPt;
      if (pt && window.turf) { try { outside = !turf.booleanPointInPolygon(turf.point(pt), S.area.geojson.type === 'Feature' ? S.area.geojson : turf.feature(S.area.geojson)); } catch (e) { outside = false; } }
      if (outside && S.meta.addrZoneOk !== S.meta.parcel) {
        box.hidden = false;
        box.innerHTML = `<div style="border:2px solid #c8322b;border-radius:8px;padding:10px 12px;margin-bottom:12px;background:#fff7f3">
          <b>지금 지도의 구역은 대표 지번(${label})이 아닌 다른 곳의 구역입니다.</b>
          <p class="note" style="margin:4px 0 8px">지우면 예전 구역과 토지·건축물 조서가 비워집니다(지우기 전 자동 백업 — [작업 저장·불러오기]에서 되돌림).</p>
          <button class="btn small primary" id="btnAddrNew">예전 구역 지우기</button>
          <button class="btn small" id="btnAddrKeep">지금 구역 그대로 쓰기</button></div>`;
        $('#btnAddrNew').onclick = async () => {
          $('#btnAddrNew').disabled = true; $('#btnAddrNew').textContent = '예전 작업 백업 중…';
          if (window.JbsWork) { try { await JbsWork.backup('주소 바꾸기 전 자동 백업'); } catch (e) { /* 백업 실패해도 진행 */ } }
          S.area.geojson = null; S.area.drawnArea = 0; S.area.importedKey = ''; S.area.mode = 'ledger';
          S.lands = []; S.buildings = [];
          if (MapView.items) MapView.items.clearLayers();
          App.persist(); App.update(true); this.refresh();
        };
        $('#btnAddrKeep').onclick = () => { S.meta.addrZoneOk = S.meta.parcel; App.persist(); this.refresh(); };
        return;
      }
      // 구역이 있으면: 면적 두 가지(도형·대장)를 나란히 보이고, 필지 추가 → '더 넣을 필지 없음' 확인 → 구역 지정 완료 순서로 안내(2026-11-06)
      box.hidden = false;
      const drawn = num(S.area.drawnArea), led = Calc.landTotal(S), nL = S.lands.length;
      const diff = led > 0 ? drawn - led : 0, dPct = drawn > 0 ? Math.abs(diff) / drawn * 100 : 0;
      const partial = S.lands.filter(l => l.inRatio != null && num(l.inRatio) < 0.999).length;
      const areaLine = `<p style="margin:0 0 6px">대표 지번 <b>${label}</b></p>
        <table style="width:100%;font-size:13px;border-collapse:collapse;margin:0 0 6px">
          <tr><td>구역계 도형 면적(선택한 필지를 합한 연속지적도상 총면적)</td><td style="text-align:right"><b>${fmt(drawn)}㎡</b></td></tr>
          <tr><td>토지대장 면적 합계(조서 ${fmt(nL)}필지${partial ? `, 걸친 필지 ${partial}개는 편입면적` : ''}) <span class="note">← 적용 면적</span></td><td style="text-align:right"><b>${led > 0 ? fmt(led) + '㎡' : '조회 전'}</b></td></tr>
          ${led > 0 ? `<tr><td>차이</td><td style="text-align:right">${diff >= 0 ? '+' : '−'}${fmt(Math.abs(diff))}㎡ (${dPct.toFixed(1)}%)</td></tr>` : ''}
        </table>
        ${led > 0 ? `<p class="note" style="margin:0 0 8px"><b>구역계 도형 면적</b>은 선택한 필지를 합한 연속지적도상 총면적이고, <b>토지대장 면적 합계</b>는 대표 지번을 포함한 토지조서 필지들의 토지대장 면적을 모두 더한 면적입니다. 두 값은 같을 수도 있지만 다를 수도 있습니다(연속지적도는 측량 성과가 아니라 대장 면적과 어긋나는 경우가 많음 — 지적 불부합). 사업성·조서·동의율에는 토지대장 면적 합계를 씁니다.${dPct >= 3 ? ' <b class="warn">차이가 3% 이상입니다 — 빠지거나 남은 필지가 없는지 [필지·조서] 탭에서 확인하세요.</b>' : ''}</p>` : ''}`;
      const sig = this.zoneSig();
      const done = S.area.confirmedSig && S.area.confirmedSig === sig;
      const holes = this.zoneHoles();
      let act;
      if (MapView.picking) {
        act = `<button class="btn small on" id="btnAddrAdd">필지 추가·빼기 끝내기</button> <span class="note">지도에서 더하거나 뺄 필지를 누르세요</span>`;
      } else if (done) {
        act = `<p style="margin:0 0 6px"><b class="good">✓ 구역 지정 완료</b> <span class="note">${esc(S.area.confirmedAt || '')} · 필지 ${fmt(nL)}개</span></p>
          <button class="btn small primary" id="btnZoneNext">다음: 빠른 사업성 →</button> <button class="btn small" id="btnZoneReopen">필지 다시 고치기</button>
          <a class="btn small" href="arch/?project=1&go=bird" target="_blank" rel="noopener" title="이 구역계로 개략 배치안을 만든 뒤 조감도까지 바로 그립니다(새 창, 큰 구역은 1~2분)">이 구역으로 조감도 보기 ↗</a>`;
      } else {
        act = `<p style="margin:0 0 6px"><b>더 넣을 필지가 있나요?</b></p>
          ${holes ? `<p class="warn" style="margin:0 0 6px">구역 안에 빠진 빈칸이 ${holes}곳 있습니다 — 갇힌 필지가 아닌지 지도에서 확인하세요.</p>` : ''}
          <button class="btn small" id="btnAddrAdd">네, 필지 더 넣기</button>
          <button class="btn small primary" id="btnZoneDone">아니요, 구역 지정 완료</button>`;
      }
      box.innerHTML = `<div style="border:1px solid #c9d3dc;border-radius:8px;padding:8px 12px;margin-bottom:12px;background:#f7f9fb">${areaLine}${act}</div>`;
      const on = (id, fn) => { const b = $('#' + id); if (b) b.onclick = fn; };
      on('btnAddrAdd', () => { const pz = $('#pickZone'); if (pz) pz.checked = true; MapView.setPicking(!MapView.picking); this.refresh(); });
      on('btnZoneDone', async () => {
        if (holes && !(await askYes(`구역 안에 빈칸이 ${holes}곳 있습니다. 그대로 구역 지정을 마칠까요?\n빈칸은 [필지 더 넣기·빼기]로 채울 수 있습니다.`, '그대로 마치기', '돌아가기'))) return;
        S.area.confirmedSig = sig; S.area.confirmedAt = new Date().toLocaleString('sv-SE').slice(0, 16); App.persist(); this.refresh();
      });
      on('btnZoneReopen', () => { S.area.confirmedSig = ''; App.persist(); MapView.setPicking(true); this.refresh(); });
      on('btnZoneNext', () => App.go('quick'));
    },
    // 이미 불러온 필지·건축물을 이 탭에서 바로 보이게(2026-11-06) — 전체 조서는 4단계 조서·요건
    loadedBox() {
      const box = $('#loadedBox'); if (!box) return;
      const L = S.lands.filter(l => !l.sample), B = S.buildings.filter(b => !b.sample);
      const btn = $('#btnImportArea'); if (btn) btn.textContent = L.length ? '구역 안 필지·건축물 다시 불러오기' : '구역 안 필지·건축물 불러오기';
      if (!L.length && !B.length) { box.innerHTML = ''; return; }
      const led = L.reduce((a, l) => a + num(l.area), 0), fa = B.reduce((a, b) => a + num(b.floorArea), 0);
      const rows = L.slice(0, 30).map(l => {
        const r = l.inRatio == null ? 1 : num(l.inRatio), la = num(l.ledgerArea) || num(l.area);
        return `<tr><td>${esc(l.jibun || '')}</td><td>${esc(l.ledgerJimok || l.jimok || '')}</td><td style="text-align:right">${fmt(la, 1)}</td><td style="text-align:right">${r < 0.999 ? fmt(num(l.area), 1) + ` <span class="note">(${fmt(r * 100, 1)}%)</span>` : fmt(num(l.area), 1)}</td></tr>`;
      }).join('');
      box.innerHTML = `<div style="border:1px solid #c9d3dc;border-radius:8px;padding:8px 12px;margin:8px 0;background:#f7f9fb">
        <p style="margin:0 0 6px"><b>이미 불러온 자료</b> — 필지 ${fmt(L.length)}개 · 토지대장 면적 합계 <b>${fmt(led, 1)}㎡</b>(위 적용 면적) · 건축물 ${fmt(B.length)}동 · 연면적 ${fmt(fa)}㎡</p>
        <div style="max-height:220px;overflow:auto"><table style="width:100%;font-size:13px;border-collapse:collapse">
          <thead><tr><th style="text-align:left">지번</th><th style="text-align:left">지목</th><th style="text-align:right">대장 면적㎡</th><th style="text-align:right">편입 면적㎡</th></tr></thead>
          <tbody>${rows}</tbody></table>${L.length > 30 ? `<p class="note">외 ${L.length - 30}필지</p>` : ''}</div>
        <button class="btn small" id="btnLoadedGo" style="margin-top:6px">토지·건축물 조서 전체 보기 (4단계 조서·요건) →</button></div>`;
      $('#btnLoadedGo').onclick = () => App.go('survey');
    },
    // 구역계가 바뀌었는지 알아보는 표시(면적·꼭짓점 수) — 바뀌면 '구역 지정 완료'가 풀림
    zoneSig() {
      const g = S.area.geojson; if (!g) return '';
      const geom = g.type === 'Feature' ? g.geometry : g;
      const n = JSON.stringify(geom.coordinates).split('],[').length;
      return `${Math.round(num(S.area.drawnArea))}:${n}:${S.lands.length}`;
    },
    // 구역 다각형 안의 구멍(빠진 빈칸) 수
    zoneHoles() {
      const g = S.area.geojson; if (!g) return 0;
      const geom = g.type === 'Feature' ? g.geometry : g;
      const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
      return polys.reduce((a, p) => a + Math.max(0, p.length - 1), 0);
    },
    // 구역이 없을 때 대표 지번 필지를 지도에 빨간 선으로 보여 줌
    async repMark(pp) {
      const m = MapView.map; if (!m) return;
      const want = pp && !S.area.geojson && S.meta.addrPt ? S.meta.parcel : '';
      if (this._repKey === want) return;
      this._repKey = want;
      if (this._repLayer) { this._repLayer.remove(); this._repLayer = null; }
      if (!want || !VWorld.enabled) return;
      try {
        const f = await VWorld.parcelAt(S.meta.addrPt[1], S.meta.addrPt[0]);
        if (!f || this._repKey !== want) return;
        this._repLayer = L.geoJSON(f, { style: { color: '#c8322b', weight: 3, fillOpacity: 0.08 }, interactive: false }).addTo(m);
        m.fitBounds(this._repLayer.getBounds(), { padding: [120, 120], maxZoom: 18 });
      } catch (e) { /* 못 그려도 됨 */ }
    },
    render() {
      bindInputs($('#tab-area'));
      MapView.init();
      MapView.drawParcels();
      this.refresh();
    },
    refresh() {
      this.addrParcel(); this.zoneBar();
      $('#drawnArea').textContent = S.area.drawnArea ? `${fmt(S.area.drawnArea)}㎡` : '(없음)';
      $('#ledgerArea').textContent = S.lands.length ? `${fmt(Calc.landTotal(S), 1)}㎡` : '(조서 없음)';
      this.areaDiff();
      const site = Calc.siteArea(S);
      $('#siteArea').innerHTML = `${fmt(site)}㎡ <em>${fmt(site / PY)}평</em><br><em style="font-size:12px;font-weight:400">${esc(S.area.mode === 'ledger' ? (Calc.landTotal(S) > 0 ? '토지대장 면적 합계(편입면적 기준)' : '토지조서가 없어 연속지적도상 면적') : ({ drawn: '연속지적 도형 면적(참고)', manual: '직접 입력' }[S.area.mode] || ''))}</em>${S.area.drawnArea && Calc.landTotal(S) > 0 ? `<br><em style="font-size:12px;font-weight:400">연속지적도상 면적 ${fmt(S.area.drawnArea)}㎡ (차이 ${S.area.drawnArea - Calc.landTotal(S) >= 0 ? '+' : '−'}${fmt(Math.abs(S.area.drawnArea - Calc.landTotal(S)))}㎡)</em>` : ''}`;
      $('#pickBox').hidden = !VWorld.enabled;
      $('#vworldOff').hidden = VWorld.enabled;
      refreshDocButtons();
      $('#zoneSyncNote').hidden = !(S.area.geojson && VWorld.enabled && S.area.importedKey !== zoneKey(S.area.geojson));
      $('#btnPick').textContent = MapView.picking ? '필지 선택 끄기' : '필지 선택 켜기';
      $('#btnPick').classList.toggle('on', MapView.picking);
      MapView.updateInZone();
      const picked = S.lands.filter(l => l.geom), sel = picked.filter(l => !l.inZone);
      $('#pickCount').textContent = `지도 필지 ${picked.length}개 · 구역에 합쳐짐 ${picked.length - sel.length}개 · 선택만 됨 ${sel.length}개`;
      $('#btnParcelsToArea').textContent = `선택 필지 ${sel.length}개 → 구역계로 합치기`;
      $('#btnParcelsToArea').disabled = !sel.length;
      $('#showParcels').checked = !!S.area.showParcels;
      this.loadedBox();
      this.summary();
    },
    // 토지대장 합계(조서 편입면적)와 연속지적 도형(그린 구역) 면적 차이
    areaDiff() {
      const el = $('#areaDiff');
      const L = Calc.landTotal(S), D = num(S.area.drawnArea);
      if (!L || !D) { el.hidden = true; return; }
      const d = D - L, pct = Math.abs(d) / L * 100;
      const text = `대장 합계 ${fmt(L, 1)}㎡ / 연속지적 도형 ${fmt(D, 1)}㎡ (차이 ${d > 0 ? '+' : ''}${fmt(d, 1)}㎡, ${fmt(pct, 2)}%)`;
      el.hidden = false;
      el.className = pct <= 0.1 ? 'note' : 'note warn-box';
      if (pct <= 0.1) { el.textContent = text; return; }
      // 대장·연속지적 차이가 가장 큰 필지
      const gap = l => (num(l.ledgerArea) > 0 && num(l.cadArea) > 0 ? Math.abs(l.ledgerArea - l.cadArea) * (l.inRatio ?? 1) : 0);
      const worst = S.lands.filter(l => l.geom && gap(l) > 0.05).sort((a, b) => gap(b) - gap(a))[0];
      el.innerHTML = `<b>${esc(text)}</b><br>구역선과 조서 필지가 맞지 않거나(빠진·남은 필지), 공부와 도면 면적이 다른 필지가 있습니다.`
        + (worst ? ` <a href="#" id="areaDiffGo">차이 큰 필지: ${esc(worst.jibun)} (대장 ${fmt(worst.ledgerArea, 1)}㎡ / 연속지적 ${fmt(worst.cadArea, 1)}㎡)</a>` : '');
      if (worst) $('#areaDiffGo').onclick = e => { e.preventDefault(); MapView.focusLand(worst); };
    },
    // 면적 요약: 구역 → 기반시설 공제 → 건축 대지 → 연면적
    summary() {
      bindInputs($('.area-summary'));
      const mode = S.plan.infraMode;
      const site = Calc.siteArea(S), inf = Calc.infra(S), net = Calc.netSite(S), gfa = Calc.gfa(S);
      // 2026-11-08: 비율 칸은 계산에 실제로 쓰일 때만(비율 방식, 또는 조서·/urban 값이 없어 비율로 대신할 때) — 예전엔 안 쓰이는데도 20이 보였음
      const useRatio = mode === 'ratio' || !!inf.fallback;
      $('#infraRatioBox').hidden = !useRatio;
      const rl = $('#infraRatioBox').firstChild; if (rl && rl.nodeType === 3) rl.textContent = mode === 'ratio' ? '기반시설 비율 (%)' : '조서·계획값이 없을 때 쓸 비율 (%)';
      $('#infraAreaBox').hidden = mode !== 'area';
      const modeName = S.area.mode === 'ledger'
        ? (Calc.landTotal(S) > 0 ? '토지대장 면적 합계(편입면적 기준)' : '토지조서가 없어 지도에서 그린 면적')
        : { drawn: '연속지적 도형 면적(참고)', manual: '직접 입력' }[S.area.mode] || '';
      // 설계 연면적: 체크 상태는 따로 저장하지 않고 gfaManual > 0 으로 판단
      const manual = num(S.plan.gfaManual) > 0;
      const est = net * num(S.plan.far) / 100 * num(S.plan.gfaFactor);
      const chk = $('#gfaUseManual'), gin = $('#gfaManualInput');
      if (!chk.dataset.open) chk.checked = manual;   // 켠 직후 값을 넣는 중에는 그대로 둠
      gin.disabled = !chk.checked;
      if (!chk._bound) {
        chk._bound = true;
        chk.onchange = () => {
          if (chk.checked) { chk.dataset.open = '1'; gin.disabled = false; gin.focus(); return; }
          delete chk.dataset.open;
          S.plan.gfaManual = 0;
          App.update(true);
        };
        gin.addEventListener('change', () => { if (num(S.plan.gfaManual) > 0) delete chk.dataset.open; });
      }
      const estText = `건축 대지 ${fmt(net)}㎡ × 용적률 ${fmt(num(S.plan.far))}% × 배율 ${fmt(num(S.plan.gfaFactor), 2)}`;
      const row = (label, v, basis, cls = '') => `<tr class="${cls}"><td>${label}</td><td class="num">${site ? fmt(v) : '–'}</td><td class="num">${site ? fmt(v / PY) : '–'}</td><td>${esc(basis)}</td></tr>`;
      $('#areaSummary').innerHTML = !site
        ? '<tr><td colspan="4" class="muted">구역을 그리거나 면적을 입력하면 계산됩니다.</td></tr>'
        : row('구역면적', site, modeName)
          + row('− 정비기반시설', inf.area, `${inf.basis}${site ? ` (구역의 ${fmt(inf.area / site * 100, 1)}%)` : ''}`)
          + row('= 건축 대지면적', net, '구역면적 − 정비기반시설', 'strong')
          + row('계획 연면적', gfa, manual ? `설계 연면적 직접 입력 (참고: 추정값 ${fmt(est)}㎡ = ${estText})` : `${estText} (추정)`, 'strong');
    },
  },

  survey: {
    lands: null,
    buildings: null,
    declinedKey: '',   // 자동 다시 불러오기를 거절한 구역 (이 구역이면 다시 묻지 않고 경고만)

    // 지금 2단계 구역이 조서를 불러온 구역과 다르면 true
    stale() {
      return !!S.area.geojson && S.area.importedKey !== zoneKey(S.area.geojson);
    },

    // 3단계 진입 시: 구역이 바뀌었으면 필지·건축물을 다시 불러옴
    //  지도에서 불러온 행이 없으면 바로, 있으면 한 번 물어봄 (직접 입력한 행은 유지)
    //  구역이 그대로면, 대장 면적을 아직 조회하지 않은 필지(이 기능 전에 불러온 필지)만 자동으로 조회
    async autoImport() {
      if (!VWorld.enabled || MapView.importing || MapView.ledgerBusy) return;
      if (!this.stale()) {
        if (S.lands.some(l => l.pnu && l.areaSrc === '연속지적' && !l.ledgerFail)) await this.refetchLedger();
        await this.bldgLedger();
        return;
      }
      const key = zoneKey(S.area.geojson);
      if (this.declinedKey === key) return;
      const hasAuto = S.lands.some(l => l.pnu) || S.buildings.some(b => b.auto);
      const yes = !hasAuto || await (window.JbsProject && JbsProject.askYes ? JbsProject.askYes('구역이 바뀌었습니다', '조서를 지금 구역 기준으로 다시 불러올까요? 직접 입력한 행은 그대로 둡니다.', '다시 불러오기', '그대로 두기') : Promise.resolve(confirm('구역이 바뀌었습니다. 조서를 지금 구역 기준으로 다시 불러올까요? (직접 입력한 행은 유지)')));
      if (!yes) {
        this.declinedKey = key;
        this.sync();
        return;
      }
      await this.reimport();
    },

    async reimport() {
      this.declinedKey = '';
      const p = MapView.importArea({ silent: true, msg: $('#surveySyncMsg') });
      this.sync();   // 불러오는 중 표시
      await p;
      this.sync();
      await this.bldgLedger();
    },
    // 건축물대장(표제부·전유부)을 아직 조회하지 않은 필지가 있으면 이어서 자동 조회 — 아파트 세대수·호수(조합원 수 추정)·사용승인일이 여기서 채워짐
    async bldgLedger(force) {
      if (!Ledger.enabled || this._ledgerRun) return;
      const need = S.lands.some(l => /^\d{19}$/.test(String(l.pnu || '')) && (force ? true : l.ledgerEmpty !== true) && !S.buildings.some(b => b.ledger && b.pnu === l.pnu));
      if (!need) return;
      this._ledgerRun = true; this._ledgerT0 = Date.now();
      try { if (Tabs.quick && Tabs.quick.memSrc && $('#qk_memSrc')) Tabs.quick.memSrc(S.quick || {}); } catch (e) { /* 표시만 */ }
      try { await Ledger.fill(); } catch (e) { console.warn('건축물대장 자동 조회 실패', e); } finally { this._ledgerRun = false; }
      App.update(true);
    },

    // 상단 상태 줄
    sync() {
      const bar = $('#surveySync');
      if (!bar) return;
      let cls = '', html;
      if (!S.area.geojson) html = '2단계에서 구역을 먼저 그리면 필지·건축물이 자동으로 들어옵니다.';
      else if (MapView.importing) html = '구역 안 필지 불러오는 중…';
      else if (MapView.ledgerBusy) html = '토지대장 면적 조회 중…';
      else if (!VWorld.enabled) html = '지적 조회를 쓸 수 없어 조서를 직접 입력하거나 CSV로 불러와야 합니다.';
      else if (this.stale()) {
        cls = 'warn';
        html = '<b>2단계 구역이 조서를 불러온 구역과 다릅니다.</b> 아래 조서는 예전 구역 기준입니다. <button type="button" class="btn small" id="btnSurveyReimport">지금 구역으로 다시 불러오기</button>';
      } else {
        const n = S.lands.filter(l => l.pnu).length, m = S.buildings.filter(b => b.auto).length;
        const own = S.lands.length - n + S.buildings.length - m;
        html = n || m
          ? `2단계 구역 기준 필지 <b>${fmt(n)}개</b> · 건축물 <b>${fmt(m)}동</b>${S.area.importedAt ? ` (${esc(S.area.importedAt)} 불러옴)` : ''}${own ? ` · 직접 입력 ${fmt(own)}행` : ''}`
          : own
            ? `조서 필지 <b>${fmt(S.lands.length)}개</b> · 건축물 <b>${fmt(S.buildings.length)}동</b> (직접 입력하거나 파일에서 불러온 조서)`
            : '2단계 구역 안에서 불러온 필지가 없습니다. 필지를 추가하거나 CSV를 불러오세요.';
      }
      // 대장 면적을 아직 못 받은 지도 필지(예전 파일·조회 실패)
      const need = this.ledgerTodo();
      if (need.length && VWorld.enabled && !MapView.importing && !MapView.ledgerBusy) html += ` <span class="warn">· 연속지적 면적으로 들어간 필지 ${fmt(need.length)}개</span> <button type="button" class="btn small" id="btnLedgerRefetch">토지대장 면적 다시 조회</button>`;
      bar.className = 'sync-bar ' + cls;
      bar.innerHTML = html;
      const b = $('#btnSurveyReimport');
      if (b) b.onclick = () => this.reimport();
      const lb = $('#btnLedgerRefetch');
      if (lb) lb.onclick = () => this.refetchLedger();
    },

    ledgerTodo() {
      return S.lands.filter(l => l.pnu && (l.ledgerFail || (!(num(l.ledgerArea) > 0) && /연속지적/.test(l.areaSrc || ''))));
    },

    async refetchLedger() {
      const ls = this.ledgerTodo();
      const out = $('#surveySyncMsg');
      const p = MapView.fillLedger(ls, t => { out.textContent = t; });
      this.sync();
      const fail = await p;
      out.textContent = `토지대장 면적 ${fmt(ls.length - fail)}/${fmt(ls.length)}필지 조회했습니다.` + (fail ? ` ${fail}필지는 대장 자료가 없어 연속지적 면적으로 두었습니다(분할·합병 여부 확인).` : '');
      App.update(true);
    },

    render() {
      bindInputs($('#tab-survey'));
      this.lands = makeTable($('#landsTable'), {
        rows: S.lands,
        addLabel: '필지 추가',
        emptyText: '필지를 추가하거나 CSV를 불러오세요.',
        newRow: () => ({ id: uid(), jibun: '', jimok: '대', area: 0, ownerType: '사유지', owner: '', price: 0 }),
        onChange: () => App.update(),
        columns: [
          { key: 'no', label: '연번', computed: (r, i) => String(i + 1) },
          { key: 'jibun', label: '지번', width: 80 },
          { key: 'jimok', label: '지목', type: 'select', options: JIMOK },
          { key: 'ledgerArea', label: '대장 면적 (㎡)', computed: r => (num(r.ledgerArea) > 0 ? fmt(r.ledgerArea, 1) : '–') },
          { key: 'cadArea', label: '연속지적 면적 (㎡)', computed: r => (num(r.cadArea) > 0 ? fmt(r.cadArea, 1) : '–') },
          { key: 'inRatio', label: '편입비율', computed: r => (r.inRatio == null ? '–' : `${fmt(r.inRatio * 100, 1)}%`) },
          { key: 'area', label: '조서(편입) 면적 (㎡)', type: 'number', dec: 1, width: 90 },
          { key: 'areaSrc', label: '면적 출처', computed: r => landAreaSrc(r), cls: r => (/연속지적/.test(landAreaSrc(r)) ? 'tag warn' : 'tag') },
          { key: 'ownerType', label: '소유 구분', type: 'select', options: ['사유지', '국공유지'] },
          { key: 'owner', label: '소유자', width: 90 },
          { key: 'price', label: '공시지가 (원/㎡)', type: 'number', width: 120 },
          { key: 'value', label: '공시가격', computed: r => fmtEok(num(r.area) * num(r.price) / 10000, 2) },
          { key: 'small', label: '비고', computed: r => landNote(r), cls: () => 'tag' },
        ],
        footer: rows => ({ jibun: `${rows.length}필지`, ledgerArea: fmt(rows.reduce((a, r) => a + num(r.ledgerArea), 0), 1), cadArea: fmt(rows.reduce((a, r) => a + num(r.cadArea), 0), 1), area: fmt(rows.reduce((a, r) => a + num(r.area), 0), 1), value: fmtEok(Calc.officialLandValue(S), 2) }),
      });
      const year = new Date().getFullYear();
      this.buildings = makeTable($('#buildingsTable'), {
        rows: S.buildings,
        addLabel: '건축물 추가',
        emptyText: '건축물을 추가하거나 CSV를 불러오세요.',
        newRow: () => ({ id: uid(), jibun: '', use: '단독주택', structure: '조적', year: 0, floorArea: 0, units: 1 }),
        onChange: () => App.update(),
        columns: [
          { key: 'no', label: '연번', computed: (r, i) => String(i + 1) },
          { key: 'jibun', label: '지번', width: 80 },
          { key: 'name', label: '건물명', width: 110 },
          { key: 'use', label: '용도', type: 'select', options: BLDG_USES },
          { key: 'structure', label: '구조', type: 'select', options: STRUCTURES },
          { key: 'floors', label: '지상층', type: 'number', width: 55 },
          { key: 'year', label: '사용승인연도', type: 'number', width: 90 },
          { key: 'aprDate', label: '사용승인일', width: 100, placeholder: 'YYYY-MM-DD' },
          { key: 'floorArea', label: '연면적 (㎡)', type: 'number', dec: 1, width: 90 },
          { key: 'units', label: '호·세대수', type: 'number', width: 70 },
          { key: 'hoCount', label: '전유 호수', computed: r => (r.hoCount ? `${r.hoCount}호` : '') },
          {
            key: 'age', label: '경과연수 (노후 도래일)',
            computed: r => {
              const a = Calc.age(S, r);
              if (!isFinite(a)) return '–';
              const od = Calc.oldDate(S, r);
              return Calc.isOld(S, r) ? `${a}년` : `${a}년 (${od.toLocaleDateString('sv-SE')})`;
            },
          },
          { key: 'old', label: '노후 판정', computed: r => (Calc.isOld(S, r, year) ? '노후' : '–'), cls: r => (Calc.isOld(S, r, year) ? 'tag bad' : 'tag') },
          {
            key: 'check', label: '비고',
            computed: r => [r.ledger ? '대장' : '', r.yearSrc ? `${r.yearSrc} 기준 연도 추정` : '', BldgRows.isGhost(r) ? '공부 정보 없음 – 노후도 동수에서 뺌' : '', r.noLedger ? '대장 없음 – 무허가 등 확인' : '', r.noInfo && !num(r.year) ? '정보 없음 – 건축물대장 확인' : '', r.needUnits && !num(r.units) ? '세대수 확인 필요' : '', r.guessed ? '용도 추정' : ''].filter(Boolean).join(' · '),
            cls: r => ((r.noInfo && !num(r.year)) || (r.needUnits && !num(r.units)) ? 'tag warn' : 'tag'),
          },
        ],
        footer: rows => ({ jibun: `${rows.length}동`, floorArea: fmt(rows.reduce((a, r) => a + num(r.floorArea), 0), 1), units: fmt(rows.reduce((a, r) => a + num(r.units), 0)) }),
      });
      this.refresh();
    },
    refresh() {
      this.lands && this.lands.refresh();
      this.buildings && this.buildings.refresh();
      this.sync();
      refreshDocButtons();
      const sv = Calc.survey(S);
      $('#oldStats').innerHTML = `
        <div><span>건축물</span><b>${fmt(sv.count)}동</b></div>
        <div><span>기준일</span><b>${sv.base.toLocaleDateString('sv-SE')}${S.criteria.baseDate ? '' : ' (오늘)'}</b></div>
        <div><span>노후·불량건축물</span><b>${fmt(sv.old)}동</b></div>
        <div><span>1년 안에 노후 도래</span><b>${fmt(sv.soon1)}동</b></div>
        <div><span>3년 안에 노후 도래</span><b>${fmt(sv.soon3)}동</b></div>
        ${isFinite(sv.req) && sv.count ? `<div class="hl"><span>노후도 ${fmt(sv.req, 1)}% 요건</span><b class="${sv.needMore ? 'warn' : 'good'}">${sv.needMore ? (sv.reachDate ? `${sv.needMore}동 부족 → ${sv.reachDate.toLocaleDateString('sv-SE')} 충족 예상` : `${sv.needMore}동 부족 (도래 예정 건물로 충족 불가)`) : '충족'}</b></div>` : ''}
        ${sv.unknown ? `<div><span>사용승인연도 없음 (판정 불가)</span><b class="warn">${fmt(sv.unknown)}동</b></div>` : ''}
        ${sv.ghost ? `<div class="hl"><span>공부 정보 없는 지도 건물 ${S.criteria.ghostIn ? '(동수에 넣음)' : '(동수에서 뺌)'}</span><b class="warn">${fmt(sv.ghost)}동 <label style="font-weight:400;font-size:12px"><input type="checkbox" id="ghostIn" ${S.criteria.ghostIn ? 'checked' : ''}> 넣기</label></b></div>` : ''}
        <div class="hl"><span>노후도 (동수 기준)</span><b class="${sv.oldRatio >= 60 ? 'good' : ''}">${fmtPct(sv.oldRatio)}</b></div>
        <div><span>노후도 (연면적 기준)</span><b>${fmtPct(sv.oldAreaRatio)}</b></div>
        <div><span>단독·다가구</span><b>${fmt(sv.detached)}호</b></div>
        <div><span>공동주택</span><b>${fmt(sv.apartment)}세대</b></div>
        ${(S.exposUnits || []).length ? `<div><span>전유부 호수 (집합건물)</span><b>${fmt(S.exposUnits.length)}호 · ${fmt(new Set(S.exposUnits.map(u => u.pnu)).size)}필지</b></div>` : ''}
        <div><span>토지</span><b>${fmt(sv.landCount)}필지 · ${fmt(sv.landArea)}㎡</b></div>
        <div><span>국공유지</span><b>${fmt(sv.publicArea)}㎡ (${fmtPct(sv.landArea ? sv.publicArea / sv.landArea * 100 : NaN)})</b></div>
        <div><span>과소필지 (${fmt(num(S.criteria.smallLot) || 90)}㎡ 미만)</span><b>${fmt(sv.small)}필지</b></div>
        <div><span>토지 소유자</span><b>${fmt(sv.owners)}명</b></div>`;
      const gi = $('#ghostIn'); if (gi) gi.onchange = () => { S.criteria.ghostIn = gi.checked; App.update(true); };
      $('#reqTitle').textContent = `${TYPES[S.meta.type].label} 요건 검토`;
      const reqs = Calc.requirements(S, sv);
      $('#reqList').innerHTML = reqs.map(r => `
        <li class="${r.pass === true ? 'ok' : r.pass === false ? 'ng' : 'na'}">
          <span class="mark" aria-hidden="true">${r.pass === true ? '✓' : r.pass === false ? '✕' : '?'}</span>
          <div><b>${esc(r.label)}</b><small>현황 ${esc(r.value)} · 기준 ${esc(r.need)}</small>
          ${r.check ? `<label class="chk"><input type="checkbox" data-check="${r.check}" ${S.checks[r.check] ? 'checked' : ''}> 확인 완료로 표시</label>` : ''}</div>
        </li>`).join('');
      $$('#reqList [data-check]').forEach(c => { c.onchange = () => { S.checks[c.dataset.check] = c.checked; App.update(); }; });
    },
  },

  revenue: {
    table: null,
    render() {
      this.table = makeTable($('#salesTable'), {
        rows: S.sales,
        addLabel: '평형 추가',
        newRow: () => sale('일반', '', 0, 0, 0),
        onChange: () => App.update(),
        columns: [
          { key: 'cat', label: '구분', type: 'select', options: SALE_CATS },
          { key: 'name', label: '평형·명칭', width: 100, placeholder: '예: 84㎡' },
          { key: 'units', label: '세대(실)수', type: 'number', width: 80 },
          { key: 'area', label: '공급면적 (㎡)', type: 'number', dec: 1, width: 90 },
          { key: 'py', label: '공급면적 (평)', computed: r => fmt(num(r.area) / PY, 1) },
          { key: 'price', label: '평당 분양가 (만원)', type: 'number', width: 110 },
          { key: 'unit', label: '세대당 분양가', computed: r => fmtEok(num(r.area) / PY * num(r.price), 2) },
          { key: 'amount', label: '분양수입', computed: r => fmtEok(Calc.saleAmount(r)) },
        ],
        footer: rows => ({ cat: '합계', units: fmt(rows.reduce((a, r) => a + num(r.units), 0)), amount: fmtEok(Calc.revenue(S).total) }),
      });
      this.refresh();
    },
    refresh() {
      this.table && this.table.refresh();
      const rev = Calc.revenue(S);
      $('#revStats').innerHTML = SALE_CATS.map(c => `<div><span>${c} 분양</span><strong>${fmtEok(rev.byCat[c])}</strong><em>${fmtPct(rev.total ? rev.byCat[c] / rev.total * 100 : NaN)}</em></div>`).join('')
        + `<div class="hl"><span>종후자산 총액</span><strong>${fmtEok(rev.total)}</strong></div>`;
    },
  },

  cost: {
    table: null,
    render() {
      this.table = makeTable($('#costTable'), {
        rows: S.costs,
        addLabel: '사업비 항목 추가',
        newRow: () => cost('관리비', '', 'fixed', 0),
        onChange: () => App.update(),
        columns: [
          { key: 'group', label: '항목군', type: 'select', options: COST_GROUPS },
          { key: 'name', label: '세부 항목', width: 180 },
          { key: 'basis', label: '산정 방식', type: 'select', options: BASIS },
          { key: 'value', label: '입력값', type: 'number', dec: 2, width: 100 },
          { key: 'amount', label: '금액', computed: (r, i) => fmtEok(this.items()[i]?.amount ?? 0, 2) },
          { key: 'share', label: '비중', computed: (r, i) => { const c = this.calc(); return fmtPct(c.total ? c.items[i].amount / c.total * 100 : NaN); } },
        ],
        footer: () => ({ group: '합계', amount: fmtEok(this.calc().total, 2) }),
      });
      this.refresh();
    },
    calc() { return Calc.costs(S, Calc.revenue(S).total); },
    items() { return this.calc().items; },
    refresh() {
      this.table && this.table.refresh();
      const gfa = Calc.gfa(S);
      $('#gfaRef').textContent = `${fmt(gfa)}㎡ = ${fmt(gfa / PY)}평`;
      const c = this.calc();
      const max = Math.max(...Object.values(c.byGroup), 1);
      $('#costGroups').innerHTML = COST_GROUPS.map(g => `
        <div class="bar-row"><span>${g}</span><div class="bar"><i style="width:${c.byGroup[g] / max * 100}%"></i></div><b>${fmtEok(c.byGroup[g])}</b></div>`).join('')
        + `<div class="bar-row total"><span>총사업비</span><div></div><b>${fmtEok(c.total)}</b></div>`;
    },
  },

  result: {
    table: null,
    render() {
      bindInputs($('#tab-result'));
      const wants = () => [{ label: '선택', value: '' }, ...S.sales.filter(r => r.cat === '조합원').map(r => r.name)];
      this.table = makeTable($('#membersTable'), {
        rows: S.members,
        addLabel: '조합원 추가',
        emptyText: '조합원을 추가하면 개인별 분담금을 계산합니다.',
        newRow: () => ({ id: uid(), name: '', prior: 0, want: '' }),
        onChange: () => App.update(),
        columns: [
          { key: 'name', label: '조합원', width: 100 },
          { key: 'prior', label: '종전자산 평가액 (만원)', type: 'number', width: 130 },
          { key: 'want', label: '분양 신청 평형', type: 'select', options: wants },
          { key: 'right', label: '권리가액', computed: r => fmt(Calc.member(S, r, this.ratio()).right) + '만원' },
          { key: 'price', label: '조합원 분양가', computed: r => { const m = Calc.member(S, r, this.ratio()); return m.price ? fmt(m.price) + '만원' : '–'; } },
          {
            key: 'charge', label: '분담금 (+납부 / −환급)',
            computed: r => { const m = Calc.member(S, r, this.ratio()); return isFinite(m.charge) ? (m.charge >= 0 ? '+' : '−') + fmt(Math.abs(m.charge)) + '만원' : '평형 선택'; },
            cls: r => { const m = Calc.member(S, r, this.ratio()); return !isFinite(m.charge) ? '' : m.charge > 0 ? 'pay' : 'refund'; },
          },
        ],
      });
      this.refresh();
    },
    ratio() { return Calc.result(S).ratio; },
    refresh() {
      bindInputs($('#tab-result'));
      this.table && this.table.refresh();
      const r = Calc.result(S);
      $('#officialSum').textContent = fmtEok(Calc.officialLandValue(S), 1);
      $('#ratioBig').innerHTML = `<span class="${ratioClass(r.ratio)}">${fmtPct(r.ratio, 2)}</span>`;
      $('#ratioFormula').innerHTML = `
        <div class="frac">
          <div>(종후자산 <b>${fmtEok(r.rev.total)}</b> − 총사업비 <b>${fmtEok(r.cost.total)}</b>)</div>
          <div class="line"></div>
          <div>종전자산 <b>${fmtEok(r.prior)}</b></div>
        </div>
        <p>${!isFinite(r.ratio) ? '분양수입과 종전자산 총액을 입력하면 비례율이 계산됩니다.'
          : r.ratio >= 100 ? '비례율이 100% 이상이면 조합원 권리가액이 종전자산 평가액보다 커집니다.'
          : '비례율이 100% 미만이면 권리가액이 종전자산 평가액보다 작아져 분담금이 늘어납니다.'}</p>`;
    },
  },

  sensitivity: {
    chart: null,
    render() {
      bindInputs($('#tab-sensitivity'));
      this.refresh();
    },
    steps() {
      const range = num(S.sens.range) || 20, step = num(S.sens.step) || 10;
      const out = [];
      for (let v = -range; v <= range + 1e-9; v += step) out.push(Math.round(v));
      return out;
    },
    refresh() {
      const steps = this.steps();
      const head = steps.map(g => `<th class="num">${g > 0 ? '+' : ''}${g}%</th>`).join('');
      const body = steps.map(c => `<tr><th>${c > 0 ? '+' : ''}${c}%</th>${steps.map(g => {
        const r = Calc.result(S, { construction: 1 + c / 100, general: 1 + g / 100 }).ratio;
        return `<td class="num heat ${ratioClass(r)}${c === 0 && g === 0 ? ' base' : ''}">${fmtPct(r)}</td>`;
      }).join('')}</tr>`).join('');
      $('#sensGrid').innerHTML = `<table class="grid sens"><thead><tr><th>공사비 ↓ / 분양가 →</th>${head}</tr></thead><tbody>${body}</tbody></table>`;
      this.drawChart(steps);
    },
    drawChart(steps) {
      if (!window.Chart) return;
      const cases = [-10, 0, 10, 20];
      const colors = [cssVar('--series-1'), cssVar('--series-2'), cssVar('--series-3'), cssVar('--series-4')];
      const datasets = cases.map((c, i) => ({
        label: `공사비 ${c > 0 ? '+' : ''}${c}%`,
        data: steps.map(g => +Calc.result(S, { construction: 1 + c / 100, general: 1 + g / 100 }).ratio.toFixed(2)),
        borderColor: colors[i], backgroundColor: colors[i],
        borderWidth: c === 0 ? 3 : 2, pointRadius: 3, tension: 0.2,
      }));
      const ink = cssVar('--muted'), grid = cssVar('--line');
      if (this.chart) this.chart.destroy();
      this.chart = new Chart($('#sensChart'), {
        type: 'line',
        data: { labels: steps.map(g => `${g > 0 ? '+' : ''}${g}%`), datasets },
        options: {
          responsive: true, maintainAspectRatio: false, animation: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { labels: { color: ink, boxWidth: 12 } },
            tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${fmt(ctx.parsed.y, 1)}%` } },
          },
          scales: {
            x: { title: { display: true, text: '일반분양가 변동', color: ink }, ticks: { color: ink }, grid: { color: grid } },
            y: { title: { display: true, text: '비례율 (%)', color: ink }, ticks: { color: ink }, grid: { color: grid } },
          },
        },
      });
    },
  },
};

// ---------- 앱 ----------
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
function boot() {
  bindInputs();

  $$('#tabs a').forEach(a => a.addEventListener('click', e => {
    e.preventDefault();
    App.go(a.dataset.tab);
  }));

  $('#btnSample').onclick = () => {
    if (confirm('예시 데이터(가상의 재개발 구역)를 불러옵니다. 지금 입력한 내용은 바뀝니다. 계속할까요?')) App.replaceState(sampleState());
  };
  // 홈·새로 시작: 둘 다 초기화 안내 창을 거침
  $('#btnHome').onclick = () => App.home();
  $('#btnReset').onclick = () => App.home();
  $('#homeCancel').onclick = () => $('#homeDialog').close();
  $('#homeReset').onclick = () => { $('#homeDialog').close(); App.fullReset(); };
  $('#homeSaveReset').onclick = async () => {
    $('#homeDialog').close();
    if (await PdfStore.save()) setTimeout(() => App.fullReset(), 300);
  };
  // 저장은 PDF(요약·도면 + 숨긴 작업 데이터), 열기는 그 PDF 또는 예전 JSON
  $('#btnSave').onclick = () => PdfStore.save();
  $('#btnOpen').onclick = () => PdfStore.open();
  $('#btnPrint').onclick = () => {
    // 인쇄 시 모든 탭을 펼쳐서 보고서처럼 출력
    Object.keys(Tabs).forEach(t => { if (t !== 'area') Tabs[t].render(); });
    document.body.classList.add('printing');
    setTimeout(() => { window.print(); document.body.classList.remove('printing'); App.show(App.current); }, 100);
  };

  $('#searchForm').onsubmit = e => { e.preventDefault(); MapView.search($('#searchInput').value); };
  $('#btnGeojson').onclick = () => MapView.exportGeoJSON();
  $('#btnGeojsonOpen').onclick = () => MapView.importGeoJSON();
  // /arch·/urban 등 다른 도구에서 만든 구역 가져오기 — 목록은 열 때마다 새로 읽음(다른 탭에서 확정했을 수 있음)
  MapView.fillToolZones();
  $('#zoneToolSel').onfocus = () => MapView.fillToolZones();
  $('#btnZoneFromTool').onclick = () => { const k = $('#zoneToolSel').value; if (k) MapView.zoneFromTool(k); };
  // 참고 도면 겹쳐 보기
  $('#btnRefLoad').onclick = () => RefOverlay.load();
  $('#btnRefAlign').onclick = () => RefOverlay.startAlign();
  $('#btnRefToggle').onclick = () => RefOverlay.toggle();
  $('#btnRefRemove').onclick = () => RefOverlay.remove();
  $('#refOpacity').oninput = e => RefOverlay.setOpacity(num(e.target.value));
  $('#btnPick').onclick = () => MapView.setPicking(!MapView.picking);
  $('#btnImportArea').onclick = () => MapView.importArea();
  // 지도에서 불러온 필지·건축물만 지움 (직접 입력한 행은 유지)
  $('#btnClearParcels').onclick = () => {
    const n = S.lands.filter(l => l.pnu).length, m = S.buildings.filter(b => b.auto).length;
    const sr = sampleRows(), sn = sr.lands.length + sr.buildings.length;
    if (!n && !m && !sn) { alert('지도에서 불러온 필지가 없습니다.'); return; }
    // 예시 데이터(가상 필지)가 있으면 같이 지울지 따로 물음
    const withSample = sn > 0 && confirm(`예시 데이터(가상 필지 ${sr.lands.length}개·건축물 ${sr.buildings.length}동)도 함께 지울까요?`);
    if (n || m) {
      if (!confirm(`지도에서 불러온 필지 ${n}개와 건축물 ${m}동을 조서에서 지울까요? 직접 입력한 행은 그대로 둡니다.`)) { if (!withSample) return; }
      else { S.lands = S.lands.filter(l => !l.pnu); S.buildings = S.buildings.filter(b => !b.auto); }
    } else if (!withSample) return;
    if (withSample) clearSampleRows();
    MapView.drawParcels();
    $('#pickMsg').textContent = '불러온 필지와 건축물을 지웠습니다. 필지 선택을 켜고 다시 고르거나, 구역 안 필지·건축물 불러오기를 누르세요.';
    App.update(true);
  };
  $('#btnPdf').onclick = () => Export.pdf($('#exportPaper').value);
  $('#btnDxf').onclick = () => Export.dxf();

  // 개요의 주소 검색: 위치·용도지역 자동 입력, 구역계 지도도 그 위치로
  $('#ovSearchForm').onsubmit = async e => {
    e.preventDefault();
    const q = $('#ovSearchInput').value.trim();
    const msg = $('#ovSearchMsg');
    if (!q) return;
    msg.textContent = '검색 중…';
    try {
      let list = VWorld.enabled ? await MapView.searchVWorld(q).catch(() => []) : [];
      if (!list.length) list = await MapView.searchOSM(q);
      if (!list.length) { msg.textContent = '검색 결과가 없습니다. 지번이나 도로명 주소로 다시 검색해 보세요.'; return; }
      // 찾은 위치를 보여 주고, 사용자가 [대표 지번으로 설정]을 눌러야 설정함
      const parcelOf = r => [r.sub, r.label].map(x => String(x || '')).find(x => /\d+(-\d+)?\s*$/.test(x) && /[동리가]\s+(산\s*)?\d/.test(x)) || '';
      // 같은 지번(또는 같은 이름)으로 나온 결과는 한 줄로 — 아파트 도로명 검색은 같은 557-1이 여러 줄로 옴
      const seen = new Set(), rows = list.filter(r => { const k = parcelOf(r) || r.label; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 5);
      // 버튼은 주소 바로 오른쪽에 붙여서(화면 오른쪽 끝에 두면 주소와 멀고 오른쪽 아래 [작업 저장] 안내에 가려짐)
      msg.innerHTML = `<b>찾은 위치 ${rows.length}곳</b> — 사업지 대표 지번을 골라 [대표 지번으로 설정]을 누르세요.
        <ul class="rep-list" style="list-style:none;padding:0;margin:6px 0 0;max-width:820px">${rows.map((r, i) => `<li style="display:flex;gap:12px;align-items:center;padding:6px 0;border-top:1px solid #eee">
          <span><b>${esc(r.label)}</b>${parcelOf(r) && parcelOf(r) !== r.label ? `<br><small>지번: ${esc(parcelOf(r))}</small>` : ''}</span>
          <button type="button" class="btn small${i ? '' : ' primary'}" data-rep="${i}" style="flex:none">대표 지번으로 설정</button></li>`).join('')}</ul>`;
      if (MapView.map) MapView.goTo(rows[0]);
      $$('[data-rep]', msg).forEach(btn => { btn.onclick = () => setRep(rows[+btn.dataset.rep]); });
    } catch (err) {
      msg.textContent = '검색에 실패했습니다. 잠시 후 다시 시도해 주세요.';
    }
  };
  const setRep = async r => {
    const msg = $('#ovSearchMsg');
    try {
      // 2단계에 다른 곳 구역계가 남아 있으면(새 주소가 구역 밖 200m 넘게) 지우고 새로 시작할지 물음 — 남겨 두면 구역계 탭이 예전 구역으로 열림
      if (S.area.geojson && window.turf) {
        const pt = turf.point([r.lon, r.lat]);
        let far = false;
        try {
          const inside = turf.booleanPointInPolygon(pt, S.area.geojson.type === 'Feature' ? S.area.geojson : turf.feature(S.area.geojson));
          far = !inside;   // 새 주소가 지금 구역 밖이면 다른 곳 구역 — 거리와 관계없이 물음
        } catch (e2) { far = false; }
        if (far && confirm(`2단계 구역계에 다른 곳의 구역(${S.meta.location || '이전 구역'})이 남아 있습니다.\n지우고 새 주소에서 시작할까요? 토지·건축물 조서도 함께 비웁니다.\n(지우기 전에 지금 작업을 홈페이지와 이 컴퓨터에 자동 백업합니다. 취소하면 예전 구역을 그대로 둡니다)`)) {
          if (window.JbsWork) { msg.textContent = '예전 작업 백업 중…'; await JbsWork.backup('주소 바꾸기 전 자동 백업'); }
          S.area.geojson = null; S.area.drawnArea = 0; S.area.importedKey = ''; S.area.mode = 'ledger';
          S.lands = []; S.buildings = [];
          if (MapView.items) MapView.items.clearLayers();
        }
      }
      if (MapView.map) MapView.goTo(r);
      // 주소를 새로 검색한 것은 사용자가 위치를 바꾸겠다는 뜻 — 예전에 직접 고친 위치·용도지역 표시를 풀고 새 위치로 다시 채움
      S.meta.locationManual = false; S.meta.zoningManual = false;
      if (S.quick) { S.quick.zoneManual = false; S.quick.membersManual = false; }
      // 검색한 주소의 지번(도로명 검색이면 함께 오는 지번 주소) — 2단계에서 [이 필지로 구역 만들기]에 씀
      S.meta.addrPt = [r.lon, r.lat]; S.meta.addrZoneOk = '';
      S.meta.parcel = [r.sub, r.label].map(x => String(x || '')).find(x => /\d+(-\d+)?\s*$/.test(x) && /[동리가]\s+(산\s*)?\d/.test(x)) || '';
      await Auto.location(r);
      if (!S.meta.parcel) await App.fillParcelFromPt(); // 도로명 검색이라 지번이 안 왔으면 그 위치 필지에서 찾음
      const pp = Tabs.area.parcelParts();
      S.meta.repInfo = null;
      App.update(); App.persist();
      Tabs.overview.loadRep(r);
      msg.innerHTML = `${pp ? `대표 지번을 <b>${esc(pp.base)} ${esc(pp.jibun)}</b>(${esc(r.label)})(으)로 설정했습니다` : `<b>${esc(r.label)}</b>을(를) 대표 위치로 설정했습니다(지번을 찾지 못함 — 지번으로 다시 검색하면 좋습니다)`}. 다음은 <a href="#area" data-goto="area">구역계</a>에서 이 지번으로 구역을 만듭니다.`;
      $('[data-goto]', msg).onclick = ev => { ev.preventDefault(); App.go('area'); };
    } catch (err) {
      msg.textContent = '대표 지번 설정에 실패했습니다. 다시 눌러 주세요.';
    }
  };
  // 직접 고친 위치·용도지역은 이후 자동 입력으로 덮어쓰지 않음
  $('#locInput').addEventListener('input', () => { S.meta.locationManual = true; });
  $('#zoningSelect').addEventListener('change', () => { S.meta.zoningManual = true; App.update(); });
  $('#farInput').addEventListener('input', () => { S.plan.farManual = true; });

  // 각 단계 아래에 이전/다음 버튼
  const order = Object.keys(Tabs);
  order.forEach((t, i) => {
    const nav = document.createElement('div');
    nav.className = 'step-nav';
    if (i > 0) nav.innerHTML += `<button class="btn" data-goto="${order[i - 1]}">← ${$(`#tabs a[data-tab="${order[i - 1]}"]`).textContent.slice(1)}</button>`;
    if (i < order.length - 1) nav.innerHTML += `<button class="btn primary" data-goto="${order[i + 1]}">다음: ${$(`#tabs a[data-tab="${order[i + 1]}"]`).textContent.slice(1)} →</button>`;
    if (t === 'overview') { const ck = document.createElement('div'); ck.id = 'ovCheck'; ck.className = 'ov-check'; $('#tab-' + t).append(ck); }
    $('#tab-' + t).append(nav);
  });
  $$('.step-nav [data-goto]').forEach(b => {
    b.onclick = () => {
      // 1단계 → 2단계: 대표 지번을 안 정했으면 넘기기 전에 알려 줌(지번을 써 두기만 하고 [대표 지번으로 설정]을 안 누르는 경우가 많음)
      if (App.current === 'overview' && b.dataset.goto === 'area' && !S.meta.parcel && !S.area.geojson && !b.dataset.force) {
        const ck = $('#ovCheck'); App.ovCheck(true);
        if (ck) ck.scrollIntoView({ behavior: 'smooth', block: 'center' });
        b.dataset.force = '1'; setTimeout(() => { delete b.dataset.force; }, 15000);
        return;
      }
      App.go(b.dataset.goto);
    };
  });
  $('#btnParcelsToArea').onclick = () => MapView.parcelsToArea();
  $('#showParcels').onchange = e => { S.area.showParcels = e.target.checked; MapView.drawParcels(); App.persist(); };
  $$('[data-csv]').forEach(b => { b.onclick = () => csvAction(b.dataset.csv, b.dataset.act); });
  $('#btnSortJibun').onclick = sortByJibun;
  $('#btnLedger').onclick = async () => { await Ledger.fill(); App.update(true); };

  // 2단계 오른쪽 메뉴 탭 (구역 만들기·필지·조서·서류·도면). 마지막에 연 탭을 기억, 구역이 없으면 '구역 만들기'부터
  window.SideTabs = {
    show(k) {
      $$('#tab-area [data-stab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.stab === k)));
      $$('#tab-area [data-spane]').forEach(p => { p.hidden = p.dataset.spane !== k; });
      try { localStorage.setItem('jbs-area-side-tab', k); } catch (e) { /* 저장 못 해도 됨 */ }
    },
  };
  $$('#tab-area [data-stab]').forEach(b => { b.onclick = () => SideTabs.show(b.dataset.stab); });
  { let k = ''; try { k = localStorage.getItem('jbs-area-side-tab') || ''; } catch (e) { /* 없음 */ }
    SideTabs.show(S.area && S.area.geojson ? (k || 'pick') : 'zone'); }
  // 메시지가 다른 탭 안에서 바뀌면 그 탭으로 넘어가 보이게 (예: 지번 파일 읽기·필지 선택 결과)
  [['#jibunMsg', 'zone'], ['#pickMsg', 'pick'], ['#refMsg', 'draw'], ['#exportMsg', 'draw']].forEach(([sel, k]) => {
    const el = $(sel); if (!el) return;
    new MutationObserver(() => { if (el.textContent.trim() && el.closest('[data-spane]').hidden) SideTabs.show(k); }).observe(el, { childList: true, characterData: true, subtree: true });
  });

  // 지번 목록으로 구역 만들기
  const guessBase = () => {
    const m = String(S.meta.location || '').match(/^(.*?[가-힣]+(동|리|가))(\s|\d|$)/);
    return m ? m[1].trim() : '';
  };
  $('#btnAnchorZone').onclick = () => MapView.estimateFromAnchors(
    $('#jibunList').value.split(/[\n,;\t]+/),
    $('#jibunBase').value.trim() || guessBase(),
    num($('#anchorTarget').value),
    { threshold: num($('#snapThreshold').value) || 0.5, fillHoles: $('#optFillHoles').checked, bridge: $('#optBridge').checked, edgeRoad: ($('#optEdgeRoad') || {}).value || 'none' },
  );
  $('#btnSnapZone').onclick = () => MapView.snapToParcels({
    threshold: num($('#snapThreshold').value) || 0.5,
    fillHoles: $('#optFillHoles').checked, bridge: $('#optBridge').checked, edgeRoad: ($('#optEdgeRoad') || {}).value || 'none',
  });
  $('#btnCloseZone').onclick = () => MapView.closureCheck($('#jibunList').value.split(/[\n,;\t]+/), $('#jibunBase').value.trim() || guessBase());
  $('#btnJibunZone').onclick = () => {
    const base = $('#jibunBase').value.trim() || guessBase();
    const items = $('#jibunList').value.split(/[\n,;\t]+/);
    MapView.zoneFromJibuns(items, base, { fillHoles: $('#optFillHoles').checked, bridge: $('#optBridge').checked, edgeRoad: ($('#optEdgeRoad') || {}).value || 'none' });
  };
  // 파일(엑셀·CSV) → 지번 목록 → 바로 구역 만들기·조서 불러오기 (읽기 규칙은 js/zonekit.js, /urban과 같음)
  $('#btnJibunFile').onclick = () => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = '.xlsx,.xls,.xlsm,.csv,.txt';
    i.style.display = 'none';
    document.body.append(i);   // 문서에 붙여 두어야 고른 뒤 change가 빠짐없이 옴
    i.onchange = async () => {
      const f = i.files[0];
      i.remove();
      if (!f) return;
      const msg = $('#jibunMsg');
      SideTabs.show('zone');
      msg.textContent = `${f.name} 읽는 중…`;
      msg.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      let r;
      try { r = await ZoneKit.readJibunFile(f); }
      catch (e) { msg.textContent = `${f.name}을(를) 읽지 못했습니다: ${e.message}`; return; }
      if (!r.list.length) { msg.textContent = `${f.name}${r.sheet ? ` (${r.sheet} 시트)` : ''}에서 지번을 찾지 못했습니다. '지번' 제목이 있는 열이나 지번만 있는 열을 넣어 주세요.`; return; }
      $('#jibunList').value = r.list.join('\n');
      const base = ZoneKit.fullBase(r.base, $('#jibunBase').value.trim(), guessBase());
      const head = `${f.name}${r.sheet ? ` · ${r.sheet} 시트` : ''} ${r.how}에서 지번 ${r.list.length}개를 읽었습니다${r.skipped ? ` (지번 꼴이 아닌 칸 ${r.skipped}개 제외)` : ''}.`;
      if (!base) {
        if (!$('#jibunBase').value.trim() && r.base) $('#jibunBase').value = r.base;
        msg.textContent = head + ` 기준 동 주소를 시·구까지 넣고(예: 인천광역시 미추홀구 ${r.base || '용현동'}) "지번으로 구역 만들기"를 누르세요. 같은 동 이름이 다른 시에도 있을 수 있어서입니다.`;
        $('#jibunBase').focus();
        return;
      }
      $('#jibunBase').value = base;
      msg.textContent = head + ' 구역계를 만드는 중…';
      await MapView.zoneFromJibuns(r.list, base, { fillHoles: $('#optFillHoles').checked, bridge: $('#optBridge').checked, edgeRoad: ($('#optEdgeRoad') || {}).value || 'none' });
    };
    i.click();
  };
  $('#btnBaseToday').onclick = () => { S.criteria.baseDate = ''; App.update(true); };
  Assume.bind();
  $('#btnRoadCut').onclick = () => { LotCut.stop(); RoadCut.start(); };
  $('#btnLotCut').onclick = () => LotCut.start();
  $('#fitKeep').onclick = () => $('#fitDialog').close();
  $('#fitSnap').onclick = async () => {
    $('#fitDialog').close();
    App.go('area');
    await new Promise(r => setTimeout(r, 300));   // 지도가 그려진 뒤
    const jb = $('#jibunMsg');
    if (jb) jb.closest('details') && (jb.closest('details').open = true);
    MapView.snapToParcels({ threshold: 0.5, fillHoles: $('#optFillHoles').checked, bridge: $('#optBridge').checked, edgeRoad: ($('#optEdgeRoad') || {}).value || 'none' });
  };
  $('#regionSelect').onchange = e => {
    applyRegion(S.criteria, e.target.value);
    S.criteria.regionManual = true;
    bindInputs();
    App.update(true);
  };
  $('#btnSurveyXlsx').onclick = saveSurveyXlsx;
  renderDocButtons();
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-zdoc], .btn-zone-docs');
    if (!b || b.disabled) return;
    saveZoneDocs(b.dataset.zdoc || undefined, b.dataset.fmt || 'xlsx');
  });
  $('#btnSurveyPrint').onclick = printSurvey;

  App.show((location.hash || '#overview').slice(1));
  setTimeout(adoptProjectZone, 400);
}

// 구역 원본 맞추기(2026-11-10, shared/project.js): 다른 화면(/urban·검토 도구)에서 구역계를 바꿨으면 열 때 그 구역으로 바꾸고 필지·조서를 다시 불러옴
async function adoptProjectZone() {
  if (!window.JbsProject || !JbsProject.adoptFor || /예시/.test(S.meta.memo || '')) return;
  const mz = JbsProject.adoptFor('main', S.area.geojson); if (!mz) return;
  const prev = S.area.geojson ? JSON.parse(JSON.stringify(S.area.geojson)) : null;
  JbsProject.seenZone('main', mz.g);
  App.go('area');
  await new Promise(r => setTimeout(r, 300));   // 지도가 그려진 뒤
  MapView._placeReset = false;
  if (!(await MapView.setZoneGeo({ type: 'Feature', properties: {}, geometry: mz.g }, '다른 화면 구역', '다른 화면 구역', true))) return;
  // 띠는 바로(필지·조서 다시 불러오기는 브이월드라 몇 초 걸림). 위치가 바뀌어 설정을 초기화했으면 그 띠(되돌리기 = 예전 사업 통째로)를 그대로 둠
  if (!MapView._placeReset) JbsProject.noteAdopted(`${JbsProject.fromName(mz.from)} 화면에서 ${mz.at}에 바꾼 구역계로 이 화면 구역을 맞췄습니다. 필지·조서를 다시 불러옵니다.`, prev ? async () => {
    if (await MapView.setZoneGeo(prev, '예전 구역', '예전 구역', true)) { await MapView.importArea({ silent: true }); App.update(true); }
  } : null);
  await MapView.importArea({ silent: true });
  App.update(true);
}

document.addEventListener('DOMContentLoaded', boot);
