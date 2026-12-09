// 구역계 키우기 — 대표 지번 필지에서 시작해 지번·필지를 하나씩 넣고, 떨어진 필지는 사이 필지로 이어 구역계를 키움(사업성 2단계)
//  2026-12-10 사용자 요구: '대표지번이 있으면 대표지번 위치만 구역계에서 먼저 띄워 주고, 사용자가 지번을 하나씩 추가할 때
//  대표지번에서 그 지번을 포함하도록 구역계를 설정해 가는 과정이어야지'
//  · startFromRep(): 대표 지번 필지 하나로 구역 → 필지 넣고 빼기 켬
//  · addJibuns('521-3, 522-1'): 지번으로 찾아 넣음(기준 동 = 대표 지번의 동)
//  · join(f): 넣은 필지가 구역과 떨어져 있으면 가장 가까운 두 점을 잇는 3m 띠에 걸린 필지를 '사이 필지'로 보여 주고 같이 넣을지 물음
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
};
