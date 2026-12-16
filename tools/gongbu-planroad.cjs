// 계획도로(도시계획시설 도로) 노선 수혜 분석 — 대상 필지에 걸치거나 닿은 미집행 계획도로마다, 노선 주변 필지의 편입 면적·새 길에 닿는 길이·지금 도로 사정·소유 변동을 계산한다(2026-12-16 상주 신봉동 611-10 사례, 매뉴얼 13-4 22-3).
//  gongbu-fetch.cjs가 부른다: const { planRoads } = require('./gongbu-planroad.cjs');
'use strict';

const ringsM = (R) => R; // toM 결과(고리 배열)를 그대로 씀
function inRing(p, r) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1] + 1e-12) + a[0]) c = !c; } return c; }
const inAny = (p, R) => R.some((r) => inRing(p, r));
function bbM(R) { let b = [Infinity, Infinity, -Infinity, -Infinity]; for (const r of R) for (const [x, y] of r) b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]; return b; }
// 두 도형이 겹친 면적(0.5m 격자 표본 — 수십 ㎡ 오차 없이 충분)
function overlap(A, B, step = 0.5) {
  const a = bbM(A), b = bbM(B);
  const x0 = Math.max(a[0], b[0]), y0 = Math.max(a[1], b[1]), x1 = Math.min(a[2], b[2]), y1 = Math.min(a[3], b[3]);
  if (x0 >= x1 || y0 >= y1) return 0;
  let n = 0;
  for (let x = x0 + step / 2; x < x1; x += step) for (let y = y0 + step / 2; y < y1; y += step) if (inAny([x, y], A) && inAny([x, y], B)) n++;
  return n * step * step;
}
const yearsAgo = (d) => { const t = Date.parse(d); return isNaN(t) ? null : (Date.now() - t) / 3.156e10; };

