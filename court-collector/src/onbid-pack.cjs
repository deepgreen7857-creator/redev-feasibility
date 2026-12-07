// 공매 분석 자료 묶음(2026-12-06) — GitHub 서버(공매 수집)에서 onbid-bulk.cjs 다음에 돌린다.
//  클라우드에서 도는 Claude(공매 매일 검토)는 공공데이터포털·사이트에 직접 못 닿고 GitHub만 닿는다.
//  그래서 검토에 필요한 자료(검토 범위 물건의 목록·원문·입찰결과 + 그 시군구 실거래)를 묶어
//  저장소의 data-onbid 가지(branch)에 올려 둔다. 이전 묶음(prev/)을 이어받아 날마다 더한다.
//
//  node src/onbid-pack.cjs <목록 폴더(onbid-out/YYYYMMDD)> <이전 묶음 폴더> <새 묶음 폴더>
//
//  검토 범위(사용자 기준, 메모리·판단기록장 지시문과 같음)
//   [A] 수도권 주택(아파트·다세대·연립·도시형) — 공시가 1억 이하 확인은 검토 때(여기서는 거르지 않음)
//   [B] 땅(대·전·답·과수원·임야·잡종지) — 최저가 3천만 이하, 섬·파산은 금액 무관, 청주권 포함
//   [P] 파산자산 중 A·B가 아닌 것 전부(지방 주택·상가·공장·건물 등) — 2026-12-07 사용자 결정 '파산은 다 넣어라, 검토되는 건 들어가서 수익을 확보'
//  묶음 크기를 줄이려고 원문은 mapDetail 결과만, 실거래는 압축 배열(trades.js compact)만 담는다.
'use strict';
const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT = path.join(__dirname, '..');
const REPO = path.join(ROOT, '..');
process.env.NODE_PATH = [path.join(ROOT, 'node_modules'), process.env.NODE_PATH || ''].filter(Boolean).join(path.delimiter);
Module._initPaths();
const onbid = require(path.join(REPO, 'auction-server', 'functions', 'src', 'lib', 'onbid.js'));
const trades = require(path.join(REPO, 'auction-server', 'functions', 'src', 'lib', 'trades.js'));

const [IN, PREV, OUT] = process.argv.slice(2);
if (!IN || !OUT) { console.error('사용법: node src/onbid-pack.cjs <목록 폴더> <이전 묶음> <새 묶음>'); process.exit(1); }
const cfgJs = path.join(REPO, 'js', 'config.js');
const KEY = process.env.DATA_GO_KR_KEY || ((fs.existsSync(cfgJs) ? fs.readFileSync(cfgJs, 'utf8') : '').match(/DATA_GO_KR_KEY\s*=\s*'([^']+)'/) || [])[1];
const kst = (d = new Date()) => new Date(d.getTime() + 9 * 3600e3);
const TODAY = kst().toISOString().slice(0, 10);
const NOW = kst().toISOString().slice(0, 16).replace('T', ' ');
const DEADLINE = Date.now() + (Number(process.env.PACK_MINUTES) || 90) * 60e3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const readJsonl = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : []);
fs.mkdirSync(path.join(OUT, 'trades'), { recursive: true });

// 이번 회차 '자료 없음' 응답을 header 모양으로(onbid-bulk.cjs apiFetch와 같음)
async function apiFetch(u, opts) {
  const res = await fetch(u, opts);
  if (!res.ok) return res;
  let t = await res.text();
  try { const j = JSON.parse(t); if (j && j.result && j.result.resultCode !== undefined && !j.header && !j.response) t = JSON.stringify({ header: j.result, body: j.body || {} }); } catch { /* JSON 아님 */ }
  return { ok: true, status: res.status, text: async () => t };
}
let gap = 200;
async function paced(fn) {
  for (let i = 0; i < 6; i++) {
    try { const r = await fn(); await sleep(gap); if (gap > 120) gap = Math.max(120, gap - 5); return r; }
    catch (e) { if (String(e.code) === '23') { gap = Math.min(3000, gap * 2); await sleep(gap); continue; } throw e; }
  }
  return null;
}

