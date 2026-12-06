// /urban 정비계획 화면 코드 9b — 오른쪽 설명 칸 ①의 뒷부분: 기반시설 안내(부족분 채우기·진입도로·무상양도 금액·추후 할 일·기존 시설 판정)·정비기반시설도 올리기
//  2026-12-06 09-panel.js가 6만 자를 넘어 기능 단위로 나눔(CLAUDE.md /urban 파일 지도 규칙) — 내용은 그대로 옮김
function sideWOf() { return num(P.sideRoadW) || 8; }
// 기존 정비기반시설(국공유) 판단표 — 담당자·정비업체가 근거를 보고 넣기/빼기로 확정
// 진입도로(가정) — 경계 도로별 역할·일방통행·건너편 녹지, 제25조 ①(진입도로 1개)과 ③(2개 폭 합) 비교
// 면적 부족분 채우기 안내 — 경계 도로 확폭은 기능(진입도로 제25조·도시계획도로 결정·교통성 검토)으로만 정하므로 여기서 쓰지 않음
//  순서: ① 공원·녹지 늘리기(법정·제안 기준 이상) ② 공공공지 ③ 구역 안 도로(✂ 남기기/신설). 자동 적용은 공원 면적만
function fillGuide(inf, need) {
  if (!(need > 1)) return '';
  const to = Math.ceil(((inf.parkNeed || 0) + need) / 10) * 10;
  return `<ol style="margin:2px 0 0 18px"><li>공원·녹지 면적 늘리기 — 지금 ${fmt(inf.parkNeed || 0)}㎡ → ${fmt(to)}㎡ <button type="button" class="btn ghost sm" data-parkto="${to}">공원 면적 ${fmt(to)}㎡로</button></li>
    <li>공공공지 — 아래 '그 밖의 정비기반시설 면적'에 넣기</li><li>구역 안 도로 — 지도에서 ✂로 구역 안 도로를 남기거나 새로 지정</li></ol>`;
}
const FILL_NOTE = '도로 확폭은 기능(진입도로 기준·도시계획도로 결정·교통성 검토)으로만 정하므로 부족분 채우기에는 쓰지 않습니다. 공원·공공공지·구역 안 도로로 채우세요.';
// 면적 목표(확보 목표 부족분·상한용적률 도달)별로 모자라는 면적과 채우는 방법 안내
function shortGuide(inf, pl) {
  const goals = [];
  if (inf.short > 1) goals.push(['확보 목표(면적) 부족분', inf.short]);
  const c = pl.farCalc, f2 = RULES.far[P.zone];
  if (c && !c.capped && f2) { const needPa = Math.max(0, (f2.max - f2.allowed) / (1.5 * f2.base) * c.site - c.pb / 1.5), more = needPa + c.fac - c.newPub; if (more > 1) goals.push([`상한용적률 ${f2.max}% 도달(지금 산식 ${c.v}%)`, more]); }
  if (!goals.length) return '';
  return `<div style="margin-top:8px"><b>면적 목표별 모자라는 면적</b><ul style="margin:4px 0 0 18px">${goals.map(([t, need]) => `<li><b>${t}</b> ${fmt(need)}㎡${fillGuide(inf, need)}</li>`).join('')}</ul>
    <p class="u" style="margin:4px 0 0">${FILL_NOTE} 획지가 줄어드는 만큼 산식이 조금 달라지니 채운 뒤 다시 확인하세요.</p></div>`;
}
function entrySection(inf, pl) {
  const e = inf.entry; if (!e || !inf.roadsReady) return '';
  const z = Z.zones[S.region] || {}, edge = (z.roads && z.roads.edge || []).slice().sort((x, y) => y.w - x.w), eo = e.opt || {};
  if (z.roads && !z.roads.edgeDecOk) setTimeout(() => INFRA.fetchEdgeDec(S.region), 0);
  const role = r => (e.e1 && r.pnu === e.e1.pnu) ? '<b>진입도로</b>' : (e.mode === 3 && e.e2 && r.pnu === e.e2.pnu) ? '<b>두 번째 진입도로</b>' : '주변 도로';
  const wide = edge.filter(r => r.w >= 20 && !(eo[r.pnu] || {}).green);
  // 도로별 고를 폭: 현황 유지 · 추천 · 같은 대분류(소로/중로/대로) 안의 표준 폭 · 다음 등급 하나 — 각각 늘어나는 도로 면적을 같이 보여 줌
  const opts = r => {
    const p = e.per[r.pnu] || {}, big = ROADCLS.big(ROADCLS.of(r.w));
    const ws = new Set([p.rec]);
    ROADCLS.std.filter(w => w > r.w + 0.2).forEach((w, i) => { if (ROADCLS.big(ROADCLS.of(w)) === big || i === 0) ws.add(w); });
    if (p.manual) ws.add(p.pw);
    const list = [...ws].filter(w => w > r.w + 0.2).sort((x, y) => x - y);
    const cur = p.keep ? 'keep' : p.manual ? String(p.pw) : 'auto';
    const lab = w => `${w}m ${ROADCLS.of(w)} · +${fmt(INFRA.widenArea(r, z, w))}㎡`;
    return `<select data-edgesel="${esc(r.pnu)}" aria-label="${esc(r.jibun)} 계획 폭" style="max-width:230px">
      <option value="auto" ${cur === 'auto' ? 'selected' : ''}>추천 ${p.rec > r.w + 0.2 ? lab(p.rec) : '현황 유지(확폭 필요 없음)'}</option>
      <option value="keep" ${cur === 'keep' ? 'selected' : ''}>현황 유지 ${r.w}m · 0㎡</option>
      ${list.map(w => `<option value="${w}" ${cur === String(w) ? 'selected' : ''}>${lab(w)}</option>`).join('')}
      <option value="custom">직접 입력…</option></select>`;
  };
  const why = r => {
    const p = e.per[r.pnu] || {}, o = eo[r.pnu] || {}, isE1 = e.e1 && r.pnu === e.e1.pnu && e.mode === 1;
    const rs = [], fr = p.front || INFRA.widenArea(r, z, r.w + 1);
    const isEntry = (e.e1 && r.pnu === e.e1.pnu) || (e.mode === 3 && e.e2 && r.pnu === e.e2.pnu);
    if (isE1 && e.W > r.w) rs.push(`진입도로 제25조 ${e.W}m`);
    if (e.e1 && r.pnu === e.e1.pnu && fr < 10) rs.push(`<b class="warn">구역에 닿은 길이 약 ${fmt(fr)}m — 모퉁이만 닿아 진입도로로 쓰기 어려움, 다른 도로를 고르세요</b>`);
    else if (isEntry && fr < 30) rs.push(`<b class="warn">구역에 닿은 길이 약 ${fmt(fr)}m — 짧게 닿음, 진입도로로 적정한지 확인하세요</b>`);
    // 짧게 닿은 도로(부분 확폭이 되는 도로): 자동으로는 현황 유지, 직접 넓히면 병목 경고
    if (p.partial && !isEntry) {
      const how = `구역에 닿은 구간 약 ${fmt(fr)}m${p.len ? `(도로 필지 길이 약 ${fmt(p.len)}m)` : ''}`;
      if (p.manual && p.pw > r.w + 0.2) return `<b class="warn">부분 확폭(병목) — ${how}뿐이라 연속 확폭이 아님. 도로 전체 확폭은 도시계획도로 결정으로 따로 검토</b>`;
      return `${how} — 짧게 닿아 넓히면 병목이 되므로 현황 유지${p.dec ? ` · 도시계획도로 ${esc(p.dec)} 결정 — 도로 전체 확폭은 결정 사항으로 따로 검토` : ''}`;
    }
    if (p.dec) rs.push(`도시계획도로 ${esc(p.dec)} 결정(하한 ${ROADCLS.lower(p.dec)}m)`);
    if (o.oneway && r.w < 10) rs.push('일방통행 → 양방향 10m');
    if (e.sideW > r.w) rs.push(`최소 폭 ${e.sideW}m`);
    return rs.length ? rs.join(' · ') : `현황 ${ROADCLS.of(r.w)} — 같은 등급 안이라 확폭 필요 없음`;
  };
  return `<details class="gi" open><summary><b>경계 도로·진입도로 (가정 — 교통 검토 후 확정)</b> — ${e.mode === 3 ? `제25조③ 2개 진입도로 ${esc(e.e1.jibun)}(${e.e1.w}m) + ${esc(e.e2.jibun)}(${e.e2.w}m)` : `제25조① ${e.e1 ? `${esc(e.e1.jibun)}(현황 약 ${e.e1.w}m) → ${e.W}m 이상` : '경계 도로 없음'}`} · 경계 도로 확폭 ${fmt(inf.roadArea)}㎡</summary>
    <p class="hint">구역 경계 도로는 구역 쪽으로 넓혀 기부채납합니다. 도로마다 <b>추천 폭</b>은 기능상 필요한 폭만 채운 값입니다(진입도로 제25조·도시계획도로 결정 등급·일방통행·최소 폭 중 큰 값). <b>확폭은 면적 부족분 채우기에 쓰지 않습니다.</b> 구역에 30m 미만 또는 도로 필지 길이의 절반 미만만 닿은 도로는 넓히면 병목이 되므로 현황 유지로 추천합니다.</p>
    <p class="hint">${fmt(pl.units)}세대 기준 — ① 진입도로 1개: 폭 ${e.W}m 이상 · ③ 진입도로 2개: 각 4m 이상, 폭 합 ${e.W2}m 이상(4~6m 도로는 기간도로와 통행거리 200m 이내일 때만 — 자동으로는 6m 이상만 고름). 확폭 면적: ① ${fmt(e.A1)}㎡${e.A3 != null ? ` · ③ ${fmt(e.A3)}㎡` : ' · ③ 고를 두 번째 도로 없음'}.</p>
    ${trafficWidenBox()}
    <div class="seg" role="group" aria-label="진입도로 기준" style="margin:4px 0"><button type="button" data-entrymode="auto" aria-pressed="${e.em === 'auto'}">자동(확폭 적은 쪽)</button><button type="button" data-entrymode="1" aria-pressed="${e.em === '1'}">① 진입도로 1개</button><button type="button" data-entrymode="3" aria-pressed="${e.em === '3'}" ${e.e2 ? '' : 'disabled'}>③ 진입도로 2개</button></div>
    <div class="tscroll"><table class="gi-tbl"><thead><tr><th>지번</th><th class="r">현황 폭(m)</th><th>등급(현황)</th><th>역할</th><th>계획 폭</th><th>추천 근거</th><th class="r">확폭㎡</th><th class="r" title="계획 폭을 1m 더 넓힐 때 새로 도로가 되는 면적 ≈ 구역에 닿은 길이(m)">+1m당㎡<br><span class="u">≈닿은 길이</span></th><th>진입도로로</th><th>일방통행</th><th>건너편 녹지</th></tr></thead><tbody>
    ${edge.map(r => `<tr><td><button type="button" class="linkbtn" data-edgefocus="${esc(r.pnu)}">${esc(r.jibun)}</button></td><td class="r">${r.w}</td><td>${ROADCLS.of(r.w)}${(e.per[r.pnu] || {}).dec ? `<br><span class="u">결정 ${esc(e.per[r.pnu].dec)}</span>` : ''}</td><td>${role(r)}</td>
      <td>${opts(r)}</td><td class="wrap u">${why(r)}</td>
      <td class="r">${fmt((e.per[r.pnu] || {}).area || 0)}</td><td class="r">${fmt((e.per[r.pnu] || {}).perM || 0)}</td>
      <td><input type="radio" name="entryPick" data-entrypick="${esc(r.pnu)}" ${e.e1 && r.pnu === e.e1.pnu ? 'checked' : ''} aria-label="${esc(r.jibun)} 진입도로로"></td>
      <td><input type="checkbox" data-edgeopt="oneway" data-pnu="${esc(r.pnu)}" ${(eo[r.pnu] || {}).oneway ? 'checked' : ''} aria-label="${esc(r.jibun)} 일방통행"></td>
      <td><input type="checkbox" data-edgeopt="green" data-pnu="${esc(r.pnu)}" ${(eo[r.pnu] || {}).green ? 'checked' : ''} aria-label="${esc(r.jibun)} 건너편 녹지"></td></tr>`).join('')}
    </tbody></table></div>
    ${e.picked ? '<button type="button" class="btn ghost sm" id="entryAuto">진입도로 자동으로 되돌리기</button>' : ''}
    ${shortGuide(inf, pl)}
    <p class="u" style="margin:4px 0 0">현황 폭은 필지 모양으로 추정한 값입니다. 진입도로 자동 선택은 구역에 10m 이상 닿은 도로만 봅니다(모퉁이만 스치는 도로 제외). 진입도로는 제25조 폭 아래로 고를 수 없습니다(골라도 제25조 폭으로 계산). 일방통행 도로는 진입도로 후보에서 뺍니다. 건너편 녹지가 있는 쪽은 구역 안에 완충녹지를 따로 두지 않아도 되는 것으로 봅니다.${z.roads && !z.roads.edgeDecOk ? ' 도시계획도로 결정 여부를 확인하는 중…' : ''}${wide.length ? ` <b class="warn">폭 20m 이상 경계 도로(${wide.map(r => esc(r.jibun)).join(', ')})에 닿아 있음 — 소음·완충녹지 필요 여부를 검토하세요(건너편 녹지가 있으면 체크).</b>` : ''}</p>
  </details>`;
}
// 무상양도 금액 비교(개략): 용도폐지 시설 평가액 vs 신설 정비기반시설 설치비용(부지가액 + 공사비)
function moneyBox(inf) {
  const m = inf.money; if (!m) return '';
  const won = v => fmt(Math.round(v / 1e6)) + '백만원';
  const hasWork = num(P.roadWork) > 0 || num(P.parkWork) > 0;
  const ok = m.newCost >= m.oldVal - 1;
  const unk = (inf.giAll || []).filter(x => x.pub && x.include && !x.reply).length;
  return `<div style="margin-top:4px"><b>무상양도 금액 비교(개략 — 확정은 사업시행계획인가 때 감정평가 후)</b> — 용도폐지 시설 ${won(m.oldVal)}(사용 중 면적 × 공시지가 평균 ${fmt(m.pubPrice)}원/㎡ × ${m.vmul}) vs 신설 설치비용 ${won(m.newCost)}(부지 ${won(m.newLand)} = 신설 면적 × 사유지 공시지가 평균 ${fmt(m.privPrice)}원/㎡ × ${m.vmul}${hasWork ? ` + 공사비 ${won(m.newWork)}` : ' + 공사비 <b>단가 미입력</b>'}) → ${ok ? '<b class="good">설치비용이 커서 용도폐지 시설 전부 무상양도 가능(개략)</b>' : `<b class="warn">설치비용이 ${won(m.oldVal - m.newCost)} 모자람 — 모자라는 만큼은 유상 매입</b>`}
    <div class="u">감정평가 배율 ${m.vmul}·공사비 단가는 가정값입니다(아래 입력). 실제 무상양도 범위는 사업시행계획인가 때 용도폐지 시설 감정평가액과 신설 시설 설치비용을 비교해 정하고, 관리청 의견을 듣습니다(제97조②④). 무상양도는 <b>행정재산</b>만 대상이고 <b>일반재산은 빠집니다</b>(매수 대상, 대법원 2026다202915)${unk ? ` — 넣은 국공유 ${unk}필지는 행정재산·일반재산 회신 전이라, 일반재산이면 위 용도폐지 금액에서 빠지고 매수비로 넘어갑니다` : ''}.</div></div>`;
}
// 추후 할 일(지정 단계에서 결정하지 않고 남겨 두는 것)
function todoSection(a, pl) {
  const inf = pl.infra, z = Z.zones[a.key] || {}, items = [];
  const fac = (inf && inf.facList) || [];
  if (fac.length) items.push(`구역 안 도시계획시설 결정선 ${fac.length}건 ${fmt(fac.reduce((t, f) => t + (f.area || 0), 0))}㎡ — 정비계획 결정·사업시행계획인가 때 도시계획시설 변경(폐지·선형 조정) 검토. 미집행이면 실효(국토계획법 제48조, 결정 고시 후 20년) 시기도 확인`);
  if (inf && (inf.giAll || []).some(x => x.pub && x.grade !== '확실' && !x.reply)) items.push('국공유 필지 재산관리 부서 조회(행정재산·일반재산 구분, 점유·대부) — 일반재산은 무상양도 대상이 아님(대법원 2026. 9. 3. 선고 2026다202915). 판단표의 엑셀로 요청');
  if (inf && inf.money && inf.innerArea > 0 && !P.keepInnerRoads) items.push('무상양도 범위 확정 — 사업시행계획인가 때 용도폐지 시설(행정재산) 감정평가액과 신설 정비기반시설 설치비용 비교, 관리청 의견 청취(도정법 제97조②④). 일반재산·초과분은 매수');
  if (inf && inf.entry) items.push('진입도로·주출입구 위치 — 교통영향평가·경찰 협의 뒤 확정(지금은 가정)');
  if (inf && inf.money && !(num(P.roadWork) > 0)) items.push('정비기반시설 공사비 단가 — 설계·관리청 협의로 정해 무상양도 금액 비교에 넣기');
  if (!items.length) return '';
  return `<h3>추후 할 일</h3><ol class="todo">${items.map(t => `<li>${t}</li>`).join('')}</ol>`;
}
function giSection(inf) {
  const g = inf.giAll || [];
  if (!INFRA.ready(S.region)) return '<p class="hint">국공유 필지 소유구분·도시계획시설을 확인하는 중…</p>';
  const pubs = g.filter(x => x.pub), priv = g.filter(x => !x.pub);
  const chk = (b, t) => `<span class="ev ${b ? 'on' : ''}" title="${t}">${b ? '✓' : '·'} ${t}</span>`;
  const gradeCls = { '확실': 'ok', '확인 필요': 'bad', '가능성 높음': 'info', '아닐 가능성': '', '사유(참고)': '' };
  const inA = pubs.filter(x => x.include).reduce((t, x) => t + x.area, 0);
  const inUse = pubs.filter(x => x.include).reduce((t, x) => t + x.useA, 0), inOcc = inA - inUse;
  return `<details class="gi" ${pubs.some(x => x.grade !== '확실' && !x.dec) ? 'open' : ''}>
    <summary><b>기존 정비기반시설 판단</b> — 국공유 ${pubs.length}필지 중 ${pubs.filter(x => x.include).length}필지 ${fmt(inA)}㎡ 넣음${inOcc >= 1 ? ` (사용 중 도로 등 ${fmt(inUse)}㎡ / 건물 점유 ${fmt(inOcc)}㎡ — 점유분은 확보 목표·무상양도에서 뺌)` : ''}${pubs.filter(x => x.grade === '확인 필요' && !x.dec).length ? ` · <b class="warn">확인 필요 ${pubs.filter(x => x.grade === '확인 필요' && !x.dec).length}필지</b>(지목과 실제 쓰임이 다름)` : ''}${priv.length ? ` · 사유 도로 등 ${priv.length}필지(목표 제외, 참고)` : ''}</summary>
    <p class="hint">국가·지자체 소유이면서 실제 도로·구거·공원 등으로 쓰이는 땅만 확보 목표(무상양도 대상)에 넣습니다. 재산관리 부서 회신을 '회신' 칸에 넣으면 반영됩니다(지적 불부합 → 건물 점유를 빼지 않음, 일반재산 → 뺌). 근거를 보고 '판단'을 바꾸면 확보 목표가 바로 다시 계산됩니다. 지번을 누르면 지도에서 보여 줍니다(위성사진은 지도 오른쪽 위 층 단추).</p>
    <div class="tscroll"><table class="gi-tbl"><thead><tr><th>지번</th><th>지목</th><th>소유</th><th>토지이용상황</th><th>근거</th><th>건물·결정·취득</th><th>자동 판정</th><th>판단</th><th title="재산관리 부서 조회 회신">회신</th><th class="r">편입㎡</th><th class="r" title="필지 안쪽(가장자리 1.2m 뺌)을 건물이 덮은 넓이 — 확보 목표·무상양도에서 뺌">건물 점유㎡</th><th class="r">사용 중㎡</th></tr></thead><tbody>
    ${g.map(x => `<tr class="${x.include ? 'inc' : ''}">
      <td><button type="button" class="linkbtn" data-gifocus="${esc(x.p.pnu)}">${esc(x.p.jibun)}</button></td>
      <td>${esc(x.p.jimok)}</td><td>${esc(x.p.own || '확인 중')}${x.p.ownInst && x.p.ownInst !== '구분없음' ? `<br><span class="u">${esc(x.p.ownInst)}</span>` : ''}</td><td>${esc(x.p.landUse || '–')}</td>
      <td class="evs">${chk(x.jm, '공공 지목')}${chk(x.lu, '이용상황 도로등')}${chk(x.fc, '도시계획시설 안')}${chk(x.thin, `길쭉함(폭 약 ${x.w}m)`)}${x.bldOn ? '<span class="ev bad">✕ 건물 있음</span>' : chk(x.noBld, '건물 없음')}</td>
      <td class="u">${x.noBld ? '건물 없음' : `건물 ${x.nLedger + x.nGis}동${x.nGis ? `(대장 없음 ${x.nGis})` : ''}`}${x.cover > 0.05 ? `<br>건물 겹침 ${Math.round(x.cover * 100)}% <span title="필지 가장자리 1.2m(처마·지적 경계 어긋남)를 뺀 안쪽 기준">(안쪽 ${Math.round((x.coreC || 0) * 100)}%)</span>${x.bldOn ? ' <b class="warn">점유 의심</b>' : ' — 대부분 가장자리(처마·경계 어긋남)'}` : ''}<br>${x.facKind ? `결정: ${esc(x.facKind)}` : '도시계획시설 결정 없음'}<br>${x.p.chgDate ? `${esc(x.p.chgDate)} ${esc(x.p.chgCause || '')}` : ''}</td>
      <td><span class="pill ${gradeCls[x.grade]}">${x.grade}</span></td>
      <td>${x.pub ? `<select data-gidec="${esc(x.p.pnu)}" aria-label="${esc(x.p.jibun)} 판단"><option value="" ${!x.dec ? 'selected' : ''}>자동(${x.grade === '아닐 가능성' ? '뺌' : '넣음'})</option><option value="in" ${x.dec === 'in' ? 'selected' : ''}>넣기(무상양도 대상)</option><option value="out" ${x.dec === 'out' ? 'selected' : ''}>빼기</option></select>` : '<span class="u">사유 — 제외</span>'}</td>
      <td>${x.pub ? `<select data-gireply="${esc(x.p.pnu)}" aria-label="${esc(x.p.jibun)} 회신"><option value="">–</option>${[['use', '행정재산(공공용)'], ['occupy', '행정재산·점유(대부·무단)'], ['mismatch', '지적 불부합'], ['general', '일반재산(무상양도 제외)']].map(([v, t]) => `<option value="${v}" ${x.reply === v ? 'selected' : ''}>${t}</option>`).join('')}</select>` : ''}</td>
      <td class="r">${fmt(x.area)}</td><td class="r">${x.occ >= 1 ? `<b class="warn">${fmt(x.occ)}</b>` : '–'}</td><td class="r">${fmt(x.useA)}</td></tr>`).join('') || '<tr><td colspan="12" class="u">구역 안 국공유·공공 지목 필지 없음</td></tr>'}
    </tbody></table></div>
    <button type="button" class="btn ghost sm" id="giCopy">표 복사(엑셀 붙여넣기용)</button>
    <button type="button" class="btn sm" id="giAsk" title="자동 판정이 '확인 필요·가능성 높음·아닐 가능성'인 국공유 필지를 재산관리 부서 조회 요청용 엑셀로 저장">재산관리 부서 조회 요청 목록(엑셀)</button>
  </details>`;
}
// 정비기반시설도(도면) — 이미 계획도가 있는 구역(구역지정·심의·사업시행인가 완료 구역 등)
//  CAD(DXF, 측량 좌표) 또는 GeoJSON을 올리면 레이어별로 종류(도로·공원·녹지 등)를 정해 그대로 계산하고, 자동 제안과 나란히 비교
//  z.infra.plan = { name, at, crs, feats:[{layer, geom}], kinds:{레이어: 종류} } — 작업 저장 파일에 함께 들어감, 서버로 보내지 않음
function drawingAuto(a) {
  // 같은 구역을 '제안값'으로 계산한 결과(비교용)
  const keep = P.infraMode; P.infraMode = 'proposal';
  let pl = null; try { pl = planRaw(a); } catch (er) { pl = null; } finally { P.infraMode = keep; }
  return pl;
}
function drawingSection(a, pl) {
  const z = Z.zones[a.key] || {}, dp = (z.infra || {}).plan, inf = pl.infra;
  const up = `<div class="row" style="display:flex;flex-wrap:wrap;gap:6px;margin:6px 0"><button type="button" id="drwLoad">${dp ? '도면 다시 올리기' : '정비기반시설도 올리기 (DXF·GeoJSON)'}</button><button type="button" id="drwPdf" title="CAD에서 PDF로 내보낸 도면: 지도 왼쪽 '참고 도면 겹쳐 보기'로 올려 두 점으로 맞춘 뒤 누르면 PDF 안 폴리선을 가져옴">겹쳐 맞춘 PDF에서 가져오기</button>${dp ? '<button type="button" id="drwClear">도면 지우기</button>' : ''}</div>
    <input type="file" id="drwFile" accept=".dxf,.geojson,.json" hidden>
    <p class="hint">구역지정·심의·사업시행인가가 끝난 구역처럼 정비기반시설 계획도가 이미 있으면, CAD 도면(측량 좌표가 들어간 DXF, 닫힌 폴리선)을 올려 실제 계획 그대로 획지·세대수·사업성을 계산합니다. 자동 제안과 나란히 비교해 차이를 봅니다. CAD에서 내보낸 PDF(폴리선이 살아 있는 PDF)는 '참고 도면 겹쳐 보기'로 올려 두 점으로 맞춘 뒤 [겹쳐 맞춘 PDF에서 가져오기]를 누르세요 — PDF 레이어 이름이 없으면 색깔별로 묶어 보여 주니 종류를 골라 주세요. 스캔한 PDF·JPG는 선이 그림이라 직접 그려야 합니다.</p>`;
  if (!dp) return up;
  const K = ZoneKit.INFRA_KINDS, kinds = dp.kinds || {};
  const lay = {}; dp.feats.forEach(f => { const o = lay[f.layer] || (lay[f.layer] = { n: 0, A: 0 }); o.n++; try { o.A += turf.area({ type: 'Feature', properties: {}, geometry: f.geom }); } catch (er) { /* 무시 */ } });
  const layRows = Object.entries(lay).sort((x, y) => y[1].A - x[1].A).map(([l, o]) => {
    const k = kinds[l] || ZoneKit.infraKind(l);
    const sw = /^색 (#[0-9a-f]{6})$/i.exec(l);
    return `<tr><td>${sw ? `<span style="display:inline-block;width:12px;height:12px;border:1px solid #888;background:${sw[1]};vertical-align:-2px;margin-right:4px"></span>` : ''}${esc(l)}</td><td class="r">${o.n}</td><td class="r">${fmt(o.A)}</td><td><select data-drwk="${esc(l)}">${K.map(([v, t]) => `<option value="${v}"${v === k ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></td></tr>`;
  }).join('');
  // 자동 제안 vs 도면(실제) — 같은 줄에 두 값을 나란히
  const au = drawingAuto(a), ai = au && au.infra, d = inf && inf.drawing;
  const pc = (v, A) => A ? (v / A * 100).toFixed(1) + '%' : '–';
  const row = (t, av, dv) => { const df = (dv ?? 0) - (av ?? 0); return `<tr><td>${t}</td><td class="r">${av == null ? '–' : fmt(av)}</td><td class="r">${dv == null ? '–' : fmt(dv)}</td><td class="r${Math.abs(df) > 0.5 ? ' warn' : ''}">${dv == null || av == null ? '' : (df >= 0 ? '+' : '') + fmt(df)}</td></tr>`; };
  const A = a.area;
  const cmp = inf && d ? `<h3>자동 제안 ↔ 정비기반시설도 비교</h3>
    <div class="tscroll"><table class="ledger"><thead><tr><th>구분</th><th class="r">자동 제안 ㎡</th><th class="r">도면(실제) ㎡</th><th class="r">차이</th></tr></thead><tbody>
      ${row('도로', ai ? ai.roadArea : null, inf.roadArea)}
      ${row('공원', ai ? ai.parkArea : null, inf.parkArea)}
      ${row('녹지', ai ? ai.green : null, inf.green)}
      ${row('그 밖의 정비기반시설', ai ? ai.other : null, inf.other)}
      ${row('학교용지', ai ? ai.schoolArea : null, inf.schoolArea)}
      ${row('종교용지', ai ? ai.relArea : null, inf.relArea)}
      ${row('공공청사 등', ai ? ai.pubB : null, inf.pubB)}
      ${row('기반시설 등 합계', ai ? ai.total : null, inf.total)}
      <tr><td>기반시설 비율</td><td class="r">${ai ? pc(ai.total, A) : '–'}</td><td class="r">${pc(inf.total, A)}</td><td class="r">${ai ? ((inf.total - ai.total) / A * 100 >= 0 ? '+' : '') + ((inf.total - ai.total) / A * 100).toFixed(1) + '%p' : ''}</td></tr>
      ${row('공동주택 획지', au ? au.site : null, pl.site)}
      ${row('세대수(개략)', au ? au.units : null, pl.units)}
    </tbody></table></div>
    <div class="row" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0"><button type="button" id="drwCase">실제 사례로 저장</button><span class="hint">사례 이름은 'A구역'처럼 익명으로. 사업성 화면 '실제 사례와 비교'에 함께 쌓여 자동 계산의 치우침을 봅니다.</span></div>` : '';
  return `${up}
    <p class="note">올린 도면: <b>${esc(dp.name)}</b> (${esc(dp.at)}) · ${esc(dp.crs || '')} · 닫힌 도형 ${dp.feats.length}개. 구역 밖 부분은 잘라 내고, 종류끼리 겹치면 도로 → 공원 → 녹지 → 그 밖의 시설 → 학교 → 종교 → 공공청사 순으로 셉니다. 레이어 종류가 틀리면 아래에서 고르세요.</p>
    <div class="tscroll"><table class="ledger"><thead><tr><th>레이어</th><th class="r">도형</th><th class="r">면적㎡</th><th>종류</th></tr></thead><tbody>${layRows}</tbody></table></div>
    ${cmp}`;
}
function bindDrawing(a) {
  const z = zoneOf(a.key); z.infra = z.infra || {};
  const f = $id('drwFile'), ld = $id('drwLoad'); if (!f || !ld) return;
  ld.onclick = () => { f.value = ''; f.click(); };
  // 구역에 닿는 도형만(도면 테두리처럼 구역보다 훨씬 큰 것과 아주 작은 것은 뺌), 좌표는 7자리로 줄여 저장
  const useFeats = (name, feats, crs) => {
    const zone = z.geojson, zA = turf.area(zone), r7 = g => JSON.parse(JSON.stringify(g, (k, v) => typeof v === 'number' ? Math.round(v * 1e7) / 1e7 : v));
    const hit = feats.filter(ft => { try { const F = { type: 'Feature', properties: {}, geometry: ft.geom }, A = turf.area(F); return A >= 5 && A <= zA * 3 && turf.booleanIntersects(F, zone); } catch (er) { return false; } }).map(ft => ({ layer: ft.layer, geom: r7(ft.geom) }));
    if (!hit.length) { statusMsg(`${name}: 이 구역(${regName()})에 닿는 도형이 없습니다. 좌표계·맞춘 위치·구역을 확인하세요(읽은 도형 ${feats.length}개, ${crs}).`, true); return; }
    z.infra.plan = { name, at: new Date().toLocaleString('sv-SE').slice(0, 16), crs, feats: hit, kinds: {} };
    saveZ(); INFRA.memo = {}; render();
    statusMsg(`${name}: 구역에 닿는 도형 ${hit.length}개(전체 ${feats.length}개, ${crs})를 정비기반시설도로 넣었습니다. 레이어(색) 종류를 확인하세요.`);
  };
  const pb = $id('drwPdf'); if (pb) pb.onclick = () => {
    const v = typeof RefOverlay !== 'undefined' ? RefOverlay.vectorsLL() : null;
    if (!v) { statusMsg(typeof RefOverlay !== 'undefined' && RefOverlay.img && !RefOverlay.aligned ? '겹친 도면을 먼저 [두 점으로 맞추기]로 맞춰 주세요.' : RefOverlay && RefOverlay.img && !(RefOverlay.vec || []).length ? '겹친 도면에 폴리선이 없습니다(스캔·그림 PDF). 직접 그리거나 CAD에서 DXF로 받아 주세요.' : "지도 왼쪽 '참고 도면 겹쳐 보기'로 CAD에서 내보낸 PDF를 올리고 두 점으로 맞춘 뒤 누르세요.", true); return; }
    useFeats(`PDF 도면(${RefOverlay.vec.length}개 도형)`, v, 'PDF 두 점 맞춤');
  };
  f.onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    statusMsg(`${file.name} 읽는 중…`);
    try {
      let feats = [], crs = '';
      if (/\.dxf$/i.test(file.name)) {
        const c = LM ? LM.getCenter() : null, r = await ZoneKit.readDxfAll(await file.arrayBuffer(), c ? [c.lat, c.lng] : null);
        if (r.error) { statusMsg(r.error, true); return; }
        feats = r.feats.map(x => ({ layer: x.layer, geom: x.geom })); crs = r.crs;
      } else {
        const gj = JSON.parse(await file.text()), fs = gj.type === 'FeatureCollection' ? gj.features : gj.type === 'Feature' ? [gj] : [{ type: 'Feature', properties: {}, geometry: gj }];
        fs.forEach(ft => { const g = ft.geometry; if (!g) return; const pr = ft.properties || {}, layer = String(pr.layer || pr.kind || pr['용도'] || pr['시설'] || pr.name || '0');
          (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []).forEach(c => feats.push({ layer, geom: { type: 'Polygon', coordinates: c } })); });
        crs = 'GeoJSON(경위도)';
      }
      useFeats(file.name, feats, crs);
    } catch (er) { statusMsg(`${file.name}을(를) 읽지 못했습니다: ${er.message}`, true); }
  };
  const cl = $id('drwClear'); if (cl) cl.onclick = () => { if (!confirm('올린 정비기반시설도를 지울까요?')) return; delete z.infra.plan; saveZ(); INFRA.memo = {}; render(); };
  document.querySelectorAll('[data-drwk]').forEach(sel => sel.onchange = () => { const dp = z.infra.plan; if (!dp) return; dp.kinds = dp.kinds || {}; dp.kinds[sel.dataset.drwk] = sel.value; saveZ(); INFRA.memo = {}; render(); });
  const cs = $id('drwCase'); if (cs) cs.onclick = () => {
    if (!window.JbsCases) { statusMsg('사례 저장 기능을 불러오지 못했습니다.', true); return; }
    const name = prompt('사례 이름(익명, 예: A구역)', 'A구역'); if (!name) return;
    const stage = prompt('단계(정비계획(구역지정) 고시 / 정비계획 변경 고시 / 사업시행계획인가 / 관리처분계획인가 / 기타)', '사업시행계획인가') || '기타';
    const pl = plan(a), au = drawingAuto(a), inf = pl.infra, ai = au && au.infra, A = a.area;
    const r = JbsCases.save({ name: name.trim(), stage: stage.trim(), memo: `/urban 정비기반시설도(${(z.infra.plan || {}).name || ''})`,
      actual: { siteArea: Math.round(A), infraPct: Math.round(inf.total / A * 1000) / 10, lotArea: Math.round(pl.site) },
      auto: ai ? { siteArea: Math.round(A), infraPct: Math.round(ai.total / A * 1000) / 10, lotArea: Math.round(au.site), units: au.units } : {},
      autoAt: new Date().toLocaleString('sv-SE').slice(0, 16), geojson: z.geojson });
    statusMsg(r ? `사례 '${name}'을(를) 저장했습니다. 세대수·용적률·사업성 실제 값은 사업성 화면 '실제 사례와 비교'에서 채우세요.` : '저장하지 못했습니다(브라우저 저장 공간). 작업 저장으로 파일을 내려받아 두세요.', !r);
  };
}
