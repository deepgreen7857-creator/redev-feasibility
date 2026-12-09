// 공매 원본 보관 — 범위 물건(수도권 주택·땅·파산)의 감정평가서 PDF·사진을 온비드에서 받아 물건마다 zip으로 묶어 GitHub 릴리스에 올리고, 목록(원본목록.json)을 남긴다.
//  사용자 결정(2026-12-09): '원문은 다 GitHub에 있어야', 구글 드라이브는 무료 15GB라 부족 → 릴리스(용량 제한 없음·0원)에 두고, 공개 문서가 아닌 것(직접 뗀 등기부·전입세대열람)만 JBS_DATA_KEY로 잠가서 올림.
//  GitHub 서버(.github/workflows/onbid-files.yml)에서 돎 — 클라우드 Claude는 온비드에 못 닿음. 나중에 석남동 서버(NAS)가 릴리스에서 끌어가 외장하드에 보관.
//  node tools/onbid-release.cjs <data-onbid 폴더> <data-onbid-files 폴더> [--minutes 40] [--ids 관리번호,…] [--dry]
//   · 순서: 검토·추천 물건(review·judge) → 범위 물건 중 마감 가까운 순 → 나머지. 이미 목록에 있으면 건너뜀. 시간 예산이 끝나면 다음 실행이 이어서.
//   · data-onbid-files 폴더에 예전 방식으로 쌓인 <관리번호>/ 폴더(PDF·사진)가 있으면 그것을 먼저 릴리스로 옮기고 폴더는 지움(가지가 무거워지지 않게).
//   · 릴리스 이름 onbid-src-YYYY-MM-<n> — 릴리스 하나에 파일 1,000개 한도라 950개마다 다음 번호.
//   · 잠금 파일(.enc): 'JBSENC1' + salt 16 + iv 12 + (AES-256-GCM 암호문 + 태그 16), 키 = PBKDF2-SHA256(JBS_DATA_KEY, salt, 250000) — tools/seal-data.js와 같은 비밀번호.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const VAL = new Set(['--minutes', '--ids']);
const [DATA, OUT] = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && VAL.has(argv[i - 1])));
const MINUTES = Number(opt('--minutes', process.env.ONBID_FILES_MINUTES || 40));
const ONLY = opt('--ids', '') ? new Set(opt('--ids', '').split(',')) : null;
const DRY = argv.includes('--dry');
const REPO = process.env.GITHUB_REPOSITORY || 'deepgreen7857-creator/redev-feasibility';
const PASS = process.env.JBS_DATA_KEY || '';
const ASCII = { 감정평가서: 'appraisal', 사진: 'photo', 명세서: 'statement', 공고문: 'notice', 등기부: 'registry', 전입세대열람: 'residents' };
const SEAL_LABELS = new Set(['등기부', '전입세대열람']);   // 잠가서 올릴 문서 — 사용자가 직접 뗀 비공개 문서만. 감정평가서·사진·공매재산명세서·매각물건명세서는 누구나 보는 공개 문서(이름 가림)라 그대로(2026-12-09 사용자)
if (!DATA || !OUT) { console.error('사용법: node tools/onbid-release.cjs <data-onbid 폴더> <data-onbid-files 폴더> [--minutes 40]'); process.exit(2); }
const T0 = Date.now();
const left = () => MINUTES * 60e3 - (Date.now() - T0);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kindOf = (b) => (b.slice(0, 4).toString() === '%PDF' ? 'pdf' : (b[0] === 0xff && b[1] === 0xd8) ? 'jpg' : b.slice(1, 4).toString() === 'PNG' ? 'png' : null);
const sha1 = (b) => crypto.createHash('sha1').update(b).digest('hex');
const gh = (args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });

function seal(buf) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(PASS, salt, 250000, 32, 'sha256');
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  return Buffer.concat([Buffer.from('JBSENC1'), salt, iv, c.update(buf), c.final(), c.getAuthTag()]);
}

// ── 목록
const MAN = path.join(OUT, '원본목록.json');
fs.mkdirSync(OUT, { recursive: true });
const man = fs.existsSync(MAN) ? JSON.parse(fs.readFileSync(MAN, 'utf8')) : { about: '공매 원본(감정평가서 PDF·사진) 보관 목록 — 파일은 GitHub 릴리스 <tag>의 <asset>(물건마다 zip). tools/onbid-release.cjs가 만듦', items: {} };
const save = () => { if (!DRY) fs.writeFileSync(MAN, JSON.stringify(man, null, 1) + '\n'); };

