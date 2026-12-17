// 공부(公簿) 받기 — 공매·경매로 걸러진 물건의 필지와 그 주변 필지(지번·지목·면적·소유구분·도로접면·용도지역)를 브이월드에서 받아 지도(SVG)와 함께 남긴다.
//  클라우드 Claude는 브이월드에 직접 못 닿으므로 GitHub 서버(.github/workflows/gongbu.yml)가 돌리고, 결과는 data-gongbu 가지에 쌓는다.
//  node tools/gongbu-fetch.cjs <요청 json> <출력 폴더>
//  요청 json: [{ "name": "홍성 상송리 54", "pnu": "4480034036000540000" } | { "name": "...", "addr": "충청북도 단양군 단양읍 덕상리 73-1" }, ...]
'use strict';
const fs = require('fs');
const path = require('path');
const { planRoads } = require('./gongbu-planroad.cjs');

const [REQ, OUT] = process.argv.slice(2);
const KEY = process.env.VWORLD_KEY;
const DOMAINS = [process.env.VWORLD_DOMAIN, 'https://www.jbslab.co.kr', 'https://jbslab.co.kr', 'www.jbslab.co.kr'].filter(Boolean);
const BUF_M = Number(process.env.GONGBU_BUFFER_M) || 60;   // 주변 필지 범위(m)
const PROXY = process.env.VWORLD_PROXY;   // 서울 리전 중계 함수(vworldProxy) — GitHub 서버(미국 IP)는 브이월드에 막힘
const PROXY_TOKEN = process.env.VWORLD_PROXY_TOKEN;
if (!REQ || !OUT || !KEY) { console.error('사용법: VWORLD_KEY=… node tools/gongbu-fetch.cjs <요청.json> <출력 폴더>'); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let DOMAIN = DOMAINS[0];
let proxyDead = false;

async function getJson(url) {
  for (let i = 0; i < 3; i++) {
    try {
      let res;
      if (PROXY && !proxyDead) {
        const params = Object.fromEntries([...url.searchParams].filter(([k]) => k !== 'key' && k !== 'domain'));
        res = await fetch(PROXY, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${PROXY_TOKEN}` }, body: JSON.stringify({ action: 'vworld', path: url.pathname.replace(/^\//, ''), params }), signal: AbortSignal.timeout(30000) });
        if (res.status === 404) { proxyDead = true; console.log('중계 함수 없음(404) — 직접 조회로 바꿈'); throw new Error('중계 함수 없음'); }
      } else {
        const x = new URL(url); if (!x.searchParams.get('key')) x.searchParams.set('key', KEY); if (!x.searchParams.get('domain')) x.searchParams.set('domain', DOMAIN);
        if (i === 1) x.protocol = 'http:';   // https가 막히면 http로 한 번
        res = await fetch(x, { signal: AbortSignal.timeout(20000) });
      }
      const t = await res.text();
      if (!res.ok) console.log('브이월드 응답', res.status, t.replace(/\s+/g, ' ').slice(0, 120));
      try { return JSON.parse(t); } catch { throw new Error(`JSON 아님: ${t.slice(0, 200)}`); }
    } catch (e) { if (i === 2) throw e; await sleep(1500); }
  }
}
function u(base, params) {
  const x = new URL(base);
  for (const [k, v] of Object.entries({ key: KEY, domain: DOMAIN, format: 'json', ...params })) if (v != null) x.searchParams.set(k, v);
  return x;
}
// 연속지적(필지 경계·지번·지목)
async function cadastral(params) {
  const j = await getJson(u('https://api.vworld.kr/req/data', { service: 'data', version: '2.0', request: 'GetFeature', data: 'LP_PA_CBND_BUBUN', size: 1000, crs: 'EPSG:4326', geometry: 'true', attribute: 'true', ...params }));
  const r = j && j.response;
  if (!r || r.status === 'ERROR') throw new Error(`연속지적 오류: ${JSON.stringify(r && r.error)}`);
  if (r.status === 'NOT_FOUND') return [];
  return (r.result && r.result.featureCollection && r.result.featureCollection.features) || [];
}
// 다른 브이월드 데이터 층(도시계획시설 도로 LT_C_UPISUQ151 등)
async function getFeat(data, params) {
  const j = await getJson(u('https://api.vworld.kr/req/data', { service: 'data', version: '2.0', request: 'GetFeature', data, size: 1000, crs: 'EPSG:4326', geometry: 'true', attribute: 'true', ...params }));
  const r = j && j.response;
  if (!r || r.status === 'ERROR') throw new Error(`${data} 오류: ${JSON.stringify(r && r.error)}`);
  if (r.status === 'NOT_FOUND') return [];
  return (r.result && r.result.featureCollection && r.result.featureCollection.features) || [];
}
async function ned(op, pnu, extra = {}) {
  try {
    const j = await getJson(u(`https://api.vworld.kr/ned/data/${op}`, { pnu, numOfRows: 100, ...extra }));
    const first = (o) => { if (!o || typeof o !== 'object') return []; for (const v of Object.values(o)) { if (Array.isArray(v) && v.length && typeof v[0] === 'object') return v; const a = first(v); if (a.length) return a; } return []; };
    return first(j);
  } catch (e) { return [{ error: String(e.message || e) }]; }
}
async function searchParcel(addr) {
  const j = await getJson(u('https://api.vworld.kr/req/search', { service: 'search', request: 'search', version: '2.0', crs: 'EPSG:4326', size: 5, page: 1, query: addr, type: 'address', category: 'parcel', errorformat: 'json' }));
  const items = (j && j.response && j.response.result && j.response.result.items) || [];
  return items.map((x) => ({ pnu: x.id, addr: x.address && x.address.parcel, x: +x.point.x, y: +x.point.y }));
}

// ── 기하(경위도 → m 근사, 위도별 GRS80 식) ──
function kxky(lat) {
  const p = lat * Math.PI / 180;
  return { ky: 111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p), kx: 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p) };
}
const rings = (g) => (g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((p) => p[0]) : []);
function bbox(g) { let a = [Infinity, Infinity, -Infinity, -Infinity]; for (const r of rings(g)) for (const [x, y] of r) a = [Math.min(a[0], x), Math.min(a[1], y), Math.max(a[2], x), Math.max(a[3], y)]; return a; }
function segDist(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1]; const L = dx * dx + dy * dy; let t = L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); const x = a[0] + t * dx - p[0], y = a[1] + t * dy - p[1]; return Math.hypot(x, y); }
function toM(g, o) { return rings(g).map((r) => r.map(([x, y]) => [(x - o.x) * o.kx, (y - o.y) * o.ky])); }
function minDist(A, B) { let m = Infinity; for (const ra of A) for (const rb of B) { for (const p of ra) for (let i = 1; i < rb.length; i++) m = Math.min(m, segDist(p, rb[i - 1], rb[i])); for (const p of rb) for (let i = 1; i < ra.length; i++) m = Math.min(m, segDist(p, ra[i - 1], ra[i])); } return m; }
// 맞닿은 경계 길이(대상 변 위 점들 중 상대 필지 경계에서 0.5m 안인 구간 길이)
function sharedLen(A, B) { let s = 0; for (const ra of A) for (let i = 1; i < ra.length; i++) { const a = ra[i - 1], b = ra[i]; const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5)); for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; const p = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]; let near = false; for (const rb of B) { for (let j = 1; j < rb.length && !near; j++) if (segDist(p, rb[j - 1], rb[j]) < 0.5) near = true; } if (near) s += Math.hypot(b[0] - a[0], b[1] - a[1]) / n; } } return s; }
function area(R) { let s = 0; for (const r of R) { let a = 0; for (let i = 1; i < r.length; i++) a += r[i - 1][0] * r[i][1] - r[i][0] * r[i - 1][1]; s += Math.abs(a) / 2; } return s; }
const JIMOK_COLOR = { 도: '#f5d76e', 구: '#8ec5ff', 천: '#8ec5ff', 유: '#8ec5ff', 대: '#f4b6b6', 전: '#c8e6a0', 답: '#a8d8a0', 임: '#7fbf7f', 과: '#d0e8a0', 잡: '#ddd', 장: '#ccc', 묘: '#e0d0f0' };
function jimokOf(jibun) { const m = String(jibun || '').match(/([가-힣])$/); return m ? m[1] : ''; }

