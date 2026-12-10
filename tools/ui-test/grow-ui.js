// 대표 지번에서 구역 키우기(js/zone-grow.js) — 대표 필지 → 지번 넣기 → 떨어지면 사이 필지로 잇기(2026-12-10)
//   node tools/ui-test/grow-ui.js  (브이월드 대신 가짜 필지 3개)
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = path.resolve(__dirname, '../..'), NM = __dirname + '/node_modules', PORT = 8783;
const MIME = { '.txt': 'text/plain', '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.css': 'text/css' };
const srv = http.createServer((q, s) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p); fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); s.end(); return; } s.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); s.end(d); }); }).listen(PORT);
const U = p => `http://localhost:${PORT}${p}`;
const LIB = [[/leaflet\.draw\.css/, 'leaflet-draw/dist/leaflet.draw.css'], [/leaflet\.draw\.js/, 'leaflet-draw/dist/leaflet.draw.js'], [/leaflet(\.min)?\.css/, 'leaflet/dist/leaflet.css'], [/leaflet(\.min)?\.js/, 'leaflet/dist/leaflet.js'], [/[Tt]urf/, '@turf/turf/turf.min.js']];
const ok = [], bad = [];
const check = (what, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) { ok.push(what); console.log('  ✔', what); } else { bad.push(what); console.log('  ✘', what, '기대', want, '실제', got); } };
const box = (x, y, d) => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] } });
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
  await pg.evaluate(() => { localStorage.clear(); localStorage.setItem('jbs.project.v1', JSON.stringify({ name: '키우기 시험' })); });
  await pg.goto(U('/')); await pg.waitForTimeout(2500);
  // 가짜 필지: 1(대표) · 2(사이) · 3(떨어진 필지) — 동서로 20m 간격
  await pg.evaluate(() => {
    const box = (x, no) => ({ type: 'Feature', properties: { pnu: 'P' + no, jibun: no + ' 대' }, geometry: { type: 'Polygon', coordinates: [[[x, 37.5], [x + 0.0002, 37.5], [x + 0.0002, 37.5002], [x, 37.5002], [x, 37.5]]] } });
    const P = { 1: box(126.6, '1'), 2: box(126.6002, '2'), 3: box(126.6004, '3') };
    window.__P = P;
    S.meta.parcel = '인천광역시 서해구 가정동 1'; S.meta.addrPt = [126.6001, 37.5001]; S.meta.location = '인천광역시 서해구 가정동 1';
    VWorld.enabled = true;
    VWorld.dataPage = async (layer, q) => ({ features: layer === 'LP_PA_CBND_BUBUN' ? [P[1], P[2], P[3]] : [] });
    ZoneKit.findByJibuns = async items => ({ found: new Map(items.map(j => [P[j].properties.pnu, P[j]])), report: [], count: items.length });
    MapView.fillLedger = async () => {};
    App.go('area');
  });
  await pg.waitForTimeout(800);
  await pg.evaluate(() => ZoneGrow.startFromRep()); await pg.waitForTimeout(800);
  check('대표 지번 필지 하나로 시작·필지 넣고 빼기 켬', await pg.evaluate(() => [S.lands.length, MapView.picking, Math.round(turf.area(S.area.geojson) / 10)]), [1, true, await pg.evaluate(() => Math.round(turf.area(__P[1]) / 10))]);
  check('막대에 지번 칸', await pg.evaluate(() => !!document.getElementById('zbJibun')), true);
  await pg.fill('#zbJibun', '3'); await pg.click('#zbJibunAdd');
  await pg.waitForSelector('#jbsAsk', { timeout: 4000 });
  check('떨어진 필지 → 사이 필지 2를 보여 주며 물음', /사이에 필지 1개.*2 대/.test(await pg.evaluate(() => document.getElementById('jbsAsk').innerText.replace(/\n/g, ' '))), true);
  await pg.click('#jbsAsk [data-y="1"]'); await pg.waitForTimeout(1200);
  check('사이 필지까지 넣어 한 덩어리·조서 3필지', await pg.evaluate(() => { const g = S.area.geojson.geometry || S.area.geojson; return [S.lands.map(l => l.pnu).sort().join(','), g.type === 'Polygon' ? 1 : g.coordinates.length]; }), ['P1,P2,P3', 1]);
  check('[취소]로 되돌리면 대표 필지만', await pg.evaluate(() => { MapView.undo(); return S.lands.length; }), 1);
  // 끝 지번 찍기: 3×3 격자(가운데 = 대표) — 네 모서리 필지만 찍으면 9필지 모두 들어감
  await pg.evaluate(() => {
    const d = 0.0002, box = (i, j) => ({ type: 'Feature', properties: { pnu: `G${i}${j}`, jibun: `${i}${j} 대` }, geometry: { type: 'Polygon', coordinates: [[[126.7 + i * d, 37.6 + j * d], [126.7 + (i + 1) * d, 37.6 + j * d], [126.7 + (i + 1) * d, 37.6 + (j + 1) * d], [126.7 + i * d, 37.6 + (j + 1) * d], [126.7 + i * d, 37.6 + j * d]]] } });
    const G = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) G.push(box(i, j));
    window.__G = G;
    VWorld.dataAll = async () => G; VWorld.dataPage = async () => ({ features: G });
    VWorld.parcelAt = async (lat, lon) => G.find(f => turf.booleanPointInPolygon(turf.point([lon, lat]), f)) || null;
    ZoneKit.findByJibuns = async items => ({ found: new Map(items.map(j => { const f = G.find(g => g.properties.jibun.startsWith(j + ' ')); return [f.properties.pnu, f]; })), report: [], count: items.length });
    S.meta.parcel = '인천광역시 서해구 가정동 11'; S.meta.addrPt = [126.7 + 0.0003, 37.6 + 0.0003];
  });
  await pg.evaluate(() => { ZoneGrow.edgeStart(); }); await pg.waitForSelector('#jbsAsk', { timeout: 4000 });
  check('구역이 있으면 비우고 시작할지 물음', /비우고 시작/.test(await pg.evaluate(() => document.getElementById('jbsAsk').innerText)), true);
  await pg.click('#jbsAsk [data-y="1"]'); await pg.waitForTimeout(600);
  check('비우면 구역·조서 필지 없음', await pg.evaluate(() => [!!S.area.geojson, S.lands.length]), [false, 0]);
  check('끝 지번 찍기 시작 → 막대에 끝 지번 칸', await pg.evaluate(() => [ZoneGrow.edgeOn, !!document.getElementById('zbEdgeMake')]), [true, true]);
  await pg.evaluate(() => ZoneGrow.edgeClick({ lat: 37.6 + 1.5 * 0.0002, lng: 126.7 + 2.5 * 0.0002 })); await pg.waitForTimeout(300);
  check('끝 필지 하나만 찍어도 대표 ↔ 끝 사이 필지가 바로 들어감(11·21)', await pg.evaluate(() => [...ZoneGrow.found.found.keys()].sort().join(',')), 'G11,G21');
  await pg.evaluate(() => ZoneGrow.edgeClick({ lat: 37.6 + 1.5 * 0.0002, lng: 126.7 + 2.5 * 0.0002 })); await pg.waitForTimeout(200);
  await pg.evaluate(async () => { for (const [i, j] of [[0, 0], [2, 0], [2, 2]]) await ZoneGrow.edgeClick({ lat: 37.6 + (j + 0.5) * 0.0002, lng: 126.7 + (i + 0.5) * 0.0002 }); });
  await pg.fill('#zbJibun', '02'); await pg.click('#zbJibunAdd'); await pg.waitForTimeout(800);
  check('네 모서리 끝 필지 → 9필지 미리보기', await pg.evaluate(() => [ZoneGrow.edges.length, ZoneGrow.found && ZoneGrow.found.found.size]), [4, 9]);
  await pg.evaluate(() => ZoneGrow.edgeClick({ lat: 37.6 + 0.5 * 0.0002, lng: 126.7 + 0.5 * 0.0002 })); await pg.waitForTimeout(300);
  check('같은 끝 필지를 다시 누르면 빠짐', await pg.evaluate(() => ZoneGrow.edges.length), 3);
  await pg.evaluate(() => ZoneGrow.edgeClick({ lat: 37.6 + 0.5 * 0.0002, lng: 126.7 + 0.5 * 0.0002 })); await pg.waitForTimeout(300);
  await pg.evaluate(() => { MapView.importArea = async () => { S.lands = [...ZoneGrow.found.found.values()].map(f => landFromFeature(f)); }; });
  await pg.click('#zbEdgeMake'); await pg.waitForTimeout(1500);
  check('[이대로 구역 만들기] → 구역 9필지·조서 9필지·끝 지번 찍기 끝남', await pg.evaluate(() => [Math.round(turf.area(S.area.geojson) / turf.area(__G[0])), S.lands.length, ZoneGrow.edgeOn]), [9, 9, false]);
  // 구역 막대 접기·펴기(2026-12-10)
  // 시험 격자는 앞 시험과 다른 곳이라 '새 사업인지' 물음 → 구역만 바꾸기
  for (let k = 0; k < 4; k++) { const n = await pg.evaluate(() => [...document.querySelectorAll('#jbsAsk')].map(d => d.innerText.split('\n')[0])); if (!n.length) break; console.log('  창:', n.join(' | ')); await pg.evaluate(() => { const d = [...document.querySelectorAll('#jbsAsk')].pop(); d.querySelector('[data-y="0"]').click(); }); await pg.waitForTimeout(1500); }
  await pg.click('#zbFold'); await pg.waitForTimeout(200);
  check('접으면 버튼들 숨김·펴기 단추', await pg.evaluate(() => { const b = document.getElementById('zoneBar'); return [b.classList.contains('folded'), getComputedStyle(b.querySelector('.zb-act') || document.body).display === 'none' || !b.querySelector('.zb-act'), document.getElementById('zbFold').textContent.trim()]; }), [true, true, '▴ 펴기']);
  await pg.click('#zbFold'); await pg.waitForTimeout(200);
  check('펴면 다시 보임', await pg.evaluate(() => document.getElementById('zoneBar').classList.contains('folded')), false);
  check('화면 오류 0', errs, []);
  console.log(`통과 ${ok.length} / 실패 ${bad.length}`);
  await br.close(); srv.close(); process.exit(bad.length ? 1 : 0);
})();
