// 공매(온비드) 일괄 수집기 — 2026-11-07 사용자 결정: "공매는 경매수집기(서버 20분 수집)에서 빼고 한 번에 따로 받아 정리"
//
//  공공데이터포털 온비드 API(운영계정, 하루 10만 건)로 목록 → 원문(상세) → 입찰결과를 끝까지 한 번에 받는다.
//  받은 원자료는 미니PC 외장하드 E:\공매원본\YYYYMMDD\ 에 저장하고(E: 없는 노트북에서는 저장 안 함),
//  사이트 DB에는 수집 서버(ingestCourt, .env 의 INGEST_URL·INGEST_TOKEN)로 묶어서 올린다.
//
//  실행:  node src\onbid-bulk.cjs            (매일: 목록 전체 + 바뀐 물건 원문 + 끝난 물건 결과)
//         node src\onbid-bulk.cjs --dry      (서버에 올리지 않고 파일만 — 시험)
//         node src\onbid-bulk.cjs --limit 20 (원문을 20건만 — 시험)
//
//  원칙: 하루 한도를 다 쓰더라도 밀린 원문은 남김없이 받는다(사용자: 하루 한도는 매일 채운다).
//        입찰기간이 끝난 물건은 원문을 새로 받지 않는다(결과만 확인).
'use strict';
const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT = path.join(__dirname, '..');            // court-collector
const REPO = path.join(ROOT, '..');                 // 저장소 루트(C:\notedata 또는 C:\jbslab)
// 서버 코드(lib/onbid.js)를 그대로 쓴다 — 그 파일이 찾는 패키지(fast-xml-parser)는 court-collector\node_modules 에서 찾게 한다
process.env.NODE_PATH = [path.join(ROOT, 'node_modules'), process.env.NODE_PATH || ''].filter(Boolean).join(path.delimiter);
Module._initPaths();
const onbid = require(path.join(REPO, 'auction-server', 'functions', 'src', 'lib', 'onbid.js'));

const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const DETAIL_ONLY = args.includes('--detail-only'); // 목록은 건너뛰고 DB에서 원문 빠진 진행 물건만 받음(목록을 방금 받은 뒤 다시 돌릴 때)
const LIMIT = (() => { const i = args.indexOf('--limit'); return i >= 0 ? Number(args[i + 1]) || 0 : 0; })();

