// 마우스로 감싸 구역 잡기(js/zone-drag.js) — 사각·원으로 끌어 넣기·빼기, 한 번 눌러 필지 하나, [이대로 구역 만들기](2026-12-11)
//   node tools/ui-test/drag-ui.js  (브이월드 대신 가짜 5×5 격자 필지)
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = path.resolve(__dirname, '../..'), NM = __dirname + '/node_modules', PORT = 8784;
const MIME = { '.txt': 'text/plain', '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.css': 'text/css' };
const srv = http.createServer((q, s) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p); fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); s.end(); return; } s.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); s.end(d); }); }).listen(PORT);
const U = p => `http://localhost:${PORT}${p}`;
const LIB = [[/leaflet\.draw\.css/, 'leaflet-draw/dist/leaflet.draw.css'], [/leaflet\.draw\.js/, 'leaflet-draw/dist/leaflet.draw.js'], [/leaflet(\.min)?\.css/, 'leaflet/dist/leaflet.css'], [/leaflet(\.min)?\.js/, 'leaflet/dist/leaflet.js'], [/[Tt]urf/, '@turf/turf/turf.min.js']];
const ok = [], bad = [];
const check = (what, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) { ok.push(what); console.log('  ✔', what); } else { bad.push(what); console.log('  ✘', what, '기대', want, '실제', got); } };
(async () => {
  const br = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await br.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.route('**/*', r => { const u = r.request().url();
    if (/\/shared\/gate\.js/.test(u)) return r.fulfill({ contentType: 'application/javascript', body: '' });
    if (u.startsWith(U('/'))) return r.continue();
    for (const [re, to] of LIB) if (re.test(u) && fs.existsSync(NM + '/' + to)) return r.fulfill({ contentType: to.endsWith('.css') ? 'text/css' : 'application/javascript', body: fs.readFileSync(NM + '/' + to) });
    return r.fulfill({ status: 204, body: '' }); });
  const errs = []; const pg = await ctx.newPage(); pg.on('pageerror', e => errs.push(e.message));
  await pg.goto(U('/robots.txt'));
  await pg.evaluate(() => { localStorage.clear(); localStorage.setItem('jbs.project.v1', JSON.stringify({ name: '감싸기 시험' })); });
  await pg.goto(U('/')); await pg.waitForTimeout(2500);
  // 5×5 격자(한 칸 약 18×22m), 가운데 G22 = 대표 지번
  await pg.evaluate(() => {
    const d = 0.0002, box = (i, j) => ({ type: 'Feature', properties: { pnu: `G${i}${j}`, jibun: `${i}${j} 대` }, geometry: { type: 'Polygon', coordinates: [[[126.7 + i * d, 37.6 + j * d], [126.7 + (i + 1) * d, 37.6 + j * d], [126.7 + (i + 1) * d, 37.6 + (j + 1) * d], [126.7 + i * d, 37.6 + (j + 1) * d], [126.7 + i * d, 37.6 + j * d]]] } });
    const G = []; for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) G.push(box(i, j));
    window.__G = G;
    S.meta.parcel = '인천광역시 서해구 가정동 22'; S.meta.addrPt = [126.7 + 0.0005, 37.6 + 0.0005]; S.meta.location = S.meta.parcel;
    VWorld.enabled = true;
    VWorld.dataAll = async (l, q) => { const m = /BOX\(([^)]*)\)/.exec(q); if (!m) return G; const [x0, y0, x1, y1] = m[1].split(',').map(Number); return G.filter(f => { const b = turf.bbox(f); return b[0] < x1 && b[2] > x0 && b[1] < y1 && b[3] > y0; }); };
    VWorld.dataPage = async () => ({ features: G, pages: 1 });
    VWorld.parcelAt = async (lat, lon) => G.find(f => turf.booleanPointInPolygon(turf.point([lon, lat]), f)) || null;
    ZoneKit.findByJibuns = async items => ({ found: new Map(items.map(j => { const f = G.find(g => g.properties.jibun.startsWith(j + ' ')); return [f.properties.pnu, f]; })), report: [], count: items.length });
    MapView.fillLedger = async () => {};
    MapView.importArea = async () => { S.lands = [...(ZoneDrag.found || new Map()).values()].map(f => landFromFeature(f)); S.area.importedKey = ''; };
    App.go('area');
  });
  await pg.waitForTimeout(1200);
  check('구역이 없으면 고르기 칸 ① 토지조서 ② 마우스로 감싸기', await pg.evaluate(() => [!!document.getElementById('zkFile'), !!document.getElementById('zkDrag')]), [true, true]);
  check('대표 지번 필지 근처로 지도가 들어감', await pg.evaluate(() => { const c = MapView.map.getCenter(); return Math.abs(c.lat - 37.6005) < 0.0003 && Math.abs(c.lng - 126.7005) < 0.0003 && MapView.map.getZoom() >= 16; }), true);
  await pg.evaluate(() => MapView.map.setView([37.6005, 126.7005], 19));
  await pg.click('#zkDrag'); await pg.waitForTimeout(800);
  check('감싸기 시작 → 대표 필지 하나·막대에 사각·원·넣기·빼기', await pg.evaluate(() => [ZoneDrag.on, ZoneDrag.found.size, ['zdRect', 'zdCircle', 'zdAdd', 'zdRemove', 'zdMake'].every(i => document.getElementById(i))]), [true, 1, true]);
  const px = (lat, lng) => pg.evaluate(([a, b]) => { const p = MapView.map.latLngToContainerPoint([a, b]), r = MapView.map.getContainer().getBoundingClientRect(); return [r.left + p.x, r.top + p.y]; }, [lat, lng]);
  const drag = async (a, b) => { const p = await px(...a), q = await px(...b); await pg.mouse.move(p[0], p[1]); await pg.mouse.down(); await pg.mouse.move((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, { steps: 4 }); await pg.mouse.move(q[0], q[1], { steps: 4 }); await pg.mouse.up(); await pg.waitForTimeout(500); };
  const d = 0.0002, at = (i, j) => [37.6 + j * d, 126.7 + i * d];
  // 사각형: 1~3열·1~3행 (가장자리 칸 절반 이상 → 9칸)
  await drag(at(1.1, 1.1), at(3.9, 3.9));
  check('사각형으로 끌면 그 안 9필지', await pg.evaluate(() => [...ZoneDrag.found.keys()].sort().join(',')), 'G11,G12,G13,G21,G22,G23,G31,G32,G33');
  check('지도는 끌어도 움직이지 않음(감싸기)', await pg.evaluate(() => { const c = MapView.map.getCenter(); return Math.abs(c.lat - 37.6005) < 0.00001; }), true);
  await drag(at(0.4, 0.4), at(0.6, 0.6));
  check('절반이 안 들어간 필지는 안 들어감', await pg.evaluate(() => ZoneDrag.found.size), 9);
  // 원: G42 가운데에서 반지름 약 칸 반쯤
  await pg.click('#zdCircle');
  await drag(at(4.5, 2.5), at(4.5, 2.95));
  check('원으로 끌면 원 안 필지(G42) 더함', await pg.evaluate(() => ZoneDrag.found.has('G42') && ZoneDrag.found.size), 10);
  await pg.click('#zdRemove'); await pg.click('#zdRect');
  await drag(at(2.95, 0.95), at(4.05, 1.95));
  check('빼기로 끌면 G31 뺌(G41은 원래 없음)', await pg.evaluate(() => [ZoneDrag.found.has('G31'), ZoneDrag.found.size]), [false, 9]);
  await pg.click('#zdAdd');
  { const p = await px(...at(4.5, 3.5)); await pg.mouse.click(p[0], p[1]); await pg.waitForTimeout(900); }
  await pg.waitForFunction(() => ZoneDrag.found.has('G43'), null, { timeout: 4000 }).catch(() => {});
  check('한 번 누르면 그 필지 하나 넣기(G43)', await pg.evaluate(() => ZoneDrag.found.has('G43')), true);
  { const p = await px(...at(4.5, 3.5)); await pg.mouse.click(p[0], p[1]); await pg.waitForTimeout(900); }
  check('다시 누르면 뺌', await pg.evaluate(() => ZoneDrag.found.has('G43')), false);
  await pg.click('#zdPan'); 
  check('[지도 옮기기]면 지도 끌기 켜짐', await pg.evaluate(() => MapView.map.dragging.enabled()), true);
  await pg.click('#zdPan');
  await pg.click('#zdMake'); await pg.waitForTimeout(1500);
  for (let k = 0; k < 3; k++) { const n = await pg.evaluate(() => document.querySelectorAll('#jbsAsk').length); if (!n) break; await pg.evaluate(() => { const d = [...document.querySelectorAll('#jbsAsk')].pop(); d.querySelector('[data-y="0"]').click(); }); await pg.waitForTimeout(1200); }
  check('[이대로 구역 만들기] → 구역 9필지 면적·감싸기 끝·지도 끌기 되돌림', await pg.evaluate(() => [Math.round(turf.area(S.area.geojson) / turf.area(__G[0])), ZoneDrag.on, MapView.map.dragging.enabled()]), [9, false, true]);
  check('막대에 [마우스로 감싸기]·[경계 도로 정리]', await pg.evaluate(() => [!!document.getElementById('zbDrag'), !!document.getElementById('zbRoad')]), [true, true]);
  await pg.click('#zbDrag'); await pg.waitForSelector('#jbsAsk', { timeout: 4000 });
  await pg.click('#jbsAsk [data-y="1"]'); await pg.waitForTimeout(800);
  check('구역이 있을 때 [이어서 감싸기] → 지금 구역 필지에서 시작', await pg.evaluate(() => ZoneDrag.found.size), 9);
  await pg.click('#zdStop'); await pg.waitForTimeout(300);
  check('[그만] → 감싸기 끝·구역 그대로', await pg.evaluate(() => [ZoneDrag.on, Math.round(turf.area(S.area.geojson) / turf.area(__G[0]))]), [false, 9]);
  check('위치 = 대표 지번 일원(구역 가운데 필지 아님)', await pg.evaluate(async () => { S.meta.location = '인천광역시 서해구 가정동 99 일대'; S.meta.locationManual = false; await Auto.locationFromParcel(37.6001, 126.7001, true); return S.meta.location; }), '인천광역시 서해구 가정동 22 일원');
  // 끝점 찍어 자르기(js/lotcut.js) — 막대 버튼 → 필지 고르기 → 끝점 동그라미·찍은 점이 끝점에 붙음 → 선으로 두 조각
  await pg.evaluate(() => document.querySelectorAll('#jbsAsk').forEach(d => { const b = d.querySelector('[data-y="0"]'); if (b) b.click(); }));
  await pg.waitForTimeout(500);
  await pg.evaluate(() => LotCut.start()); await pg.waitForTimeout(300);
  check('대지 자르기 → 자를 필지 고르기', await pg.evaluate(() => LotCut.waiting), true);
  await pg.evaluate(() => LotCut.onPick({ lat: 37.6 + 2.5 * 0.0002, lng: 126.7 + 2.5 * 0.0002 })); await pg.waitForTimeout(1500);
  check('끝점(이 필지·이웃 꼭짓점) 표시·선 긋기 켬', await pg.evaluate(() => [LotCut.ends.length >= 4, !!LotCut.endLayer, !!LotCut.lineHandler, !!document.querySelector('.rc-line')]), [true, true, true, true]);
  check('끝점 가까이 찍으면 끝점에 붙음', await pg.evaluate(() => { const c = [126.7 + 2 * 0.0002, 37.6 + 3 * 0.0002], m = MapView.map, p = m.latLngToContainerPoint([c[1], c[0]]); const ll = m.containerPointToLatLng(p.add([6, -5])); const s = LotCut.snap(ll); return [Math.abs(s.lat - c[1]) < 1e-9, Math.abs(s.lng - c[0]) < 1e-9]; }), [true, true]);
  check('끝점에서 먼 곳은 그대로', await pg.evaluate(() => { const ll = L.latLng(37.6 + 2.5 * 0.0002, 126.7 + 2.5 * 0.0002); const s = LotCut.snap(ll); return s.lat === ll.lat && s.lng === ll.lng; }), true);
  // 실제 마우스로 끝점 두 개(가장자리 바깥쪽)를 누르고 마지막 점을 한 번 더 → 두 조각
  { const d = 0.0002; for (const [la, ln] of [[37.6 + 2.5 * d, 126.7 + 1.9 * d], [37.6 + 2.5 * d, 126.7 + 3.1 * d], [37.6 + 2.5 * d, 126.7 + 3.1 * d]]) { const q = await px(la, ln); await pg.mouse.click(q[0], q[1]); await pg.waitForTimeout(350); } }
  check('마우스로 점을 찍고 마지막 점을 다시 누르면 선이 끝나 두 조각', await pg.evaluate(() => LotCut.pieces.length), 2);
  await pg.evaluate(() => LotCut.stop());
  // 긴 경계 도로(구역 남북 밖까지 이어짐): 도로 가운데에 끝점→끝점 선만 그어도 선과 구역 사이만 들어감
  const road = await pg.evaluate(async () => {
    const d = 0.0002, R = { type: 'Feature', properties: { pnu: 'R1', jibun: '579 도' }, geometry: { type: 'Polygon', coordinates: [[[126.7 - 0.0001, 37.6 - 0.0004], [126.7, 37.6 - 0.0004], [126.7, 37.6 + 0.0014], [126.7 - 0.0001, 37.6 + 0.0014], [126.7 - 0.0001, 37.6 - 0.0004]]] } };
    window.__R = R;
    LotCut.start(); LotCut.f = R; LotCut.sp = splitJibun(R.properties.jibun); LotCut.A = turf.area(R); LotCut.drawLine(); await new Promise(r => setTimeout(r, 300));
    LotCut.onLine(L.polyline([[37.6 + 1 * d, 126.7 - 0.00005], [37.6 + 4 * d, 126.7 - 0.00005]]));
    const want = turf.area(turf.bboxPolygon([126.7 - 0.00005, 37.6 + d, 126.7, 37.6 + 4 * d]));
    const on = LotCut.pieces.filter(x => x.on);
    return [LotCut.pieces.length >= 2, on.length, Math.abs(on[0].area - want) / want < 0.03];
  });
  check('도로 가운데 끝점 선 → 선과 구역 사이만 넣을 조각', road, [true, 1, true]);
  await pg.evaluate(() => LotCut.apply()); await pg.waitForTimeout(800);
  check('적용 → 도로는 분할 측량 없이(조서 표시)', await pg.evaluate(() => { const l = S.lands.find(x => x.pnu === 'R1'); return [!!l, l && l.splitNeeded, l && l.cutBy]; }), [true, false, '도로 일부 편입(끝점 선)']);
  // 구역 잘라내기(막대 [끝점 찍어 잘라내기]): 구역을 가로지르는 선 → 큰 조각 남김·작은 조각 잘라냄 → 조서에서 그 필지 뺌
  await pg.evaluate(() => document.querySelectorAll('#jbsAsk').forEach(d => { const b = d.querySelector('[data-y="0"]'); if (b) b.click(); }));
  await pg.evaluate(() => { S.area.importedKey = zoneKey(S.area.geojson); MapView.autoImport = async () => {}; });
  const before = await pg.evaluate(() => ({ a: turf.area(S.area.geojson), n: S.lands.length, has: ['G32', 'G33', 'G42'].filter(k => S.lands.some(l => l.pnu === k)).length }));
  await pg.evaluate(() => document.getElementById('zbCut').click()); await pg.waitForTimeout(800);
  check('막대 [끝점 찍어 잘라내기] → 구역 잘라내기(필지 고르기 없이 선 긋기)', await pg.evaluate(() => [LotCut.zoneMode, !!LotCut.lineHandler, LotCut.waiting]), [true, true, false]);
  await pg.evaluate(() => { const d = 0.0002; LotCut.onLine(L.polyline([[37.6 + 0.9 * d, 126.7 + 3 * d], [37.6 + 4.1 * d, 126.7 + 3 * d]])); });
  check('선에 닿은 조각 중 큰 쪽 남김·작은 쪽(3칸) 잘라냄, 떨어진 덩어리는 그대로', await pg.evaluate(() => { const c = turf.area(__G[0]); const p = LotCut.pieces; return [p.length, p.filter(x => x.on).length, Math.round(p.filter(x => !x.on)[0].area / c)]; }), [3, 2, 3]);
  // 덩어리를 누르면 [구역에 포함]/[제외] 물음 → 제외 고르면 바뀜, 다시 포함
  await pg.evaluate(() => document.querySelectorAll('#jbsAsk').forEach(d => { const b = d.querySelector('[data-y="0"]'); if (b) b.click(); }));
  { const d = 0.0002, q = await px(37.6 + 2.5 * d, 126.7 + 3.5 * d); await pg.mouse.click(q[0], q[1]); await pg.waitForTimeout(400); }
  check('잘린 덩어리를 누르면 포함/제외 묻는 창', await pg.evaluate(() => !!document.querySelector('.rc-ask [data-v="1"]')), true);
  await pg.click('.rc-ask [data-v="1"]', { timeout: 3000 }).catch(() => {}); await pg.waitForTimeout(300);
  check('[구역에 포함] → 그 덩어리 포함으로', await pg.evaluate(() => LotCut.pieces.every(x => x.on)), true);
  await pg.evaluate(() => document.querySelectorAll('#jbsAsk').forEach(d => { const b = d.querySelector('[data-y="0"]'); if (b) b.click(); }));
  { const d = 0.0002, q = await px(37.6 + 2.5 * d, 126.7 + 3.5 * d); await pg.mouse.click(q[0], q[1]); await pg.waitForTimeout(400); }
  await pg.click('.rc-ask [data-v="0"]', { timeout: 3000 }).catch(() => {});
  await pg.evaluate(() => LotCut.apply()); await pg.waitForTimeout(1200);
  check('적용 → 구역 3칸 줄고 조서에서 잘린 필지 뺌', await pg.evaluate(b => [Math.round((b.a - turf.area(S.area.geojson)) / turf.area(__G[0])), b.n - S.lands.length, ['G32', 'G33', 'G42'].filter(k => S.lands.some(l => l.pnu === k)).length, LotCut.zoneMode && !!LotCut.panel], before), [3, before.has, 0, false]);
  check('화면 오류 없음', errs, []);
  console.log(`\n통과 ${ok.length} · 실패 ${bad.length}`);
  await br.close(); srv.close(); process.exit(bad.length ? 1 : 0);
})();