// deps: { T: 대상 [{pnu,jibun,m}], o, bb, getFeat(data, params), cadastral, ned, toM, area, minDist, sharedLen, jimokOf, BUF? }
async function planRoads(d) {
  const { T, o, bb, getFeat, cadastral, ned, toM, area, minDist, sharedLen, jimokOf } = d;
  const Tm = T.flatMap((t) => t.m);
  const R = 300; const dx = R / o.kx, dy = R / o.ky;
  let uq = [];
  try { uq = await getFeat('LT_C_UPISUQ151', { geomFilter: `BOX(${bb[0] - dx},${bb[1] - dy},${bb[2] + dx},${bb[3] + dy})` }); } catch (e) { return { error: String(e.message || e) }; }
  const out = [];
  for (const f of uq) {
    const m = toM(f.geometry, o);
    const dist = minDist(Tm, m), ov = overlap(Tm, m);
    if (dist > 1 && ov < 0.5) continue;               // 대상에 걸치거나 닿은 노선만
    const pr = f.properties || {};
    // 노선 주변 필지(노선 외곽 + 40m)
    let lb = [Infinity, Infinity, -Infinity, -Infinity];
    for (const r of (f.geometry.type === 'Polygon' ? [f.geometry.coordinates[0]] : f.geometry.coordinates.map((p) => p[0]))) for (const [x, y] of r) lb = [Math.min(lb[0], x), Math.min(lb[1], y), Math.max(lb[2], x), Math.max(lb[3], y)];
    const ex = 40 / o.kx, ey = 40 / o.ky;
    let around = [];
    try { around = await cadastral({ geomFilter: `BOX(${lb[0] - ex},${lb[1] - ey},${lb[2] + ex},${lb[3] + ey})` }); } catch (e) { /* 노선 정보만 남김 */ }
    const tset = new Set(T.map((t) => t.pnu));
    const parcels = [];
    for (const p of around) {
      const pm = toM(p.geometry, o); const pd = minDist(pm, m);
      if (pd > 40) continue;
      const pv = overlap(pm, m); const touch = pd < 0.5 ? sharedLen(pm, m) : 0;
      parcels.push({ pnu: p.properties.pnu, jibun: p.properties.jibun, jimok: jimokOf(p.properties.jibun), area_m2: +area(pm).toFixed(0), 편입_m2: +pv.toFixed(1), 접함_m: +touch.toFixed(1), 거리_m: +pd.toFixed(1), 대상: tset.has(p.properties.pnu) || undefined, _m: pm });
    }
    // 길·물 아닌 땅 중 노선 15m 안 — 도로 사정·소유 변동까지(호출 수 제한 70필지)
    const tA = area(Tm); const rel = ov >= Math.max(5, 0.02 * tA) ? '저촉' : '접합';   // 경계 오차(1㎡ 안팎)는 접합으로
    const land = parcels.filter((p) => !/[도구천유제철]/.test(p.jimok) && p.거리_m <= 15).sort((a, b) => a.거리_m - b.거리_m).slice(0, rel === '저촉' ? 70 : 20);
    for (const p of land) {
      const tk = (await ned('getLandCharacteristics', p.pnu, { stdrYear: String(new Date().getFullYear()) })).slice(-1)[0] || {};
      const ow = (await ned('getPossessionAttr', p.pnu)).slice(-1)[0] || {};
      p.도로 = tk.roadSideCodeNm; p.이용 = tk.ladUseSittnNm; p.소유 = ow.posesnSeCodeNm; p.변동 = ow.ownshipChgCauseCodeNm; p.변동일 = ow.ownshipChgDe; p.공유 = ow.cnrsPsnCo;
      const on = p.편입_m2 >= 1 || p.접함_m >= 2;
      p.수혜 = p.대상 ? '대상' : !p.도로 ? '모름' : /맹지/.test(p.도로) ? (on ? '맹지 해소' : '길 나도 맹지') : /불/.test(p.도로) ? (on ? '세로(불)→새 길' : '변화 적음') : (on ? '이미 길 있음(새 길에도 닿음)' : '이미 길 있음');
      if (p.접함_m > 0 && p.접함_m < 4 && p.편입_m2 < 1) p.모서리 = true;   // 모서리로만 닿음 — 건축법 2m는 숫자만 채움
      const y = yearsAgo(p.변동일);
      if ((/이전|매매/.test(p.변동 || '') && y != null && y <= 3) || /법인|신탁/.test(p.소유 || '')) p.징후 = `${p.소유 || ''} ${p.변동 || ''} ${p.변동일 || ''}`.trim();
    }
    const tgt = parcels.filter((p) => p.대상);
    const tArea = tgt.reduce((s, p) => s + p.area_m2, 0), tIn = tgt.reduce((s, p) => s + p.편입_m2, 0);
    out.push({
      이름: pr.dgm_nm || pr.uname || '도시계획도로', 관계: rel, 결정면적_m2: pr.dgm_ar ? +pr.dgm_ar : +area(m).toFixed(0), 속성: Object.fromEntries(Object.entries(pr).filter(([k, v]) => v != null && v !== '' && String(v).length < 80)),
      대상_편입_m2: +tIn.toFixed(1), 대상_편입_비율: tArea ? +(tIn / tArea).toFixed(3) : null, 대상_거리_m: +dist.toFixed(2),
      집계: ['맹지 해소', '길 나도 맹지', '세로(불)→새 길', '이미 길 있음(새 길에도 닿음)'].reduce((a, k) => (a[k] = land.filter((p) => p.수혜 === k).map((p) => p.jibun), a), {}),
      모서리: land.filter((p) => p.모서리).map((p) => p.jibun), 징후: land.filter((p) => p.징후).map((p) => `${p.jibun} ${p.징후}`),
      필지: parcels.map(({ _m, ...r }) => r), _m: m, _pm: parcels.map((p) => ({ jibun: p.jibun, 수혜: (land.find((q) => q.pnu === p.pnu) || {}).수혜, m: p._m })),
    });
  }
  return out;
}
module.exports = { planRoads, overlap };
