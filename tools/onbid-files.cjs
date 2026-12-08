// 공매 첨부 원본 받기 — 감정평가서 PDF·물건 사진을 온비드에서 내려받아 data-onbid-files 가지에 쌓는다(2026-12-09 사용자 '수집 단계에서 받고 첨부파일로 다 받아놔야지').
//  GitHub 서버(.github/workflows/onbid-files.yml)에서 돎 — 클라우드 Claude는 온비드에 못 닿음.
//  node tools/onbid-files.cjs <요청 json> <data-onbid 폴더> <출력 폴더>
//  요청 json: [{ "mng": "2026-03041-001", "name": "홍성 상송리 54" }, …]  — 이미 받은 관리번호는 건너뜀(출력 폴더의 <관리번호>/index.json)
'use strict';
const fs = require('fs');
const path = require('path');
const [REQ, DATA, OUT] = process.argv.slice(2);
// REQ가 '--watched'면 검토·추천 물건(review/공매-예측채점.json·items·land·judge/picks.json의 관리번호)을 자동으로 — 정기 공매 수집 뒤에 돎
const reqs = REQ === '--watched'
  ? [...new Set(['review/공매-예측채점.json', 'review/items.json', 'review/land.json', 'judge/picks.json'].flatMap((f) => { try { return [...fs.readFileSync(f, 'utf8').matchAll(/(\d{4}-\d{4,5}-\d{3,6})/g)].map((m) => m[1]); } catch { return []; } }))].map((mng) => ({ mng }))
  : JSON.parse(fs.readFileSync(REQ, 'utf8'));
const want = new Set(reqs.map((r) => r.mng));
const det = new Map();
const scan = (f) => { try { for (const x of JSON.parse(fs.readFileSync(f, 'utf8'))) if (want.has(x.cltrMngNo) && x.detail && !det.has(x.cltrMngNo)) det.set(x.cltrMngNo, { detail: x.detail, title: x.title }); } catch { /* 없음 */ } };
scan(path.join(DATA, 'items.json'));
for (const d of ['all', 'archive']) { const p = path.join(DATA, d); if (fs.existsSync(p)) for (const f of fs.readdirSync(p)) scan(path.join(p, f)); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kindOf = (b) => (b.slice(0, 4).toString() === '%PDF' ? 'pdf' : (b[0] === 0xff && b[1] === 0xd8) ? 'jpg' : b.slice(1, 4).toString() === 'PNG' ? 'png' : null);
(async () => {
  let n = 0;
  for (const r of reqs) {
    const dir = path.join(OUT, r.mng);
    if (fs.existsSync(path.join(dir, 'index.json')) && !r.force) { console.log('이미 있음', r.mng); continue; }
    const it = det.get(r.mng);
    if (!it) { console.log('원문 없음(묶음에 detail 없음)', r.mng); continue; }
    fs.mkdirSync(dir, { recursive: true });
    const d = it.detail;
    const pdfs = [...new Set([d.appraisalFile, ...((d.appraisals || []).map((a) => a.file))].filter(Boolean))];
    // 사진 주소의 썸네일 표시(downloadImageKind=THNL_NM)를 빼면 원본 크기
    const photos = [...new Set((d.photos || []).map((u) => String(u).replace(/&?downloadImageKind=THNL_NM/, '')))];
    const files = [];
    for (const [i, u] of [...pdfs.map((u) => ['감정평가서', u]), ...photos.map((u) => ['사진', u])].entries()) {
      const [label, url] = u;
      try {
        const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://www.onbid.co.kr/' }, signal: AbortSignal.timeout(90e3) });
        const b = Buffer.from(await res.arrayBuffer());
        const k = kindOf(b);
        if (!res.ok || !k) { files.push({ label, url, error: `${res.status} ${b.length}바이트` }); continue; }
        const name = `${label}-${String(i + 1).padStart(2, '0')}.${k}`;
        fs.writeFileSync(path.join(dir, name), b);
        files.push({ label, name, size: b.length });
      } catch (e) { files.push({ label, url, error: String(e.message || e).slice(0, 80) }); }
      await sleep(400);
    }
    fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ mng: r.mng, name: r.name || it.title, title: it.title, at: new Date().toISOString(), files }, null, 1));
    console.log(r.mng, r.name || it.title, files.map((f) => f.name || `실패(${f.error})`).join(' · '));
    n++;
  }
  console.log(`받음 ${n}건`);
})();
