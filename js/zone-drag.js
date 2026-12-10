// 마우스로 감싸 구역 잡기(ZoneDrag) — 대표 지번 근처에서 시작해 사각·원으로 끌어 필지를 한꺼번에 넣고/빼고, 한 번 누르면 그 필지 하나 넣기·빼기, [이대로 구역 만들기]로 구역계·조서
// 2026-12-11 사용자 요구: '대표지번 인근으로 들어가 → 마우스 드래그로 대략 다 포함 → 지번 찍기로 보완·짤린 필지 정리' 순서, 드래그 모양은 원·사각 중 고름
const ZoneDrag = {
  on: false, shape: 'rect', op: 'add', pan: false, found: null, preview: null, layer: null, temp: null, _down: null, _seq: 0,
  RATIO: 0.5,   // 감싼 모양 안에 필지 면적이 이만큼 들어가야 넣기·빼기

  // 대표 지번 필지로 지도를 옮김(구역이 없을 때 처음 들어가는 곳)
  async goRep() {
    const pp = Tabs.area.parcelParts(), m = MapView.map;
    if (!pp || !m) return null;
    try {
      const { found } = await ZoneKit.findByJibuns([pp.jibun], pp.base, () => {});
      const f = [...new Map(found).values()].find(x => x && x.geometry);
      if (f) { m.fitBounds(L.geoJSON(f).getBounds(), { maxZoom: 17 }); m.setZoom(Math.min(m.getZoom(), 17)); return f; }
    } catch (e) { /* 대표 지번을 못 찾으면 지도 위치 그대로 */ }
    const pt = S.meta.addrPt; if (pt) m.setView([pt[1], pt[0]], 17);
    return null;
  },

  async start() {
    if (typeof ZoneGrow !== 'undefined' && ZoneGrow.edgeOn) ZoneGrow.edgeStop();
    MapView.setPicking(false);
    this.found = new Map(); this.rep = null;
    let keep = false;
    if (S.area.geojson) keep = await askYes(`지금 구역(${fmt(turf.area(S.area.geojson))}㎡)에 이어서 감쌀까요?\n[이어서 감싸기]는 지금 구역 필지에 더하고 빼며, [비우고 시작]은 대표 지번부터 새로 잡습니다. 어느 쪽이든 [취소](↶)로 되돌릴 수 있습니다.`, '이어서 감싸기', '비우고 시작');
    this.on = true; this.pan = false; this.op = 'add';
    this.hook();
    if (keep) {
      this.say('지금 구역의 필지를 불러오는 중…');
      try {
        const fs = await VWorld.dataAll('LP_PA_CBND_BUBUN', `BOX(${turf.bbox(S.area.geojson).join(',')})`, 20);
        const z = S.area.geojson.type === 'Feature' ? S.area.geojson : turf.feature(S.area.geojson);
        fs.forEach(f => { if (this.inside(f, z)) this.found.set(f.properties.pnu, f); });
      } catch (e) { /* 못 불러오면 빈 데서 시작 */ }
      try { MapView.map.fitBounds(L.geoJSON(S.area.geojson).getBounds()); } catch (e) { /* 무시 */ }
    } else {
      this.rep = await this.goRep();
      if (this.rep) this.found.set(this.rep.properties.pnu, this.rep);
    }
    this.redraw();
    this.say(`지도를 <b>${this.shape === 'rect' ? '사각형' : '원'}</b>으로 끌어 구역을 대략 감싸세요. 감싼 모양 안에 절반 이상 들어간 필지가 모두 들어갑니다. 한 번 누르면 그 필지 하나를 넣거나 뺍니다.`);
  },
  stop() {
    this.on = false; this.unhook(); this.clearLayer(); this.found = null; this.preview = null;
    Tabs.area.refresh();
  },
  say(t) { const m = $('#pickMsg') || $('#jibunMsg'); if (m) m.innerHTML = t; try { Tabs.area.zoneBar(); } catch (e) { /* 막대 없음 */ } },
  setShape(s) { this.shape = s; this.say(`${s === 'rect' ? '사각형' : '원'}으로 끌어 감싸세요.`); },
  setOp(o) { this.op = o; this.say(o === 'add' ? '끌어 감싼 필지를 <b>넣습니다</b>.' : '끌어 감싼 필지를 <b>뺍니다</b>.'); },
  setPan(p) { this.pan = p; const m = MapView.map; if (m) { if (p) m.dragging.enable(); else m.dragging.disable(); } this.say(p ? '지도를 끌어 옮기세요. 다 옮겼으면 [감싸기로 돌아가기].' : '지도를 끌어 구역을 감싸세요.'); },

  inside(f, shape) {
    try { const x = turf.intersect(f, shape); return !!x && turf.area(x) / turf.area(f) >= this.RATIO; } catch (e) { return false; }
  },

  // ---------- 마우스·손가락 ----------
  hook() {
    const m = MapView.map; if (!m) return;
    m.dragging.disable(); m.boxZoom.disable();
    const el = m.getContainer(); el.style.cursor = 'crosshair';
    this._pd = e => this.down(e); this._pm = e => this.move(e); this._pu = e => this.up(e);
    el.addEventListener('pointerdown', this._pd, true); el.addEventListener('pointermove', this._pm, true); el.addEventListener('pointerup', this._pu, true);
  },
  unhook() {
    const m = MapView.map; if (!m) return;
    m.dragging.enable(); m.boxZoom.enable();
    const el = m.getContainer(); el.style.cursor = '';
    if (this._pd) { el.removeEventListener('pointerdown', this._pd, true); el.removeEventListener('pointermove', this._pm, true); el.removeEventListener('pointerup', this._pu, true); }
    if (this.temp) { this.temp.remove(); this.temp = null; }
  },
  onMapUi(e) { return e.target.closest && e.target.closest('.leaflet-control, .leaflet-popup, .zone-bar, button, a, input, select'); },
  down(e) {
    if (this.pan || e.button !== 0 || this.onMapUi(e)) return;
    const m = MapView.map; this._down = { ll: m.mouseEventToLatLng(e), x: e.clientX, y: e.clientY };
    e.stopPropagation(); e.preventDefault();
    try { e.target.setPointerCapture(e.pointerId); } catch (er) { /* 무시 */ }
  },
  move(e) {
    if (!this._down) return;
    const m = MapView.map, ll = m.mouseEventToLatLng(e), a = this._down.ll;
    if (this.temp) this.temp.remove();
    const st = { color: this.op === 'add' ? '#2563eb' : '#c8322b', weight: 2, dashArray: '4 4', fillOpacity: 0.08, interactive: false };
    this.temp = this.shape === 'rect' ? L.rectangle(L.latLngBounds(a, ll), st).addTo(m) : L.circle(a, Object.assign({ radius: a.distanceTo(ll) }, st)).addTo(m);
    e.stopPropagation();
  },
  async up(e) {
    if (!this._down) return;
    const m = MapView.map, a = this._down.ll, b = m.mouseEventToLatLng(e), moved = Math.hypot(e.clientX - this._down.x, e.clientY - this._down.y);
    this._down = null; if (this.temp) { this.temp.remove(); this.temp = null; }
    e.stopPropagation();
    if (moved < 6) { await this.toggleAt(a); return; }   // 한 번 누름 = 필지 하나
    let shape;
    if (this.shape === 'rect') shape = turf.bboxPolygon([Math.min(a.lng, b.lng), Math.min(a.lat, b.lat), Math.max(a.lng, b.lng), Math.max(a.lat, b.lat)]);
    else { const r = a.distanceTo(b); if (r < 3) return; shape = turf.circle([a.lng, a.lat], r / 1000, { steps: 64, units: 'kilometers' }); }
    await this.apply(shape);
  },
  async toggleAt(ll) {
    const f = await VWorld.parcelAt(ll.lat, ll.lng);
    if (!f || !f.properties) { this.say('이 위치에서 필지를 찾지 못했습니다.'); return; }
    const k = f.properties.pnu, no = splitJibun(f.properties.jibun).no;
    if (this.found.has(k)) { this.found.delete(k); this.say(`${esc(no)}을(를) 뺐습니다.`); } else { this.found.set(k, f); this.say(`${esc(no)}을(를) 넣었습니다.`); }
    this.redraw();
  },
  async apply(shape) {
    const seq = ++this._seq;
    this.say('감싼 범위의 필지를 찾는 중…');
    let fs;
    try { fs = await VWorld.dataAll('LP_PA_CBND_BUBUN', `BOX(${turf.bbox(shape).join(',')})`, 20); }
    catch (e) { this.say('필지를 불러오지 못했습니다: ' + esc(e.message)); return; }
    if (seq !== this._seq) return;
    let n = 0;
    fs.forEach(f => {
      const k = f.properties && f.properties.pnu; if (!k || !f.geometry || !this.inside(f, shape)) return;
      if (this.op === 'add' && !this.found.has(k)) { this.found.set(k, f); n++; }
      if (this.op === 'remove' && this.found.has(k)) { this.found.delete(k); n++; }
    });
    this.redraw();
    this.say(`${this.op === 'add' ? '넣은' : '뺀'} 필지 ${n}개 → 지금 필지 ${this.found.size}개 · 약 ${fmt(this.preview ? turf.area(this.preview) : 0)}㎡. 더 감싸거나 [이대로 구역 만들기].`);
  },

  // ---------- 그림 ----------
  clearLayer() { if (this.layer) { this.layer.remove(); this.layer = null; } },
  redraw() {
    this.preview = null;
    try { if (this.found && this.found.size) this.preview = safeUnion([...this.found.values()]); } catch (e) { /* 미리보기만 못 그림 */ }
    this.clearLayer(); const m = MapView.map; if (!m) return;
    const g = L.layerGroup().addTo(m); this.layer = g;
    if (this.preview) L.geoJSON(this.preview, { style: { color: '#2563eb', weight: 2, dashArray: '6 4', fillColor: '#2563eb', fillOpacity: 0.12 }, interactive: false }).addTo(g);
    if (this.rep) L.geoJSON(this.rep, { style: { color: '#c8322b', weight: 3, fillOpacity: 0.25 }, interactive: false }).addTo(g);
    try { Tabs.area.zoneBar(); } catch (e) { /* 무시 */ }
  },

  // 지도 아래 막대(감싸기 중) — Tabs.area.zoneBar가 부름
  bar(bar) {
    const b = (id, t, on, tip) => `<button class="btn small${on ? ' on' : ''}" id="${id}"${tip ? ` title="${tip}"` : ''}>${t}</button>`;
    const a = this.preview ? turf.area(this.preview) : 0;
    bar.className = 'zone-bar';
    Tabs.area.setBar(bar, `<span class="zb-stat">마우스로 감싸기 · 필지 <b>${fmt(this.found ? this.found.size : 0)}</b>개${a ? ` · 약 <b>${fmt(a)}㎡</b>` : ''}</span><span class="zb-act">`
      + b('zdRect', '▭ 사각', this.shape === 'rect') + b('zdCircle', '◯ 원', this.shape === 'circle')
      + '<span class="note">|</span>' + b('zdAdd', '넣기', this.op === 'add') + b('zdRemove', '빼기', this.op === 'remove')
      + b('zdPan', this.pan ? '감싸기로 돌아가기' : '지도 옮기기', this.pan, '감싸는 동안에는 지도를 끌면 모양이 그려집니다. 지도를 옮기려면 누르세요(휠로 확대·축소는 언제나 됨)')
      + `<button class="btn small primary" id="zdMake"${this.found && this.found.size ? '' : ' disabled'}>이대로 구역 만들기</button>` + b('zdStop', '그만') + '</span>');
    const on = (id, fn) => { const x = $('#' + id); if (x) x.onclick = e => { e.preventDefault(); fn(); this.bar(bar); }; };
    on('zdRect', () => this.setShape('rect')); on('zdCircle', () => this.setShape('circle'));
    on('zdAdd', () => this.setOp('add')); on('zdRemove', () => this.setOp('remove'));
    on('zdPan', () => this.setPan(!this.pan));
    const mk = $('#zdMake'); if (mk) mk.onclick = () => this.make();
    const st = $('#zdStop'); if (st) st.onclick = () => this.stop();
  },

  // 감싼 필지로 구역계·조서 만들기(갇힌 필지·도로 잇기 등 설정 그대로) → 다음은 필지 넣고 빼기·경계 도로 정리로 다듬기
  async make() {
    if (!this.found || !this.found.size) { this.say('지도를 끌어 필지를 하나 이상 감싸세요.'); return; }
    MapView.remember('마우스로 감싸 구역 만들기');
    const found = this.found, report = [...found.values()].map(f => { const sp = splitJibun(f.properties.jibun); return { input: '', result: '포함', jibun: sp.no, jimok: sp.jimok, area: ZoneKit.area1 ? ZoneKit.area1(f) : turf.area(f), note: f === this.rep ? '대표 지번' : '감싸기' }; });
    this.on = false; this.unhook(); this.clearLayer();
    await MapView.buildZone(found, report, { fillHoles: $('#optFillHoles') ? $('#optFillHoles').checked : true, bridge: $('#optBridge') ? $('#optBridge').checked : true, edgeRoad: ($('#optEdgeRoad') || {}).value || 'none', boundary: new Map() }, `마우스로 감싼 필지 ${found.size}개 → `);
    S.area.roughGeo = null; App.persist();
    this.found = null; this.preview = null; Tabs.area.refresh();
    this.say('구역을 만들었습니다. 빠진 필지·더 들어간 필지는 [필지 더 넣기·빼기]나 [끝 지번 찍기]로, 경계에 걸친 도로·짤린 필지는 [경계 도로 정리]로 다듬으세요.');
  },
};