// ── 설정 읽기 ─────────────────────────────────────────
function readEnv(file) {
  if (!fs.existsSync(file)) return {};
  return Object.fromEntries(fs.readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]));
}
const env = { ...readEnv(path.join(ROOT, '.env')), ...process.env };
const cfgJs = path.join(REPO, 'js', 'config.js');
const KEY = env.DATA_GO_KR_KEY || ((fs.existsSync(cfgJs) ? fs.readFileSync(cfgJs, 'utf8') : '').match(/DATA_GO_KR_KEY\s*=\s*'([^']+)'/) || [])[1];
const kst = (d = new Date()) => new Date(d.getTime() + 9 * 3600e3);
const TODAY = kst().toISOString().slice(0, 10).replace(/-/g, '');
const NOW_TEXT = kst().toISOString().slice(0, 16).replace('T', ' ');
// 원자료는 미니PC 외장하드(E:)에만 저장(2026-11-07 사용자: 노트북은 저장용량이 작음). E:가 없는 PC(노트북)에서는 원자료 파일을 남기지 않고 사이트에만 올린다.
const OUT_BASE = env.ONBID_DIR || (fs.existsSync('E:\\') ? 'E:\\공매원본' : null);
const OUT = OUT_BASE ? path.join(OUT_BASE, TODAY) : null;
if (OUT) fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(path.join(ROOT, 'logs'), { recursive: true });
const LOG = path.join(ROOT, 'logs', `onbid-${TODAY}.log`);
function log(...a) {
  const line = `[${kst().toISOString().slice(11, 19)}] ${a.join(' ')}`;
  console.log(line);
  fs.appendFileSync(LOG, `${line}\n`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const appendJsonl = (name, rows) => { if (OUT && rows.length) fs.appendFileSync(path.join(OUT, name), rows.map((r) => JSON.stringify(r)).join('\n') + '\n'); };

// ── 수집 서버로 보내기 ─────────────────────────────────
// 2026-11-07 점검: 온비드 API는 자료 없음을 {"result":{"resultCode":"03",...}} 모양으로 돌려준다(header 없음).
// 서버 해석기가 이 모양을 몰라 INVALID_RESPONSE 오류로 셌다(13:10 회차 결과 단계 11,107건 전부 — 실제로는 '자료 없음').
// header 모양으로 바꿔 넘겨서 '자료 없음'으로 처리되게 한다(결과 시도 횟수가 올라가 5번 뒤 다시 안 부름).
async function apiFetch(u, opts) {
  const res = await fetch(u, opts);
  if (!res.ok) return res;
  let t = await res.text();
  try {
    const j = JSON.parse(t);
    if (j && j.result && j.result.resultCode !== undefined && !j.header && !j.response) t = JSON.stringify({ header: j.result, body: j.body || {} });
  } catch { /* JSON 아님 — 그대로 */ }
  return { ok: true, status: res.status, text: async () => t };
}

// 2026-12-08: 수집 토큰이 틀리면(401) 사이트 DB 올리기만 끄고 수집(목록·원문·결과·보관 파일)은 끝까지 한다
//  (예전엔 여기서 멈춰 원문·결과 단계를 통째로 건너뜀 — 12.08 22:49 실행)
let NOPOST = false;
async function post(body, tries = 4) {
  if (DRY) return { ok: true, dry: true, needDetail: [] };
  if (NOPOST) return { ok: false, nopost: true, needDetail: [], items: [], fields: [] };
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(env.INGEST_URL, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.INGEST_TOKEN}` },
        body: JSON.stringify(body), signal: AbortSignal.timeout(280e3),
      });
      const t = await res.text();
      if (res.status === 401) { NOPOST = true; log('경고: 수집 토큰이 맞지 않음(INGEST_TOKEN) — 사이트 DB 올리기를 끄고 수집은 계속'); return { ok: false, nopost: true, needDetail: [], items: [], fields: [] }; }
      if (!res.ok) throw new Error(`서버 ${res.status} ${t.slice(0, 200)}`);
      const j = JSON.parse(t);
      if (j.ok === false) throw Object.assign(new Error(`서버 거절: ${j.error || t.slice(0, 200)}${j.error === '모르는 동작' ? ' [SERVER_OLD] 서버에 새 공매 저장 동작이 아직 배포되지 않음' : ''}`), { fatal: j.error === '모르는 동작' });
      return j;
    } catch (e) {
      last = e;
      if (e.fatal) throw e;
      await sleep(3000 * 2 ** i);
    }
  }
  throw last;
}

// 한 건씩, 속도 자동 조절: 공공데이터 API가 초당 한도 초과(코드 23)를 돌려주면 간격을 늘리고 그 물건은 뒤로 미뤄 다시 받는다.
//  (2026-11-07 첫 실행: 동시에 4건 → 코드 23이 쏟아져 3분에 21건. 간격을 맞추면 초당 한도 안에서 끊김 없이 받는다)
const isRate = (e) => e && String(e.code) === '23';
let gap = 250; // ms — 성공이 이어지면 조금씩 줄이고, 23이면 두 배로
async function pool(list, fn) {
  let queue = list.map((it, k) => ({ it, k, tries: 0 }));
  let done = 0; let rated = 0; let last = Date.now();
  for (let round = 0; queue.length && round < 6; round++) {
    const later = [];
    let ok = 0;
    for (const job of queue) {
      const r = await fn(job.it, job.k);
      if (r === 'rate') {
        gap = Math.min(3000, gap * 2);
        job.tries++; rated++;
        later.push(job);
        await sleep(gap);
      } else {
        done++;
        ok++;
        if (ok % 20 === 0 && gap > 120) gap = Math.max(120, Math.round(gap * 0.9));
      }
      if (r === 'stop') return;
      if (Date.now() - last > 60000) { last = Date.now(); log(`진행 ${done}/${list.length} · 초당한도 거절 ${rated} · 간격 ${gap}ms`); }
      await sleep(gap);
    }
    if (later.length) log(`초당 한도로 미룬 ${later.length}건 다시 받음(간격 ${gap}ms, ${round + 2}번째)`);
    queue = later;
    if (queue.length) await sleep(30000);
  }
  if (queue.length) log(`끝내 못 받은 ${queue.length}건 — 다음 실행에서 다시`);
}

const isQuota = (e) => e && String(e.code) === '22';
const isAuth = (e) => e && ['20', '30', '31', '32'].includes(String(e.code));

async function main() {
  const t0 = Date.now();
  if (!KEY) throw new Error('공공데이터포털 인증키(DATA_GO_KR_KEY)를 js\\config.js 나 .env 에서 찾지 못함');
  if (!DRY && (!env.INGEST_URL || !env.INGEST_TOKEN)) throw new Error('.env 에 INGEST_URL, INGEST_TOKEN 이 없음(법원경매 수집기와 같은 값)');
  log(`=== 공매 일괄 수집 시작${DRY ? ' (시험: 서버에 안 올림)' : ''} — 원자료 폴더 ${OUT || '없음(E: 없음 — 사이트에만 올림)'}`);
  const stats = { listPages: 0, listRows: 0, saved: 0, needDetail: 0, details: 0, detailEmpty: 0, results: 0, resultPending: 0, resultRows: 0, errors: [] };
  const err = (m) => { stats.errors.push(m); if (stats.errors.length <= 30) log('오류', m); };

  // 1) 우리 DB에 이미 있는 공매 물건(원문·결과를 다시 받을지 판단용)
  const known = new Map();
  if (!DRY) {
    const k = await post({ action: 'onbidKnown' });
    for (const row of (k.items || [])) { const o = Object.fromEntries(k.fields.map((f, i) => [f, row[i]])); known.set(o.id, o); }
    log(`DB 공매 물건 ${known.size}건`);
  }

  // 2) 목록 전체(수도권 전부 + 파산자산 전국 + 수도권 밖 땅·섬) — 끝까지
  const listed = new Map();
  let stopped = null;
  for (const part of (DETAIL_ONLY ? [] : onbid.partitions())) {
    for (let pageNo = 1; ; pageNo++) {
      let page;
      try {
        page = await onbid.fetchListPage({ part, pageNo, serviceKey: KEY, fetcher: apiFetch });
      } catch (e) {
        if (isQuota(e) || isAuth(e)) { stopped = `목록 ${e.message}`; break; }
        err(`목록 ${part.label} ${pageNo}쪽: ${e.message}`); break;
      }
      stats.listPages++;
      const items = page.rows.filter((r) => r.cltrMngNo).map(onbid.mapListRow).filter((it) => !part.keep || part.keep(it)).map(onbid.withFlags);
      for (const it of items) listed.set(it.id, it);
      appendJsonl('목록.jsonl', items);
      if (!page.rows.length || pageNo * 100 >= page.total) break;
      await sleep(gap);
    }
    log(`목록 ${part.label}: 누적 ${listed.size}건`);
    if (stopped) break;
  }
  stats.listRows = listed.size;
  // 2-2) 전국 전부(보관용, 2026-12-08 사용자 '공매는 제약 없이 다 받아 사라지기 전에 남겨야 검토력이 오른다')
  //  모든 시·도 × 모든 재산 종류 × 모든 용도. 사이트 DB에는 올리지 않고(기존 범위만 올림) 원자료 파일(목록.jsonl, archive:true)로만 남겨
  //  onbid-pack.cjs가 data-onbid 가지 all/·archive/에 보관한다.
  let archiveN = 0;
  if (!DETAIL_ONLY && !stopped) {
    for (const pv of ['N', 'Y']) {
      const part = { sido: null, prptDivCd: onbid.PROPERTY_CODES, pvctTrgtYn: pv, label: `전국 전부(보관)/${pv}` };
      for (let pageNo = 1; ; pageNo++) {
        let page;
        try { page = await onbid.fetchListPage({ part, pageNo, serviceKey: KEY, fetcher: apiFetch }); }
        catch (e) { if (isRate(e)) { gap = Math.min(3000, gap * 2); await sleep(gap); pageNo--; continue; } err(`목록 ${part.label} ${pageNo}쪽: ${e.message}`); break; }
        stats.listPages++;
        const items = page.rows.filter((r) => r.cltrMngNo).map(onbid.mapListRow).map(onbid.withFlags).filter((it) => !listed.has(it.id)).map((it) => ({ ...it, archive: true }));
        archiveN += items.length;
        appendJsonl('목록.jsonl', items);
        if (!page.rows.length || pageNo * 100 >= page.total) break;
        await sleep(gap);
      }
      log(`목록 ${part.label}: 범위 밖 보관 누적 ${archiveN}건`);
    }
  }
  stats.archiveRows = archiveN;
  // 목록이 한 건도 안 왔으면(인터넷·키·서비스 문제) 여기서 멈춘다 — 빈 결과로 '오늘 수집 완료'를 찍지 않게
  if (DETAIL_ONLY) {
    for (const k of known.values()) if (k.cltrMngNo && k.pbctCdtnNo) listed.set(k.id, { id: k.id, cltrMngNo: k.cltrMngNo, pbctCdtnNo: k.pbctCdtnNo, bidEnd: k.bidEnd, pnu: k.hasPnu ? 'y' : null });
    log(`목록 건너뜀 — DB 물건 ${listed.size}건에서 원문 빠진 것만`);
  } else if (!listed.size) throw new Error(`목록을 한 건도 받지 못함 — ${stats.errors[0] || stopped || '원인 불명'}`);
  if (stopped) err(stopped);

  // 3) 목록 저장 → 서버가 '새로 들어왔거나 회차·최저가·상태가 바뀐 물건'을 알려 줌
  const all = [...listed.values()];
  const needDetail = new Set();
  for (let i = 0; i < (DETAIL_ONLY ? 0 : all.length); i += 200) {
    const chunk = all.slice(i, i + 200);
    try {
      const r = await post({ action: 'onbidSave', items: chunk });
      stats.saved += chunk.length;
      (r.needDetail || []).forEach((id) => needDetail.add(id));
    } catch (e) { err(`목록 저장 ${i}~: ${e.message}`); if (e.fatal) throw e; }
  }
  log(`목록 저장 ${stats.saved}건, 서버가 원문 필요하다고 한 것 ${needDetail.size}건`);

  // 4) 원문(상세): 서버가 알려 준 것 + 진행 중인데 원문이 없거나 옛 판인 것 — 입찰 끝난 물건은 빼고
  const live = (it) => !it.bidEnd || String(it.bidEnd).replace(/\./g, '-') >= NOW_TEXT.slice(0, 10);
  const targets = all.filter((it) => {
    if (!live(it)) return false;
    if (needDetail.has(it.id) || DRY) return true;
    const k = known.get(it.id);
    return !k || (!k.detailEmpty && Number(k.detailVer || 0) < onbid.DETAIL_VERSION);
  }).sort((a, b) => onbid.score(b) - onbid.score(a));
  // 사이트 DB를 못 읽은 날(토큰 오류)에는 무엇이 이미 받아졌는지 모르니, 2주 안 마감 물건만 원문을 받는다(나머지는 묶음 단계가 받음)
  const soon = kst(new Date(Date.now() + 14 * 86400e3)).toISOString().slice(0, 10);
  const targets2 = (NOPOST && !known.size) ? targets.filter((it) => it.bidEnd && String(it.bidEnd).slice(0, 10) <= soon) : targets;
  const todo = LIMIT ? targets2.slice(0, LIMIT) : targets2;
  stats.needDetail = targets.length;
  log(`원문 받을 물건 ${targets.length}건${LIMIT ? ` (시험: ${todo.length}건만)` : ''}`);
  let buf = []; let quotaHit = false;
  const flush = async () => {
    if (!buf.length) return;
    const send = buf; buf = [];
    try { await post({ action: 'onbidSave', merge: true, items: send }); } catch (e) { err(`원문 저장: ${e.message}`); if (e.fatal) throw e; }
  };
  await pool(todo, async (it, k) => {
    if (quotaHit) return 'stop';
    try {
      const raw = await onbid.fetchDetail({ cltrMngNo: it.cltrMngNo, pbctCdtnNo: it.pbctCdtnNo, serviceKey: KEY, raw: true, fetcher: apiFetch });
      const at = new Date().toISOString();
      if (!raw) { stats.detailEmpty++; buf.push({ id: it.id, detailEmptyAt: at }); }
      else {
        const detail = onbid.mapDetail(raw);
        appendJsonl('원문.jsonl', [{ id: it.id, raw }]);
        const doc = { id: it.id, detail, detailAt: at, detailVer: onbid.DETAIL_VERSION };
        if (!it.pnu && detail.pnu) doc.pnu = detail.pnu;
        buf.push(doc); stats.details++;
      }
    } catch (e) {
      if (isRate(e)) return 'rate';
      if (isQuota(e) || isAuth(e)) { quotaHit = true; err(`원문 중단: ${e.message}`); return 'stop'; }
      err(`원문 ${it.id}: ${e.message}`);
    }
    if (buf.length >= 50) await flush();
    if ((stats.details + stats.detailEmpty) % 500 === 0 && stats.details) log(`원문 받음 ${stats.details}/${todo.length} (빈 원문 ${stats.detailEmpty}, 간격 ${gap}ms)`);
    return 'ok';
  });
  await flush();
  log(`원문 끝: 받음 ${stats.details}, 빈 원문 ${stats.detailEmpty}${quotaHit ? ' — 한도·인증으로 중단' : ''}`);

  // 5) 입찰 끝난 물건 결과(낙찰·유찰·낙찰가) — 결과 없는 것, 하루 한 번, 최대 5번
  if (!DRY) {
    const dayAgo = Date.now() - 20 * 3600e3;
    const ended = [...known.values()].filter((k) => k.cltrMngNo && k.pbctCdtnNo && !k.hasResult && k.bidEnd && String(k.bidEnd) < NOW_TEXT
      && (k.resultTries || 0) < 5 && (!k.resultCheckedAt || new Date(k.resultCheckedAt).getTime() < dayAgo));
    log(`결과 확인할 끝난 물건 ${ended.length}건`);
    const out = [];
    await pool(ended, async (k) => {
      try {
        const info = await onbid.fetchBidInfo({ cltrMngNo: k.cltrMngNo, pbctCdtnNo: k.pbctCdtnNo, serviceKey: KEY, fetcher: apiFetch });
        const result = onbid.resultFor({ round: k.round, minBid: k.minBid }, info);
        const upd = { id: k.id, resultCheckedAt: new Date().toISOString(), resultTries: (k.resultTries || 0) + 1 };
        if (info) upd.bidInfo = info;
        if (result) { upd.result = result; stats.results++; } else stats.resultPending++;
        out.push(upd);
      } catch (e) { if (isRate(e)) return 'rate'; if (!isQuota(e)) err(`결과 ${k.id}: ${e.message}`); }
      return 'ok';
    });
    appendJsonl('결과.jsonl', out);
    for (let i = 0; i < out.length; i += 200) {
      try { await post({ action: 'onbidSave', merge: true, items: out.slice(i, i + 200) }); } catch (e) { err(`결과 저장: ${e.message}`); }
    }
    log(`결과: 채움 ${stats.results}, 아직 ${stats.resultPending}`);

    // 6) 입찰결과목록: 최근 4일 개찰된 것 전부(채점 자료)
    const from = kst(new Date(Date.now() - 7 * 86400e3)).toISOString().slice(0, 10).replace(/-/g, ''); // 2026-12-08: 4일 → 7일(실행이 빠진 날도 메움, 묶음에서 겹침 제거)
    // 2026-11-09 점검: 수도권 밖 땅·섬(11.06부터 목록 수집)도 결과를 받는다 — 전에는 수도권·파산만 받아 수도권 밖 끝난 물건 결과가 7% 뿐이었음
    const NATION = onbid.PROPERTY_CODES.split(',').filter((c) => c !== onbid.BANKRUPT_CODE).join(',');
    const parts = [...onbid.CAPITAL_SIDO.map((sido) => ({ sido, prptDivCd: onbid.PROPERTY_CODES })), { sido: null, prptDivCd: onbid.BANKRUPT_CODE },
      { sido: null, prptDivCd: NATION, keep: onbid.keepOutsideCapital, label: '수도권 밖 땅·섬' },
      { sido: null, prptDivCd: onbid.PROPERTY_CODES, label: '전국 전부(보관)', archive: true }]; // 2026-12-08: 낙찰가·응찰자 수를 전국 전부 남김(사이트 DB에는 안 올림)
    for (const part of parts) {
      for (let pageNo = 1; pageNo <= 300; pageNo++) {
        try {
          const page = await onbid.fetchResultPage({ ...part, from, to: TODAY, pageNo, serviceKey: KEY, fetcher: apiFetch });
          const rows = page.rows.filter((r) => r.cltrMngNo).map(onbid.mapResultRow).filter((r) => !part.sido || !r.sido || r.sido === part.sido).filter((r) => !part.keep || part.keep(r));
          appendJsonl('입찰결과목록.jsonl', rows);
          if (rows.length && !part.archive) await post({ action: 'onbidResultRows', rows });
          stats.resultRows += rows.length;
          if (!page.rows.length || pageNo * 100 >= (page.total || 0)) break;
        } catch (e) { if (isRate(e)) { gap = Math.min(3000, gap * 2); await sleep(gap); pageNo--; continue; } err(`결과목록 ${part.label || part.sido || '파산'}: ${e.message}`); break; }
        await sleep(gap);
      }
    }
    log(`입찰결과목록 ${stats.resultRows}행`);
  }

  // 7) 수집 기록 → 관리자 화면 '수집 현황'
  const min = Math.round((Date.now() - t0) / 60000);
  const state = { listedDay: TODAY, lastBulk: { day: TODAY, minutes: min, ...stats, errors: stats.errors.slice(0, 10), errorCount: stats.errors.length } };
  if (!stopped && !quotaHit) { state.lastDay = TODAY; state.lastFullDay = TODAY; }
  try { await post({ action: 'onbidState', state }); } catch (e) { log('수집 기록 저장 실패', e.message); }
  if (!DRY && !stopped) { try { await post({ action: 'onbidState', name: 'onbidResults', state: { lastDay: TODAY } }); } catch { /* 무시 */ } }
  if (OUT) fs.writeFileSync(path.join(OUT, '요약.json'), JSON.stringify(state, null, 1));
  log(`=== 끝 (${min}분) 목록 ${stats.listRows} · 보관(범위 밖) ${stats.archiveRows || 0} · 원문 ${stats.details}/${stats.needDetail} · 결과 ${stats.results} · 결과목록 ${stats.resultRows} · 오류 ${stats.errors.length}`);
}

main().catch((e) => { log('멈춤:', e.message); process.exitCode = /SERVER_OLD/.test(e.message) ? 3 : 1; });