const TAG_COLOR = { '맹지 해소': '#2e7d32', '길 나도 맹지': '#e53935', '세로(불)→새 길': '#fb8c00', '이미 길 있음(새 길에도 닿음)': '#1e88e5' };
function svgMap(target, feats, o, pr) {
  // pr: 계획도로 분석 결과(있으면 노선을 보라 점선으로, 노선 주변 필지를 수혜 등급 색으로 — 매뉴얼 13-4 22-3)
  if (pr && pr.length) { const seen = new Set(feats.map((f) => f.jibun)); for (const r of pr) for (const p of r._pm) if (!seen.has(p.jibun)) { seen.add(p.jibun); feats = feats.concat([{ jibun: p.jibun, jimok: jimokOf(p.jibun), m: p.m }]); } }
  const tag = new Map(); if (pr) for (const r of pr) if (r.관계 === '저촉') for (const p of r._pm) if (p.수혜 && TAG_COLOR[p.수혜]) tag.set(p.jibun, p.수혜);
  const all = [target, ...feats];
  let b = [Infinity, Infinity, -Infinity, -Infinity];
  // 계획도로가 있으면 대상 + 노선 둘레 30m만 그림(큰 구거·임야가 범위를 넓히지 않게), 없으면 전부
  const frame = pr && pr.length ? [target, ...pr.map((r) => ({ m: r._m }))] : all;
  for (const f of frame) for (const r of f.m) for (const [x, y] of r) b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)];
  if (pr && pr.length) b = [b[0] - 30, b[1] - 30, b[2] + 30, b[3] + 30];
  const inside = (f) => { const r = f.m[0]; let cx = 0, cy = 0; for (const p of r) { cx += p[0]; cy += p[1]; } cx /= r.length; cy /= r.length; return cx > b[0] && cx < b[2] && cy > b[1] && cy < b[3]; };
  const W = 900, pad = 30, s = (W - 2 * pad) / Math.max(b[2] - b[0], b[3] - b[1]);
  const H = Math.ceil((b[3] - b[1]) * s + 2 * pad + 40);
  const P = ([x, y]) => `${(pad + (x - b[0]) * s).toFixed(1)},${(H - 40 - pad - (y - b[1]) * s).toFixed(1)}`;
  const poly = (f, fill, stroke, sw) => f.m.map((r) => `<polygon points="${r.map(P).join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`).join('');
  const lab = (f, txt, bold) => { const r = f.m[0]; let cx = 0, cy = 0; for (const p of r) { cx += p[0]; cy += p[1]; } cx /= r.length; cy /= r.length; const [X, Y] = P([cx, cy]).split(','); return `<text x="${X}" y="${Y}" font-size="${bold ? 15 : 11}" font-weight="${bold ? 700 : 400}" text-anchor="middle" fill="#222">${txt}</text>`; };
  let g = '';
  for (const f of feats) g += poly(f, tag.has(f.jibun) ? TAG_COLOR[tag.get(f.jibun)] + '99' : (JIMOK_COLOR[f.jimok] || '#eee'), '#777', 0.8);
  if (pr) for (const r of pr) g += r._m.map((ring) => `<polygon points="${ring.map(P).join(' ')}" fill="none" stroke="#6a1b9a" stroke-width="2.5" stroke-dasharray="7 4"/>`).join('');
  g += poly(target, '#ff7a7a', '#c00', 2.5);
  for (const f of feats) if (inside(f)) g += lab(f, f.jibun, false);
  g += lab(target, target.jibun, true);
  const span = Math.max(b[2] - b[0], b[3] - b[1]), barM = span > 400 ? 100 : span > 160 ? 50 : 20, bx = pad, by = H - 18;
  g += `<line x1="${bx}" y1="${by}" x2="${bx + barM * s}" y2="${by}" stroke="#000" stroke-width="3"/><text x="${bx + barM * s + 6}" y="${by + 4}" font-size="12">${barM}m</text>`;
  g += `<text x="${W - pad}" y="${pad}" font-size="14" text-anchor="end">▲ 북</text>`;
  g += `<text x="${W / 2}" y="${H - 12}" font-size="11" text-anchor="middle">${pr && pr.length ? '보라 점선 = 계획도로 · 진초록 맹지 해소 · 빨강 길 나도 맹지 · 주황 세로(불)→새 길 · 파랑 이미 길 있음' : '색: 도(노랑)·구/천/유(파랑)·대(분홍)·전/답(초록)·임(진초록) — 브이월드 연속지적, 참고용'}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="background:#fff;font-family:sans-serif"><defs><clipPath id="c"><rect x="0" y="0" width="${W}" height="${H - 40}"/></clipPath></defs><g clip-path="url(#c)">${g.split('<line')[0]}</g>${'<line' + g.split('<line').slice(1).join('<line')}</svg>`;
}

