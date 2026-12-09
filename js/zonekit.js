'use strict';

// 구역계 만들기 공통 도구 — 사업성 검토(본 화면, js/map.js)와 정비계획 검토(/urban)가 함께 씀.
//  구역계 그리는 방법(지번 목록·필지 맞추기·필지 선택·도로 잇기 등)을 고칠 때는 이 파일에서 고칠 것 → 두 화면에 같이 반영됨.
//  여기에는 화면(DOM·S·App)을 건드리지 않는 계산만 둔다.

// 브이월드 API는 브라우저에서 직접 fetch하면 CORS로 막혀서 JSONP(callback)로 호출
function jsonp(url, params, timeout = 10000) {
  return new Promise((resolve, reject) => {
    const cb = '__vw' + Math.random().toString(36).slice(2);
    const s = document.createElement('script');
    const t = setTimeout(() => { cleanup(); reject(new Error('timeout')); }, timeout);
    function cleanup() { clearTimeout(t); delete window[cb]; s.remove(); }
    window[cb] = data => { cleanup(); resolve(data); };
    s.src = url + '?' + new URLSearchParams({ ...params, callback: cb });
    s.onerror = () => { cleanup(); reject(new Error('load')); };
    document.head.append(s);
  });
}

const VWorld = {
  get enabled() { return typeof VWORLD_KEY === 'string' && VWORLD_KEY.trim() !== ''; },
  get key() { return VWORLD_KEY.trim(); },
  get domain() { return location.origin; },

  // 주소 검색. category: 'parcel'(지번) | 'road'(도로명), type: 'address' | 'place'
  // 인천 행정구역 개편(2026. 7. 1.): 옛 서구 → 서해구·검단구, 중구 → 제물포구·영종구, 동구 → 제물포구.
  //  고시문·조서는 대부분 옛 구 이름이라 브이월드가 0건을 돌려줌(2026-12-09 가정동 520-25 시험) → 0건이면 새 구 이름으로 다시 찾음
  INCHEON_RENAME: { 서구: ['서해구', '검단구'], 중구: ['제물포구', '영종구'], 동구: ['제물포구'] },
  async search(query, type = 'address', category = 'parcel') {
    const r = await this.search1(query, type, category);
    if (r.length) return r;
    for (const q of this.renamedQueries(query)) {
      const r2 = await this.search1(q, type, category);
      if (r2.length) return r2;
    }
    return r;
  },
  // 옛 구 이름이 든 주소 → 새 구 이름으로 바꾼 주소들(없으면 [])
  renamedQueries(query) {
    const m = String(query).match(/^(.*?인천(?:광역시)?\s+)(서구|중구|동구)(\s.*)$/);
    return m ? this.INCHEON_RENAME[m[2]].map(to => m[1] + to + m[3]) : [];
  },
  async search1(query, type = 'address', category = 'parcel') {
    const p = {
      service: 'search', request: 'search', version: '2.0', crs: 'EPSG:4326',
      size: 8, page: 1, query, type, format: 'json', errorformat: 'json', key: this.key, domain: this.domain,
    };
    if (type === 'address') p.category = category;
    const d = await jsonp('https://api.vworld.kr/req/search', p);
    const r = d && d.response;
    if (!r || r.status !== 'OK') {
      if (r && r.status === 'ERROR') throw new Error((r.error && r.error.text) || 'VWorld 오류');
      return [];
    }
    return (r.result.items || []).map(it => ({
      lat: +it.point.y, lon: +it.point.x, precise: true,
      label: it.title || (category === 'road' ? it.address.road : it.address.parcel) || it.address.road || it.address.parcel,
      sub: type === 'place' ? (it.address.road || it.address.parcel) : (category === 'road' ? it.address.parcel : it.address.road),
    }));
  },

  // 2D 데이터 API 한 페이지 조회. data: LP_PA_CBND_BUBUN(연속지적도), LT_C_UQ111(용도지역), LT_C_BLDGINFO(GIS건물통합정보)
  //  2026-12-09: 11만㎡ 구역 둘레 필지 711개가 18초 걸려 20초 한도에서 자주 끊김(경계 도로 정리 'timeout') → 60초 + 한 번 다시
  async dataPage(data, geomFilter, page = 1, size = 1000, geometry = true) {
    const q = {
      service: 'data', request: 'GetFeature', data, key: this.key, domain: this.domain,
      geomFilter, geometry: String(geometry), attribute: 'true', crs: 'EPSG:4326',
      format: 'json', errorformat: 'json', size, page,
    };
    let d;
    try { d = await jsonp('https://api.vworld.kr/req/data', q, 60000); }
    catch (e) { d = await jsonp('https://api.vworld.kr/req/data', q, 60000); }
    const r = d && d.response;
    if (!r || r.status === 'NOT_FOUND') return { features: [], pages: 0 };
    if (r.status !== 'OK') throw new Error((r.error && r.error.text) || 'VWorld 오류');
    return { features: r.result.featureCollection.features || [], pages: +(r.page && r.page.total) || 1 };
  },

  // 범위 안의 모든 객체 (여러 페이지)
  async dataAll(data, geomFilter, maxPages = 10) {
    const first = await this.dataPage(data, geomFilter, 1);
    let all = first.features;
    for (let p = 2; p <= Math.min(first.pages, maxPages); p++) all = all.concat((await this.dataPage(data, geomFilter, p)).features);
    return all;
  },

  // 한 점을 포함하는 필지(연속지적도) 조회
  async parcelAt(lat, lon) {
    return (await this.dataPage('LP_PA_CBND_BUBUN', `POINT(${lon} ${lat})`, 1, 1)).features[0] || null;
  },

  // 한 점의 용도지역 이름 (예: 제2종일반주거지역)
  async zoningAt(lat, lon) {
    const fs = (await this.dataPage('LT_C_UQ111', `POINT(${lon} ${lat})`, 1, 10, false)).features;
    const f = fs.find(x => x.properties && x.properties.uname);
    return f ? f.properties.uname : '';
  },

  // 구역(면) 안 용도지역별 면적 [{ z, a }] 큰 것부터 + 필지 → 용도지역 찾기 함수
  //  2026-12-09: 서해구 등 새 PNU 필지는 토지특성에 용도지역이 비어 있어(필지별 zoning '') 구역 대표점 하나(제1종)로만 판단하던 문제 → 용도지역 도형과 겹쳐 셈
  async zoningShares(zone) {
    const fs = (await this.dataPage('LT_C_UQ111', `BOX(${turf.bbox(zone).join(',')})`, 1, 200)).features.filter(f => f.properties && f.properties.uname && f.geometry);
    const m = {};
    fs.forEach(f => { try { const x = turf.intersect(zone, f); if (x) m[f.properties.uname] = (m[f.properties.uname] || 0) + turf.area(x); } catch (e) { /* 넘김 */ } });
    const shares = Object.entries(m).map(([z, a]) => ({ z, a: Math.round(a) })).filter(x => x.a >= 1).sort((a, b) => b.a - a.a);
    const at = g => { try { const p = turf.pointOnFeature(g); const f = fs.find(f => turf.booleanPointInPolygon(p, f)); return f ? f.properties.uname : ''; } catch (e) { return ''; } };
    return { shares, at };
  },

  // 범위(bbox) 안에 걸친 용도지역 이름 목록
  async zoningsInBox(b) {
    const fs = (await this.dataPage('LT_C_UQ111', `BOX(${b.join(',')})`, 1, 100, false)).features;
    return [...new Set(fs.map(f => f.properties && f.properties.uname).filter(Boolean))];
  },

  // 토지이용계획(토지이음 '지역·지구등' — 용도지역·지구·구역, 포함/저촉/접함) 한 필지. 실패하면 []
  async landUse(pnu, timeout = 15000) {
    try {
      const d = await jsonp('https://api.vworld.kr/ned/data/getLandUseAttr', { pnu, key: this.key, domain: this.domain, format: 'json', numOfRows: 100, pageNo: 1 }, timeout);
      const rows = (d && d.landUses && d.landUses.field) || [];
      const seen = new Set();
      return rows.map(r => ({ name: r.prposAreaDstrcCodeNm || '', rel: r.cnflcAtNm || '' }))
        .filter(r => r.name && !seen.has(r.name + r.rel) && seen.add(r.name + r.rel));
    } catch (e) { return []; }
  },
  // 토지특성(토지대장 면적·지목·공시지가·용도지역) 한 필지. 올해 자료가 없으면 전년도, 둘 다 없으면 null
  //  설정 모드(조서)와 검토 모드가 같이 씀
  async landChar(pnu, timeout = 15000) {
    const yr = new Date().getFullYear();
    const get = async y => {
      const d = await jsonp('https://api.vworld.kr/ned/data/getLandCharacteristics', { pnu, key: this.key, domain: this.domain, format: 'json', numOfRows: 1, pageNo: 1, stdrYear: String(y) }, timeout);
      return d && d.landCharacteristicss && d.landCharacteristicss.field && d.landCharacteristicss.field[0];
    };
    const f = (await get(yr)) || (await get(yr - 1));
    if (!f) return null;
    return {
      ledgerArea: +f.lndpclAr, ledgerJimok: f.lndcgrCodeNm, jiga: +f.pblntfPclnd || 0, baseYear: f.stdrYear, landUse: f.ladUseSittnNm,
      zoning: [f.prposArea1Nm, f.prposArea2Nm].filter(x => x && x !== '지정되지않음').join(', '),
      roadSide: f.roadSideCodeNm || '',   // 도로접면 (정비계획 검토의 주택접도율 추정에 씀)
    };
  },
};


