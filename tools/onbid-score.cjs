// 공매 예측 채점 — review/공매-예측채점.json의 예측을 data-onbid(results.json·items.json)의 실제 결과와 맞춰 '실제'·'맞음'을 채우고 적중률을 보인다.
//  매일 공매 검토 1단계(결과 확인)에서 돌림: node tools/onbid-score.cjs <data-onbid 폴더>
//  결과: 낙찰(낙찰가) / 유찰 / 진행 중 / 목록에서 빠짐(확인 필요). 예상낙찰가가 [하한, 상한]이면 그 안에 들면 가격 적중.
'use strict';
const fs = require('fs');
const path = require('path');
const DATA = process.argv[2] || '../onbid-data';
const FILE = path.join(__dirname, '..', 'review', '공매-예측채점.json');
const preds = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const results = JSON.parse(fs.readFileSync(path.join(DATA, 'results.json'), 'utf8'));
const items = JSON.parse(fs.readFileSync(path.join(DATA, 'items.json'), 'utf8'));
const watched = (() => { try { return JSON.parse(fs.readFileSync(path.join(DATA, 'watched.json'), 'utf8')); } catch { return {}; } })();
const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
const byMng = new Map();
for (const it of items) { const a = byMng.get(it.cltrMngNo) || []; a.push(it); byMng.set(it.cltrMngNo, a); }
const resOf = (mng, round) => results.find((r) => String(r.id).includes(`_${mng}_`) && (round == null || String(r.round).replace(/^0+/, '') === String(round).replace(/^0+/, '')));
let done = 0, hit = 0, priceHit = 0, priceN = 0;
for (const p of preds) {
  if (p.실제 && p.실제 !== '진행 중' && p.실제 !== '목록에서 빠짐(확인 필요)') { done++; if (p.맞음) hit++; continue; }
  if (String(p.마감) > today) { p.실제 = '진행 중'; continue; }
  let r = resOf(p.cltrMngNo, /^\d+$/.test(String(p.회차)) ? p.회차 : null);
  // 목록에서 빠진 회차는 watched.json(입찰정보 회차 이력)으로
  if (!r && watched[p.cltrMngNo] && watched[p.cltrMngNo].info && Array.isArray(watched[p.cltrMngNo].info.history)) {
    const h = watched[p.cltrMngNo].info.history.filter((x) => String(x.round).replace(/^0+/, '') === String(p.회차).replace(/^0+/, '')).sort((a, b) => (String(b.openAt) > String(a.openAt) ? 1 : -1))[0];
    if (h && h.status) r = { result: { status: h.status, soldPrice: h.soldPrice } };
  }
  if (r && r.result) {
    const st = r.result.status; const sold = /낙찰|매각/.test(st || '');
    p.실제 = sold ? `낙찰 ${r.result.soldPrice || '가격 미상'}` : (st || '결과 있음');
    p.맞음 = (p.예측 === '낙찰') === sold;
    if (sold && Array.isArray(p.예상낙찰가) && r.result.soldPrice) { priceN++; p.가격맞음 = r.result.soldPrice >= p.예상낙찰가[0] && r.result.soldPrice <= p.예상낙찰가[1]; if (p.가격맞음) priceHit++; }
    p.채점일 = today.slice(0, 10); done++; if (p.맞음) hit++;
  } else {
    const rows = byMng.get(p.cltrMngNo) || [];
    const later = rows.some((x) => String(x.bidEnd) > String(p.마감) && !x.gone);
    if (later) { p.실제 = '유찰(다음 회차 남음 — 추정)'; p.맞음 = p.예측 === '유찰'; p.채점일 = today.slice(0, 10); done++; if (p.맞음) hit++; }
    else p.실제 = '목록에서 빠짐(확인 필요)';
  }
}
fs.writeFileSync(FILE, JSON.stringify(preds, null, 1) + '\n');
console.log(`채점: 결과 나온 ${done}건 중 낙찰·유찰 적중 ${hit}건${priceN ? `, 낙찰가 범위 적중 ${priceHit}/${priceN}` : ''}`);
for (const p of preds) console.log(`- ${p.물건} ${p.회차}회차: 예측 ${p.예측} / 실제 ${p.실제 || '-'}${p.맞음 === true ? ' ✅' : p.맞음 === false ? ' ❌' : ''}`);
