// 법령·조례 본문 받기 — 국가법령정보센터 화면은 본문을 스크립트로 불러와 클라우드 Claude의 웹 읽기로는 빈 화면만 보임 → GitHub 작업에서 크로미움으로 열어 본문 글자를 받아 data-law 가지에 남김(2026-12-07)
//  node tools/law-fetch.cjs tools/law-requests.json <출력 폴더>   (playwright 필요)
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
(async () => {
  const [reqFile, outDir] = process.argv.slice(2);
  const reqs = JSON.parse(fs.readFileSync(reqFile, 'utf8'));
  fs.mkdirSync(outDir, { recursive: true });
  const b = await chromium.launch();
  const pg = await b.newPage({ locale: 'ko-KR' });
  for (const r of reqs) {
    const url = r.url || ('https://www.law.go.kr/자치법규/' + encodeURIComponent(r.name.replace(/\s+/g, '')));
    let text = '';
    try {
      await pg.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
      await pg.waitForTimeout(3000);
      const parts = [];
      for (const f of pg.frames()) { try { parts.push(await f.evaluate(() => document.body ? document.body.innerText : '')); } catch (e) {} }
      text = parts.join('\n\n==== 프레임 ====\n\n');
    } catch (e) { text = '오류: ' + e.message; }
    const file = path.join(outDir, r.name.replace(/[^\p{L}\p{N} _.-]/gu, '') + '.txt');
    fs.writeFileSync(file, `주소: ${url}\n받은 때: ${new Date().toISOString()}\n\n${text}`);
    console.log(r.name, text.length, '자');
  }
  await b.close();
})();