// 필지 여러 개를 하나로 합침. 연속지적도는 이웃 필지 경계 좌표가 미세하게 어긋나 있어
// 그냥 합치면 계산이 실패하는 경우가 있음 → 좌표 정리(1cm) → 살짝 부풀려 합치기 → 그래도 안 되면 따로 둠
function safeUnion2(a, b) {
  try { const u = turf.union(a, b); if (u) return u; } catch (e) { /* 아래에서 다시 시도 */ }
  try { const u = turf.union(turf.truncate(a, { precision: 7 }), turf.truncate(b, { precision: 7 })); if (u) return u; } catch (e) { /* 다음 */ }
  try {
    const grow = f => turf.buffer(turf.truncate(f, { precision: 7 }), 0.02, { units: 'meters' });
    const u = turf.union(grow(a), grow(b)); if (u) return u;
  } catch (e) { /* 다음 */ }
  // 마지막: 합치지 않고 두 도형을 한 묶음(MultiPolygon)으로
  const polys = f => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates);
  return turf.multiPolygon([...polys(a), ...polys(b)]);
}
// 반씩 나눠 합치면 빠르고, 한 번의 실패가 전체로 번지지 않음
function safeUnion(fs) {
  fs = fs.filter(Boolean);
  if (!fs.length) return null;
  while (fs.length > 1) {
    const next = [];
    for (let i = 0; i < fs.length; i += 2) next.push(i + 1 < fs.length ? safeUnion2(fs[i], fs[i + 1]) : fs[i]);
    fs = next;
  }
  return fs[0];
}

// 구역계에 남은 10㎡ 미만 구멍(이웃 필지 경계·좌표 반올림 틈)을 메움 → 구역 안에 중간선이 생기지 않게
function fillSmallHoles(f) {
  if (!f || !f.geometry || !window.turf) return f;
  const g = f.geometry;
  const fill = p => [p[0], ...p.slice(1).filter(h => turf.area(turf.polygon([h])) >= 10)];
  if (g.type === 'Polygon') g.coordinates = fill(g.coordinates);
  else if (g.type === 'MultiPolygon') g.coordinates = g.coordinates.map(fill);
  return f;
}

// 연속지적도 jibun 값은 "233-42대", "산12-3임" 형태
function splitJibun(s) {
  const m = String(s || '').trim().match(/^(산?\s*[\d-]+)\s*(\D*)$/);
  return m ? { no: m[1].replace(/\s/g, ''), jimok: m[2] || '' } : { no: String(s || ''), jimok: '' };
}

