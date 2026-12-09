// 구역 실행 취소 이력이 새로 고친 뒤에도 남는지(2026-12-09, 작업기준서 오류기록 11번 ⑧)
//   node tools/ui-test/undo-ui.js
// 1. 구역 A → 구역 B로 바꾼 뒤 새로 고침 → [실행 취소]가 켜져 있고 누르면 구역 A
// 2. 다른 작업을 불러온 것처럼 상태가 바뀐 채 열면 이력을 버림
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = path.resolve(__dirname, '../..'), NM = __dirname + '/node_modules', PORT = 8781;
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
  await pg.evaluate(() => { localStorage.clear(); localStorage.setItem('jbs.project.v1', JSON.stringify({ name: '취소 시험' })); });
  await pg.goto(U('/')); await pg.waitForTimeout(2500);
  await pg.evaluate(() => App.go('area')); await pg.waitForTimeout(600);
  const A = box(126.68, 37.46, 0.002), B = box(126.68, 37.46, 0.001);
  await pg.evaluate(Z => MapView.setZoneGeo(Z, 'A', '시험', true), A); await pg.waitForTimeout(400);
  await pg.evaluate(Z => MapView.setZoneGeo(Z, 'B', '시험', true), B); await pg.waitForTimeout(2200);
  const area = () => pg.evaluate(() => Math.round(turf.area(S.area.geojson)));
  const aB = await area();
  await pg.reload(); await pg.waitForTimeout(2500);
  await pg.evaluate(() => App.go('area')); await pg.waitForTimeout(1200);
  check('새로 고친 뒤 구역은 B 그대로', await area(), aB);
  check('새로 고친 뒤 [실행 취소] 켜짐', await pg.evaluate(() => MapView.hist.canUndo()), true);
  await pg.evaluate(() => MapView.undo()); await pg.waitForTimeout(400);
  const aA = await area();
  check('실행 취소하면 큰 구역 A(B의 약 4배)', Math.round(aA / aB), 4);
  // 다른 작업처럼 상태를 바꾼 채 다시 열기 → 이력 버림
  await pg.waitForTimeout(2000);
  await pg.evaluate(() => { const s = JSON.parse(localStorage.getItem('jbsc.project.v1')); s.lands = [{ jibun: '999', area: 1 }]; localStorage.setItem('jbsc.project.v1', JSON.stringify(s)); });
  await pg.reload(); await pg.waitForTimeout(2500);
  await pg.evaluate(() => App.go('area')); await pg.waitForTimeout(1200);
  check('다른 상태로 열면 예전 이력 버림', await pg.evaluate(() => MapView.hist.canUndo()), false);
  // 새로 고쳐도 남아야 하는 값(기본값에 없어 사라지던 것 — 2026-12-09)
  await pg.evaluate(() => { S.area.confirmedSig = 'sig1'; S.area.roughGeo = S.area.geojson; S.meta.zoningShares = [{ z: '제2종일반주거지역', a: 100 }]; S.plan.farManual = true; App.persist(); });
  await pg.waitForTimeout(1200); await pg.reload(); await pg.waitForTimeout(2500);
  check('새로 고쳐도 구역 지정 완료·처음 그린 선·용도지역 면적·용적률 직접 입력 유지', await pg.evaluate(() => [S.area.confirmedSig, !!S.area.roughGeo, S.meta.zoningShares.length, S.plan.farManual]), ['sig1', true, 1, true]);
  // 다른 곳에 구역을 그리면 물음: 새 사업(대표 지번이 새 구역 근처면 남김) / 구역만 바꾸기(설정 그대로) — 2026-12-10
  //  그 뒤 대표 지번이 구역 밖이면 한 번 더 물음
  const ask = async yes => { await pg.waitForSelector('#jbsAsk', { timeout: 4000 }); const t = await pg.evaluate(() => document.getElementById('jbsAsk').innerText); await pg.click(`#jbsAsk [data-y="${yes ? 1 : 0}"]`); await pg.waitForTimeout(400); return t; };
  const place = async (pt, zx) => pg.evaluate(([pt, zx]) => {
    const box = (x, y, d) => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] } });
    S.area.siteGeo = box(126.60, 37.40, 0.002); S.area.repAskKey = null; S.meta.parcel = '인천광역시 서해구 가정동 520-25'; S.meta.addrPt = pt; S.meta.repInfo = { pnu: '1' }; S.meta.type = 'reconstruction';
    MapView.setZoneGeo(box(zx, 37.514, 0.002), '시험', '시험', true);
  }, [pt, zx]);
  await place([126.675, 37.515], 126.674);
  check('다른 곳 → 새 사업인지 물음', /새 사업으로 시작/.test(await ask(true)), true);
  await pg.waitForTimeout(1500);
  check('새 사업: 구역 안 대표 지번·사업 유형 남김, 구역 밖 물음 없음', await pg.evaluate(() => [S.meta.parcel, S.meta.type, !!document.getElementById('jbsAsk')]), ['인천광역시 서해구 가정동 520-25', 'reconstruction', false]);
  await place([126.675, 37.515], 126.690);
  await ask(false);
  check('구역만 바꾸기: 설정 그대로', await pg.evaluate(() => S.meta.type), 'reconstruction');
  check('대표 지번이 구역 밖 → 물음', /대표 지번이 구역 밖/.test(await ask(false)), true);
  await pg.evaluate(() => MapView.save()); await pg.waitForTimeout(1500);
  check('그대로 두기 뒤 같은 구역에선 다시 안 물음', await pg.evaluate(() => !!document.getElementById('jbsAsk')), false);
  // 단계 아래 '다음' 버튼이 위쪽 탭 줄 순서를 따르는지(2026-12-10 — 1단계 다음이 분양수입으로 가던 문제)
  check('다음 버튼 순서 1→구역계, 2→빠른 사업성, 3→조서·요건, 4→분양수입', await pg.evaluate(() => ['overview', 'area', 'quick', 'survey'].map(t => (document.querySelector(`#tab-${t} .step-nav .btn.primary`) || {}).dataset?.goto)), ['area', 'quick', 'survey', 'revenue']);
  check('화면 오류 0', errs, []);
  console.log(`통과 ${ok.length} / 실패 ${bad.length}`);
  await br.close(); srv.close(); process.exit(bad.length ? 1 : 0);
})();
