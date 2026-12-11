// 대지·도로 자르기(LotCut) — 필지를 골라 확대하고 끝점(필지 꼭짓점)에 붙는 선을 그어 나눈 뒤 구역에 넣을 조각을 고름(roadcut.js에서 나눔, 2026-12-11)
'use strict';

// 대지 자르기 (따로 쓰는 기능): 필지를 골라 크게 확대한 뒤 선을 그어 나누고, 구역에 넣을 조각을 고름.
// 대지는 필지 경계대로가 원칙이므로 일부러 쓸 때만 동작하고, 자른 필지는 "분할 측량 필요"로 표시.
const LotCut = {
  waiting: false, lineHandler: null, f: null, pieces: [], layer: null, panel: null,
  COLORS: ['#2563eb', '#16a34a', '#9333ea', '#ea580c', '#0891b2', '#be123c'],

  start() {
    if (!MapView.map) return;
    if (!S.area.geojson) { $('#jibunMsg').textContent = '먼저 구역계를 만들어 주세요.'; return; }
    if (typeof RoadCut !== 'undefined') RoadCut.stop();
    this.stop();
    if (MapView.picking) MapView.setPicking(false);
    this.zoneMode = false;
    this.waiting = true;
    MapView.map.getContainer().classList.add('picking');
    this.ensurePanel();
    this.panel.innerHTML = `<div class="rc-head"><b>대지 자르기</b> · 자를 필지를 지도에서 누르세요. <span class="muted">필지는 크게 확대되어 보입니다.</span></div>
      <div class="rc-nav"><button type="button" data-a="cancel">취소</button></div>`;
    this.bindNav();
    $('#map').scrollIntoView({ behavior: 'smooth', block: 'center' });
  },

  // 구역 잘라내기(2026-12-11 사용자 '왼쪽의 튀어나온 도로를 잘라내고 싶다'): 필지를 고르지 않고 지금 구역을 끝점→끝점 선으로 나눠
  //  남길 조각을 고름(기본 = 가장 큰 조각) → 잘려 나간 필지는 조서에서 빼거나 편입 면적을 줄임
  startZone() {
    if (!MapView.map) return;
    if (!S.area.geojson) { $('#jibunMsg').textContent = '먼저 구역계를 만들어 주세요.'; return; }
    if (typeof RoadCut !== 'undefined') RoadCut.stop();
    this.stop();
    if (MapView.picking) MapView.setPicking(false);
    this.ensurePanel();
    this.zoneMode = true;
    const z = S.area.geojson;
    this.f = z.type === 'Feature' ? z : turf.feature(z.geometry || z);
    this.sp = { no: '구역', jimok: '' }; this.A = turf.area(this.f);
    this.drawLine();
    $('#map').scrollIntoView({ behavior: 'smooth', block: 'center' });
  },

  ensurePanel() {
    if (this.panel) return;
    this.panel = L.DomUtil.create('div', 'roadcut-panel', MapView.map.getContainer());
    L.DomEvent.disableClickPropagation(this.panel);
    L.DomEvent.disableScrollPropagation(this.panel);
    this.layer = L.layerGroup().addTo(MapView.map);
  },

  bindNav() {
    this.panel.querySelectorAll('[data-a]').forEach(b => {
      b.onclick = () => {
        const a = b.dataset.a;
        if (a === 'cancel') this.stop();
        else if (a === 'redraw') this.drawLine();
        else if (a === 'apply') this.apply();
        else if (a === 'other' || a === 'lot') this.start();
        else if (a === 'zone') this.startZone();
      };
    });
  },

  async onPick(latlng) {
    this.waiting = false;
    MapView.map.getContainer().classList.remove('picking');
    this.panel.innerHTML = '<div class="rc-head">필지를 불러오는 중…</div>';
    let f;
    try { f = await VWorld.parcelAt(latlng.lat, latlng.lng); } catch (e) { f = null; }
    if (!f) { this.panel.innerHTML = '<div class="rc-head">필지를 찾지 못했습니다.</div><div class="rc-nav"><button type="button" data-a="other">다시 고르기</button><button type="button" data-a="cancel">취소</button></div>'; this.bindNav(); return; }
    this.f = f;
    this.sp = splitJibun(f.properties.jibun);
    this.A = turf.area(f);
    const b = L.geoJSON(f).getBounds();
    MapView.map.fitBounds(b, { padding: [70, 70], maxZoom: 21 });
    if (this.A < (num(S.criteria.smallLot) || 90) && MapView.map.getZoom() < 20) MapView.map.setView(b.getCenter(), 20);
    this.drawLine();
  },

  drawLine() {
    this.pieces = [];
    this.layer.clearLayers();
    L.geoJSON(S.area.geojson, { style: { color: '#d9480f', weight: 2, dashArray: '6 5', fill: false }, interactive: false }).addTo(this.layer);
    L.geoJSON(this.f, { style: { color: '#111', weight: 3, dashArray: '8 5', fillOpacity: 0.05 }, interactive: false })
      .bindTooltip(`${this.sp.no} ${this.sp.jimok} · ${fmt(this.A, 1)}㎡`, { permanent: true, direction: 'top', className: 'rc-label' }).addTo(this.layer);
    this.panel.innerHTML = this.zoneMode ? `<div class="rc-head"><b>구역 잘라내기</b> <span class="muted">지금 구역 ${fmt(this.A)}㎡</span></div>
      <p class="rc-note">잘라낼 부분(튀어나온 도로 등)을 <b>가로질러 끝점에서 끝점까지</b> 선을 그으세요. 빨간 동그라미(필지 끝점) 가까이 누르면 그 점에 딱 붙습니다. 마지막 점을 한 번 더 누르거나 [선 끝내기]를 누르면 구역이 조각으로 나뉘고, 남길 조각을 고릅니다.</p>
      <div class="rc-nav"><button type="button" data-a="lot">필지 일부만 넣기로</button><button type="button" data-a="cancel">취소</button></div>` : `<div class="rc-head"><b>대지 자르기</b> · ${esc(this.sp.no)} <span class="muted">${esc(this.sp.jimok)} · ${fmt(this.A, 1)}㎡</span></div>
      <p class="rc-note">구역에 넣을 경계를 따라 <b>끝점에서 끝점까지</b> 선을 그으세요(도로는 넣을 쪽 끝점을, 대지는 필지를 가로지르게). 빨간 동그라미(필지 끝점) 가까이 누르면 그 점에 딱 붙습니다. 점을 차례로 누르고 마지막 점을 한 번 더 누르면 끝납니다. 선과 지금 구역 사이에 갇힌 부분이 구역에 들어갑니다.</p>
      <div class="rc-nav"><button type="button" data-a="other">다른 필지</button><button type="button" data-a="cancel">취소</button></div>`;
    this.bindNav();
    this.endLine(true);
    this.newLine();
    this.loadEnds();
  },
  // 선 긋기 — 찍은 점이 가까운 끝점(이 필지·이웃 필지 꼭짓점, 화면 14px 안)에 붙음(2026-12-11 사용자 '끝점 찾아서 찍어서 자르기')
  // 선 긋기를 직접 처리(Leaflet.draw는 터치 화면 컴퓨터에서 점이 안 찍히는 일이 있어 2026-12-11 바꿈) — 누를 때마다 점(끝점에 붙음),
  //  마지막 점을 한 번 더 누르거나 [선 끝내기]로 끝, [점 하나 지우기]
  newLine() {
    const m = MapView.map;
    this.pts = []; this.lineHandler = { disable: () => this.endLine(true) };
    m.doubleClickZoom.disable(); m.getContainer().classList.add('picking');
    if (!this._lc) { this._lc = e => this.addPt(e.latlng); this._lm = e => this.movePt(e.latlng); }
    m.on('click', this._lc); m.on('mousemove', this._lm);
    this.drawPts();
  },
  endLine(cancel) {
    const m = MapView.map; if (!m) return;
    m.off('click', this._lc); m.off('mousemove', this._lm); m.doubleClickZoom.enable();
    if (this.tmp) { this.tmp.remove(); this.tmp = null; }
    if (this.lineHandler && cancel) this.lineHandler = null;
  },
  addPt(ll) {
    const p = this.snap(ll), last = this.pts[this.pts.length - 1], m = MapView.map;
    if (last && m.latLngToContainerPoint(last).distanceTo(m.latLngToContainerPoint(p)) < 6) { this.finishLine(); return; }   // 마지막 점 다시 누름 = 끝
    this.pts.push(p); this.drawPts();
  },
  movePt(ll) { this._hover = this.snap(ll); this.drawPts(true); },
  finishLine() {
    if (this.pts.length < 2) { const n = this.panel && this.panel.querySelector('.rc-note'); if (n) n.innerHTML = '<b class="warn">점을 두 개 이상 찍으세요.</b>'; return; }
    const pts = this.pts.slice(); this.endLine(true);
    this.onLine(L.polyline(pts));
  },
  undoPt() { this.pts.pop(); this.drawPts(); },
  drawPts(hoverOnly) {
    const m = MapView.map; if (!m) return;
    if (this.tmp) this.tmp.remove();
    const g = L.layerGroup().addTo(m); this.tmp = g;
    const all = this._hover && this.pts.length ? [...this.pts, this._hover] : this.pts;
    if (all.length > 1) L.polyline(all, { color: '#dc2626', weight: 3, dashArray: this._hover ? '6 4' : null, interactive: false }).addTo(g);
    this.pts.forEach((p, i) => L.circleMarker(p, { radius: 5, color: '#dc2626', weight: 2, fillColor: i ? '#dc2626' : '#fff', fillOpacity: 1, interactive: false }).addTo(g));
    if (this._hover) L.circleMarker(this._hover, { radius: 7, color: '#2563eb', weight: 2, fill: false, interactive: false }).addTo(g);
    if (!hoverOnly && this.panel) {
      let nav = this.panel.querySelector('.rc-line');
      if (!nav) { nav = document.createElement('div'); nav.className = 'rc-nav rc-line'; const n = this.panel.querySelector('.rc-note'); if (n) n.after(nav); else this.panel.append(nav); }
      nav.innerHTML = `<span class="muted">찍은 점 ${this.pts.length}개</span><button type="button" data-l="undo"${this.pts.length ? '' : ' disabled'}>점 하나 지우기</button><button type="button" data-l="end" class="primary"${this.pts.length > 1 ? '' : ' disabled'}>선 끝내기</button>`;
      nav.querySelector('[data-l="undo"]').onclick = () => this.undoPt();
      nav.querySelector('[data-l="end"]').onclick = () => this.finishLine();
    }
  },
  snap(ll) {
    const m = MapView.map, p = m.latLngToContainerPoint(ll);
    let best = null, bd = 14;
    (this.ends || []).forEach(c => { const q = m.latLngToContainerPoint([c[1], c[0]]), d = p.distanceTo(q); if (d < bd) { bd = d; best = c; } });
    return best ? L.latLng(best[1], best[0]) : ll;
  },
  async loadEnds() {
    const f = this.f, own = turf.coordAll(f);
    this.ends = own.slice();
    this.drawEnds();
    try {
      const vb = MapView.map.getBounds();
      const b = this.zoneMode ? [vb.getWest(), vb.getSouth(), vb.getEast(), vb.getNorth()] : turf.bbox(turf.buffer(f, 0.02, { units: 'kilometers' }));
      const fs = await VWorld.dataAll('LP_PA_CBND_BUBUN', `BOX(${b.join(',')})`, 5);
      if (this.f !== f) return;
      const pts = [];
      fs.forEach(g => { if (g.geometry) turf.coordAll(g).forEach(c => { if (c[0] >= b[0] && c[0] <= b[2] && c[1] >= b[1] && c[1] <= b[3]) pts.push(c); }); });
      const seen = new Set(), key = c => c[0].toFixed(7) + ',' + c[1].toFixed(7);
      this.ends = [...own, ...pts].filter(c => { const k = key(c); if (seen.has(k)) return false; seen.add(k); return true; });
      this.drawEnds();
    } catch (e) { /* 이웃 필지를 못 받으면 이 필지 꼭짓점만 */ }
  },
  drawEnds() {
    if (this.endLayer) this.endLayer.remove();
    if (!MapView.map || !this.layer) return;
    this.endLayer = L.layerGroup((this.ends || []).map(c => L.circleMarker([c[1], c[0]], { radius: 3.5, color: '#dc2626', weight: 1.5, fillColor: '#fff', fillOpacity: 1, interactive: false }))).addTo(MapView.map);
  },

  onLine(layer) {
    this.endLine(true);
    let line = layer.toGeoJSON(false);
    // 선 양 끝을 3m씩 늘려, 경계선 위에서 끝나도 확실히 가로지르게
    const c = line.geometry.coordinates;
    if (c.length >= 2) {
      const ext = (a, b) => turf.destination(turf.point(a), 0.003, turf.bearing(turf.point(b), turf.point(a)), { units: 'kilometers' }).geometry.coordinates;
      c[0] = ext(c[0], c[1]);
      c[c.length - 1] = ext(c[c.length - 1], c[c.length - 2]);
    }
    // ① 선이 필지(구역)를 가로지르면 그 선으로 나눔
    let rest = null;
    try { rest = turf.difference(this.f, turf.buffer(line, 0.005, { units: 'meters' })); } catch (e) { rest = null; }
    const g = rest && rest.geometry;
    const polys = !g ? [] : (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
    const pieces = polys.map(p => turf.polygon(p)).filter(p => turf.area(p) >= 0.05);
    if (this.zoneMode) {
      if (pieces.length < 2) { this.panel.querySelector('.rc-note').innerHTML = '<b class="warn">선이 구역을 잘라 나누지 못했습니다.</b> 잘라낼 부분을 가로질러 끝점에서 끝점까지 다시 그어 주세요.'; this.newLine(); return; }
      // 선에 닿은 조각 중 가장 큰 것만 남기고 나머지는 잘라냄(선과 상관없는 떨어진 덩어리는 그대로 남김)
      const lb = turf.buffer(line, 0.03, { units: 'meters' }), touch = p => { try { return turf.booleanIntersects(p, lb); } catch (e) { return true; } };
      const hit = pieces.filter(touch), big = hit.reduce((a, p) => (!a || turf.area(p) > turf.area(a) ? p : a), null);
      this.pieces = pieces.map((p, k) => ({ p, area: turf.area(p), on: p === big || !hit.includes(p), color: this.COLORS[k % this.COLORS.length], line }));
      this.cutLine = line;
      if (this.endLayer) { this.endLayer.remove(); this.endLayer = null; }
      this.renderPieces(); return;
    }
    // ② 못 가로지르면(긴·빗 모양 경계 도로) 끝점→끝점 선과 지금 구역(이 필지 뺀 것) 경계 사이에 갇힌 부분 = 넣을 조각
    if (pieces.length < 2) { const bay = this.enclosed(layer.toGeoJSON(false)); if (bay) { this.bayPieces(bay, line); return; } }
    // 지금 구역과 더 많이 겹치는 조각을 기본으로 넣음
    const zone = S.area.geojson;
    this.pieces = pieces.map((p, k) => {
      let inZ = 0;
      try { const x = turf.intersect(p, zone); inZ = x ? turf.area(x) / turf.area(p) : 0; } catch (e) { inZ = 0; }
      return { p, area: turf.area(p), on: inZ >= 0.5, color: this.COLORS[k % this.COLORS.length], line };
    });
    this.cutLine = line;
    if (this.endLayer) { this.endLayer.remove(); this.endLayer = null; }
    this.renderPieces();
  },

  // 선 양 끝을 구역 경계(이 필지 뺀 것)의 가장 가까운 점에 이어 닫고, 구역과 선 사이에 갇힌 땅 중 이 필지 부분
  enclosed(raw) {
    try {
      const f = this.f, zone = S.area.geojson; if (!zone) return null;
      const rest = turf.difference(zone, f); if (!rest) return null;
      const outline = turf.polygonToLine(rest), lines = outline.type === 'FeatureCollection' ? outline.features : [outline];
      const near = pt => { let best = null; lines.forEach(l => { const q = turf.nearestPointOnLine(l, turf.point(pt), { units: 'meters' }); if (!best || q.properties.dist < best.properties.dist) best = q; }); return best; };
      const c = raw.geometry.coordinates.slice(); if (c.length < 2) return null;
      const a = near(c[0]), b = near(c[c.length - 1]);
      if (!a || !b || a.properties.dist > 60 || b.properties.dist > 60) return null;
      const closed = turf.lineString([a.geometry.coordinates, ...c, b.geometry.coordinates]);
      const u = turf.union(turf.feature(rest.geometry), turf.buffer(closed, 0.05, { units: 'meters' }));
      const g = u.geometry, polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
      const holes = []; polys.forEach(p => p.slice(1).forEach(h => { if (h.length >= 4) holes.push(turf.polygon([h])); }));
      if (!holes.length) return null;
      let inPart = null;
      holes.forEach(h => { let x = null; try { x = turf.intersect(f, turf.buffer(h, 0.06, { units: 'meters' })); } catch (e) { x = null; } if (x && turf.area(x) >= 1) inPart = inPart ? turf.union(inPart, x) : x; });
      if (!inPart || turf.area(inPart) >= turf.area(f) - 0.5) return null;
      return { inPart, closed };
    } catch (e) { return null; }
  },
  bayPieces(bay, line) {
    let out = null;
    try { out = turf.difference(this.f, bay.inPart); } catch (e) { out = null; }
    const parts = [{ p: bay.inPart, on: true }];
    if (out) { const g = out.geometry; (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).forEach(c => { const p = turf.polygon(c); if (turf.area(p) >= 0.5) parts.push({ p, on: false }); }); }
    this.pieces = parts.map((x, k) => ({ p: x.p, area: turf.area(x.p), on: x.on, color: this.COLORS[k % this.COLORS.length], line }));
    this.cutLine = bay.closed;
    if (this.endLayer) { this.endLayer.remove(); this.endLayer = null; }
    this.renderPieces();
  },

  renderPieces() {
    this.layer.clearLayers();
    L.geoJSON(S.area.geojson, { style: { color: '#d9480f', weight: 2, dashArray: '6 5', fill: false }, interactive: false }).addTo(this.layer);
    this.pieces.forEach((x, k) => {
      if (!MapView.map.getPane('cutPane')) MapView.map.createPane('cutPane').style.zIndex = 450;   // 필지 누르기 칸(410) 위에 — 덩어리를 눌러 고를 수 있게
      L.geoJSON(x.p, { pane: 'cutPane', style: { color: x.color, weight: 2, fillColor: x.color, fillOpacity: x.on ? 0.5 : 0.08, dashArray: x.on ? null : '4 4' } })
        .bindTooltip(`조각 ${k + 1} · ${fmt(x.area, 1)}㎡ · <b>${x.on ? '포함' : '제외'}</b>`, { permanent: true, direction: 'center', className: 'rc-label' })
        .on('click', e => { L.DomEvent.stop(e); this.askPiece(x, k, e.latlng); })
        .addTo(this.layer).bringToFront();   // 구역 그림 위로(아래 깔리면 눌러도 안 잡힘)
    });
    L.geoJSON(this.cutLine, { style: { color: '#dc2626', weight: 2 }, interactive: false }).addTo(this.layer);
    const inA = this.pieces.filter(x => x.on).reduce((a, x) => a + x.area, 0);
    if (this.zoneMode) {
      this.panel.innerHTML = `<div class="rc-head"><b>구역 잘라내기</b> <span class="muted">지금 구역 ${fmt(this.A)}㎡</span></div>
      <div class="rc-opts">${this.pieces.map((x, k) => `<button type="button" data-p="${k}" class="${x.on ? 'on' : ''}" style="border-color:${x.color}">조각 ${k + 1} ${x.on ? '– 포함' : '– 제외'}<small>${fmt(x.area, 1)}㎡</small></button>`).join('')}</div>
      <p class="rc-note">지도에서 덩어리를 누르면 [구역에 포함]/[제외]를 고를 수 있습니다(아래 버튼을 눌러도 바뀝니다). 진하게 칠한 조각이 구역으로 남습니다 – 남는 구역 <b>${fmt(inA, 1)}㎡</b>, 잘라내는 면적 ${fmt(this.A - inA, 1)}㎡</p>
      <div class="rc-nav"><button type="button" data-a="redraw">선 다시 긋기</button><button type="button" data-a="apply" class="primary"${inA ? '' : ' disabled'}>적용</button><button type="button" data-a="cancel">취소</button></div>`;
      this.panel.querySelectorAll('[data-p]').forEach(b => { b.onclick = () => { const x = this.pieces[+b.dataset.p]; x.on = !x.on; this.renderPieces(); }; });
      this.bindNav(); return;
    }
    this.panel.innerHTML = `<div class="rc-head"><b>대지 자르기</b> · ${esc(this.sp.no)} <span class="muted">${esc(this.sp.jimok)} · ${fmt(this.A, 1)}㎡</span>
        <span class="rc-small">대지를 자르면 분할 측량이 필요합니다</span></div>
      <div class="rc-opts">${this.pieces.map((x, k) => `<button type="button" data-p="${k}" class="${x.on ? 'on' : ''}" style="border-color:${x.color}">조각 ${k + 1} ${x.on ? '– 포함' : '– 제외'}<small>${fmt(x.area, 1)}㎡</small></button>`).join('')}</div>
      <p class="rc-note">지도에서 덩어리를 누르면 [구역에 포함]/[제외]를 고를 수 있습니다(아래 버튼을 눌러도 바뀝니다). 진하게 칠한 조각이 구역에 들어갑니다 – 편입 <b>${fmt(inA, 1)}㎡</b> / 전체 ${fmt(this.A, 1)}㎡</p>
      <div class="rc-nav"><button type="button" data-a="redraw">선 다시 긋기</button><button type="button" data-a="apply" class="primary">적용</button><button type="button" data-a="other">다른 필지</button><button type="button" data-a="cancel">취소</button></div>`;
    this.panel.querySelectorAll('[data-p]').forEach(b => { b.onclick = () => { const x = this.pieces[+b.dataset.p]; x.on = !x.on; this.renderPieces(); }; });
    this.bindNav();
  },

  async apply() {
    if (this.zoneMode) return this.applyZone();
    const f = this.f, pnu = f.properties.pnu, on = this.pieces.filter(x => x.on);
    let z = S.area.geojson;
    try { z = turf.difference(z, f) || null; }
    catch (e) { try { z = turf.difference(turf.truncate(z, { precision: 7 }), turf.truncate(f, { precision: 7 })) || null; } catch (e2) { /* 그대로 */ } }
    const keep = on.length ? safeUnion(on.map(x => x.p)) : null;
    let merged = [z, keep].filter(Boolean);
    merged = merged.length ? safeUnion(merged) : null;
    if (merged) {
      // 자르면서 생긴 10㎡ 미만 틈은 메우고 5㎡ 미만 부스러기는 뺌
      const g = merged.geometry;
      const fill = p => [p[0], ...p.slice(1).filter(h => turf.area(turf.polygon([h])) >= 10)];
      const polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map(fill).filter(p => turf.area(turf.polygon(p)) >= 5);
      merged = polys.length === 1 ? turf.polygon(polys[0]) : turf.multiPolygon(polys);
    }
    const inSync = !(Tabs.survey && Tabs.survey.stale());   // 자르기 전 조서가 구역과 맞았으면, 아래에서 조서를 직접 고치므로 자른 뒤에도 맞음
    MapView.items.clearLayers();
    if (merged) L.geoJSON(merged, { style: ZONE_STYLE }).eachLayer(l => MapView.items.addLayer(l));
    MapView.save();
    if (inSync && S.area.geojson) S.area.importedKey = zoneKey(S.area.geojson);

    // 토지조서: 편입 조각 면적으로, 건축물은 편입 조각 위에 있는 것만
    const had = S.lands.findIndex(l => l.pnu === pnu);
    if (had >= 0) S.lands.splice(had, 1);
    const r1 = x => Math.round(x * 10) / 10;
    const inA = on.reduce((a, x) => a + x.area, 0);
    const ptIn = (bf, poly) => { try { return turf.booleanPointInPolygon(turf.pointOnFeature(bf), poly); } catch (e) { return false; } };
    if (keep) {
      const land = landFromFeature(f, inA);   // 조서 면적 = 대장 면적 × 편입비율 (아래 fillLedger)
      const road = /^도/.test(this.sp.jimok || '');   // 도로 필지는 분할 측량 없이 고시 경계로 쓸 수 있음
      land.partial = true; land.cutBy = road ? '도로 일부 편입(끝점 선)' : '대지 자르기 – 분할 측량 필요'; land.splitNeeded = !road; land.geom = keep.geometry;
      S.lands.push(land);
      MapView.fillLedger([land]).then(() => App.update(true));
      if (had < 0) {
        try {
          const bs = (await VWorld.dataPage('LT_C_BLDGINFO', `BOX(${turf.bbox(f).join(',')})`, 1, 50)).features.filter(bf => ptIn(bf, f));
          bs.forEach(bf => S.buildings.push(buildingFromFeature(bf, this.sp.no, pnu)));
        } catch (e) { /* 건축물 없이 */ }
      }
    } else {
      S.buildings = S.buildings.filter(b => !(b.auto && b.pnu === pnu));
    }
    const row = { input: '', result: '경계 정리', jibun: this.sp.no, jimok: this.sp.jimok, area: r1(inA), note: keep ? `대지 자르기 – 일부 편입 (전체 ${fmt(this.A, 1)}㎡), 분할 측량 필요` : '대지 자르기 – 구역에서 뺌' };
    MapView.showReport([row, ...(MapView.lastReport || []).filter(r => r.jibun !== this.sp.no)]);
    MapView.drawParcels();
    sortByJibun();
    $('#jibunMsg').innerHTML = `${esc(this.sp.no)} 필지를 잘라 <b>${fmt(inA, 1)}㎡</b>(전체 ${fmt(this.A, 1)}㎡)를 구역에 넣었습니다. 구역 면적 <b>${fmt(S.area.drawnArea)}㎡</b>. ${/^도/.test(this.sp.jimok || '') ? '도로 필지라 분할 측량 없이 고시 경계로 쓸 수 있습니다.' : '토지조서에 "분할 측량 필요"로 표시했습니다.'}`
      + (keep && S.buildings.some(b => b.pnu === pnu) ? ' 이 필지의 건축물은 조서에 그대로 두었으니, 뺀 쪽에 있는 건물은 건축물조서에서 직접 지워 주세요.' : '');
    this.stop();
  },

  // 덩어리를 누르면 그 자리에 [포함]/[제외]를 물음(2026-12-11 사용자 '끝점을 찍고 그다음 클릭하는 덩어리를 포함일지 아닐지 선택')
  askPiece(x, k, ll) {
    const box = document.createElement('div'); box.className = 'rc-ask';
    box.innerHTML = `<b>조각 ${k + 1}</b> · ${fmt(x.area, 1)}㎡<br><button type="button" data-v="1" class="${x.on ? 'on' : ''}">구역에 포함</button> <button type="button" data-v="0" class="${x.on ? '' : 'on'}">제외</button>`;
    const pop = L.popup({ closeButton: false, autoClose: true, className: 'rc-pop' }).setLatLng(ll).setContent(box).openOn(MapView.map);
    box.querySelectorAll('[data-v]').forEach(b => { b.onclick = ev => { L.DomEvent.stop(ev); x.on = b.dataset.v === '1'; MapView.map.closePopup(pop); this.renderPieces(); }; });
  },

  async applyZone() {
    const keep = this.pieces.filter(x => x.on); if (!keep.length) return;
    const old = this.f, nz = safeUnion(keep.map(x => x.p));
    let cut = null; try { cut = turf.difference(old, nz); } catch (e) { cut = null; }
    MapView.remember('구역 잘라내기');
    const inSync = !(Tabs.survey && Tabs.survey.stale());
    MapView.items.clearLayers();
    L.geoJSON(nz, { style: ZONE_STYLE }).eachLayer(l => MapView.items.addLayer(l));
    MapView.save();
    // 토지조서: 잘린 쪽에 걸친 필지는 남는 구역 안 면적으로 줄이고, 다 잘려 나가면 뺌(건축물도)
    let out = 0, part = 0;
    if (cut && turf.area(cut) > 0.5) {
      let fs = [];
      try { fs = await VWorld.dataAll('LP_PA_CBND_BUBUN', `BOX(${turf.bbox(cut).join(',')})`, 10); } catch (e) { fs = []; }
      const r1 = x => Math.round(x * 10) / 10;
      fs.forEach(f => {
        const pnu = f.properties && f.properties.pnu, i = S.lands.findIndex(l => l.pnu === pnu); if (i < 0 || !f.geometry) return;
        let hit = null; try { hit = turf.intersect(f, cut); } catch (e) { hit = null; }
        if (!hit || turf.area(hit) < 0.5) return;
        let inA = 0; try { const x = turf.intersect(f, nz); inA = x ? turf.area(x) : 0; } catch (e) { inA = 0; }
        const l = S.lands[i];
        if (inA < 0.5) { S.lands.splice(i, 1); S.buildings = S.buildings.filter(b => !(b.auto && b.pnu === pnu)); out++; return; }
        const whole = num(l.wholeArea) || num(l.ledgerArea) || num(l.cadArea) || turf.area(f);
        const road = /^도/.test(l.jimok || '');
        l.area = r1(whole * Math.min(1, inA / turf.area(f))); l.partial = true; l.splitNeeded = !road;
        l.cutBy = road ? '도로 일부 편입(구역 잘라내기)' : '구역 잘라내기 – 분할 측량 필요';
        try { const x = turf.intersect(f, nz); if (x) l.geom = x.geometry; } catch (e) { /* 도형 없이 */ }
        part++;
      });
    }
    if (inSync && S.area.geojson) S.area.importedKey = zoneKey(S.area.geojson);
    App.update(true); App.persist();
    this.stop();
    const m = $('#jibunMsg');
    if (m) m.innerHTML = `구역을 잘라 <b>${fmt(turf.area(old) - turf.area(nz), 1)}㎡</b>를 뺐습니다. 구역 면적 <b>${fmt(S.area.drawnArea)}㎡</b>. 토지조서: 뺀 필지 ${out}개 · 편입 면적을 줄인 필지 ${part}개. 되돌리려면 [취소](↶).`;
  },

  stop() {
    this.waiting = false;
    if (this.lineHandler) { this.lineHandler.disable(); this.lineHandler = null; }
    if (MapView.map) MapView.map.getContainer().classList.toggle('picking', !!MapView.picking);
    if (this.layer) { this.layer.remove(); this.layer = null; }
    if (this.endLayer) { this.endLayer.remove(); this.endLayer = null; }
    if (this.panel) { this.panel.remove(); this.panel = null; }
  },
};