// ── 대상: 검토·추천 → 범위(마감 가까운 순)
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const items = readJson(path.join(DATA, 'items.json')) || [];
const det = new Map();
for (const x of items) if (x.detail && !det.has(x.cltrMngNo)) det.set(x.cltrMngNo, x);
for (const d of ['all', 'archive']) {
  const p = path.join(DATA, d);
  if (fs.existsSync(p)) for (const f of fs.readdirSync(p)) for (const x of (readJson(path.join(p, f)) || [])) if (x && x.detail && !det.has(x.cltrMngNo)) det.set(x.cltrMngNo, x);
}
const watched = [...new Set(['review/공매-예측채점.json', 'review/items.json', 'review/land.json', 'judge/picks.json']
  .flatMap((f) => { try { return [...fs.readFileSync(f, 'utf8').matchAll(/(\d{4}-\d{4,5}-\d{3,6})/g)].map((m) => m[1]); } catch { return []; } }))];
const now = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
const nextEnd = new Map();
for (const x of items) {
  if (x.gone) continue;
  const e = x.bidEnd || '9999';
  if (e >= now && (!nextEnd.has(x.cltrMngNo) || e < nextEnd.get(x.cltrMngNo))) nextEnd.set(x.cltrMngNo, e);
}
const scope = [...new Set(items.filter((x) => !x.gone).map((x) => x.cltrMngNo))].sort((a, b) => (nextEnd.get(a) || '9999').localeCompare(nextEnd.get(b) || '9999'));
let order = [...new Set([...watched, ...scope])];
if (ONLY) order = order.filter((m) => ONLY.has(m)).concat([...ONLY].filter((m) => !order.includes(m)));

// ── 릴리스 고르기
let rel = null;   // { tag, count }
function pickRelease() {
  if (rel && rel.count < 950) return rel;
  const ym = now.slice(0, 7);
  let list = [];
  try { list = JSON.parse(gh(['api', `repos/${REPO}/releases?per_page=100`])); } catch (e) { console.log('릴리스 목록 실패', String(e.stderr || e).slice(0, 200)); }
  for (let n = 1; n < 100; n++) {
    const tag = `onbid-src-${ym}-${n}`;
    const r = list.find((x) => x.tag_name === tag);
    if (r && r.assets && r.assets.length >= 950) continue;
    if (!r && !DRY) gh(['release', 'create', tag, '--repo', REPO, '--title', `공매 원본 ${ym} (${n})`, '--notes', '공매 감정평가서 PDF·사진 원본 — 물건마다 <관리번호>.zip. 목록은 data-onbid-files 가지 원본목록.json. 잠긴 파일(.enc)은 JBS_DATA_KEY로 풂(tools/onbid-release.cjs 설명).', '--latest=false']);
    rel = { tag, count: r ? r.assets.length : 0 };
    return rel;
  }
  throw new Error('릴리스 번호가 넘침');
}

function packAndUpload(mng, dir, meta) {
  const zip = path.join(os.tmpdir(), `${mng}.zip`);
  try { fs.unlinkSync(zip); } catch { /* 없음 */ }
  execFileSync('zip', ['-q', '-0', '-j', zip, ...fs.readdirSync(dir).map((f) => path.join(dir, f))]);
  const size = fs.statSync(zip).size;
  const r = pickRelease();
  if (!DRY) gh(['release', 'upload', r.tag, zip, '--repo', REPO, '--clobber']);
  r.count++;
  man.items[mng] = { ...meta, tag: r.tag, asset: `${mng}.zip`, size, at: new Date().toISOString() };
  fs.unlinkSync(zip);
  return size;
}