// ── 검토 범위 ─────────────────────────────
const CAPITAL = /^(서울|인천|경기)/;
const HOUSE = /(아파트|다세대|연립|도시형|빌라)/;
const LAND = /(대지|^대$|전$|답$|과수원|임야|잡종지|토지)/;
const CHEONGJU = (it) => /충청북도|충북/.test(it.sido || '') && /청주|증평|진천|괴산|보은|음성/.test(it.sgg || '');
function track(it) {
  const u = `${it.usage || ''} ${it.usageSmall || ''} ${it.title || ''}`;
  if (CAPITAL.test(it.sido || '') && HOUSE.test(u)) return 'A';
  const land = LAND.test(it.usageSmall || '') || /토지/.test(it.usage || '');
  if (land && (it.island || it.category === 'bankrupt')) return 'B';
  if (land && it.minBid != null && it.minBid <= 30e6 && (CAPITAL.test(it.sido || '') || /충청|세종|대전/.test(it.sido || '') || /남해/.test(it.sgg || '') || it.island)) return 'B';
  if (land && CHEONGJU(it)) return 'B';
  if (CHEONGJU(it) && HOUSE.test(u)) return 'A';
  if (it.category === 'bankrupt') return 'P';
  return null;
}

(async () => {
  const t0 = Date.now();
  const prevItems = new Map((readJson(path.join(PREV || '', 'items.json'), []) || []).map((x) => [x.id, x]));
  const prevResults = readJson(path.join(PREV || '', 'results.json'), []) || [];
  const prevByMng = new Map();
  for (const x of prevItems.values()) if (x.cltrMngNo && x.detail && !prevByMng.has(x.cltrMngNo)) prevByMng.set(x.cltrMngNo, x.detail);
  const tradeDone = readJson(path.join(PREV || '', 'trades', '_done.json'), {}) || {};
  if (PREV && fs.existsSync(path.join(PREV, 'trades'))) {
    for (const f of fs.readdirSync(path.join(PREV, 'trades'))) fs.copyFileSync(path.join(PREV, 'trades', f), path.join(OUT, 'trades', f));
  }

  // 1) 오늘 목록 → 범위 물건
  const list = readJsonl(path.join(IN, '목록.jsonl'));
  const details = new Map(readJsonl(path.join(IN, '원문.jsonl')).map((r) => [r.id, onbid.mapDetail(r.raw)]));
  const seen = new Set();
  const items = [];
  for (const it of list) {
    if (seen.has(it.id)) continue; seen.add(it.id);
    const tr = track(it); if (!tr) continue;
    const old = prevItems.get(it.id);
    const rec = {
      ...it, track: tr,
      firstSeen: old ? old.firstSeen : TODAY, lastSeen: TODAY,
      detail: details.get(it.id) || (old && old.detail) || null,
      history: (old && old.history) || [],
    };
    // 회차·최저가가 바뀌면 이력에 한 줄(유찰 추이)
    const h = rec.history[rec.history.length - 1];
    if (!h || h.round !== it.round || h.minBid !== it.minBid || h.bidEnd !== it.bidEnd) rec.history.push({ at: TODAY, round: it.round, minBid: it.minBid, bidStart: it.bidStart, bidEnd: it.bidEnd, status: it.status });
    items.push(rec);
  }
  // 목록에서 빠진 물건(입찰 끝·취소)은 결과 확인을 위해 30일 남김
  for (const [id, old] of prevItems) {
    if (seen.has(id)) continue;
    const age = (Date.parse(TODAY) - Date.parse(old.lastSeen)) / 864e5;
    if (age <= 30) items.push({ ...old, gone: true });
  }
  console.log(`[${NOW}] 범위 물건 ${items.length}건 (A ${items.filter((x) => x.track === 'A').length} · B ${items.filter((x) => x.track === 'B').length} · P ${items.filter((x) => x.track === 'P').length}) · 오늘 새로 ${items.filter((x) => x.firstSeen === TODAY).length}`);

  // 1-2) 입찰 끝난 범위 물건 결과(낙찰·유찰·낙찰가) — (2026-12-07 고침) 원문보다 먼저, 우리가 검토·예측한 물건부터.
  //  온비드 목록은 낙찰·취소되면 물건이 빠지므로 결과는 끝난 직후에 받아 두어야 채점(review/공매-예측채점.json, tools/onbid-score.cjs)이 된다.
  //  예전엔 원문을 먼저 받느라 결과 확인 시간이 10분뿐이라 첫 묶음 결과가 3건이었음.
  const watched = new Set();
  for (const rel of ['review/공매-예측채점.json', 'review/items.json', 'review/land.json']) {
    const txt = (() => { try { return fs.readFileSync(path.join(REPO, rel), 'utf8'); } catch { return ''; } })();
    for (const m of txt.matchAll(/(\d{4}-\d{4,5}-\d{3,6})/g)) watched.add(m[1]);
  }
  const resById = new Map(prevResults.map((r) => [`${r.id}|${r.round}`, r]));
  const ended = items.filter((x) => x.bidEnd && String(x.bidEnd) < NOW && !resById.has(`${x.id}|${x.round}`) && x.cltrMngNo && x.pbctCdtnNo)
    .sort((a, b) => (watched.has(b.cltrMngNo) - watched.has(a.cltrMngNo)) || (String(b.bidEnd) > String(a.bidEnd) ? 1 : -1));
  let rN = 0;
  const resDeadline = Date.now() + Math.min(40 * 60e3, Math.max(5 * 60e3, (DEADLINE - Date.now()) * 0.35));
  for (const it of ended) {
    if (Date.now() > resDeadline || Date.now() > DEADLINE - 20 * 60e3) break;
    try {
      const info = await paced(() => onbid.fetchBidInfo({ cltrMngNo: it.cltrMngNo, pbctCdtnNo: it.pbctCdtnNo, serviceKey: KEY, fetcher: apiFetch }));
      const result = onbid.resultFor({ round: it.round, minBid: it.minBid }, info);
      if (result) { resById.set(`${it.id}|${it.round}`, { id: it.id, round: it.round, minBid: it.minBid, bidEnd: it.bidEnd, track: it.track, address: it.address, at: TODAY, result, bidInfo: info }); rN++; }
    } catch (e) { if (String(e.code) === '22') break; }
  }
  console.log(`결과 새로 확인 ${rN}/${ended.length}(검토 물건 ${ended.filter((x) => watched.has(x.cltrMngNo)).length}건 먼저)`);
  // 검토 물건은 지난 회차 이력(입찰정보 history — 회차별 유찰·낙찰·낙찰가)을 통째로 받아 watched.json에 남김(목록에서 지난 회차 행이 빠져도 결과를 알 수 있게)
  const watchedOut = {};
  for (const mng of watched) {
    if (Date.now() > DEADLINE - 25 * 60e3) break;
    const row = items.filter((x) => x.cltrMngNo === mng && x.pbctCdtnNo).sort((a, b) => (String(a.bidEnd) < String(b.bidEnd) ? -1 : 1))[0];
    if (!row) { watchedOut[mng] = { gone: true, note: '목록·묶음에 없음 — 낙찰·취소 가능성, 온비드 결과 확인 필요' }; continue; }
    try { const info = await paced(() => onbid.fetchBidInfo({ cltrMngNo: mng, pbctCdtnNo: row.pbctCdtnNo, serviceKey: KEY, fetcher: apiFetch })); watchedOut[mng] = { at: TODAY, title: row.title, info }; } catch (e) { watchedOut[mng] = { error: String(e.message || e).slice(0, 120) }; }
  }
  fs.writeFileSync(path.join(OUT, 'watched.json'), JSON.stringify(watchedOut));
  console.log(`검토 물건 회차 이력 ${Object.keys(watchedOut).length}건`);

  // 2) 원문 없는 범위 물건 원문 받기
  //  (2026-12-07 고침) 같은 물건(관리번호)의 다른 회차 행에 원문이 있으면 그대로 나눠 씀(회차마다 새 행이라 예전엔 매번 다시 받거나 빠졌음).
  //  받는 순서는 입찰 마감이 가까운 물건부터(예전 '처음 본 날' 순서는 첫 묶음처럼 모두 새 물건이면 사실상 무작위 → 12.09 마감 물건이 빠졌음).
  //  관리번호마다 한 번만 받고 같은 관리번호 행에 모두 붙임.
  const byMng = new Map();
  for (const x of items) { if (!x.cltrMngNo) continue; const a = byMng.get(x.cltrMngNo) || []; a.push(x); byMng.set(x.cltrMngNo, a); }
  for (const [, rows] of byMng) {
    const src = rows.find((x) => x.detail) || (prevByMng.get(rows[0].cltrMngNo) || null);
    const d = src && (src.detail || src);
    if (d) for (const x of rows) if (!x.detail) x.detail = d;
  }
  const upcoming = (x) => (x.bidEnd && String(x.bidEnd) >= NOW ? String(x.bidEnd) : (x.status === '수의계약가능' ? '9998' : '9999'));
  const soonOf = new Map();
  for (const [k, rows] of byMng) soonOf.set(k, rows.map(upcoming).sort()[0]);
  const needMng = [...byMng.entries()].filter(([, rows]) => !rows[0].detail && rows.some((x) => !x.gone && x.pbctCdtnNo))
    .sort((a, b) => (soonOf.get(a[0]) < soonOf.get(b[0]) ? -1 : soonOf.get(a[0]) > soonOf.get(b[0]) ? 1 : 0));
  let dN = 0;
  for (const [, rows] of needMng) {
    if (Date.now() > DEADLINE - 30 * 60e3) break;
    const it = rows.filter((x) => !x.gone && x.pbctCdtnNo).sort((a, b) => (upcoming(a) < upcoming(b) ? -1 : 1))[0];
    try {
      const raw = await paced(() => onbid.fetchDetail({ cltrMngNo: it.cltrMngNo, pbctCdtnNo: it.pbctCdtnNo, serviceKey: KEY, raw: true, fetcher: apiFetch }));
      if (raw) { const d = onbid.mapDetail(raw); for (const x of rows) x.detail = d; dN++; }
    } catch (e) { if (['22', '20', '30', '31', '32'].includes(String(e.code))) { console.log('원문 중단', e.message); break; } }
  }
  console.log(`원문 새로 받음 ${dN}/${needMng.length}(관리번호 기준, 마감 가까운 순)`);


  // 4) 실거래 — 범위 물건 시군구(PNU 앞 5자리) × 종류 × 최근 24개월. 최근 2개월은 매번 다시, 그 이전은 한 번만
  //  (2026-12-07 고침) PNU가 빈 물건(동두천·부천·포천 등 약 1,800행)은 같은 시·도+시군구 이름의 다른 물건 PNU 앞 5자리로 지역 코드를 채움.
  //  받는 순서는 그 지역 물건의 입찰 마감이 가까운 지역부터(예전엔 아무 순서라 100분 안에 경기가 통째로 빠졌음).
  const lawdOf = new Map();
  for (const it of items) { const p = it.pnu || (it.detail && it.detail.pnu); if (p && String(p).length >= 10) { const k = `${it.sido}|${it.sgg}`; if (!lawdOf.has(k)) lawdOf.set(k, String(p).slice(0, 5)); } }
  const soonLawd = new Map();
  const want = new Map();   // lawd → Set(종류)
  for (const it of items) {
    const pnu = it.pnu || (it.detail && it.detail.pnu);
    const lawd = pnu ? String(pnu).slice(0, 5) : lawdOf.get(`${it.sido}|${it.sgg}`); if (!lawd) continue;
    const u = upcoming(it); if (!soonLawd.has(lawd) || u < soonLawd.get(lawd)) soonLawd.set(lawd, u);
    const s = want.get(lawd) || new Set();
    if (it.track === 'A' || (it.track === 'P' && HOUSE.test(`${it.usage || ''} ${it.usageSmall || ''}`))) { if (/아파트/.test(`${it.usage} ${it.usageSmall}`)) { s.add('apt'); s.add('aptRent'); } else { s.add('rh'); s.add('rhRent'); } }
    else s.add('land');
    want.set(lawd, s);
  }
  const months = trades.ymList(24);
  let tN = 0, tErr = 0;
  const wantSorted = [...want.entries()].sort((a, b) => (soonLawd.get(a[0]) < soonLawd.get(b[0]) ? -1 : soonLawd.get(a[0]) > soonLawd.get(b[0]) ? 1 : 0));
  outer: for (const [lawd, types] of wantSorted) {
    for (const type of types) {
      const file = path.join(OUT, 'trades', `${lawd}-${type}.json`);
      const cur = readJson(file, {});
      for (const ym of months) {
        const k = `${lawd}-${type}-${ym}`;
        if (tradeDone[k] && ym < months[1]) continue;
        if (Date.now() > DEADLINE - 5 * 60e3) break outer;
        try { const deals = await paced(() => trades.fetchMonth({ type, lawd, ym, serviceKey: KEY, fetcher: apiFetch })); if (deals) { cur[ym] = deals; tradeDone[k] = TODAY; tN++; } }
        catch (e) { tErr++; if (String(e.code) === '22') break outer; }
      }
      fs.writeFileSync(file, JSON.stringify(cur));
    }
  }
  fs.writeFileSync(path.join(OUT, 'trades', '_done.json'), JSON.stringify(tradeDone));
  console.log(`실거래 받은 달 ${tN} (오류 ${tErr}) · 시군구 ${want.size}`);

  // 5) 쓰기
  items.sort((a, b) => (a.bidEnd || '9') < (b.bidEnd || '9') ? -1 : 1);
  fs.writeFileSync(path.join(OUT, 'items.json'), JSON.stringify(items));
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify([...resById.values()]));
  const newToday = items.filter((x) => x.firstSeen === TODAY && !x.gone).map((x) => x.id);
  fs.writeFileSync(path.join(OUT, 'README.md'), [
    '# 공매 분석 자료 묶음 (data-onbid 가지)', '',
    `만든 때: ${NOW} (한국 시각) — GitHub 서버 '공매 수집'이 자동으로 만듦. 손으로 고치지 말 것.`, '',
    '- items.json: 검토 범위 공매 물건(track A 수도권 주택 · B 땅 · P 그 밖의 파산자산 전부 — 목록 + 원문 mapDetail + 회차·최저가 이력 history, firstSeen = 처음 본 날, gone = 목록에서 빠짐)',
    '- results.json: 입찰 끝난 범위 물건 결과(낙찰·유찰·낙찰가)',
    '- trades/<시군구코드>-<종류>.json: 실거래 {연월: [[가격원, 면적㎡, 층, 일, 지번, 이름, 건축년도, 해제, 거래유형, 읍면동, 추가]]} — 전월세는 [보증금, 면적, 층, 일, 지번, 이름, 건축년도, false, 계약구분, 읍면동, 월세]',
    '- summary.json: 이번 묶음 숫자',
    '- watched.json: 우리가 검토·예측한 물건(review/공매-예측채점.json·items·land)의 회차 이력(입찰정보 history) — 채점용',
  ].join('\n') + '\n');
  fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify({ at: NOW, items: items.length, A: items.filter((x) => x.track === 'A').length, B: items.filter((x) => x.track === 'B').length, P: items.filter((x) => x.track === 'P').length, newToday: newToday.length, newIds: newToday, details: dN, detailMissing: items.filter((x) => !x.gone && !x.detail).length, results: resById.size, resultsNew: rN, tradeMonths: tN, minutes: Math.round((Date.now() - t0) / 60e3) }, null, 1));
  console.log(`끝 ${Math.round((Date.now() - t0) / 60e3)}분`);
})().catch((e) => { console.error('묶음 실패', e); process.exit(1); });
