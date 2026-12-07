'use strict';

// 브이월드(VWorld) 오픈API 인증키.
// https://www.vworld.kr 에서 발급받아 아래 따옴표 안에 넣으세요.
// 발급 시 등록한 서비스 URL(www.jbslab.co.kr)에서만 동작합니다.
// 비워 두면 OpenStreetMap 지도와 기본 주소 검색만 사용합니다.
// 공공데이터포털 국토교통부_건축HUB_건축물대장정보 서비스 인증키(Decoding). 개발계정 하루 1만 건.
// 2026-12-07 키 재발급 — 키는 서버 비밀값(DATA_GO_KR_KEY)에만 둠. 화면은 shared/datago.js가 서버 함수 dataGo로 부름
const DATA_GO_KR_KEY = '';

const VWORLD_KEY = 'EECC8C29-A324-48D4-B16B-55FE7E8D7CFF'; // 개발키, 만료 2027-04-17

// 카카오 지도 JavaScript 키 (검토 모드 화면 안 로드뷰). developers.kakao.com 에 등록한 도메인에서만 동작
const KAKAO_JS_KEY = 'cd0ab12fdb9ee54517beeed8b27ce2ba';
