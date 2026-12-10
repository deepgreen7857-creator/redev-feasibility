// 구역계 키우기 — 대표 지번 필지에서 시작해 지번·필지를 하나씩 넣고, 떨어진 필지는 사이 필지로 이어 구역계를 키움(사업성 2단계)
//  2026-12-10 사용자 요구: '대표지번이 있으면 대표지번 위치만 구역계에서 먼저 띄워 주고, 사용자가 지번을 하나씩 추가할 때
//  대표지번에서 그 지번을 포함하도록 구역계를 설정해 가는 과정이어야지'
//  · startFromRep(): 대표 지번 필지 하나로 구역 → 필지 넣고 빼기 켬
//  · addJibuns('521-3, 522-1'): 지번으로 찾아 넣음(기준 동 = 대표 지번의 동)
//  · join(f): 넣은 필지가 구역과 떨어져 있으면 가장 가까운 두 점을 잇는 3m 띠에 걸린 필지를 '사이 필지'로 보여 주고 같이 넣을지 물음
//  · 끝 지번 찍기(edge*): 대표 지번을 정한 뒤 구역의 맨 끝 필지들을 차례로 누르면(또는 지번으로) 대표 지번을 가운데 두고
//    끝 필지 바깥 꼭짓점을 각도 순으로 이은 선 안의 필지를 모두 넣은 구역을 미리 보여 줌 → [이대로 구역 만들기]로 조서까지
//    (2026-12-10 사용자 '대표지번 하나 정해놓고 나서 맨 끝의 지번을 하나씩 누를 거 같거든')
//  map.js·zonekit.js가 크기 기준(3만 자)을 넘어 새 기능은 이 파일에 둠
'use strict';
const ZoneGrow = {
  // 구역(zone)과 필지 f가 떨어져 있으면 사이 필지(연속지적 Feature) 목록, 붙어 있으면 []
  async between(zone, f) {
    if (!zone || !f || !window.turf) return [];
    const Z = zone.type === 'Feature' ? zone : turf.feature(zone);
    try { if (turf.booleanIntersects(turf.buffer(Z, 0.5, { units: 'meters' }), f)) return []; } catch (e) { return []; }
    // 가장 가까운 꼭짓점 한 쌍(구역 꼭짓점이 많으면 건너뛰며 훑은 뒤 그 근처만 자세히)
    const vz = turf.coordAll(Z), vf = turf.coordAll(f);
    const kx = 111320 * Math.cos(vf[0][1] * Math.PI / 180), ky = 110950;
    const d2 = (a, b) => ((a[0] - b[0]) * kx) ** 2 + ((a[1] - b[1]) * ky) ** 2;
    let best = null;
    vf.forEach(b => vz.forEach(a => { const d = d2(a, b); if (!best || d < best.d) best = { a, b, d }; }));
    if (!best) return [];
    const line = turf.lineString([best.a, best.b]), lane = turf.buffer(line, 3, { units: 'meters' });
    const fs = (await VWorld.dataPage('LP_PA_CBND_BUBUN', `BOX(${turf.bbox(lane).join(',')})`, 1, 200)).features || [];
    const pnu = (f.properties || {}).pnu;
    return fs.filter(g => {
      const p = g.properties || {};
      if (!g.geometry || p.pnu === pnu) return false;
      try {
        if (!turf.booleanIntersects(g, line)) return false;
        const x = turf.intersect(g, Z); return !(x && turf.area(x) / turf.area(g) >= 0.5);   // 이미 구역 안이면 뺌
      } catch (e) { return false; }
    });
  },

  // 필지 f를 조서·구역에 넣음(이미 조서에 있으면 구역만) — 건축물·토지대장까지
  async addOne(f) {
    const p = f.properties || {}, no = splitJibun(p.jibun).no;
    if (!S.lands.some(l => l.pnu && l.pnu === p.pnu)) {
      const land = landFromFeature(f); S.lands.push(land);
      try {
        const bs = (await VWorld.dataPage('LT_C_BLDGINFO', `BOX(${turf.bbox(f).join(',')})`, 1, 100)).features
          .filter(bf => { try { return turf.booleanPointInPolygon(turf.pointOnFeature(bf), f); } catch (e) { return false; } });
        bs.forEach(bf => S.buildings.push(buildingFromFeature(bf, no, p.pnu)));
      } catch (e) { /* 건축물 조회 실패해도 필지는 넣음 */ }
      await MapView.fillLedger([land]);
    }
    const inSync = !S.area.geojson || S.area.importedKey === zoneKey(S.area.geojson);
    MapView.toggleZoneParcel(f, true);
    if (inSync) S.area.importedKey = zoneKey(S.area.geojson);
    return no;
  },

  // 넣은 필지(f)가 떨어져 있었으면 사이 필지를 보여 주고 같이 넣을지 물음. zone0 = 넣기 전 구역
  async join(zone0, f) {
    let mid = [];
    try { mid = await this.between(zone0, f); } catch (e) { return ''; }
    if (!mid.length) return '';
    const big = mid.filter(g => /도|천|구|철/.test(splitJibun((g.properties || {}).jibun).jimok) && turf.area(g) >= 1000);
    const list = mid.map(g => { const s = splitJibun((g.properties || {}).jibun); return `${s.no} ${s.jimok} ${fmt(turf.area(g))}㎡`; }).join(', ');
    const yes = await askYes(`넣은 필지가 구역과 떨어져 있습니다\n대표 지번 쪽 구역과 이 필지 사이에 필지 ${mid.length}개가 있습니다: ${esc(list)}.<br>사이 필지도 넣어 한 덩어리로 이을까요?${big.length ? `<br><b>큰 도로·하천 필지 ${big.length}개가 통째로 들어갑니다</b> — 넣은 뒤 [경계 도로 정리]로 중심선까지 등으로 줄일 수 있습니다.` : ''}`, '사이 필지도 넣어 잇기', '그 필지만 넣기');
    if (!yes) return ' (떨어진 채로 둠 — 막대에 떨어진 덩어리로 표시)';
    for (const g of mid) await this.addOne(g);
    return ` · 사이 필지 ${mid.length}개도 넣어 이었습니다`;
  },

  // 지번 글자로 넣기 — '521-3, 522-1 산12' (기준 동 = 대표 지번의 동, 없으면 2단계 '기준 동 주소' 칸)
  async addJibuns(text) {
    const msg = $('#pickMsg') || $('#jibunMsg');
    const items = ZoneKit.items(String(text || '').split(/[\s,，]+/));
    if (!items.length) { if (msg) msg.textContent = '넣을 지번을 적어 주세요. 예: 521-3, 522-1'; return; }
    const pp = Tabs.area.parcelParts(), base = (pp && pp.base) || ($('#jibunBase') || {}).value || '';
    if (!base) { if (msg) msg.textContent = '기준 동 주소를 모릅니다 — 1단계에서 대표 지번을 먼저 정하세요.'; return; }
    MapView.remember(`지번 넣기 ${items.join(', ')}`);
    const { found } = await ZoneKit.findByJibuns(items, base, t => { if (msg) msg.textContent = t; });
    const fs = [...new Map(found).values()].map(v => v.f || v).filter(f => f && f.geometry);
    if (!fs.length) { if (msg) msg.textContent = `${items.join(', ')}: ${base}에서 찾지 못했습니다.`; return; }
    const done = [];
    for (const f of fs) {
      const zone0 = S.area.geojson ? JSON.parse(JSON.stringify(S.area.geojson)) : null;
      const no = await this.addOne(f);
      done.push(no + (zone0 ? await this.join(zone0, f) : ''));
    }
    MapView.save(); MapView.drawParcels(); App.update(true);
    if (msg) msg.textContent = `넣었습니다: ${done.join(' / ')}`;
  },

  // 대표 지번 필지 하나에서 다시 시작(지금 구역·조서는 [취소]로 되돌릴 수 있음)
  async startFromRep() {
    const pp = Tabs.area.parcelParts();
    if (!pp) { App.go('overview'); return; }
    if (S.area.geojson && !(await askYes(`대표 지번(${esc(pp.base)} ${esc(pp.jibun)}) 필지 하나에서 다시 시작할까요?\n지금 구역과 조서는 비우고 대표 지번 필지만 남깁니다. [취소](↶)로 되돌릴 수 있습니다.`, '대표 지번에서 다시', '그대로 두기'))) return;
    MapView.remember('대표 지번에서 다시 시작');
    const { found } = await ZoneKit.findByJibuns([pp.jibun], pp.base, () => {});
    const f = [...new Map(found).values()].map(v => v.f || v).find(x => x && x.geometry);
    if (!f) { const m = $('#jibunMsg'); if (m) m.textContent = `대표 지번 ${pp.jibun}을 찾지 못했습니다.`; return; }
    S.lands = []; S.buildings = []; S.area.roughGeo = null; S.area.confirmedSig = null;
    MapView.items.clearLayers(); S.area.geojson = null; S.area.importedKey = '';
    await this.addOne(f);
    MapView.save(); MapView.drawParcels(); MapView.setPicking(true); App.update(true);
    const msg = $('#pickMsg'); if (msg) msg.textContent = `대표 지번 ${pp.jibun} 필지로 시작했습니다. 지도에서 필지를 누르거나 아래 칸에 지번을 적어 넣으세요.`;
  },

  // ---------- 끝 지번 찍기 ----------
  edgeOn: false, edges: [], rep: null, preview: null, _seq: 0,
  repPt() { const p = S.meta.addrPt; return p && p.length === 2 ? p : null; },
  async edgeStart() {
    const pp = Tabs.area.parcelParts(), pt = this.repPt();
    if (!pp || !pt) { App.go('overview'); return; }
    // 이미 구역(예: 추정한 덩어리)이 있으면 비우고 대표 지번만 남긴 채 시작할지 물음(2026-12-10 사용자 '덩어리가 이미 들어있잖아')
    if (S.area.geojson) {
      const clear = await askYes(`지금 구역을 비우고 대표 지번부터 시작할까요?\n지금 구역(${fmt(turf.area(S.area.geojson))}㎡)이 지도에 남아 있으면 끝 지번으로 새로 잡는 구역과 헷갈립니다. 비워도 [취소](↶)로 되돌릴 수 있습니다.`, '비우고 시작', '지금 구역 그대로 두고 찍기');
      if (clear) {
        MapView.remember('끝 지번 찍기 — 지금 구역 비움');
        MapView.items.clearLayers(); S.area.geojson = null; S.area.drawnArea = 0; S.area.importedKey = '';
        S.area.roughGeo = null; S.area.confirmedSig = null; S.lands = S.lands.filter(l => !l.pnu); S.buildings = S.buildings.filter(b => !b.auto);
        MapView.drawParcels(); App.update(true); App.persist();
      }
    }
    const { found } = await ZoneKit.findByJibuns([pp.jibun], pp.base, () => {});
    this.rep = [...new Map(found).values()].find(x => x && x.geometry) || null;
    if (this.rep && MapView.map) MapView.map.fitBounds(L.geoJSON(this.rep).getBounds(), { maxZoom: 17 });
    this.edgeOn = true; this.edges = []; this.lines = []; this._boxKey = null; this.found = null; this.preview = null; this.ringGeo = null; MapView.setPicking(false);
    this.draw(); Tabs.area.refresh();
    this.say(`대표 지번 ${pp.jibun}에서 시작합니다. 구역의 맨 끝 필지를 차례로 누르세요(지번을 적어도 됩니다). 3개부터 구역 모양이 나옵니다.`);
  },
  edgeStop() { this.edgeOn = false; this.edges = []; this.lines = []; this._boxKey = null; this.found = null; this.preview = null; this.ringGeo = null; this.clearLayer(); Tabs.area.refresh(); },
  say(t) { const m = $('#pickMsg') || $('#jibunMsg'); if (m) m.innerHTML = t; try { Tabs.area.zoneBar(); } catch (e) { /* 막대 없음 */ } },
  // 필지 f의 꼭짓점 중 대표 지번에서 가장 먼 점 = 구역 바깥 끝
  outer(f) {
    const r = this.repPt(); let best = null, bd = -1;
    turf.coordAll(f).forEach(c => { const d = (c[0] - r[0]) ** 2 + ((c[1] - r[1]) * 1.26) ** 2; if (d > bd) { bd = d; best = c; } });
    return best;
  },
  async edgeAdd(f) {
    const p = f.properties || {};
    if (this.edges.some(e => e.f.properties.pnu === p.pnu)) { this.edges = this.edges.filter(e => e.f.properties.pnu !== p.pnu); }   // 다시 누르면 뺌
    else this.edges.push({ f, pt: this.outer(f), no: splitJibun(p.jibun).no });
    await this.recompute();
  },
  async edgeClick(ll) {
    const f = await VWorld.parcelAt(ll.lat, ll.lng);
    if (!f) { this.say('이 위치에서 필지를 찾지 못했습니다.'); return; }
    await this.edgeAdd(f);
  },
  async edgeJibuns(text) {
    const items = ZoneKit.items(String(text || '').split(/[\s,，]+/)), pp = Tabs.area.parcelParts();
    if (!items.length || !pp) return;
    const { found } = await ZoneKit.findByJibuns(items, pp.base, t => this.say(t));
    for (const f of new Map(found).values()) if (f && f.geometry) await this.edgeAdd(f);
  },
  // 끝 점들을 대표 지번 둘레 각도 순으로 이은 다각형(끝 2개면 대표 지번 점 포함 세모)
  ring() {
    const r = this.repPt(), pts = this.edges.map(e => e.pt).sort((a, b) => Math.atan2(a[1] - r[1], a[0] - r[0]) - Math.atan2(b[1] - r[1], b[0] - r[0]));
    if (pts.length < 2) return null;
    const ring = pts.length === 2 ? [r, ...pts] : pts;
    return turf.polygon([[...ring, ring[0]]]);
  },
  // 끝 지번을 찍을 때마다: 대표 지번 → 그 끝 필지까지 직선에 걸치는 필지를 모두 넣고(누적),
  //  끝 필지가 2개 이상이면 끝 점들로 둘러싼 범위 안(절반 이상) 필지도 넣음(2026-12-10 사용자 '끝 지번을 찍을 때마다 그 부분에 걸치는 필지들을 계속 포함')
  async recompute() {
    const seq = ++this._seq, ring = this.ring(), r0 = this.repPt();
    this.found = null;
    if (!this.edges.length) { this.preview = null; this.ringGeo = null; this.draw(); this.say('끝 필지를 누르세요. 대표 지번에서 그 필지까지 걸치는 필지가 바로 들어갑니다.'); return; }
    // 선은 대표 필지 안쪽 점 → 끝 필지 안쪽 점(바깥 꼭짓점으로 그으면 이웃 필지 모서리에 닿아 엉뚱한 필지가 끼어듦)
    const inner = f => { try { return turf.pointOnFeature(f).geometry.coordinates; } catch (e) { return null; } };
    const a0 = (this.rep && inner(this.rep)) || r0;
    const lines = this.edges.map(e => turf.lineString([a0, inner(e.f) || e.pt]));
    this.say('대표 지번에서 끝 필지까지 걸치는 필지를 찾는 중…');
    let fs;
    try {
      const box = turf.bbox(turf.featureCollection([...lines, ...(ring ? [ring] : [])]));
      const k = box.map(v => v.toFixed(5)).join(',');
      if (this._boxKey !== k) { this._fs = await VWorld.dataAll('LP_PA_CBND_BUBUN', `BOX(${box.join(',')})`, 20); this._boxKey = k; }
      fs = this._fs || [];
    } catch (e) { this.say('필지를 불러오지 못했습니다: ' + esc(e.message)); return; }
    if (seq !== this._seq) return;
    const found = new Map(), report = [];
    const put = (f, note) => { const p = f.properties || {}; if (!p.pnu || found.has(p.pnu)) return; found.set(p.pnu, f); const sp = splitJibun(p.jibun); report.push({ input: '', result: '포함', jibun: sp.no, jimok: sp.jimok, area: ZoneKit.area1 ? ZoneKit.area1(f) : turf.area(f), note }); };
    [this.rep, ...this.edges.map(e => e.f)].filter(Boolean).forEach(f => put(f, f === this.rep ? '대표 지번' : '끝 지번'));
    for (const f of fs) {
      if (!f.geometry) continue;
      try {
        const li = lines.findIndex(l => turf.booleanIntersects(f, l));
        if (li >= 0) { put(f, `대표 지번 ↔ 끝 지번 ${this.edges[li].no} 사이`); continue; }
        if (ring) { const x = turf.intersect(f, ring); if (x && turf.area(x) / turf.area(f) >= 0.5) put(f, '끝 지번으로 둘러싼 범위 안'); }
      } catch (e) { /* 이 필지는 넘김 */ }
    }
    this.found = { found, report, boundary: new Map() }; this.ringGeo = ring; this.lines = lines;
    let merged = null;
    try { merged = safeUnion([...found.values()]); } catch (e) { /* 미리보기만 못 그림 */ }
    this.preview = merged; this.draw();
    const a = merged ? turf.area(merged) : 0;
    this.say(`끝 필지 ${this.edges.length}개(${this.edges.map(e => esc(e.no)).join(', ')}) → 필지 ${found.size}개 · 약 ${fmt(a)}㎡. 더 누르거나 [이대로 구역 만들기]. 잘못 누른 끝 필지는 다시 누르면 빠집니다.`);
  },
  clearLayer() { if (this.layer) { this.layer.remove(); this.layer = null; } },
  draw() {
    this.clearLayer(); const m = MapView.map; if (!m) return;
    const g = L.layerGroup().addTo(m); this.layer = g;
    if (this.rep) L.geoJSON(this.rep, { style: { color: '#c8322b', weight: 3, fillOpacity: 0.25 }, interactive: false }).addTo(g);
    if (this.preview) L.geoJSON(this.preview, { style: { color: '#2563eb', weight: 2, dashArray: '6 4', fillOpacity: 0.08 }, interactive: false }).addTo(g);
    if (this.ringGeo && this.preview) L.geoJSON(this.ringGeo, { style: { color: '#555', weight: 1, dashArray: '2 4', fill: false }, interactive: false }).addTo(g);
    (this.lines || []).forEach(l => L.geoJSON(l, { style: { color: '#c8322b', weight: 1.5, dashArray: '3 4' }, interactive: false }).addTo(g));
    this.edges.forEach((e, i) => {
      L.geoJSON(e.f, { style: { color: '#2563eb', weight: 3, fillOpacity: 0.2 }, interactive: false }).addTo(g);
      L.marker([e.pt[1], e.pt[0]], { interactive: false, icon: L.divIcon({ className: '', html: `<div style="background:#2563eb;color:#fff;border-radius:10px;padding:0 6px;font:12px sans-serif;white-space:nowrap">${i + 1} ${esc(e.no)}</div>` }) }).addTo(g);
    });
  },
  // 미리 본 구역으로 구역계·조서 만들기(도로 잇기·갇힌 필지 등 고급 설정 그대로)
  async edgeMake() {
    if (!this.found || !this.found.found.size) { this.say('끝 필지를 하나 이상 누르세요.'); return; }
    if (S.area.geojson && !(await askYes('지금 구역계를 끝 지번으로 둘러싼 구역으로 바꿀까요?\n[취소](↶)로 되돌릴 수 있습니다.', '바꾸기', '그대로 두기'))) return;
    MapView.remember('끝 지번으로 구역 만들기');
    const r = this.found, ring = this.ringGeo;
    this.edgeOn = false; this.clearLayer();
    await MapView.buildZone(r.found, r.report, { fillHoles: $('#optFillHoles') ? $('#optFillHoles').checked : true, bridge: $('#optBridge') ? $('#optBridge').checked : true, edgeRoad: ($('#optEdgeRoad') || {}).value || 'none', boundary: r.boundary }, `끝 지번 ${this.edges.length}개로 둘러싼 필지 ${r.found.size}개 → `);
    S.area.roughGeo = ring; App.persist();
    this.edges = []; this.lines = []; this._boxKey = null; this.preview = null; this.ringGeo = null; Tabs.area.refresh();
  },
};
