// 판단 자료 월별 보관(2026-12-06 파일 관리) — 15만 바이트가 넘지 않게 지난 달 기록을 '이름-보관-YYYY-MM.json'으로 옮김
//  node tools/roll-data.js   (판단기록장·공매 매일 검토가 커밋 전에 돌림. 여러 번 돌려도 같음)
//  - judge/picks.json: 이번 달이 아닌 날짜 기록 → judge/picks-보관-YYYY-MM.json (날짜 새것 먼저)
//  - review/items.json·land.json: 마지막 회차 날짜가 14일 넘게 지난(결과 기록이 끝난) 물건 → review/<이름>-보관-YYYY-MM.json(마지막 회차 달)
//  - 각 보관 목록은 <이름>-보관.json(달 목록). 화면은 JbsPriv.jsonAll로 원래 파일 + 보관을 이어 읽음
//  지우는 기록은 없음 — 옮기기만 함
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const kst = new Date(Date.now() + 9 * 3600e3), MONTH = kst.toISOString().slice(0, 7);
const OLD = new Date(kst.getTime() - 14 * 864e5).toISOString().slice(0, 10);
const rd = f => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const wr = (f, d) => fs.writeFileSync(path.join(ROOT, f), JSON.stringify(d, null, 1) + '\n');
function roll(file, monthOf, keyOf) {
  if (!fs.existsSync(path.join(ROOT, file))) return;
  const base = file.replace(/\.json$/, ''), list = rd(file), keep = [], moved = {};
  for (const x of list) { const m = monthOf(x); if (m) (moved[m] = moved[m] || []).push(x); else keep.push(x); }
  const months = Object.keys(moved); if (!months.length) { console.log(`${file}: 옮길 것 없음`); return; }
  const idxF = `${base}-보관.json`, idx = new Set(fs.existsSync(path.join(ROOT, idxF)) ? rd(idxF) : []);
  for (const m of months) {
    const pf = `${base}-보관-${m}.json`, old = fs.existsSync(path.join(ROOT, pf)) ? rd(pf) : [];
    const have = new Set(old.map(keyOf)), add = moved[m].filter(x => !have.has(keyOf(x)));
    wr(pf, add.concat(old.filter(x => !moved[m].some(y => keyOf(y) === keyOf(x)))).concat(moved[m].filter(x => have.has(keyOf(x)))).filter((x, i, a) => a.findIndex(y => keyOf(y) === keyOf(x)) === i));
    idx.add(m); console.log(`${file} → ${pf} ${moved[m].length}건`);
  }
  wr(idxF, [...idx].sort()); wr(file, keep);
}
roll('judge/picks.json', d => (String(d.date || '').slice(0, 7) < MONTH ? String(d.date).slice(0, 7) : null), d => d.date);
const lastRound = it => (it.rounds || []).map(r => String(r.date || '')).sort().pop() || '';
for (const f of ['review/items.json', 'review/land.json']) roll(f, it => { const d = lastRound(it); return d && d < OLD ? d.slice(0, 7) : null; }, it => it.id);
