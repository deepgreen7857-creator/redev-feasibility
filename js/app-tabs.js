// 사업성 화면 공통 도우미(입력 바인딩·자동값)와 탭 화면(1 개요·수입·사업비·결과·민감도) — 2·3단계 탭은 app-area.js·app-survey.js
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
      // 구역 안 용도지역별 면적 — 가장 넓은 것을 현황 용도지역으로, 필지 용도지역이 비면 채움(2026-12-09)
      const zone = S.area.geojson;
      if (bbox && zone && VWorld.zoningShares) {
        try {
          const r = await VWorld.zoningShares(zone);
          S.meta.zoningShares = r.shares;
          if (r.shares.length) S.meta.zoning = r.shares[0].z;
          S.lands.forEach(l => { if (!l.zoning && l.geom) { const u = r.at(l.geom); if (u) { l.zoning = u; l.zoningSrc = '용도지역도'; } } });
        } catch (e) { console.warn('용도지역 면적 계산 실패', e); }
      }
      App.update();
    } catch (e) { console.warn('용도지역 조회 실패', e); }
  },
  // 구역 안 필지 주소로 "○○동 123 일대". force: 구역을 새로 그렸을 때 (이전 검색 위치를 덮어씀)
  // 대표 지번이 있으면 위치 = '대표 지번 일원'(고시 명칭 관례, 2026-12-11 사용자 결정 — 예전엔 구역 가운데 필지 '○○ 일대'라 대표 지번과 달랐음)
  repLocation() {
    const pp = (Tabs.area && Tabs.area.parcelParts) ? Tabs.area.parcelParts() : null;
    return pp ? `${pp.base} ${pp.jibun} 일원` : '';
  },
  useRepLocation() {
    const loc = this.repLocation();
    if (!loc || S.meta.locationManual || S.meta.location === loc) return false;
    S.meta.location = loc; this.region(loc); App.update(); App.persist();
    return true;
  },
  async locationFromParcel(lat, lon, force) {
    if (this.useRepLocation() || (this.repLocation() && !S.meta.locationManual)) return;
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
        if (S.meta.zoning && !S.meta.zoningManual) { S.meta.zoning = ''; S.meta.zoningList = []; S.meta.zoningShares = []; }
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
      const sh = (S.meta.zoningShares || []).filter(x => x.a >= 50), st = sh.reduce((t, x) => t + x.a, 0);
      $('#zoningListNote').textContent = sh.length > 1 ? `구역 안 용도지역: ${sh.map(x => `${x.z} ${Math.round(x.a / st * 100)}%`).join(' · ')}` : others.length ? `구역에 ${others.join(', ')}도 걸쳐 있습니다.` : '';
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
