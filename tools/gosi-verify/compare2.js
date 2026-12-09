// 자료 완비 구역 — 고시값(면적·기반시설·용적률·종전자산)을 홈페이지 계산식에 넣어 세대수·수입·사업비·비례율을 고시와 대조
global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }; global.window = global;
const fs = require('fs'); eval(fs.readFileSync('/home/claude/redev-feasibility/shared/feas.js', 'utf8'));
global.JbsFeas.PRICES = JSON.parse(fs.readFileSync('/home/claude/redev-feasibility/shared/criteria/price.json', 'utf8'));
const F = global.JbsFeas, A0 = F.get(), PY = F.PY;
const RU = JSON.parse(fs.readFileSync('/home/claude/redev-feasibility/urban/rules/incheon.json', 'utf8')).far.by_zone;
// 지역 코드: 서울·경기 단계 구분에 쓰는 구·시 이름 → 시군구 코드, 나머지는 시도 코드
const GU = { 강남구: '11680', 서초구: '11650', 송파구: '11710', 용산구: '11170', 마포구: '11440', 성동구: '11200', 광진구: '11215', 동작구: '11590', 영등포구: '11560', 강동구: '11740', 양천구: '11470', 수정구: '41131', 중원구: '41133', 분당구: '41135', 군포시: '41410', 수성구: '27260' };
const SIDO = { 서울: '11', 경기: '41', 인천: '28', 부산: '26', 대구: '27', 대전: '30', 울산: '31', 광주: '29', 기타: '47' };
const REG = process.env.REGION !== '0';
const Z = JSON.parse(fs.readFileSync('/home/claude/verify/zones.json', 'utf8')).filter(z => z.complete);
const pct = (a, b) => (a && b ? +((a / b - 1) * 100).toFixed(1) : null);
const out = Z.map(z => {
  const rp = REG ? F.regionPrice(GU[z.gu] || SIDO[z.region] || '47') : null;
  const A = rp ? Object.assign({}, A0, { generalPrice: rp.가격 }, rp.공사비 ? { conPrice: rp.공사비 } : {}) : A0;
  const lot = z.area - z.infra;
  const far = z.far_max && z.far_max > z.far_plan && z.far_max <= 500 ? z.far_max : z.far_plan;
  const farArea = lot * far / 100;
  const u = F.units(farArea, A);
  // 홈페이지 '선만 그었을 때' 값: 기반시설 평균 25%, 인천 용적률 규칙(계획 용적률 260% 이하면 2종, 넘으면 3종으로 봄), 같은 세대 식
  const zr = RU[far > 260 ? '제3종일반주거지역' : '제2종일반주거지역'];
  const IA = (process.env.OLDINFRA === '1' ? 25 : F.infraOf(A, /재건축/.test(z.kind) ? 'reconstruction' : '').avg);
  const aLot = z.area * (1 - IA / 100), aFar = Math.min(zr.max, zr.allowed + 1.5 * (z.area * IA / 100 - (z.old_facility || 0)) / aLot * zr.base);
  const aU = F.units(aLot * aFar / 100, A).total;
  const mixed = far > 450;
  const r = { 구역: z.zone.slice(0, 14), 유형: z.kind.slice(0, 3), 지역: z.region, 혼합: mixed || undefined, 면적: Math.round(z.area), 기반: z.infra_pct, 용적: far,
    세대고시: z.units || null, 세대계산: u.total, 세대차: pct(u.total, z.units), 세대당연면적: z.units ? +(farArea / z.units).toFixed(1) : null, 자동용적: +aFar.toFixed(1), 자동세대: aU, 자동세대차: pct(aU, z.units) };
  if (z.prior) {
    const m = F.money({ sale: u.sale, rental: u.rental, rentSupply: u.rentSupply, farArea, resArea: u.resArea, prior: z.prior * 1e4, members: Math.round(u.saleU * 0.5) }, A);
    r.수입고시 = z.rev; r.수입계산 = +(m.rev / 1e4).toFixed(0); r.수입차 = pct(m.rev / 1e4, z.rev);
    r.사업비고시 = z.cost; r.사업비계산 = +(m.cost / 1e4).toFixed(0); r.사업비차 = pct(m.cost / 1e4, z.cost);
    r.비례율고시 = z.ratio; r.맞는분양가 = z.rev ? Math.round(A.generalPrice * z.rev / (m.rev / 1e4)) : null; r.비례율계산 = isFinite(m.ratio) ? +m.ratio.toFixed(1) : null;
    // 고시 총사업비를 같은 연면적 배율로 나누면 평당 사업비(공사비+기타)가 얼마인지
    r.고시평당사업비 = z.cost ? Math.round(z.cost * 1e4 / (farArea * A.gfaFactor / PY)) : null;
    r.계산평당사업비 = Math.round(A.conPrice * (1 + A.etcPct / 100));
  } else r.비례율고시 = z.ratio || null;
  return r;
});
fs.writeFileSync('/home/claude/verify/compare2.json', JSON.stringify(out, null, 1));
console.table(out);
const avg = (a, f) => { const v = a.map(f).filter(x => x != null && isFinite(x)); return v.length ? { n: v.length, 평균: +(v.reduce((s, x) => s + x, 0) / v.length).toFixed(1), 절대평균: +(v.reduce((s, x) => s + Math.abs(x), 0) / v.length).toFixed(1), 최소: Math.min(...v), 최대: Math.max(...v) } : null; };
const sum = {};
for (const k of ['재개발', '재건축', '전체', '인천', '경기', '서울', '부산', '그 밖']) {
  const a = out.filter(o => k === '전체' || o.유형.startsWith(k) || o.지역 === k || (k === '그 밖' && !['인천', '경기', '서울', '부산'].includes(o.지역))).filter(o => !o.혼합);
  sum[k] = { 건수: a.length, 기반시설: avg(a, o => o.기반), 세대차: avg(a, o => o.세대차), 자동세대차: avg(a, o => o.자동세대차), 자동용적차: avg(a, o => o.자동용적 - o.용적), 세대당연면적: avg(a, o => o.세대당연면적), 맞는분양가: avg(a, o => o.맞는분양가), 수입차: avg(a, o => o.수입차), 사업비차: avg(a, o => o.사업비차), 비례율차_p: avg(a, o => o.비례율고시 && o.비례율계산 != null ? o.비례율계산 - o.비례율고시 : null) };
}
fs.writeFileSync('/home/claude/verify/summary.json', JSON.stringify(sum, null, 1));
console.log(JSON.stringify(sum, null, 1));