// ---------- 구역계 만들기 ----------
// 화면(지도·메시지·조서)과 상관없는 계산만 둠. 각 화면은 결과를 받아 지도에 그리고 조서를 채움.
//  say(t): 진행 문구를 화면에 쓰는 함수(없으면 무시)
const ZoneKit = {
  area1: f => Math.round(turf.area(f) * 10) / 10,
  f1: n => (Math.round(n * 10) / 10).toLocaleString('ko-KR'),
  items(list) { return [...new Set((list || []).map(s => String(s).trim()).filter(s => /\d/.test(s)))]; },
  // 동·리 이름이 들어 있으면 그대로, 숫자만 있으면 기준 동을 앞에 붙임
  //  '용현동 141-1'처럼 동 이름만 붙은 지번은 기준 동 주소(시·구 포함)가 그 동으로 끝나면 앞에 붙임 — 다른 시의 같은 동 이름으로 잘못 찾지 않게
  query(it, base) {
    const hasCity = /[가-힣]+(시|군|구)\s/.test(it);
    const m = !hasCity && String(it).match(/^([가-힣]+(?:동|리|가)\d*)\s+(.+)$/);
    if (m && base && /[가-힣]+(시|군|구)\s/.test(base) && base.trim().endsWith(m[1])) return `${base.trim()} ${m[2]}`;
    return /[가-힣]+(동|리|가)\s*(산\s*)?\d/.test(it) || hasCity ? it : `${base} ${it}`.trim();
  },
  // 파일에서 읽은 기준 동(동 이름만일 수 있음) + 화면 기준 동 + 위치 추정 → 시·구까지 있는 기준 동 주소. 못 만들면 ''
  fullBase(fileBase, cur, guess) {
    const full = b => /[가-힣]+(시|군|구)\s/.test(b || '');
    if (full(cur)) return cur.trim();
    if (full(fileBase)) return fileBase.trim();
    const dong = (fileBase || cur || '').trim();
    if (guess && full(guess) && (!dong || guess.trim().endsWith(dong))) return guess.trim();
    return '';
  },

  // 지번 목록 → 필지 찾기. 반환 { found: Map(pnu → 필지), report: 대조표 행 }
  async findByJibuns(items, base, say = () => {}) {
    items = this.items(items);
    const report = [], found = new Map();
    const norm = s => String(s).replace(/번지/g, '').replace(/.*[가-힣](동|리|가)\s*/, '').replace(/\s/g, '');
    let done = 0;
    const work = async it => {
      try {
        const list = await VWorld.search(this.query(it, base), 'address', 'parcel');
        const f = list.length ? await VWorld.parcelAt(list[0].lat, list[0].lon) : null;
        const sp = f ? splitJibun(f.properties.jibun) : null;
        if (!f) report.push({ input: it, result: '실패', jibun: '', jimok: '', area: '', note: '검색 결과 없음 – 지번·기준 동(법정동) 확인' });
        else if (sp.no !== norm(it)) report.push({ input: it, result: '확인 필요', jibun: sp.no, jimok: sp.jimok, area: this.area1(f), note: `다른 지번(${sp.no})으로 검색됨 – 분할·합병·표기 확인, 구역에 넣지 않음` });
        else {
          if (!found.has(f.properties.pnu)) report.push({ input: it, result: '포함', jibun: sp.no, jimok: sp.jimok, area: this.area1(f), note: '' });
          else report.push({ input: it, result: '중복', jibun: sp.no, jimok: sp.jimok, area: '', note: '같은 필지가 이미 있음' });
          found.set(f.properties.pnu, f);
        }
      } catch (e) {
        report.push({ input: it, result: '실패', jibun: '', jimok: '', area: '', note: '조회 오류: ' + e.message });
      }
      done++;
      say(`필지를 찾는 중… ${done}/${items.length}`);
    };
    // 브이월드에 무리가 가지 않게 4개씩 동시에
    const queue = items.slice();
    await Promise.all([1, 2, 3, 4].map(async () => { while (queue.length) await work(queue.shift()); }));
    return { found, report, count: items.length };
  },

  // 고시문의 위치 지번들 + 목표 면적 → 지번들을 감싼 범위를 넓혀 가며 면적이 맞는 대략 범위를 추정
  //  반환 { rough, d, miss, pts } (rough를 snapPick → assemble로 필지에 맞춤)
  async roughFromAnchors(items, base, target, threshold = 0.5, say = () => {}) {
    items = this.items(items);
    const pts = [], miss = [];
    for (const it of items) {
      say(`위치 지번을 찾는 중… ${pts.length + miss.length + 1}/${items.length}`);
      try {
        const l = await VWorld.search(this.query(it, base), 'address', 'parcel');
        if (l.length) pts.push(turf.point([l[0].lon, l[0].lat])); else miss.push(it);
      } catch (e) { miss.push(it); }
    }
    if (!pts.length) return { rough: null, d: 0, miss, pts };
    const core = pts.length >= 3 ? turf.convex(turf.featureCollection(pts)) : turf.buffer(turf.featureCollection(pts).features[0], 30, { units: 'meters' });
    say('주변 필지를 불러오는 중…');
    const reach = Math.sqrt(target) * 0.8;
    const big = turf.buffer(core, reach, { units: 'meters' });
    const fs = await VWorld.dataAll('LP_PA_CBND_BUBUN', `BOX(${turf.bbox(big).join(',')})`, 20);
    const snapped = d => {
      const rough = d > 0 ? turf.buffer(core, d, { units: 'meters' }) : core;
      let sum = 0;
      for (const f of fs) {
        const A = turf.area(f);
        if (!A) continue;
        try { const x = turf.intersect(f, rough); if (x && turf.area(x) / A >= threshold) sum += A; } catch (e) { /* 건너뜀 */ }
      }
      return { rough, sum };
    };
    // 넓히는 거리를 이분 탐색해 목표 면적에 맞춤
    let lo = 0, hi = reach, best = null;
    for (let k = 0; k < 9; k++) {
      const mid = (lo + hi) / 2;
      say(`목표 면적에 맞추는 중… (${k + 1}/9)`);
      await new Promise(r => setTimeout(r));
      const r = snapped(mid);
      if (!best || Math.abs(r.sum - target) < Math.abs(best.sum - target)) best = { ...r, d: mid };
      if (r.sum < target) lo = mid; else hi = mid;
    }
    return { rough: best.rough, d: best.d, miss, pts };
  },

  // 대략 그린 범위 → 필지 고르기. 필지 면적의 threshold(기본 50%) 이상이 범위 안이면 포함
  //  반환 { found, report, boundary(pnu → 범위 안 %) } — 실패 시 예외
  async snapPick(rough, threshold = 0.5, say = () => {}) {
    say('그린 범위의 필지를 불러오는 중…');
    const [x0, y0, x1, y1] = turf.bbox(rough);
    const fs = await VWorld.dataAll('LP_PA_CBND_BUBUN', `BOX(${x0},${y0},${x1},${y1})`, 20);
    const found = new Map(), report = [], boundary = new Map(), bigOut = [];
    let i = 0;
    for (const f of fs) {
      if (++i % 200 === 0) { say(`필지 포함 여부 계산 중… ${i}/${fs.length}`); await new Promise(r => setTimeout(r)); }
      const A = turf.area(f);
      if (!A) continue;
      let ratio;
      try { const x = turf.intersect(f, rough); ratio = x ? turf.area(x) / A : 0; }
      catch (e) { try { ratio = turf.booleanPointInPolygon(turf.pointOnFeature(f), rough) ? 1 : 0; } catch (e2) { ratio = 0; } }
      if (ratio < 0.02) continue;
      const sp = splitJibun(f.properties.jibun), pct = Math.round(ratio * 100);
      if (ratio >= 0.98) {
        found.set(f.properties.pnu, f);
        report.push({ input: '', result: '포함', jibun: sp.no, jimok: sp.jimok, area: this.area1(f), note: '' });
      } else if (ratio >= threshold) {
        found.set(f.properties.pnu, f);
        boundary.set(f.properties.pnu, pct);
        report.push({ input: '', result: '경계 필지', jibun: sp.no, jimok: sp.jimok, area: this.area1(f), note: `그린 범위 안 ${pct}% – 포함함` });
        // 2026-12-09: 구획정리 도로처럼 구역 밖까지 길게 이어진 도로 필지가 통째로 들어가 면적이 수천㎡ 늘던 일 → 알림용
        if (/^(도|구|천)/.test(sp.jimok || '') && A * (1 - ratio) >= 300) bigOut.push({ jibun: sp.no, jimok: sp.jimok, area: A, out: A * (1 - ratio) });
      } else {
        report.push({ input: '', result: '경계 제외', jibun: sp.no, jimok: sp.jimok, area: this.area1(f), note: `그린 범위 안 ${pct}% – 제외함 (필요하면 필지 선택으로 추가)` });
      }
    }
    return { found, report, boundary, bigOut };
  },

  // 구역에 닿은 바깥 도로(지목 도) 조각. mode 'half': 중심선까지(구역 쪽 절반), 'all': 도로 폭 전체(구역에 닿은 구간만)
  //  도로 폭은 구역 둘레 25m 안 조각의 면적·둘레로 어림(2×면적÷둘레, 2~40m). 반환 [{f, piece, part, whole, isPart, w}]
  edgeRoads(zone, cands, mode) {
    const out = [];
    let near1 = null; try { near1 = turf.buffer(zone, 1.5, { units: 'meters' }); } catch (e) { return out; }
    cands.forEach(f => {
      if (splitJibun(f.properties.jibun).jimok !== '도') return;
      try {
        if (!turf.booleanIntersects(near1, f)) return;
        const inX = turf.intersect(f, zone);
        if (inX && turf.area(inX) / turf.area(f) >= 0.5) return;   // 이미 구역 안 도로
        const local = turf.intersect(f, turf.buffer(zone, 25, { units: 'meters' }));
        if (!local) return;
        const w = Math.min(40, Math.max(2, 2 * turf.area(local) / (turf.length(turf.polygonToLine(local), { units: 'kilometers' }) * 1000 || 1)));
        const reach = mode === 'half' ? w / 2 : w + 0.5;
        let piece = turf.intersect(f, turf.buffer(zone, reach, { units: 'meters' }));
        if (!piece || turf.area(piece) < 2) return;
        const whole = this.area1(f), part = this.area1(piece);
        out.push({ f, piece, part, whole, isPart: part < whole * 0.98, w: Math.round(w * 10) / 10 });
      } catch (e) { /* 그 도로는 건너뜀 */ }
    });
    return out;
  },

  // 고른 필지들 → 구역계 (떨어진 블록 사이 도로 잇기·갇힌 필지 포함·자투리 제거·작은 틈 메움)
  //  found·report는 고쳐서 돌려줌. 반환 { merged, partial: [{f, piece, isPart, part}], enclosed: Set(pnu) } (필지가 없으면 merged null)
  async assemble(found, report, opts = {}, say = () => {}) {
    let feats = [...found.values()];
    const partial = [], enclosed = new Set();
    if (!feats.length) return { merged: null, partial, enclosed };
    const polysOf = g => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
    let merged = safeUnion(feats);

    // 주변 필지 (도로·둘러싸인 필지를 찾기 위해)
    let around = [];
    if (opts.fillHoles || opts.bridge || (opts.edgeRoad && opts.edgeRoad !== 'none')) {
      say('주변 도로·필지를 확인하는 중…');
      const [x0, y0, x1, y1] = turf.bbox(merged), e = 30 / 88000, n = 30 / 111000;
      around = (await VWorld.dataAll('LP_PA_CBND_BUBUN', `BOX(${x0 - e},${y0 - n},${x1 + e},${y1 + n})`)).filter(f => !found.has(f.properties.pnu));
    }
    const ptIn = (f, poly) => { try { return turf.booleanPointInPolygon(turf.pointOnFeature(f), poly); } catch (e) { return false; } };

    // 1) 떨어진 덩어리 사이를 도로·구거·하천 필지로 잇기 (구역 외곽선 안쪽 부분만)
    if (opts.bridge && merged.geometry.type === 'MultiPolygon' && merged.geometry.coordinates.length > 1) {
      const hull = turf.convex(merged);
      const parts = merged.geometry.coordinates.map(c => turf.buffer(turf.polygon(c), 1.5, { units: 'meters' }));
      const roads = around.filter(f => !found.has(f.properties.pnu) && ['도', '구', '천'].includes(splitJibun(f.properties.jibun).jimok));
      roads.forEach(f => {
        const touching = parts.filter(p => { try { return turf.booleanIntersects(p, f); } catch (e) { return false; } }).length;
        if (touching < 2) return;
        let piece = null;
        try { piece = turf.intersect(f, hull); } catch (e) { piece = null; }
        if (!piece || turf.area(piece) < 1) return;
        const sp = splitJibun(f.properties.jibun);
        const whole = this.area1(f), part = this.area1(piece);
        const isPart = part < whole * 0.98;
        partial.push({ f, piece, isPart, part });
        found.set(f.properties.pnu, f);
        report.push({ input: '', result: '도로 잇기', jibun: sp.no, jimok: sp.jimok, area: part, note: `떨어진 블록 사이 도로${isPart ? ` – 일부 편입 (전체 ${this.f1(whole)}㎡)` : ''}` });
      });
      if (partial.length) merged = safeUnion([merged, ...partial.map(p => p.piece)]);
    }

    // 2) 구역 안에 둘러싸인 필지(구멍) 자동 포함 – 도로를 이은 뒤에 갇히는 필지도 잡도록 나중에 (10㎡ 미만 틈은 그냥 메움)
    if (opts.fillHoles) {
      const holes = polysOf(merged.geometry).flatMap(p => p.slice(1)).map(h => turf.polygon([h])).filter(h => turf.area(h) >= 10);
      const inHole = around.filter(f => !found.has(f.properties.pnu) && holes.some(h => ptIn(f, h)));
      inHole.forEach(f => {
        const sp = splitJibun(f.properties.jibun);
        found.set(f.properties.pnu, f);
        report.push({ input: '', result: '갇힌 필지', jibun: sp.no, jimok: sp.jimok, area: this.area1(f), note: '목록에 없지만 구역 안에 갇혀 자동 포함' });
        enclosed.add(f.properties.pnu);
      });
      if (inHole.length) merged = safeUnion([merged, ...inHole]);
    }

    // 3) 구역 바깥 경계 도로: 불포함(기본) / 중심선까지(half) / 도로 폭 전체(all) — 구역에 닿은 구간만
    if (opts.edgeRoad === 'half' || opts.edgeRoad === 'all') {
      say(`구역 경계 도로를 ${opts.edgeRoad === 'half' ? '중심선까지' : '도로 폭 전체'} 넣는 중…`);
      const er = this.edgeRoads(merged, around.filter(f => !found.has(f.properties.pnu)), opts.edgeRoad);
      er.forEach(r => {
        partial.push({ f: r.f, piece: r.piece, isPart: r.isPart, part: r.part });
        found.set(r.f.properties.pnu, r.f);
        const sp = splitJibun(r.f.properties.jibun);
        report.push({ input: '', result: '경계 도로', jibun: sp.no, jimok: sp.jimok, area: r.part, note: `${opts.edgeRoad === 'half' ? '중심선까지' : '도로 폭 전체'} 편입 · 폭 약 ${r.w}m${r.isPart ? ` – 일부 편입 (전체 ${this.f1(r.whole)}㎡)` : ''}` });
      });
      if (er.length) merged = safeUnion([merged, ...er.map(r => r.piece)]);
    }

    // 본 구역과 떨어진 100㎡ 미만 자투리 조각은 뺌
    if (merged.geometry.type === 'MultiPolygon') {
      const ps = merged.geometry.coordinates.map(c => ({ c, a: turf.area(turf.polygon(c)) }));
      const keep = ps.filter(p => p.a >= 100), drop = ps.filter(p => p.a < 100);
      if (keep.length && drop.length) {
        drop.forEach(p => report.push({ input: '', result: '경계 제외', jibun: '', jimok: '', area: Math.round(p.a * 10) / 10, note: '본 구역과 떨어진 자투리 조각이라 뺌' }));
        merged = keep.length === 1 ? turf.polygon(keep[0].c) : turf.multiPolygon(keep.map(p => p.c));
      }
    }

    // 붙어 있는 필지 사이에 생기는 아주 작은 틈(10㎡ 미만 구멍)은 메움
    const g = merged.geometry;
    const fill = poly => [poly[0], ...poly.slice(1).filter(h => turf.area(turf.polygon([h])) >= 10)];
    if (g.type === 'Polygon') g.coordinates = fill(g.coordinates);
    else if (g.type === 'MultiPolygon') g.coordinates = g.coordinates.map(fill);
    return { merged, partial, enclosed };
  },

  // 결과 문구 (assemble 뒤). intro: 앞부분
  summary(report, merged, intro) {
    const g = merged.geometry, parts = g.type === 'MultiPolygon' ? g.coordinates.length : 1;
    const cnt = r => report.filter(x => x.result === r).length;
    return `${intro}포함 <b>${cnt('포함')}필지</b>`
      + (cnt('경계 필지') ? `, 경계 필지 <b>${cnt('경계 필지')}필지</b>` : '') + (cnt('경계 제외') ? `, 경계에서 제외 ${cnt('경계 제외')}필지` : '') + (cnt('갇힌 필지') ? `, 갇힌 필지 <b>${cnt('갇힌 필지')}필지</b>` : '') + (cnt('도로 잇기') ? `, 블록 사이 도로 <b>${cnt('도로 잇기')}필지</b>` : '')
      + '로 구역계를 그렸습니다.'
      + (parts > 1 ? ` <b class="warn">구역이 아직 ${parts}덩어리로 떨어져 있습니다.</b>` : '')
      + (cnt('실패') + cnt('확인 필요') ? `<br><b class="warn">확인 필요 ${cnt('실패') + cnt('확인 필요')}건</b> – 필지 대조표를 보세요.` : '');
  },

  // 제출된 토지조서(지번 목록) 폐합 검토 — 아무것도 자동으로 채우지 않고 그대로 합쳐 문제만 찾음
  //  found: findByJibuns 결과. 반환 { ok, merged, pieces:[{area, jibuns, geom}], holeParcels:[{jibun,jimok,area,f}], gaps:[{area, geom}], bridges:[{jibun,jimok,area,f}] }
  //   pieces 2개 이상: 떨어진 덩어리(폐합 안 됨) / holeParcels: 구역 안에 둘러싸였는데 조서에 없는 필지(누락 의심)
  //   gaps: 필지가 없는 틈(지적 경계 어긋남, 10㎡ 미만은 무시) / bridges: 덩어리 사이를 잇는 도로·구거 필지(조서에 없음)
  async closure(found, say = () => {}) {
    const feats = [...found.values()];
    if (!feats.length) return null;
    say('조서 필지를 그대로 합치는 중…');
    const merged = safeUnion(feats);
    const polys = merged.geometry.type === 'Polygon' ? [merged.geometry.coordinates] : merged.geometry.coordinates;
    const pieces = polys.map(c => {
      const g = turf.polygon([c[0]]);
      const jibuns = feats.filter(f => { try { return turf.booleanPointInPolygon(turf.pointOnFeature(f), g); } catch (e) { return false; } }).map(f => splitJibun(f.properties.jibun).no);
      return { area: Math.round(turf.area(turf.polygon(c)) * 10) / 10, jibuns, geom: turf.polygon(c) };
    }).sort((x, y) => y.area - x.area);
    say('구역 안팎 필지를 확인하는 중…');
    const [x0, y0, x1, y1] = turf.bbox(merged), e = 20 / 88000, n = 20 / 111000;
    const around = (await VWorld.dataAll('LP_PA_CBND_BUBUN', `BOX(${x0 - e},${y0 - n},${x1 + e},${y1 + n})`, 20)).filter(f => !found.has(f.properties.pnu));
    const holes = polys.flatMap(p => p.slice(1)).map(h => turf.polygon([h])).filter(h => turf.area(h) >= 1);
    const holeParcels = [], gaps = [];
    holes.forEach(h => {
      const inH = around.filter(f => { try { return turf.booleanPointInPolygon(turf.pointOnFeature(f), h); } catch (er) { return false; } });
      if (inH.length) inH.forEach(f => { if (!holeParcels.some(x => x.f === f)) holeParcels.push({ f, jibun: splitJibun(f.properties.jibun).no, jimok: splitJibun(f.properties.jibun).jimok, area: this.area1(f) }); });
      else if (turf.area(h) >= 10) gaps.push({ area: Math.round(turf.area(h) * 10) / 10, geom: h });
    });
    const bridges = [];
    if (pieces.length > 1) {
      const bufs = pieces.map(p => turf.buffer(p.geom, 1.5, { units: 'meters' }));
      around.forEach(f => {
        const jm = splitJibun(f.properties.jibun).jimok;
        if (!['도', '구', '천'].includes(jm)) return;
        const t = bufs.filter(b => { try { return turf.booleanIntersects(b, f); } catch (er) { return false; } }).length;
        if (t >= 2) bridges.push({ f, jibun: splitJibun(f.properties.jibun).no, jimok: jm, area: this.area1(f) });
      });
    }
    return { ok: pieces.length === 1 && !holeParcels.length && !gaps.length, merged, pieces, holeParcels, gaps, bridges };
  },
  // 폐합 검토 결과 → HTML (두 화면 공통)
  closureHtml(r, report) {
    const e = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const bad = report.filter(x => x.result === '실패' || x.result === '확인 필요').length, dup = report.filter(x => x.result === '중복').length;
    const ok = r.ok && !bad;
    const li = [];
    li.push(r.pieces.length === 1 ? `<li class="good">한 덩어리로 닫혀 있음(폐합) · ${this.f1(r.pieces[0].area)}㎡</li>`
      : `<li class="warn"><b>${r.pieces.length}덩어리로 떨어져 있음(폐합 안 됨)</b> — ${r.pieces.map((p, i) => `${i + 1}) ${this.f1(p.area)}㎡ (${e(p.jibuns.slice(0, 4).join(', '))}${p.jibuns.length > 4 ? ` 외 ${p.jibuns.length - 4}` : ''})`).join(' · ')}`
        + (r.bridges.length ? `<br>덩어리 사이 도로·구거(조서에 없음): ${r.bridges.map(b => `${e(b.jibun)} ${e(b.jimok)} ${this.f1(b.area)}㎡`).join(', ')} — 편입 누락인지 확인` : '') + '</li>');
    li.push(r.holeParcels.length ? `<li class="warn"><b>구역 안에 둘러싸였는데 조서에 없는 필지 ${r.holeParcels.length}개</b>(누락 의심): ${r.holeParcels.map(h => `${e(h.jibun)} ${e(h.jimok)} ${this.f1(h.area)}㎡`).join(', ')}</li>` : '<li class="good">구역 안에 빠진 필지 없음</li>');
    if (r.gaps.length) li.push(`<li class="warn">필지가 없는 틈 ${r.gaps.length}곳(${r.gaps.map(g => this.f1(g.area) + '㎡').join(', ')}) — 지적 경계 어긋남·미등록지 확인</li>`);
    li.push(bad ? `<li class="warn">지번을 못 찾았거나 다른 지번으로 나온 것 ${bad}건 — 아래 대조표(분할·합병·오기 확인)</li>` : '<li class="good">조서 지번 모두 지적도에서 찾음</li>');
    if (dup) li.push(`<li>같은 지번이 두 번 이상 적힌 것 ${dup}건</li>`);
    return `<div class="zk-closure ${ok ? 'ok' : 'ng'}"><b>제출 토지조서 폐합 검토: ${ok ? '이상 없음' : '확인 필요'}</b><ul>${li.join('')}</ul>`
      + '<div class="u">조서 필지만 그대로 합쳐 봤습니다(갇힌 필지·도로를 자동으로 채우지 않음). 지도에 빨간 빗금은 누락 의심 필지, 주황은 틈, 보라 점선은 덩어리 사이 도로입니다.</div></div>';
  },

  // 필지 하나를 구역계에 더하거나(add=true) 뺌 → 새 구역계(Feature) 또는 null
  toggle(zone, f, add) {
    if (add) return zone ? fillSmallHoles(safeUnion([zone, f])) : f;
    if (!zone) return null;
    try { return turf.difference(zone, f); }
    catch (e) { try { return turf.difference(turf.truncate(zone, { precision: 7 }), turf.truncate(f, { precision: 7 })); } catch (e2) { return zone; } }
  },
  // 선(LineString)으로 구역계를 조각냄 → 조각(Polygon Feature) 배열(큰 것부터). 선이 구역을 가로지르지 않으면 []
  //  선을 1cm 두께로 부풀려 빼서 나눔. 조각을 구역에서 뺄 때는 turf.difference(zone, 조각) — 선 자리의 1cm 띠는 남는 쪽에 붙음
  split(zone, line) {
    const parts = g => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
    const before = parts(zone.geometry).length;
    let cut;
    try { cut = turf.difference(zone, turf.buffer(line, 0.01, { units: 'meters' })); } catch (e) { return []; }
    if (!cut) return [];
    const ps = parts(cut.geometry);
    if (ps.length <= before) return [];
    return ps.map(c => turf.polygon(c)).filter(f => turf.area(f) >= 0.5).sort((a, b) => turf.area(b) - turf.area(a));
  },
  // 조각을 구역에서 뺌
  removePiece(zone, piece) {
    try { return turf.difference(zone, piece) || null; }
    catch (e) { try { return turf.difference(turf.truncate(zone, { precision: 7 }), turf.truncate(piece, { precision: 7 })); } catch (e2) { return zone; } }
  },
  // 필지가 구역계 안에 든 비율 (0~1)
  inRatio(zone, f) {
    if (!zone) return 0;
    try { const x = turf.intersect(f, zone); return x ? turf.area(x) / turf.area(f) : 0; } catch (e) { return 0; }
  },

  // 구역계가 지금 지적 경계와 얼마나 맞는지. 많이 어긋나면 { cut, dev, pct, cutList }, 잘 맞으면 null
  // (옛 고시 도면을 옮긴 선 등은 필지를 가로지르므로, 사이트 지적도가 틀린 것으로 오해하지 않게)
  async fit(zone) {
    if (!zone || !VWorld.enabled) return null;
    let fs;
    try { fs = await VWorld.dataAll('LP_PA_CBND_BUBUN', `BOX(${turf.bbox(zone).join(',')})`, 20); }
    catch (e) { return null; }
    const zA = turf.area(zone);
    let dev = 0, cut = 0;
    const cutList = [];
    for (let i = 0; i < fs.length; i++) {
      if (i % 200 === 199) await new Promise(r => setTimeout(r));
      const f = fs[i], A = turf.area(f);
      if (!A) continue;
      let ratio;
      try { const x = turf.intersect(f, zone); ratio = x ? turf.area(x) / A : 0; } catch (e) { continue; }
      if (ratio <= 0.02 || ratio >= 0.98) continue;
      const sp = splitJibun(f.properties.jibun);
      // 도로·구거·하천은 경계선이 가운데를 지나는 일이 흔해서 따로 셈
      if (['도', '구', '천'].includes(sp.jimok)) continue;
      dev += Math.min(ratio, 1 - ratio) * A;
      if (ratio > 0.15 && ratio < 0.85) { cut++; if (cutList.length < 8) cutList.push(`${sp.no}(${Math.round(ratio * 100)}%)`); }
    }
    const pct = zA ? dev / zA * 100 : 0;
    if (pct < 2 && cut < 10) return null;
    return { cut, dev, pct, cutList };
  },

  // 대조표 정렬·색 구분
  reportRows(report) {
    const order = { '실패': 0, '확인 필요': 1, '경계 정리': 2, '경계 필지': 3, '경계 제외': 4, '갇힌 필지': 5, '도로 잇기': 6, '포함': 7, '중복': 8 };
    return report.slice().sort((a, b) => (order[a.result] ?? 9) - (order[b.result] ?? 9));
  },
  reportClass(r) { return r === '포함' ? 'good' : ['갇힌 필지', '도로 잇기', '경계 필지', '경계 정리'].includes(r) ? 'auto' : r === '중복' ? '' : 'warn'; },

  // ---------- CAD(DXF) 구역계 읽기 ----------
  //  닫힌 폴리선(LWPOLYLINE·POLYLINE, 첫 점=끝 점 포함)을 모아, 레이어 이름에 '구역·경계·정비'가 있으면 그 레이어, 없으면 가장 큰 도형을 구역계로 씀
  //  좌표계는 한국 측량 좌표 후보(GRS80·Bessel 중부·서부·동부·동해, UTM-K, 경위도)로 바꿔 보고, 지금 지도 가운데(ref: [lat, lon])에 가장 가까운 것을 고름
  //  반환 { fc(경위도 FeatureCollection), crs, layer, count, pick, dist(km), all:[{layer, area}] } 또는 { error }
  DXF_CRS: [
    ['EPSG:5186 (GRS80 중부)', '+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs'],
    ['EPSG:5185 (GRS80 서부)', '+proj=tmerc +lat_0=38 +lon_0=125 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs'],
    ['EPSG:5187 (GRS80 동부)', '+proj=tmerc +lat_0=38 +lon_0=129 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs'],
    ['EPSG:5188 (GRS80 동해)', '+proj=tmerc +lat_0=38 +lon_0=131 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs'],
    ['EPSG:5174 (Bessel 중부, 보정)', '+proj=tmerc +lat_0=38 +lon_0=127.0028902777778 +k=1 +x_0=200000 +y_0=500000 +ellps=bessel +towgs84=-115.80,474.99,674.11,1.16,-2.31,-1.63,6.43 +units=m +no_defs'],
    ['EPSG:2097 (Bessel 중부)', '+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=500000 +ellps=bessel +towgs84=-115.80,474.99,674.11,1.16,-2.31,-1.63,6.43 +units=m +no_defs'],
    ['EPSG:5181 (GRS80 중부 50만)', '+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=500000 +ellps=GRS80 +units=m +no_defs'],
    ['EPSG:5179 (UTM-K)', '+proj=tmerc +lat_0=38 +lon_0=127.5 +k=0.9996 +x_0=1000000 +y_0=2000000 +ellps=GRS80 +units=m +no_defs'],
  ],
  async loadProj4() {
    if (typeof proj4 !== 'undefined') return;
    await new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/proj4js/2.9.2/proj4.js'; s.onload = ok; s.onerror = () => bad(new Error('좌표 변환 도구(proj4)를 불러오지 못했습니다')); document.head.append(s); });
  },
  // DXF 글자 → 닫힌 폴리선 [{layer, pts:[[x,y]...]}] (ASCII DXF)
  dxfPolys(text) {
    const L = text.split(/\r?\n/), out = [];
    let i = 0, inEnt = false;
    const pairs = [];
    for (; i + 1 < L.length; i += 2) pairs.push([L[i].trim(), L[i + 1].trim()]);
    let cur = null, poly = null;
    const close = () => {
      if (cur && cur.type === 'LWPOLYLINE') finish(cur);
      cur = null;
    };
    const finish = e => {
      let pts = e.pts.filter(p => isFinite(p[0]) && isFinite(p[1]));
      if (pts.length < 3) return;
      const f = pts[0], l = pts[pts.length - 1], same = Math.hypot(f[0] - l[0], f[1] - l[1]) < 1e-6;
      if (!(e.closed || same)) return;
      if (same) pts = pts.slice(0, -1);
      if (pts.length < 3) return;
      out.push({ layer: e.layer || '0', pts });
    };
    for (const [c, v] of pairs) {
      if (c === '0') {
        if (v === 'SECTION' || v === 'ENDSEC') { close(); inEnt = false; }
        if (cur && cur.type === 'LWPOLYLINE') close();
        if (v === 'LWPOLYLINE') { cur = { type: 'LWPOLYLINE', layer: '', pts: [], closed: false }; continue; }
        if (v === 'POLYLINE') { poly = { layer: '', pts: [], closed: false }; cur = { type: 'POLYLINE' }; continue; }
        if (v === 'VERTEX' && poly) { cur = { type: 'VERTEX', p: [NaN, NaN] }; poly.pts.push(cur.p); continue; }
        if (v === 'SEQEND' && poly) { finish(poly); poly = null; cur = null; continue; }
        if (cur && cur.type !== 'VERTEX') cur = null;
        if (cur && cur.type === 'VERTEX' && v !== 'VERTEX') cur = null;
        continue;
      }
      if (!cur) continue;
      if (cur.type === 'LWPOLYLINE') {
        if (c === '8') cur.layer = v;
        else if (c === '70') cur.closed = (parseInt(v, 10) & 1) === 1;
        else if (c === '10') cur.pts.push([parseFloat(v), NaN]);
        else if (c === '20' && cur.pts.length) cur.pts[cur.pts.length - 1][1] = parseFloat(v);
      } else if (cur.type === 'POLYLINE' && poly) {
        if (c === '8') poly.layer = v;
        else if (c === '70') poly.closed = (parseInt(v, 10) & 1) === 1;
      } else if (cur.type === 'VERTEX') {
        if (c === '10') cur.p[0] = parseFloat(v);
        else if (c === '20') cur.p[1] = parseFloat(v);
      }
    }
    close();
    return out;
  },
  async readDxf(buf, ref) {
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { text = new TextDecoder('euc-kr').decode(buf); }
    if (/^AutoCAD Binary DXF/.test(text.slice(0, 22))) return { error: '바이너리 DXF는 읽지 못합니다. CAD에서 ASCII DXF로 다시 저장해 주세요.' };
    if (!/\bSECTION\b/.test(text.slice(0, 2000))) return { error: 'DXF 파일이 아닙니다. CAD에서 DXF(ASCII)로 저장해 주세요. DWG는 바로 읽지 못합니다.' };
    const polys = this.dxfPolys(text);
    if (!polys.length) return { error: '닫힌 폴리선(경계선)이 없습니다. 구역 경계를 닫힌 폴리선(PLINE, 닫기)으로 그린 DXF가 필요합니다.' };
    const shoe = pts => Math.abs(pts.reduce((a, p, k) => { const q = pts[(k + 1) % pts.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
    polys.forEach(p => { p.area = shoe(p.pts); });
    const pref = polys.filter(p => /구역|경계|정비|BOUND|ZONE|AREA/i.test(p.layer));
    const pool = pref.length ? pref : polys;
    const pick = pool.reduce((a, b) => (b.area > a.area ? b : a));
    const layerPolys = pref.length ? pool.filter(p => p.layer === pick.layer && p.area > pick.area * 0.01) : [pick];
    // 좌표계 고르기
    const [x0, y0] = pick.pts[0];
    const inKR = (lon, lat) => lon > 124 && lon < 132 && lat > 33 && lat < 39.5;
    let best = null;
    if (Math.abs(x0) <= 180 && Math.abs(y0) <= 90 && inKR(x0, y0)) best = { name: '경위도(WGS84)', fn: p => p, lon: x0, lat: y0 };
    else {
      await this.loadProj4();
      const dist = (a, b) => { const r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r; const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
      this.DXF_CRS.forEach(([name, def], k) => {
        let ll; try { ll = proj4(def, 'WGS84', [x0, y0]); } catch (e) { return; }
        if (!inKR(ll[0], ll[1])) return;
        const d = ref ? dist(ref, [ll[1], ll[0]]) : k;   // 기준점이 없으면 목록 순서(중부 GRS80 먼저)
        if (!best || d < best.d) best = { name, fn: p => proj4(def, 'WGS84', p), lon: ll[0], lat: ll[1], d };
      });
    }
    if (!best) return { error: '좌표가 우리나라 측량 좌표가 아닙니다(도면 자체 좌표). 그림으로 바꿔 "참고 도면 겹쳐 보기"로 두 점을 맞춘 뒤 따라 그려 주세요.' };
    const feats = layerPolys.map(p => { const ring = p.pts.map(q => best.fn(q)); ring.push(ring[0]); return { type: 'Feature', properties: { layer: p.layer }, geometry: { type: 'Polygon', coordinates: [ring] } }; });
    return {
      fc: { type: 'FeatureCollection', features: feats }, crs: best.name, layer: pick.layer, count: feats.length, total: polys.length,
      dist: best.d, layers: [...new Set(polys.map(p => p.layer))],
    };
  },
  // CAD(DXF) 정비기반시설도 읽기 — 닫힌 폴리선을 레이어째 모두 경위도로 바꿔 돌려줌(/urban '기반시설도 사용')
  //  반환 { feats:[{layer, geom(Polygon), area(㎡ 도면 좌표 기준)}], crs, layers:[{layer, n, area}], dist } 또는 { error }
  async readDxfAll(buf, ref) {
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { text = new TextDecoder('euc-kr').decode(buf); }
    if (/^AutoCAD Binary DXF/.test(text.slice(0, 22))) return { error: '바이너리 DXF는 읽지 못합니다. CAD에서 ASCII DXF로 다시 저장해 주세요.' };
    if (!/\bSECTION\b/.test(text.slice(0, 2000))) return { error: 'DXF 파일이 아닙니다. CAD에서 DXF(ASCII)로 저장해 주세요. DWG는 바로 읽지 못합니다.' };
    const polys = this.dxfPolys(text);
    if (!polys.length) return { error: '닫힌 폴리선이 없습니다. 기반시설(도로·공원 등) 경계를 닫힌 폴리선(PLINE, 닫기)으로 그린 DXF가 필요합니다.' };
    const shoe = pts => Math.abs(pts.reduce((a, p, k) => { const q = pts[(k + 1) % pts.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
    polys.forEach(p => { p.area = shoe(p.pts); });
    const big = polys.reduce((a, b) => (b.area > a.area ? b : a));
    const [x0, y0] = big.pts[0];
    const inKR = (lon, lat) => lon > 124 && lon < 132 && lat > 33 && lat < 39.5;
    let best = null;
    if (Math.abs(x0) <= 180 && Math.abs(y0) <= 90 && inKR(x0, y0)) best = { name: '경위도(WGS84)', fn: p => p };
    else {
      await this.loadProj4();
      const dist = (a, b) => { const r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r; const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
      this.DXF_CRS.forEach(([name, def], k) => {
        let ll; try { ll = proj4(def, 'WGS84', [x0, y0]); } catch (e) { return; }
        if (!inKR(ll[0], ll[1])) return;
        const d = ref ? dist(ref, [ll[1], ll[0]]) : k;
        if (!best || d < best.d) best = { name, fn: p => proj4(def, 'WGS84', p), d };
      });
    }
    if (!best) return { error: '좌표가 우리나라 측량 좌표가 아닙니다(도면 자체 좌표). 측량 좌표가 들어간 DXF가 필요합니다. 그림 도면이면 "참고 도면 겹쳐 보기"로 맞춘 뒤 기반시설을 직접 그려 주세요.' };
    const feats = polys.map(p => { const ring = p.pts.map(q => best.fn(q)); ring.push(ring[0]); return { layer: p.layer, area: p.area, geom: { type: 'Polygon', coordinates: [ring] } }; });
    const by = {}; feats.forEach(f => { const o = by[f.layer] || (by[f.layer] = { layer: f.layer, n: 0, area: 0 }); o.n++; o.area += f.area; });
    return { feats, crs: best.name, dist: best.d, layers: Object.values(by).sort((a, b) => b.area - a.area) };
  },
  // 레이어 이름 → 기반시설 종류(자동 추정, 화면에서 고칠 수 있음)
  //  road 도로 · park 공원 · green 녹지 · school 학교 · rel 종교 · other 그 밖의 정비기반시설(주차장·공공공지·광장 등) · pub 공공청사 등 · lot 획지 · zone 구역계 · ignore 무시
  infraKind(layer) {
    const s = String(layer || '');
    if (/구역|경계|BOUND|ZONE/i.test(s)) return 'zone';
    if (/도로|ROAD|가로|보행자|보도/i.test(s)) return 'road';
    if (/공원|PARK|놀이터/i.test(s)) return 'park';
    if (/녹지|GREEN|완충|경관녹|연결녹/i.test(s)) return 'green';
    if (/학교|SCHOOL|초등|중학|고등/i.test(s)) return 'school';
    if (/종교|교회|성당|사찰|RELIG/i.test(s)) return 'rel';
    if (/주차장|공공공지|광장|공공용지|PARKING|PLAZA/i.test(s)) return 'other';
    if (/청사|주민센터|파출소|공공시설|사회복지|도서관/i.test(s)) return 'pub';
    if (/획지|공동주택|아파트|주택|대지|LOT|APT/i.test(s)) return 'lot';
    return 'ignore';
  },
  INFRA_KINDS: [['road', '도로'], ['park', '공원'], ['green', '녹지'], ['other', '그 밖의 정비기반시설(주차장·공공공지·광장)'], ['school', '학교용지'], ['rel', '종교용지'], ['pub', '공공청사 등'], ['lot', '공동주택 획지'], ['zone', '구역계(무시)'], ['ignore', '무시']],

  // 결과 안내 문구(두 화면 공통)
  dxfNote(r, fname) {
    const far = r.dist !== undefined && r.dist > 20;
    return `${fname}: 레이어 '${r.layer}'의 닫힌 경계 ${r.count}개(전체 닫힌 도형 ${r.total}개)를 ${r.crs} 좌표로 읽었습니다.`
      + (far ? ` 지금 지도 위치에서 ${Math.round(r.dist)}km 떨어져 있습니다 — 좌표계가 다르면 위치가 크게 어긋나니 지적도와 겹치는지 확인하세요.` : '')
      + (/Bessel/.test(r.crs) ? ' 옛 Bessel 좌표는 2097·5174가 약 250m 차이 나므로, 지적선과 한쪽으로 밀려 있으면 CAD에서 좌표계를 확인해 주세요.' : '')
      + ' 필지 경계와 어긋나면 "그린 구역을 필지에 맞추기"로 맞추세요.';
  },

  // 엑셀·CSV에서 지번 목록 읽기. rows: 2차원 배열
  //  반환 { list, base, skipped, how } — list: 지번(소재지 열이 있으면 '소재지 지번'), base: 소재지 열에서 뽑은 기준 동 주소
  //  - 제목 칸은 띄어쓰기를 무시하고 찾음('지 번'·'소재지번'·'번지'), 제목 줄은 칸이 2개 이상 찬 줄만(표 제목 줄 오인 방지)
  //  - 본번·부번·산 열로 나뉜 조서도 읽음, 병합된 소재지 칸은 위 값을 이어 씀
  //  - 지번 꼴(산12-3, 340-1번지, 용현동 340)이 아닌 칸(합계·면적·비고)은 버림
  //  - 제목 칸이 없으면 지번 꼴 칸이 가장 많은 열 하나만 씀(전 칸을 쓰면 연번·면적까지 수천 개가 되어 조회가 끝나지 않음)
  parseJibunRows(rows) {
    rows = (rows || []).map(r => (r || []).map(c => String(c ?? '').trim()));
    const nz = c => c.replace(/\s+/g, '');
    const JB = /^(?:(.*?[가-힣](?:동|리|가)\d*)\s*)?(산\s*)?(\d+)(?:\s*-\s*(\d+))?\s*(?:번지)?$/;
    const jibunOf = (v, addr) => {
      const m = String(v).replace(/\s+/g, ' ').trim().match(JB);
      if (!m) return '';
      const no = `${m[2] ? '산' : ''}${m[3]}${m[4] ? '-' + m[4] : ''}`;
      const a = (m[1] || addr || '').trim();
      return a ? `${a} ${no}` : no;
    };
    const isJ = c => /^(소재지?)?지번(\(.*\))?$|^번지$/.test(nz(c));
    const isA = c => /^(토지)?소재지?(\(.*\))?$|^주소$|^(법정)?동(명|리)?$/.test(nz(c));
    let hi = -1;
    for (let i = 0; i < Math.min(rows.length, 40); i++) {
      const r = rows[i];
      if (r.filter(Boolean).length < 2) continue;
      if (r.some(isJ) || (r.some(c => nz(c) === '본번'))) { hi = i; break; }
    }
    const list = []; let skipped = 0, how = '', addrs = [];
    if (hi >= 0) {
      const h = rows[hi];
      const jc = h.findIndex(isJ), ac = h.findIndex((c, k) => k !== jc && isA(c));
      const bc = h.findIndex(c => nz(c) === '본번'), sc = h.findIndex(c => nz(c) === '부번'), mc = h.findIndex(c => nz(c) === '산');
      const jSpan = [];
      if (jc >= 0) for (let k = jc + 1; k < h.length && !h[k] && k !== ac; k++) jSpan.push(k);
      how = jc >= 0 ? `'${h[jc]}' 열` : `'본번·부번' 열`;
      let lastA = '';
      rows.slice(hi + 1).forEach(r => {
        if (ac >= 0 && r[ac] && !/^\d/.test(r[ac])) lastA = r[ac];
        const a = ac >= 0 ? lastA : '';
        // '소재지번'처럼 제목 칸이 병합되어 동·지번이 옆 칸으로 나뉜 조서: 제목이 빈 오른쪽 칸까지 이어 읽음
        let v = jc >= 0 ? [jc, ...jSpan].map(k => r[k] || '').filter(Boolean).join(' ') : '';
        if (jc < 0 && bc >= 0 && /^\d+$/.test(r[bc] || '')) v = `${mc >= 0 && /산|^[2Yy1]$/.test(r[mc] || '') ? '산' : ''}${r[bc]}${sc >= 0 && /^\d+$/.test(r[sc] || '') && +r[sc] ? '-' + r[sc] : ''}`;
        if (!v) return;
        const j = jibunOf(v, a);
        if (j) { list.push(j); if (a) addrs.push(a); } else skipped++;
      });
    } else {
      // 제목 없는 목록: 지번 꼴 칸이 가장 많은 열
      const w = Math.max(0, ...rows.map(r => r.length));
      let best = -1, bestN = 0;
      for (let k = 0; k < w; k++) {
        const vals = rows.map(r => r[k]).filter(v => v && jibunOf(v));
        const seq = vals.length > 2 && vals.every((v, i) => +v === i + 1);   // 연번 열(1, 2, 3…)은 빼기
        const n = seq ? 0 : vals.length + vals.filter(v => /-|산/.test(v)).length;   // 부번·산이 있는 열을 우선
        if (n > bestN) { bestN = n; best = k; }
      }
      if (best >= 0) {
        how = `${best + 1}번째 열`;
        rows.forEach(r => { const v = r[best]; if (!v) return; const j = jibunOf(v); if (j) list.push(j); else skipped++; });
      }
    }
    // 기준 동: 소재지 열(또는 지번 앞 주소)에서 가장 많이 나온 동까지
    const pool = addrs.length ? addrs : list.map(j => (j.match(/^(.*[가-힣](?:동|리|가)\d*)\s/) || [])[1]).filter(Boolean);
    const cnt = {}; pool.forEach(a => { const m = a.match(/^(.*?[가-힣]+(?:동|리|가)\d*)(?=\s|$)/); if (m) cnt[m[1]] = (cnt[m[1]] || 0) + 1; });
    const base = Object.keys(cnt).sort((x, y) => cnt[y] - cnt[x])[0] || '';
    return { list: [...new Set(list)], base, skipped, how };
  },
  // 예전 호출 호환
  jibunsFromRows(rows) { return this.parseJibunRows(rows).list; },

  // 파일(엑셀 .xlsx·.xls, CSV·TXT) → parseJibunRows 결과 + sheet(읽은 시트 이름). 지번 제목이 있는 시트를 먼저 고름
  async readJibunFile(f) {
    const buf = await f.arrayBuffer();
    const isXls = /\.xls[xm]?$/i.test(f.name);
    if (isXls) {
      if (!window.XLSX) throw new Error('엑셀 읽기 도구(XLSX)를 불러오지 못했습니다. 새로고침하거나 CSV로 저장해 넣어 주세요.');
      const wb = XLSX.read(new Uint8Array(buf), { type: 'array' });
      let pick = null;
      for (const name of wb.SheetNames) {
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '', blankrows: false });
        const r = this.parseJibunRows(rows);
        if (r.list.length && (!pick || (r.how.startsWith("'") && !pick.how.startsWith("'")) || (r.how.startsWith("'") === pick.how.startsWith("'") && r.list.length > pick.list.length))) pick = { ...r, sheet: name };
      }
      return pick || { list: [], base: '', skipped: 0, how: '', sheet: wb.SheetNames[0] };
    }
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { text = new TextDecoder('euc-kr').decode(buf); }
    const rows = text.replace(/^﻿/, '').split(/\r?\n/).map(l => l.split(/\t|,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(c => c.replace(/^"|"$/g, '').trim()));
    return { ...this.parseJibunRows(rows), sheet: '' };
  },
};


// ---------- 건축물 행 (두 화면 공통 규칙) ----------
// GIS건물통합정보·건축물대장 표제부 → 건축물 행. 화면마다 붙이는 값(id·지번·pnu 등)은 각 화면에서 덧붙임
const zkNum = v => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return isFinite(n) ? n : 0; };
const zkStruct = c => { const s = String(c || '').charAt(0); return s === '1' ? '조적' : s === '2' || s === '4' ? '철근콘크리트' : s === '3' ? '철골' : s === '5' ? '목조' : '기타'; };
const zkDate = d => (/^\d{8}$/.test(String(d || '').trim()) ? `${String(d).trim().slice(0, 4)}-${String(d).trim().slice(4, 6)}-${String(d).trim().slice(6, 8)}` : '');
const BldgRows = {
  // GIS건물통합정보 한 동
  fromGis(f) {
    const p = f.properties || {};
    const code = String(p.usability || ''), floors = zkNum(p.grnd_flr), floorArea = Math.round(zkNum(p.totalarea) * 10) / 10;
    let use = '기타', guessed = false;
    if (code === '01003') use = '다가구주택';
    else if (code.startsWith('01')) use = '단독주택';
    else if (code === '02001') use = '아파트';
    else if (code === '02002') use = '연립주택';
    else if (code === '02003') use = '다세대주택';
    else if (code.startsWith('02')) {
      // 공동주택 세부 용도가 없으면 층수·면적으로 추정 (5층 이상 아파트, 660㎡ 초과 연립, 이하 다세대)
      use = floors >= 5 ? '아파트' : floorArea > 660 ? '연립주택' : '다세대주택';
      guessed = true;
    } else if (code.startsWith('03') || code.startsWith('04')) use = '근린생활시설';
    const year = zkNum(String(p.useapr_day || '').slice(0, 4));
    const isApt = ['아파트', '연립주택', '다세대주택'].includes(use);
    return {
      use, structure: zkStruct(p.strct_cd), year, floorArea, archArea: Math.round(zkNum(p.archarea) * 10) / 10,
      units: isApt ? 0 : (use === '단독주택' || use === '다가구주택' ? 1 : 0),
      name: p.bld_nm || '', floors, needUnits: isApt, guessed, aprDate: zkDate(p.useapr_day), basement: zkNum(p.ugrnd_flr),
      noInfo: !year && !floorArea && !code,
      religion: this.isReligion(code, p.bld_nm),
    };
  },
  // 건축물대장 표제부 한 동. 사용승인일이 비어 있으면 허가일 → 착공일로 연도를 추정(yearSrc에 표시, 실제 준공은 그 뒤)
  fromLedger(t) {
    const code = String(t.mainPurpsCd || ''), etc = String(t.etcPurps || '');
    let use = '기타';
    if (code === '01003' || /다가구/.test(etc)) use = '다가구주택';
    else if (code.startsWith('01')) use = '단독주택';
    else if (code === '02001' || /아파트/.test(etc)) use = '아파트';
    else if (code === '02002' || /연립/.test(etc)) use = '연립주택';
    else if (code === '02003' || /다세대/.test(etc)) use = '다세대주택';
    else if (code.startsWith('02')) use = zkNum(t.grndFlrCnt) >= 5 ? '아파트' : '다세대주택';
    else if (code.startsWith('03') || code.startsWith('04')) use = '근린생활시설';
    const aprDate = zkDate(t.useAprDay);
    const alt = [['허가일', t.pmsDay], ['착공일', t.stcnsDay]].map(([n, v]) => [n, zkDate(v)]).find(([, v]) => v);
    const isApt = ['아파트', '연립주택', '다세대주택'].includes(use);
    // 세대수: 공동주택은 세대수, 다가구는 가구수 참고(호수 산정은 1호), 단독 1
    const units = isApt ? zkNum(t.hhldCnt) || zkNum(t.hoCnt) : (use === '단독주택' || use === '다가구주택' ? 1 : 0);
    return {
      ledger: true, name: [String(t.bldNm || '').trim(), String(t.dongNm || '').trim()].filter(Boolean).join(' '),
      use, structure: zkStruct(t.strctCd), structureName: t.strctCdNm || '', purpose: [t.mainPurpsCdNm, etc.trim()].filter(Boolean).join(' / '),
      year: aprDate ? +aprDate.slice(0, 4) : alt ? +alt[1].slice(0, 4) : 0, aprDate, yearSrc: aprDate ? '' : alt ? alt[0] : '',
      floorArea: Math.round(zkNum(t.totArea) * 10) / 10, archArea: Math.round(zkNum(t.archArea) * 10) / 10, floors: zkNum(t.grndFlrCnt), basement: zkNum(t.ugrndFlrCnt),
      units, families: zkNum(t.fmlyCnt), needUnits: isApt && !units, noInfo: !aprDate && !alt,
      collective: String(t.regstrGbCd) === '2', dong: String(t.dongNm || '').trim(), annex: String(t.mainAtchGbCd) === '1',
      religion: this.isReligion(code, `${t.mainPurpsCdNm || ''} ${etc} ${t.bldNm || ''}`),
    };
  },
  // 종교시설(용도코드 06: 교회·성당·사찰 등). 정비계획에서 종교용지로 따로 확보해야 하는지 보려고 표시
  //  코드가 없으면 이름·용도 글자로 추정
  isReligion(code, text) {
    return String(code || '').startsWith('06') || /종교|교회|성당|사찰|선원|교당|예배당|수도원|정사$/.test(String(text || '').trim());
  },
  // 공부 정보가 하나도 없는 GIS 건물(용도·면적·연도 모두 빈 것, 대장 없음): 부속·가설·무허가 건물이거나 GIS 오류일 수 있음
  //  두 화면 모두 노후도에서 기본으로 빼고 따로 셈(넣기 선택 가능)
  isGhost(r) { return !r.ledger && !zkNum(r.year) && !zkNum(r.floorArea) && (!r.use || r.use === '기타'); },
};

// ---------- 지도 화면 도구 (Leaflet, 두 화면 공통) ----------
const ZoneUI = {
  // 필지를 눌렀을 때 '넣기 / 빼기'를 고르는 창. 반환: Promise('in' | 'out' | null)
  //  opts: { title, sub, canIn, canOut, inLabel, outLabel, color }
  choose(map, latlng, f, opts) {
    return new Promise(resolve => {
      const mark = L.geoJSON(f, { style: { color: opts.color || '#2563eb', weight: 3, fillOpacity: 0.12 }, interactive: false }).addTo(map);
      const box = document.createElement('div');
      box.className = 'zk-pop';
      const e = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      box.innerHTML = `<div><b>${e(opts.title)}</b></div><div class="zk-pop-sub">${e(opts.sub || '')}</div>
        <div class="zk-pop-btns"><button type="button" data-act="in" ${opts.canIn === false ? 'disabled' : ''}>${e(opts.inLabel || '구역에 넣기')}</button><button type="button" data-act="out" ${opts.canOut === false ? 'disabled' : ''}>${e(opts.outLabel || '구역에서 빼기')}</button></div>`;
      let done = false;
      const finish = v => { if (done) return; done = true; mark.remove(); resolve(v); };
      const pop = L.popup({ closeButton: true, autoPan: true, maxWidth: 280 }).setLatLng(latlng).setContent(box).openOn(map);
      map.once('popupclose', () => finish(null));
      box.querySelectorAll('[data-act]').forEach(b => b.onclick = () => { finish(b.dataset.act); map.closePopup(pop); });
    });
  },
  // 선 긋기 도구 — 오토캐드 객체 스냅처럼 끝점·중간점·수직점·근처점에 붙음. 구역계 자르기 등에 씀
  //  opts: { features: () => [GeoJSON Feature…](붙을 선분의 출처: 구역계·필지·맞은편 필지), color, onDone(lineFeature), onCancel(), say(text) }
  //  누르기: 점 추가 · 더블클릭 또는 Enter: 끝내기 · Backspace: 마지막 점 지우기 · Esc: 그만두기 · F3: 스냅 켜기/끄기
  //  우선순위: 끝점 > 중간점 > 수직점(직전 점에서 선분에 내린 수선의 발) > 근처점(선분 위 가장 가까운 점)
  SNAP_KINDS: [['end', '끝점', '□'], ['mid', '중간점', '△'], ['perp', '수직점', '⊥'], ['near', '근처점', '⧗']],
  snapOn: { end: true, mid: true, perp: true, near: true },
  lineTool(map, opts) {
    const PX = 12, pts = [], col = opts.color || '#c8322b';
    // 선분 목록(경위도). 같은 선분은 한 번만
    const segs = [], seen = new Set();
    const addRing = r => {
      for (let i = 0; i + 1 < r.length; i++) {
        const a = r[i], b = r[i + 1];
        const k = a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1]) ? `${a}|${b}` : `${b}|${a}`;
        if (seen.has(k)) continue; seen.add(k);
        segs.push([L.latLng(a[1], a[0]), L.latLng(b[1], b[0])]);
      }
    };
    const addGeom = g => {
      if (!g) return;
      if (g.type === 'Polygon') g.coordinates.forEach(addRing);
      else if (g.type === 'MultiPolygon') g.coordinates.forEach(p => p.forEach(addRing));
      else if (g.type === 'LineString') addRing(g.coordinates);
    };
    const reload = () => { segs.length = 0; seen.clear(); (opts.features ? opts.features() : []).forEach(f => addGeom(f && (f.geometry || f))); };
    reload();
    const line = L.polyline([], { color: col, weight: 3, dashArray: '6 4', interactive: false }).addTo(map);
    const ghost = L.polyline([], { color: col, weight: 2, dashArray: '2 6', opacity: 0.8, interactive: false }).addTo(map);
    const segMark = L.polyline([], { color: '#f59f00', weight: 4, opacity: 0.8, interactive: false });
    const snapMark = L.marker([0, 0], { interactive: false, keyboard: false, icon: L.divIcon({ className: 'zk-snap', html: '', iconSize: [22, 22] }) });
    const dots = L.layerGroup().addTo(map);
    const dz = map.doubleClickZoom.enabled(); map.doubleClickZoom.disable();
    map.getContainer().classList.add('zk-drawing');
    // 스냅 켜기/끄기 버튼(지도 왼쪽 아래)
    const bar = L.control({ position: 'bottomleft' });
    bar.onAdd = () => {
      const d = L.DomUtil.create('div', 'zk-osnap');
      d.innerHTML = '<b>스냅</b>' + this.SNAP_KINDS.map(([k, n, sym]) => `<button type="button" data-k="${k}" aria-pressed="${this.snapOn[k]}" title="${n}">${sym} ${n}</button>`).join('');
      L.DomEvent.disableClickPropagation(d);
      d.querySelectorAll('button').forEach(b => b.onclick = () => { const k = b.dataset.k; this.snapOn[k] = !this.snapOn[k]; b.setAttribute('aria-pressed', this.snapOn[k]); });
      return d;
    };
    bar.addTo(map);
    const Z = () => map.getZoom();
    const P = ll => map.project(ll, Z());
    const U = pt => map.unproject(pt, Z());
    // 마우스 위치 → 붙을 점
    const snap = ll => {
      const on = this.snapOn;
      if (!on.end && !on.mid && !on.perp && !on.near) return { ll, kind: '' };
      const p = P(ll), prev = pts.length ? P(pts[pts.length - 1]) : null;
      const best = { end: null, mid: null, perp: null, near: null };
      const consider = (kind, pt, seg) => {
        const d = Math.hypot(pt.x - p.x, pt.y - p.y);
        if (d <= PX && (!best[kind] || d < best[kind].d)) best[kind] = { d, pt, seg };
      };
      for (const sg of segs) {
        const a = P(sg[0]), b = P(sg[1]);
        // 화면 밖 먼 선분은 건너뜀
        if (Math.min(a.x, b.x) > p.x + PX || Math.max(a.x, b.x) < p.x - PX || Math.min(a.y, b.y) > p.y + PX || Math.max(a.y, b.y) < p.y - PX) {
          if (!(on.perp && prev)) continue;
        }
        const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
        if (on.end) { consider('end', a, sg); consider('end', b, sg); }
        if (on.mid) consider('mid', L.point((a.x + b.x) / 2, (a.y + b.y) / 2), sg);
        if (!len2) continue;
        if (on.near) { let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2; t = Math.max(0, Math.min(1, t)); consider('near', L.point(a.x + t * dx, a.y + t * dy), sg); }
        if (on.perp && prev) {
          const t = ((prev.x - a.x) * dx + (prev.y - a.y) * dy) / len2;
          if (t >= 0 && t <= 1) consider('perp', L.point(a.x + t * dx, a.y + t * dy), sg);
        }
      }
      for (const [k, n, sym] of this.SNAP_KINDS) {
        const b = best[k];
        if (b) return { ll: U(b.pt), kind: k, name: n, sym, seg: b.seg };
      }
      return { ll, kind: '' };
    };
    const showSnap = s => {
      if (s.kind) {
        snapMark.setLatLng(s.ll).addTo(map);
        snapMark.getElement() && (snapMark.getElement().innerHTML = `<span class="zk-snap-sym">${s.sym}</span><span class="zk-snap-name">${s.name}</span>`);
        segMark.setLatLngs(s.seg || []).addTo(map);
      } else { snapMark.remove(); segMark.remove(); }
    };
    const move = e => {
      const s = snap(e.latlng); showSnap(s);
      ghost.setLatLngs(pts.length ? [pts[pts.length - 1], s.ll] : []);
    };
    const redraw = () => {
      line.setLatLngs(pts); dots.clearLayers();
      pts.forEach(p => L.circleMarker(p, { radius: 4, color: col, weight: 2, fillColor: col, fillOpacity: 1, interactive: false }).addTo(dots));
      if (opts.say) opts.say(pts.length < 2
        ? '선의 점을 누르세요. 필지 끝점(□)·중간점(△)·수직점(⊥)·근처점(⧗)에 가까이 가면 붙습니다. 맞은편 도로 필지에도 붙습니다.'
        : `점 ${pts.length}개 · 더블클릭(또는 Enter)으로 끝내기, Backspace로 마지막 점 지우기, Esc로 그만두기, F3 스냅 켜기/끄기`);
    };
    const click = e => { const s = snap(e.latlng); pts.push(s.ll); redraw(); };
    const finish = () => {
      if (pts.length < 2) { if (opts.say) opts.say('점을 2개 이상 찍어야 합니다.'); return; }
      const lf = turf.lineString(pts.map(p => [p.lng, p.lat]));
      stop(); opts.onDone && opts.onDone(lf);
    };
    const dbl = e => { L.DomEvent.stop(e); if (pts.length >= 2 && pts[pts.length - 1].equals(pts[pts.length - 2], 1e-10)) pts.pop(); finish(); };
    const key = e => {
      const typing = /INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName || '');
      if (e.key === 'Escape') { stop(); opts.onCancel && opts.onCancel(); }
      else if (e.key === 'Enter' && !typing) finish();
      else if (e.key === 'Backspace' && !typing) { e.preventDefault(); pts.pop(); redraw(); }
      else if (e.key === 'F3') { e.preventDefault(); const all = Object.values(this.snapOn).some(Boolean); Object.keys(this.snapOn).forEach(k => { this.snapOn[k] = !all; }); const d = bar.getContainer(); d && d.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', this.snapOn[b.dataset.k])); }
    };
    const stop = () => {
      map.off('mousemove', move); map.off('click', click); map.off('dblclick', dbl); document.removeEventListener('keydown', key);
      line.remove(); ghost.remove(); snapMark.remove(); segMark.remove(); dots.remove(); bar.remove();
      if (dz) map.doubleClickZoom.enable();
      map.getContainer().classList.remove('zk-drawing');
    };
    map.on('mousemove', move); map.on('click', click); map.on('dblclick', dbl); document.addEventListener('keydown', key);
    redraw();
    return { stop, finish, reload, get points() { return pts.slice(); } };
  },
  // 실행 취소 / 다시 실행 이력. snapshot은 화면이 정한 값(구역계·조서 등). 최대 max개
  History: class {
    constructor(max = 40) { this.undoS = []; this.redoS = []; this.max = max; }
    push(snap, label) { this.undoS.push({ snap, label }); if (this.undoS.length > this.max) this.undoS.shift(); this.redoS = []; }
    canUndo() { return this.undoS.length > 0; }
    canRedo() { return this.redoS.length > 0; }
    peekUndo() { return this.undoS[this.undoS.length - 1]; }
    peekRedo() { return this.redoS[this.redoS.length - 1]; }
    // current: 지금 상태 스냅숏. 되돌릴 항목 { snap, label }을 돌려줌
    undo(current) { const it = this.undoS.pop(); if (it) this.redoS.push({ snap: current, label: it.label }); return it; }
    redo(current) { const it = this.redoS.pop(); if (it) this.undoS.push({ snap: current, label: it.label }); return it; }
    // 새로 고쳐도 남게(2026-12-09 사용자 시험 '새로 고치면 취소가 안 됨'): 이력은 IndexedDB 'jbs-undo-cache'(작업 파일·서버에 안 들어감),
    //  창을 닫을 때 지금 상태 지문을 localStorage에 남겨 두고, 다시 열 때 지금 상태가 그 지문과 같을 때만 이력을 이어 씀(다른 작업을 불러왔으면 버림)
    //  name: 화면 이름, cur(): 지금 상태 스냅숏. 이력이 바뀌면 1.5초 뒤 저장
    keep(name, cur) {
      if (this._keep || typeof indexedDB === 'undefined') return Promise.resolve(false);
      this._keep = { name, cur }; const hk = 'jbs-undo-cache-' + name;
      const fp = t => { let h = 5381; for (let i = 0; i < t.length; i += 7) h = (h * 33 + t.charCodeAt(i)) | 0; return t.length + ':' + h; };
      const db = () => new Promise((res, rej) => { const r = indexedDB.open('jbs-undo-cache', 1); r.onupgradeneeded = () => r.result.createObjectStore('h'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      this._save = () => { clearTimeout(this._t); this._t = setTimeout(() => db().then(d => { d.transaction('h', 'readwrite').objectStore('h').put({ u: this.undoS, r: this.redoS }, name); }).catch(() => {}), 1500); };
      const mark = () => { try { localStorage.setItem(hk, fp(cur())); } catch (e) {} };
      addEventListener('pagehide', mark); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') mark(); });
      for (const k of ['push', 'undo', 'redo']) { const f = this[k].bind(this); this[k] = (...a) => { const v = f(...a); this._save(); return v; }; }
      let was = null; try { was = localStorage.getItem(hk); } catch (e) {}
      if (!was || was !== fp(cur())) return Promise.resolve(false);
      return db().then(d => new Promise(res => { const q = d.transaction('h').objectStore('h').get(name); q.onsuccess = () => res(q.result); q.onerror = () => res(null); })).then(o => {
        if (!o || !Array.isArray(o.u)) return false;
        this.undoS = o.u.concat(this.undoS).slice(-this.max); if (!this.redoS.length) this.redoS = o.r || [];
        return true;
      }).catch(() => false);
    }
  },
  // 폐합 검토 문제 위치를 지도에 표시하는 층
  closureLayer(map, r) {
    const g = L.featureGroup();
    r.holeParcels.forEach(h => L.geoJSON(h.f, { style: { color: '#c92a2a', weight: 2, fillColor: '#c92a2a', fillOpacity: 0.35, dashArray: '4 3' } }).bindTooltip(`조서에 없는 필지(누락 의심) ${h.jibun} ${h.jimok} ${h.area}㎡`, { sticky: true }).addTo(g));
    r.gaps.forEach(x => L.geoJSON(x.geom, { style: { color: '#e67700', weight: 2, fillColor: '#e67700', fillOpacity: 0.4 } }).bindTooltip(`필지 없는 틈 ${x.area}㎡`, { sticky: true }).addTo(g));
    r.bridges.forEach(b => L.geoJSON(b.f, { style: { color: '#7b2cbf', weight: 2, dashArray: '6 4', fillOpacity: 0.08 } }).bindTooltip(`덩어리 사이 도로·구거(조서에 없음) ${b.jibun} ${b.area}㎡`, { sticky: true }).addTo(g));
    return g.addTo(map);
  },
  // 진행 안내(단계·진행률·끝나면 바뀌는 것) HTML. o: { step, steps, label, done, total, after }
  progressHtml(o) {
    const pct = o.total ? Math.round(o.done / o.total * 100) : 15;
    const e = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    return `<span class="zk-prog"><span class="zk-prog-t"><span class="zk-spin" aria-hidden="true"></span><b>${o.step ? `${o.step}/${o.steps}단계 · ` : ''}${e(o.label)}</b>${o.total ? ` ${o.done}/${o.total}` : ''}</span>`
      + `<span class="zk-prog-bar"><span style="width:${pct}%"></span></span>${o.after ? `<span class="zk-prog-s">${e(o.after)}</span>` : ''}</span>`;
  },
};
