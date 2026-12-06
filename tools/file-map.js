// 파일 관리 점검·지도(2026-12-06 사용자 요구 '파일은 계속 늘어날 텐데 관리 체계를 검토해 둬야')
//  node tools/file-map.js          → docs/파일지도.md 를 새로 만들고, 문제(아래 4가지)를 화면에 보임
//  node tools/file-map.js --check  → 문제만 보임(파일은 안 씀). GitHub '파일 점검'이 push마다 돌림
//
//  관리 규칙(CLAUDE.md '파일 관리'와 같음)
//   1. 한 파일 = 한 역할. 코드 파일 맨 위 주석 첫 줄에 '이 파일이 하는 일'을 쓴다(이 도구가 지도에 그대로 옮김)
//   2. 크기 기준: 코드 3만 자(계산 엔진 shared/arch-geom.js 등 ENGINE은 4만 자), 판단 자료(judge·review .json) 15만 바이트 — 지난 기록은 tools/roll-data.js가 '이름-보관-YYYY-MM.json'으로 옮김(보관 파일은 기준에서 뺌)
//      넘으면 그 파일을 고치는 작업 안에서 기능 단위로 나눈다. 나눈 뒤 동작 기록 비교로 다름 0 확인
//   3. 어느 페이지·코드에서도 부르지 않는 코드 파일은 '안 쓰는 파일'로 표시 — 지울지 사용자 확인
//   4. 백업 파일(.bak·bak-)은 저장소에 두지 않는다(git 기록에 이미 남음). 새로 만들지 말 것
'use strict';
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const CHECK = process.argv.includes('--check');
const LIMIT = 30000, ENGINE_LIMIT = 40000, DATA_LIMIT = 150000;
const ENGINE = new Set(['shared/arch-geom.js', 'shared/site-plan.js', 'shared/arch-check.js', 'shared/simple-plan.js', 'shared/feas.js', 'shared/topo.js']);
const all = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
const OUTSIDE = /(^auction\/assets\/|node_modules|\.min\.js$|^stock\/d3|^tools\/ui-test\/node_modules)/;
const isBak = f => /\.bak|bak-|bak_\d/.test(f);
const code = all.filter(f => /\.(js|cjs|mjs|jsx|html)$/.test(f) && !OUTSIDE.test(f) && !isBak(f));
const text = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { return ''; } };
const chars = s => [...s].length;

// 역할: 맨 위 주석 첫 줄(//, /* , <!-- , <title>)
function roleOf(f, s) {
  const lines = s.split('\n').slice(0, 12).map(l => l.trim()).filter(Boolean);
  for (const l of lines) {
    let m = l.match(/^\/\/\s*(.+)/) || l.match(/^\/\*+\s*(.+?)(\*\/)?$/) || l.match(/^<!--\s*(.+?)(-->)?$/);
    if (m && m[1].replace(/[*\-=\s]/g, '').length > 3) return m[1].replace(/\s*\*\/$/, '').trim().slice(0, 110);
  }
  const t = s.match(/<title>([^<]+)<\/title>/); if (t) return `화면: ${t[1].trim()}`.slice(0, 110);
  return '';
}
// 누가 부르나: script src·import·require·Worker·fetch 문자열에 파일 이름이 나오는 곳
const base = f => path.basename(f);
const bodies = code.map(f => [f, text(f)]);
function usersOf(f) {
  if (/(^|\/)index\.html$/.test(f) || /^\.github\//.test(f)) return ['(진입 화면)'];
  const b = base(f).replace(/\.(m?js|cjs|jsx)$/, '');
  const re = new RegExp(`[\\/'"\`]${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\.(m?js|cjs|jsx|html))?(\\?|['"\`])`);
  return bodies.filter(([g, s]) => g !== f && re.test(s)).map(([g]) => g);
}

const rows = [], problems = { big: [], noRole: [], unused: [], bak: all.filter(isBak) };
for (const [f, s] of bodies) {
  const n = chars(s), lim = ENGINE.has(f) ? ENGINE_LIMIT : LIMIT, role = roleOf(f, s);
  const users = /^(tools|court-collector|auction-server|\.github)\//.test(f) || /test/.test(f) ? ['(도구·서버·시험 — 직접 실행)'] : usersOf(f);
  rows.push({ f, n, role, users });
  if (n > lim) problems.big.push(`${f} ${Math.round(n / 1000)}천 자(기준 ${lim / 10000}만)`);
  if (!role) problems.noRole.push(f);
  if (!users.length) problems.unused.push(f);
}
for (const f of all.filter(f => /^(judge|review)\/[^/]+\.json$/.test(f) && !isBak(f) && !/-보관/.test(f))) {   // 보관 파일은 고치지 않으니 기준에서 뺌
  const n = fs.statSync(path.join(ROOT, f)).size;
  if (n > DATA_LIMIT) problems.big.push(`${f} ${Math.round(n / 1000)}KB(기준 ${DATA_LIMIT / 1000}KB)`);
}

const say = (t, list) => { if (list.length) { console.log(`\n■ ${t} ${list.length}개`); list.slice(0, 60).forEach(x => console.log('  - ' + x)); } };
say('크기 기준을 넘은 파일(나눌 차례)', problems.big);
say('맨 위 역할 주석이 없는 파일', problems.noRole);
say('어디서도 부르지 않는 코드 파일(지울지 사용자 확인)', problems.unused);
say('저장소에 남은 백업 파일(git 기록에 있으니 정리 대상)', problems.bak);
if (!problems.big.length && !problems.noRole.length && !problems.unused.length && !problems.bak.length) console.log('문제 없음');

if (!CHECK) {
  const byDir = {};
  rows.forEach(r => { const d = r.f.includes('/') ? r.f.split('/')[0] : '(맨 위)'; (byDir[d] = byDir[d] || []).push(r); });
  const md = ['# 파일 지도 (자동 생성 — 손으로 고치지 말 것)', '',
    `만든 때: ${new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace('T', ' ')} · \`node tools/file-map.js\``, '',
    '고칠 기능을 찾을 때 이 표에서 파일을 고르고 **그 파일만** 연다. 역할은 각 파일 맨 위 주석 첫 줄이다.', '',
    `크기 기준: 코드 ${LIMIT / 10000}만 자(계산 엔진 ${ENGINE_LIMIT / 10000}만 자), 판단 자료 ${DATA_LIMIT / 1000}KB. ⚠ = 기준 넘음`, ''];
  for (const d of Object.keys(byDir).sort()) {
    md.push(`## ${d}`, '', '| 파일 | 크기(천 자) | 하는 일 | 부르는 곳 |', '|---|---:|---|---|');
    byDir[d].sort((a, b) => a.f.localeCompare(b.f)).forEach(r => {
      const lim = ENGINE.has(r.f) ? ENGINE_LIMIT : LIMIT;
      md.push(`| ${r.f} | ${r.n > lim ? '⚠ ' : ''}${(r.n / 1000).toFixed(1)} | ${(r.role || '(역할 주석 없음)').replace(/\|/g, '/')} | ${r.users.length ? r.users.slice(0, 3).join(', ') + (r.users.length > 3 ? ` 외 ${r.users.length - 3}` : '') : '**(없음)**'} |`);
    });
    md.push('');
  }
  fs.mkdirSync(path.join(ROOT, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'docs', '파일지도.md'), md.join('\n'));
  console.log(`\ndocs/파일지도.md — 코드 ${rows.length}개`);
}
