# 공매 전국 자료 → 홈페이지 DB → 자체 검토·채점 (설계, 2026-12-09)

> 사용자 요구(2026-12-08): "공매는 제약 없이 다 받아서 우리 홈페이지에서 자체 검토를 한 다음 결과와 맞춰 보고, 사라지기 전에 남겨야 홈페이지 검토력이 올라간다." 부동산만(동산 제외).

## 지금 상태 (12.09 03:28 묶음 — 실행 48075153041)
- 수집기(GitHub '공매 수집'): 목록 35,409(범위) + 전국 전부 보관 11,966행, 원문 472, 입찰결과목록 16,449행(최근 7일 전국), 60분
- data-onbid 묶음: items.json(범위 A·B·P 11,141) · all/<시도>.json(범위 밖 36,632, 원문 11,249 받음 — 남은 4,548은 다음 실행) · results/<달>.json(전국 결과 9,877 — 낙찰 329·유찰 5,399·취소 3,153, 낙찰가·유효 응찰자 수 포함) · docs/<달>/<관리번호>.txt(감정평가서 글자 1,294 성공·12 실패·236 파일 없음) · archive/(30일 지난 물건 — 아직 0)
- 홈페이지 DB(Firestore listings, source 'onbid')에는 아직 범위(수도권 전부·전국 파산·수도권 밖 땅·섬)만 올라감. 전국 보관분·전국 결과·감정서 글자는 data-onbid에만 있음

## 1단계 — DB에 올리기(ingestCourt에 동작 추가, functions 배포)
| 자료 | 어디에 | 방법 |
|---|---|---|
| 전국 보관 물건(track Z) | listings(같은 컬렉션) + scope:'Z' | onbid-bulk 2-2단계 결과를 onbidSave로(지금은 파일만). 쓰기량: 하루 두 번 × 약 4만 → 바뀐 물건만 쓰도록 saveListings 비교 유지 |
| 전국 입찰결과 | onbidResults(관리번호·회차 키) | onbidResultRows를 보관 구간에도(지금은 archive 구간 건너뜀). 낙찰가·응찰자 수·유찰·취소 |
| 감정평가서 글자 | Cloud Storage onbid-docs/<관리번호>.txt + listings.docText{url, at, ok} | 새 동작 onbidDoc(묶음 단계가 받은 글자를 올림, 1건 2MB 상한) |
| 목록에서 빠진 물건 | listings.gone=true, goneAt (지우지 않음) | onbidSave merge |

## 2단계 — 자체 검토(모든 물건, 입찰 전)
- 함수 onbidJudge(매 수집 뒤 + 매일 06시): 마감 14일 안 물건마다 review/공매-종합검토-매뉴얼.md 10장 34칸 중 자동 칸을 채움
  - 1 종류 · 2·3 회차 이력(지난 낙찰·재공매) · 4 입찰 조건 · 6·7·8 권리(대항력·인수·지분·확약) · 11 용도 · 13·14 맹지·차량 접근(유의사항·연속지적) · 17 분묘·제시외·법정지상권 · 18 용도지역(토지특성) · 19 농지·농취증 경로 · 23 취득세 · 24 시세(실거래·감정·공시가·지난 낙찰가) · 25·26 필요 현금·세후 · 28 예상 낙찰가
  - 결과 listings.judge = {ver, at, checks{번호: 상태·근거}, verdict(탈락·미확정·후보), drop, profit, predicted{status, price[하한,상한], bidders}}
  - 사람이 볼 칸(실제 진입로·현장·기관 확인)은 '남음'으로 남김 → 후보만 Claude·사용자가 검토서로
- 입찰 마감 순간의 판정을 onbidPredictions/<관리번호_회차>로 얼려 둠(나중에 고치지 않음)

## 3단계 — 채점
- 결과가 들어오면 onbidPredictions와 맞춰 적중(낙찰/유찰, 낙찰가 범위)·틀린 칸을 기록 → onbidScore(주간)
- 화면(/judge 또는 /auction): 판정별 적중률, 낙찰가율 분포(지역·종류·회차별), 우리가 탈락시켰는데 남이 낙찰한 물건(놓친 물건), 틀린 칸 순위 → 매뉴얼 고침
- 지역·종류·회차별 낙찰가율 표는 28칸(예상 낙찰가)의 기준값으로 되먹임

## 먼저 할 일(순서)
1. functions: onbidResultRows 전국 허용 + onbidDoc 추가 → 배포(functions-deploy 작업)
2. onbid-bulk: 보관 구간 onbidSave·onbidResultRows 켜기, onbid-pack: docs 글자 올리기
3. onbidJudge 첫 판(자동 칸 12개) + onbidPredictions 얼리기
4. 채점·화면
- 주의: 수집 토큰(INGEST_TOKEN)이 12.08 밤 한 번 틀렸음(다른 창 Secret Manager 이전) — 1단계 전에 토큰이 맞는지 확인