async function fetchItem(mng) {
  const x = det.get(mng);
  if (!x) return { skip: '원문 없음' };
  const d = x.detail;
  const pdfs = [...new Set([d.appraisalFile, ...((d.appraisals || []).map((a) => a.file))].filter(Boolean))];
  const photos = [...new Set((d.photos || []).map((u) => String(u).replace(/&?downloadImageKind=THNL_NM/, '')))];
  const jobs = [...pdfs.map((u) => ['감정평가서', u]), ...photos.map((u) => ['사진', u])];   // 명세서 주소가 생기면 ['명세서', u]로 더함(공개 문서라 그대로)
  if (!jobs.length) return { skip: '첨부 주소 없음' };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onbid-'));
  const files = [], seen = new Set();
  for (const [i, [label, url]] of jobs.entries()) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://www.onbid.co.kr/' }, signal: AbortSignal.timeout(90e3) });
      let b = Buffer.from(await res.arrayBuffer());
      const k = kindOf(b);
      if (!res.ok || !k) { files.push({ label, error: `${res.status} ${b.length}바이트` }); continue; }
      const h = sha1(b);
      if (seen.has(h)) continue;   // 같은 감정서가 두 번 걸린 경우
      seen.add(h);
      let name = `${ASCII[label] || 'file'}-${String(i + 1).padStart(2, '0')}.${k}`, sealed = false;   // zip 안 이름은 영문(GitHub 서버 zip이 한글 이름을 #U… 로 깨뜨림, 2026-12-09) — 한글 종류는 index.json label
      if (SEAL_LABELS.has(label)) {
        if (PASS.length < 8) { files.push({ label, error: 'JBS_DATA_KEY 없어 잠그지 못해 올리지 않음' }); continue; }
        b = seal(b); name += '.enc'; sealed = true;
      }
      fs.writeFileSync(path.join(dir, name), b);
      files.push({ label, name, size: b.length, sha1: h, sealed });
    } catch (e) { files.push({ label, error: String(e.message || e).slice(0, 80) }); }
    await sleep(400);
  }
  if (!files.some((f) => f.name)) { fs.rmSync(dir, { recursive: true, force: true }); return { skip: '내려받기 실패', files }; }
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ mng, title: x.title, track: x.track, at: new Date().toISOString(), files }, null, 1));
  return { dir, files, title: x.title, track: x.track };
}

(async () => {
  let moved = 0, done = 0, bytes = 0, skipped = 0;
  // 1) 예전 방식(가지 안 <관리번호>/ 폴더) → 릴리스로 옮김
  for (const f of fs.readdirSync(OUT)) {
    const dir = path.join(OUT, f);
    if (!/^\d{4}-\d{4,5}-\d{3,6}$/.test(f) || !fs.statSync(dir).isDirectory()) continue;
    if (!man.items[f]) {
      const idx = readJson(path.join(dir, 'index.json')) || {};
      const fl = fs.readdirSync(dir).filter((n) => n !== 'index.json');
      // 같은 내용 파일은 하나만
      const seen = new Set();
      for (const n of fl) { const h = sha1(fs.readFileSync(path.join(dir, n))); if (seen.has(h)) fs.unlinkSync(path.join(dir, n)); else seen.add(h); }
      bytes += packAndUpload(f, dir, { title: idx.title || idx.name, files: (idx.files || []).filter((x) => fs.existsSync(path.join(dir, x.name || '@'))) });
      moved++;
    }
    if (!DRY) fs.rmSync(dir, { recursive: true, force: true });
    save();
  }
  // 2) 새로 받기
  for (const mng of order) {
    if (left() < 60e3) { console.log('시간 예산 끝 — 다음 실행이 이어서'); break; }
    if (man.items[mng]) continue;
    const r = await fetchItem(mng);
    if (r.skip) { skipped++; if (r.skip !== '원문 없음') console.log(mng, r.skip); continue; }
    try {
      bytes += packAndUpload(mng, r.dir, { title: r.title, track: r.track, files: r.files.map(({ label, name, size, sealed, error }) => ({ label, name, size, sealed, error })) });
      done++;
      if (done % 20 === 0) { save(); console.log(`… ${done}건 · ${(bytes / 1048576).toFixed(0)}MB`); }
    } catch (e) { console.log(mng, '올리기 실패', String(e.stderr || e.message || e).slice(0, 200)); }
    fs.rmSync(r.dir, { recursive: true, force: true });
  }
  save();
  const total = Object.keys(man.items).length;
  const remain = order.filter((m) => !man.items[m]).length;
  console.log(`원본 보관: 이번 ${done}건(옮김 ${moved}) · ${(bytes / 1048576).toFixed(0)}MB · 건너뜀 ${skipped} · 누적 ${total}건 · 남은 범위 ${remain}건`);
})();
