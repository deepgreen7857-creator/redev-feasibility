// 이 파일이 하는 일: 토지이음 정비구역 최초 지정 고시 원문·도면 받기(GitHub 작업 gosi.yml)
// 토지이음 고시정보에서 올해 정비구역 '최초 지정' 고시(목록 [신규])의 원문·도면 첨부를 모두 받는다(2026-12-08)
//   node tools/gosi-fetch.cjs <받을 폴더> [시작일 2026-01-01] [끝일 오늘]
//   - 검색어 '정비구역 지정' 전 쪽을 훑어 [신규]만, 제목에 '정정'·'변경'만 있는 것과 재개발·재건축이 아닌 것(주거환경개선·환경정비·역사문화권 등)은 뺌
//   - 고시마다 <폴더>/<seq>/ 에 첨부 원본 그대로 + meta.json(제목·고시번호·고시기관·고시일·첨부 목록)
//   - 전체 목록은 <폴더>/list.json. 천천히(요청 사이 0.7~1.5초)
'use strict';
const fs = require('fs'), path = require('path');
const LIMIT = Number(process.env.GOSI_LIMIT) || 12, SKIP = new Set((process.env.GOSI_SKIP || '').split(/\s+/).filter(Boolean));   // 한 번에 받을 고시 수, 이미 받은 것
const OUT = process.argv[2] || 'gosi-out', START = process.argv[3] || '2026-01-01', END = process.argv[4] || new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const BASE = 'https://www.eum.go.kr';
const sleep = ms => new Promise(r => setTimeout(r, ms)), pause = () => sleep(3000 + Math.random() * 3000);   // 천천히(2026-12-09: 빠른 재시도 뒤 서버가 막힌 일)
const dec = new TextDecoder('euc-kr');
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36' };
const strip = s => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

const PROXY = process.env.EUM_PROXY, PTOKEN = process.env.EUM_PROXY_TOKEN;   // 서울 수집 함수(ingestCourt action 'eum') — 미국 IP는 토지이음에 막힘
async function get(url, opt = {}) {
  const tries = opt.tries || 2;
  for (let i = 0; i < tries; i++) {
    try { const u = new URL(url); const r = PROXY
        ? await fetch(PROXY, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${PTOKEN}` }, body: JSON.stringify({ action: 'eum', path: u.pathname.replace(/^\//, ''), query: u.search.replace(/^\?/, ''), form: opt.body ? String(opt.body) : '', utf8: !!opt.utf8 }), signal: AbortSignal.timeout(opt.timeout || 60000) })
        : await fetch(url, { ...opt, headers: { ...UA, ...(opt.headers || {}) } }); if (r.ok) return r; console.log('응답', r.status, url.slice(0, 90), (await r.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 160)); } catch (e) { console.log('실패', e.message, url); }
    await sleep(3000 * (i + 1));
  }
  return null;
}
async function listPage(p) {
  // 토지이음은 EUC-KR 페이지라 검색어를 EUC-KR로 보내야 함(UTF-8이면 0건) — '정비구역 지정'
  const body = `pageNo=${p}&mode=&zonenm_t=&area=&chrgorg_t=&selSggCd=&mobile_yn=&zonenm=%C1%A4%BA%F1%B1%B8%BF%AA%20%C1%F6%C1%A4&select2=&select3=&startdt=${START}&enddt=${END}&chrgorg=&gosichrg=&gosino=&geul_yn=Y&gihyung_yn=Y&silsi_yn=Y&prj_cat_cd=&listSize=50`;   // 화면 양식의 칸을 모두 보내야 목록이 나옴(mode는 빈 값)
  const r = await get(BASE + '/web/gs/gv/gvGosiList.jsp', { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  if (!r) return [];
  const h = dec.decode(await r.arrayBuffer());
  const rows = [];
  for (const m of h.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const a = m[1].match(/href=["']gvGosiDet\.jsp\?seq=(\d+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/); if (!a) continue;   // 링크 따옴표가 작은따옴표
    const tds = [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(x => strip(x[1]));
    rows.push({ seq: a[1], title: strip(a[2]), tds });
  }
  return rows;
}
const KEEP = t => /^\[신규\]/.test(t) && /재개발|재건축/.test(t) && !/정정|주거환경개선|환경정비|역사문화|특별정비/.test(t);

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const all = new Map();
  for (let p = 1; p <= 40; p++) {
    const rows = await listPage(p); console.log(`목록 ${p}쪽 ${rows.length}건`);
    if (!rows.length) break;
    let fresh = 0; rows.forEach(r => { if (!all.has(r.seq)) { all.set(r.seq, r); fresh++; } });
    if (!fresh) break;
    await pause();
  }
  const list = [...all.values()];
  const pickAll = list.filter(r => KEEP(r.title));
  const pick = pickAll.filter(r => !SKIP.has(r.seq)).slice(0, LIMIT);
  console.log(`최초 지정 ${pickAll.length}건 중 이미 받은 것 ${pickAll.length - pickAll.filter(r => !SKIP.has(r.seq)).length}건, 이번에 ${pick.length}건`);
  // 같은 제목이 여러 번(지형도면 따로 등) 올라온 것은 모두 받음 — 첨부가 나뉘어 있을 수 있음
  console.log(`전체 ${list.length}건 중 최초 지정(재개발·재건축) ${pick.length}건`);
  const done = [];
  for (const [i, r] of pick.entries()) {
    const dir = path.join(OUT, r.seq); fs.mkdirSync(dir, { recursive: true });
    const d = await get(`${BASE}/web/gs/gv/gvGosiDet.jsp?seq=${r.seq}`); if (!d) { done.push({ ...r, err: 'detail' }); continue; }
    const h = dec.decode(await d.arrayBuffer());
    const cell = k => { const m = h.match(new RegExp(k + '[\\s\\S]{0,300}?<td[^>]*>([\\s\\S]*?)</td>')); return m ? strip(m[1]) : ''; };
    const files = [...new Set([...h.matchAll(/download\('([^']+)',\s*'([^']+)'\)/g)].map(m => m[2]))];
    const got = [];
    for (const [j, f] of files.entries()) {
      await pause();
      const res = await get(BASE + '/web/FileDownload.do', { method: 'POST', body: new URLSearchParams({ file: f, gosi: 'Y', seq: r.seq, mobile_yn: '' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' }, utf8: true, tries: 1, timeout: 40000 });
      if (!res) { got.push({ f, err: 'download' }); continue; }
      const buf = Buffer.from(await res.arrayBuffer());
      const name = `${String(j).padStart(2, '0')}_${path.basename(f).replace(/[\\/:*?"<>|]/g, '_')}`.slice(0, 120);
      fs.writeFileSync(path.join(dir, name), buf); got.push({ f, name, bytes: buf.length });
    }
    const meta = { ...r, no: cell('고시번호'), org: cell('고시기관'), date: cell('고시일'), files: got };
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 1));
    done.push(meta); console.log(`[${i + 1}/${pick.length}] ${r.seq} ${r.title.slice(0, 50)} — 첨부 ${got.length}`);
    await pause();
  }
  fs.writeFileSync(path.join(OUT, 'list.json'), JSON.stringify({ at: new Date().toISOString(), start: START, end: END, total: list.length, firstDesignation: pickAll.map(r => ({ seq: r.seq, title: r.title })), all: list }, null, 1));
  console.log(`이번에 받음 ${done.length}건, 남은 것 ${pickAll.length - SKIP.size - done.length}건`);
})();