(async () => {
  const reqs = JSON.parse(fs.readFileSync(REQ, 'utf8'));
  const report = [];
  // 도메인 값 맞추기(키는 jbslab 도메인 전용)
  for (const d of DOMAINS) { DOMAIN = d; try { const t = await cadastral({ attrFilter: 'pnu:=:4480034036000540000', size: 1 }); if (t.length) break; } catch (e) { console.log('도메인', d, '실패', e.message); } }
  console.log(PROXY ? '브이월드: 서울 중계 함수 경유' : `브이월드 도메인 값: ${DOMAIN}`);
  for (const rq of reqs) {
    const name = rq.name || rq.pnu || rq.addr;
    const safe0 = String(name).replace(/[^\w가-힣 .·-]/g, '').trim();
    // 이미 받은 것은 건너뜀 — 다시 받으려면 "refresh": "YYYY-MM-DD" 또는 "YYYY-MM-DDTHH:MM"(UTC, 그보다 예전 결과면 다시 받음)
    { const fp = path.join(OUT, `${safe0}.json`); if (fs.existsSync(fp)) { let at = ''; try { at = JSON.parse(fs.readFileSync(fp, 'utf8')).at || ''; } catch (e) {} if (!rq.refresh || at.slice(0, String(rq.refresh).length) >= String(rq.refresh)) { report.push(`- ${name}: 이미 받음(${at.slice(0, 10)})`); continue; } } }
    try {
      let pnus = rq.pnu ? [].concat(rq.pnu) : [];
      if (!pnus.length && rq.addr) {
        for (const a of [].concat(rq.addr)) { const r = await searchParcel(a); if (r[0]) pnus.push(r[0].pnu); else console.log('주소 못 찾음', a); }
      }
      // 건축물대장(2026-12-10 사용자 '클로드가 할 수 있는 건 다 해야지') — 대상·맞닿은 필지 위 건물(공공데이터포털 건축HUB 표제부, GitHub 서버에서 직접)
      const ledger = async (pnu, withFloors) => {
        const K = process.env.DATA_GO_KR_KEY; if (!K || !pnu || pnu.length !== 19) return null;
        const q = new URL('https://apis.data.go.kr/1613000/BldRgstHubService/getBrTitleInfo');
        Object.entries({ serviceKey: K, sigunguCd: pnu.slice(0, 5), bjdongCd: pnu.slice(5, 10), platGbCd: pnu[10] === '2' ? '1' : '0', bun: pnu.slice(11, 15), ji: pnu.slice(15, 19), numOfRows: '30', pageNo: '1', _type: 'json' }).forEach(([k, v]) => q.searchParams.set(k, v));
        try {
          const r = await fetch(q, { signal: AbortSignal.timeout(20000) }); const t = await r.text();
          const j = JSON.parse(t); let it = j?.response?.body?.items?.item || []; if (!Array.isArray(it)) it = [it];
          const rows = it.map((b) => ({ 대장: b.regstrKindCdNm, 건물명: b.bldNm, 동: b.dongNm, 주용도: b.mainPurpsCdNm, 기타용도: b.etcPurps, 구조: b.strctCdNm, 지상층: b.grndFlrCnt, 지하층: b.ugrndFlrCnt, 연면적: b.totArea, 건축면적: b.archArea, 대지면적: b.platArea, 건폐율: b.bcRat, 용적률: b.vlRat, 용적률산정연면적: b.vlRatEstmTotArea, 허가일: b.pmsDay, 착공일: b.stcnsDay, 사용승인: b.useAprDay, 세대: b.hhldCnt, 가구: b.fmlyCnt, 호: b.hoCnt, 승강기: b.rideUseElvtCnt, 주차_옥내자주식: b.indrAutoUtcnt, 주차_옥내기계식: b.indrMechUtcnt, 주차_옥외자주식: b.oudrAutoUtcnt, 주차_옥외기계식: b.oudrMechUtcnt, 주차_합계: ['indrAutoUtcnt', 'indrMechUtcnt', 'oudrAutoUtcnt', 'oudrMechUtcnt'].reduce((a, k) => a + (Number(b[k]) || 0), 0), 주소: b.platPlc, 도로명: b.newPlatPlc }));
          // 층별개요(2026-12-17 석남동 575 — 층마다 용도·면적, 법정주차 계산용)
          if (withFloors) {
            const f = new URL('https://apis.data.go.kr/1613000/BldRgstHubService/getBrFlrOulnInfo');
            q.searchParams.forEach((v, k) => f.searchParams.set(k, v)); f.searchParams.set('numOfRows', '100');
            try {
              const j2 = JSON.parse(await (await fetch(f, { signal: AbortSignal.timeout(20000) })).text()); let fl = j2?.response?.body?.items?.item || []; if (!Array.isArray(fl)) fl = [fl];
              rows.push({ 층별개요: fl.map((x) => ({ 동: x.dongNm, 구분: x.flrGbCdNm, 층: x.flrNoNm, 용도: x.mainPurpsCdNm, 기타용도: x.etcPurps, 면적: x.area, 주부속: x.mainAtchGbCdNm })) });
            } catch (e) { rows.push({ 층별개요오류: String(e.message).slice(0, 120) }); }
          }
          return rows;
        } catch (e) { return [{ 오류: String(e.message).slice(0, 120) }]; }
      };
      const targets = [];
      for (const p of pnus) { const f = await cadastral({ attrFilter: `pnu:=:${p}` }); if (f[0]) targets.push(f[0]); }
      if (!targets.length) {
        // 연속지적에 없어도(행정구역 개편 등) 건축물대장은 PNU로 따로 받아 남김(2026-12-17)
        const only = []; for (const p of pnus) only.push({ pnu: p, 건축물대장: await ledger(p, true) });
        fs.writeFileSync(path.join(OUT, `${safe0}.json`), JSON.stringify({ name, at: new Date().toISOString(), note: '연속지적 없음 — 대장만', pnus, targets: only }, null, 1));
        throw new Error(`대상 필지를 연속지적에서 못 찾음(PNU ${pnus.join(',')}) — 대장만 저장`);
      }
      let bb = [Infinity, Infinity, -Infinity, -Infinity];
      for (const t of targets) { const b = bbox(t.geometry); bb = [Math.min(bb[0], b[0]), Math.min(bb[1], b[1]), Math.max(bb[2], b[2]), Math.max(bb[3], b[3])]; }
      const o = { x: (bb[0] + bb[2]) / 2, y: (bb[1] + bb[3]) / 2, ...kxky((bb[1] + bb[3]) / 2) };
      const dx = BUF_M / o.kx, dy = BUF_M / o.ky;
      const around = await cadastral({ geomFilter: `BOX(${bb[0] - dx},${bb[1] - dy},${bb[2] + dx},${bb[3] + dy})` });
      const tset = new Set(pnus);
      const T = targets.map((t) => ({ pnu: t.properties.pnu, jibun: t.properties.jibun, jimok: jimokOf(t.properties.jibun), m: toM(t.geometry, o) }));
      const Tm = T.flatMap((t) => t.m);
      const nb = [];
      for (const f of around) {
        const pr = f.properties; if (tset.has(pr.pnu)) continue;
        const m = toM(f.geometry, o);
        const d = minDist(Tm, m);
        nb.push({ pnu: pr.pnu, jibun: pr.jibun, jimok: jimokOf(pr.jibun), addr: pr.addr, jiga: pr.jiga, m, dist_m: +d.toFixed(1), touch_m: d < 0.5 ? +sharedLen(Tm, m).toFixed(1) : 0, area_m2: +area(m).toFixed(0) });
      }
      nb.sort((a, b) => a.dist_m - b.dist_m);
      // 대상 + 맞닿은 필지는 토지특성·소유구분·토지이용계획까지
      const detail = async (p) => ({ 토지특성: await ned('getLandCharacteristics', p, { stdrYear: String(new Date().getFullYear()) }), 소유구분: await ned('getPossessionAttr', p), 토지이용계획: await ned('getLandUseAttr', p) });
      const tgt = [];
      for (const t of T) tgt.push({ pnu: t.pnu, jibun: t.jibun, jimok: t.jimok, area_m2: +area(t.m).toFixed(1), ...(await detail(t.pnu)), 건축물대장: await ledger(t.pnu, true) });
      const touching = nb.filter((x) => x.touch_m > 0);
      for (const x of touching) Object.assign(x, await detail(x.pnu), { 건축물대장: await ledger(x.pnu) });
      // 계획도로(미집행 도시계획시설 도로) 노선 수혜 분석
      let plan = [];
      try { plan = await planRoads({ T, o, bb, getFeat, cadastral, ned, toM, area, minDist, sharedLen, jimokOf }); if (!Array.isArray(plan)) plan = []; } catch (e) { console.log('계획도로 분석 실패', name, e.message); }
      const slim = (x) => { const { m, ...r } = x; return r; };
      const safe = name.replace(/[^\w가-힣 .·-]/g, '').trim();
      const res = { name, at: new Date().toISOString(), domain: DOMAIN, buffer_m: BUF_M, center: [+o.x.toFixed(7), +o.y.toFixed(7)], targets: tgt, touching: touching.map(slim), nearby: nb.filter((x) => !x.touch_m).slice(0, 60).map(slim), plan_roads: plan.map(({ _m, _pm, ...r }) => r) };
      fs.writeFileSync(path.join(OUT, `${safe}.json`), JSON.stringify(res, null, 1));
      fs.writeFileSync(path.join(OUT, `${safe}.svg`), svgMap({ ...T[0], m: Tm, jibun: T.map((t) => t.jibun).join('·') }, nb.filter((x) => x.dist_m < BUF_M), o, plan));
      report.push(`- ${name}: 대상 ${T.map((t) => t.jibun).join(', ')} / 맞닿은 필지 ${touching.map((x) => `${x.jibun}(${x.touch_m}m)`).join(', ') || '없음'}`);
      console.log('완료', name);
    } catch (e) { report.push(`- ${name}: 실패 — ${e.message}`); console.log('실패', name, e.message); }
  }
  fs.writeFileSync(path.join(OUT, '_마지막실행.md'), `# 공부 받기 ${new Date().toISOString()}\n\n${report.join('\n')}\n`);
  console.log(report.join('\n'));
})().catch((e) => { console.error(e); process.exit(1); });
