# 공매 분석 자료 묶음 (data-onbid 가지)

만든 때: 2026-12-12 21:36 (한국 시각) — GitHub 서버 '공매 수집'이 자동으로 만듦. 손으로 고치지 말 것.

- items.json: 검토 범위 공매 물건(track A 수도권 주택 · B 땅 · P 그 밖의 파산자산 전부 — 목록 + 원문 mapDetail + 회차·최저가 이력 history, firstSeen = 처음 본 날, gone = 목록에서 빠짐)
- results.json: 입찰 끝난 범위 물건 결과(낙찰·유찰·낙찰가)
- trades/<시군구코드>-<종류>.json: 실거래 {연월: [[가격원, 면적㎡, 층, 일, 지번, 이름, 건축년도, 해제, 거래유형, 읍면동, 추가]]} — 전월세는 [보증금, 면적, 층, 일, 지번, 이름, 건축년도, false, 계약구분, 읍면동, 월세]
- summary.json: 이번 묶음 숫자
- watched.json: 우리가 검토·예측한 물건(review/공매-예측채점.json·items·land)의 회차 이력(입찰정보 history) — 채점용
- all/<시도>.json: 범위(A·B·P) 밖 전국 모든 공매 물건(track Z) — 목록·원문·회차 이력. 목록에서 빠진 뒤 30일까지
- archive/<YYYY-MM>.json: 목록에서 빠진 지 30일 넘은 물건(범위 안팎 모두) — 지우지 않고 마지막 본 달별로 영구 보관
- results/<YYYY-MM>.json: 입찰결과목록 전국 전부(낙찰가·낙찰가율·유효 응찰자 수·유찰·취소), 개찰 달별 영구 보관
- docs/<YYYY-MM>/<관리번호>.txt: 감정평가서 PDF에서 뽑은 글자(처음 본 때 한 번), docs/_done.json = 받은 목록
