// 파일 크기 점검(2026-12-06 사용자 요구 '소스가 길어지면 계속 오류가 나니 일정 양이 되면 나눠서 저장')
//  node tools/check-size.js   → 기준을 넘은 파일 목록(나눌 차례). 고친 파일이 목록에 새로 오르면 그 작업에서 기능 단위로 나눌 것
//  기준: 코드(.js .cjs .mjs .jsx .html) 6만 자, 자료(judge·review .json) 30만 바이트
//  빼는 것: 빌드 결과(auction/assets)·남의 라이브러리(*.min.js)·node_modules·.bak·시험 자료
'use strict';
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const files = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
const SKIP = /(^auction\/assets\/|node_modules|\.min\.js$|\.bak|bak-|\/test|test-.*\.json$|^stock\/d3)/;
const out = [];
for (const f of files) {
  if (SKIP.test(f)) continue;
  const p = path.join(ROOT, f); if (!fs.existsSync(p)) continue;
  if (/\.(js|cjs|mjs|jsx|html)$/.test(f)) { const n = [...fs.readFileSync(p, 'utf8')].length; if (n > 60000) out.push([f, `${Math.round(n / 1000)}천 자`, n / 60000]); }
  else if (/^(judge|review)\/[^/]+\.json$/.test(f)) { const n = fs.statSync(p).size; if (n > 300000) out.push([f, `${Math.round(n / 1000)}KB`, n / 300000]); }
}
out.sort((a, b) => b[2] - a[2]);
if (!out.length) console.log('기준을 넘은 파일 없음');
else { console.log(`기준을 넘은 파일 ${out.length}개(큰 순) — 나눌 차례:`); out.forEach(([f, s, r]) => console.log(`  ${s.padStart(8)}  ×${r.toFixed(1)}  ${f}`)); }
