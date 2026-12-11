// 사업성 화면 시작(boot — 버튼 연결·처음 상태)과 다른 화면 구역 맞추기(adoptProjectZone)
'use strict';

function boot() {
  bindInputs();
  setTimeout(() => { try { Auto.useRepLocation(); } catch (e) { /* 무시 */ } }, 1500);   // 예전 '구역 가운데 ○○ 일대' → 대표 지번 일원

  $$('#tabs a').forEach(a => a.addEventListener('click', e => {
    e.preventDefault();
    App.go(a.dataset.tab);
  }));

  $('#btnSample').onclick = () => {
    if (confirm('예시 데이터(가상의 재개발 구역)를 불러옵니다. 지금 입력한 내용은 바뀝니다. 계속할까요?')) App.replaceState(sampleState());
  };
  // 홈·새로 시작: 둘 다 초기화 안내 창을 거침
  $('#btnHome').onclick = () => App.home();
  $('#btnReset').onclick = () => App.home();
  $('#homeCancel').onclick = () => $('#homeDialog').close();
  $('#homeReset').onclick = () => { $('#homeDialog').close(); App.fullReset(); };
  $('#homeSaveReset').onclick = async () => {
    $('#homeDialog').close();
    if (await PdfStore.save()) setTimeout(() => App.fullReset(), 300);
  };
  // 저장은 PDF(요약·도면 + 숨긴 작업 데이터), 열기는 그 PDF 또는 예전 JSON
  $('#btnSave').onclick = () => PdfStore.save();
  $('#btnOpen').onclick = () => PdfStore.open();
  $('#btnPrint').onclick = () => {
    // 인쇄 시 모든 탭을 펼쳐서 보고서처럼 출력
    Object.keys(Tabs).forEach(t => { if (t !== 'area') Tabs[t].render(); });
    document.body.classList.add('printing');
    setTimeout(() => { window.print(); document.body.classList.remove('printing'); App.show(App.current); }, 100);
  };

  $('#searchForm').onsubmit = e => { e.preventDefault(); MapView.search($('#searchInput').value); };
  $('#btnGeojson').onclick = () => MapView.exportGeoJSON();
  $('#btnGeojsonOpen').onclick = () => MapView.importGeoJSON();
  // /arch·/urban 등 다른 도구에서 만든 구역 가져오기 — 목록은 열 때마다 새로 읽음(다른 탭에서 확정했을 수 있음)
  MapView.fillToolZones();
  $('#zoneToolSel').onfocus = () => MapView.fillToolZones();
  $('#btnZoneFromTool').onclick = () => { const k = $('#zoneToolSel').value; if (k) MapView.zoneFromTool(k); };
  // 참고 도면 겹쳐 보기
  $('#btnRefLoad').onclick = () => RefOverlay.load();
  $('#btnRefAlign').onclick = () => RefOverlay.startAlign();
  $('#btnRefToggle').onclick = () => RefOverlay.toggle();
  $('#btnRefRemove').onclick = () => RefOverlay.remove();
  $('#refOpacity').oninput = e => RefOverlay.setOpacity(num(e.target.value));
  $('#btnPick').onclick = () => MapView.setPicking(!MapView.picking);
  $('#btnImportArea').onclick = () => MapView.importArea();
  // 지도에서 불러온 필지·건축물만 지움 (직접 입력한 행은 유지)
  $('#btnClearParcels').onclick = () => {
    const n = S.lands.filter(l => l.pnu).length, m = S.buildings.filter(b => b.auto).length;
    const sr = sampleRows(), sn = sr.lands.length + sr.buildings.length;
    if (!n && !m && !sn) { alert('지도에서 불러온 필지가 없습니다.'); return; }
    // 예시 데이터(가상 필지)가 있으면 같이 지울지 따로 물음
    const withSample = sn > 0 && confirm(`예시 데이터(가상 필지 ${sr.lands.length}개·건축물 ${sr.buildings.length}동)도 함께 지울까요?`);
    if (n || m) {
      if (!confirm(`지도에서 불러온 필지 ${n}개와 건축물 ${m}동을 조서에서 지울까요? 직접 입력한 행은 그대로 둡니다.`)) { if (!withSample) return; }
      else { S.lands = S.lands.filter(l => !l.pnu); S.buildings = S.buildings.filter(b => !b.auto); }
    } else if (!withSample) return;
    if (withSample) clearSampleRows();
    MapView.drawParcels();
    $('#pickMsg').textContent = '불러온 필지와 건축물을 지웠습니다. 필지 선택을 켜고 다시 고르거나, 구역 안 필지·건축물 불러오기를 누르세요.';
    App.update(true);
  };
  $('#btnPdf').onclick = () => Export.pdf($('#exportPaper').value);
  $('#btnDxf').onclick = () => Export.dxf();

  // 개요의 주소 검색: 위치·용도지역 자동 입력, 구역계 지도도 그 위치로
  $('#ovSearchForm').onsubmit = async e => {
    e.preventDefault();
    const q = $('#ovSearchInput').value.trim();
    const msg = $('#ovSearchMsg');
    if (!q) return;
    msg.textContent = '검색 중…';
    try {
      let list = VWorld.enabled ? await MapView.searchVWorld(q).catch(() => []) : [];
      if (!list.length) list = await MapView.searchOSM(q);
      if (!list.length) { msg.textContent = '검색 결과가 없습니다. 지번이나 도로명 주소로 다시 검색해 보세요.'; return; }
      // 찾은 위치를 보여 주고, 사용자가 [대표 지번으로 설정]을 눌러야 설정함
      const parcelOf = r => [r.sub, r.label].map(x => String(x || '')).find(x => /\d+(-\d+)?\s*$/.test(x) && /[동리가]\s+(산\s*)?\d/.test(x)) || '';
      // 같은 지번(또는 같은 이름)으로 나온 결과는 한 줄로 — 아파트 도로명 검색은 같은 557-1이 여러 줄로 옴
      const seen = new Set(), rows = list.filter(r => { const k = parcelOf(r) || r.label; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 5);
      // 버튼은 주소 바로 오른쪽에 붙여서(화면 오른쪽 끝에 두면 주소와 멀고 오른쪽 아래 [작업 저장] 안내에 가려짐)
      msg.innerHTML = `<b>찾은 위치 ${rows.length}곳</b> — 사업지 대표 지번을 골라 [대표 지번으로 설정]을 누르세요.
        <ul class="rep-list" style="list-style:none;padding:0;margin:6px 0 0;max-width:820px">${rows.map((r, i) => `<li style="display:flex;gap:12px;align-items:center;padding:6px 0;border-top:1px solid #eee">
          <span><b>${esc(r.label)}</b>${parcelOf(r) && parcelOf(r) !== r.label ? `<br><small>지번: ${esc(parcelOf(r))}</small>` : ''}</span>
          <button type="button" class="btn small${i ? '' : ' primary'}" data-rep="${i}" style="flex:none">대표 지번으로 설정</button></li>`).join('')}</ul>`;
      if (MapView.map) MapView.goTo(rows[0]);
      $$('[data-rep]', msg).forEach(btn => { btn.onclick = () => setRep(rows[+btn.dataset.rep]); });
    } catch (err) {
      msg.textContent = '검색에 실패했습니다. 잠시 후 다시 시도해 주세요.';
    }
  };
  const setRep = async r => {
    const msg = $('#ovSearchMsg');
    try {
      // 2단계에 다른 곳 구역계가 남아 있으면(새 주소가 구역 밖 200m 넘게) 지우고 새로 시작할지 물음 — 남겨 두면 구역계 탭이 예전 구역으로 열림
      if (S.area.geojson && window.turf) {
        const pt = turf.point([r.lon, r.lat]);
        let far = false;
        try {
          const inside = turf.booleanPointInPolygon(pt, S.area.geojson.type === 'Feature' ? S.area.geojson : turf.feature(S.area.geojson));
          far = !inside;   // 새 주소가 지금 구역 밖이면 다른 곳 구역 — 거리와 관계없이 물음
        } catch (e2) { far = false; }
        if (far && confirm(`2단계 구역계에 다른 곳의 구역(${S.meta.location || '이전 구역'})이 남아 있습니다.\n지우고 새 주소에서 시작할까요? 토지·건축물 조서도 함께 비웁니다.\n(지우기 전에 지금 작업을 홈페이지와 이 컴퓨터에 자동 백업합니다. 취소하면 예전 구역을 그대로 둡니다)`)) {
          if (window.JbsWork) { msg.textContent = '예전 작업 백업 중…'; await JbsWork.backup('주소 바꾸기 전 자동 백업'); }
          S.area.geojson = null; S.area.drawnArea = 0; S.area.importedKey = ''; S.area.mode = 'ledger';
          S.lands = []; S.buildings = [];
          if (MapView.items) MapView.items.clearLayers();
        }
      }
      if (MapView.map) MapView.goTo(r);
      // 주소를 새로 검색한 것은 사용자가 위치를 바꾸겠다는 뜻 — 예전에 직접 고친 위치·용도지역 표시를 풀고 새 위치로 다시 채움
      S.meta.locationManual = false; S.meta.zoningManual = false;
      if (S.quick) { S.quick.zoneManual = false; S.quick.membersManual = false; }
      // 검색한 주소의 지번(도로명 검색이면 함께 오는 지번 주소) — 2단계에서 [이 필지로 구역 만들기]에 씀
      S.meta.addrPt = [r.lon, r.lat]; S.meta.addrZoneOk = '';
      S.meta.parcel = [r.sub, r.label].map(x => String(x || '')).find(x => /\d+(-\d+)?\s*$/.test(x) && /[동리가]\s+(산\s*)?\d/.test(x)) || '';
      await Auto.location(r);
      if (!S.meta.parcel) await App.fillParcelFromPt(); // 도로명 검색이라 지번이 안 왔으면 그 위치 필지에서 찾음
      const pp = Tabs.area.parcelParts();
      S.meta.repInfo = null;
      Auto.useRepLocation();
      App.update(); App.persist();
      Tabs.overview.loadRep(r);
      msg.innerHTML = `${pp ? `대표 지번을 <b>${esc(pp.base)} ${esc(pp.jibun)}</b>(${esc(r.label)})(으)로 설정했습니다` : `<b>${esc(r.label)}</b>을(를) 대표 위치로 설정했습니다(지번을 찾지 못함 — 지번으로 다시 검색하면 좋습니다)`}. 다음은 <a href="#area" data-goto="area">구역계</a>에서 이 지번으로 구역을 만듭니다.`;
      $('[data-goto]', msg).onclick = ev => { ev.preventDefault(); App.go('area'); };
    } catch (err) {
      msg.textContent = '대표 지번 설정에 실패했습니다. 다시 눌러 주세요.';
    }
  };
  // 직접 고친 위치·용도지역은 이후 자동 입력으로 덮어쓰지 않음
  $('#locInput').addEventListener('input', () => { S.meta.locationManual = true; });
  $('#zoningSelect').addEventListener('change', () => { S.meta.zoningManual = true; App.update(); });
  $('#farInput').addEventListener('input', () => { S.plan.farManual = true; });

  // 각 단계 아래에 이전/다음 버튼
  // 순서는 위쪽 탭 줄 그대로(2026-12-10: app.js를 나누며 Tabs에 구역계·조서를 뒤에 붙여 Object.keys 순서가 바뀌었음 — 1단계 '다음'이 분양수입으로 감)
  const order = $$('#tabs a[data-tab]').map(a => a.dataset.tab).filter(t => Tabs[t] && $('#tab-' + t));
  order.forEach((t, i) => {
    const nav = document.createElement('div');
    nav.className = 'step-nav';
    if (i > 0) nav.innerHTML += `<button class="btn" data-goto="${order[i - 1]}">← ${$(`#tabs a[data-tab="${order[i - 1]}"]`).textContent.slice(1)}</button>`;
    if (i < order.length - 1) nav.innerHTML += `<button class="btn primary" data-goto="${order[i + 1]}">다음: ${$(`#tabs a[data-tab="${order[i + 1]}"]`).textContent.slice(1)} →</button>`;
    if (t === 'overview') { const ck = document.createElement('div'); ck.id = 'ovCheck'; ck.className = 'ov-check'; $('#tab-' + t).append(ck); }
    $('#tab-' + t).append(nav);
  });
  $$('.step-nav [data-goto]').forEach(b => {
    b.onclick = () => {
      // 1단계 → 2단계: 대표 지번을 안 정했으면 넘기기 전에 알려 줌(지번을 써 두기만 하고 [대표 지번으로 설정]을 안 누르는 경우가 많음)
      if (App.current === 'overview' && b.dataset.goto === 'area' && !S.meta.parcel && !S.area.geojson && !b.dataset.force) {
        const ck = $('#ovCheck'); App.ovCheck(true);
        if (ck) ck.scrollIntoView({ behavior: 'smooth', block: 'center' });
        b.dataset.force = '1'; setTimeout(() => { delete b.dataset.force; }, 15000);
        return;
      }
      App.go(b.dataset.goto);
    };
  });
  $('#btnParcelsToArea').onclick = () => MapView.parcelsToArea();
  $('#showParcels').onchange = e => { S.area.showParcels = e.target.checked; MapView.drawParcels(); App.persist(); };
  $$('[data-csv]').forEach(b => { b.onclick = () => csvAction(b.dataset.csv, b.dataset.act); });
  $('#btnSortJibun').onclick = sortByJibun;
  $('#btnLedger').onclick = async () => { await Ledger.fill(); App.update(true); };

  // 2단계 오른쪽 메뉴 탭 (구역 만들기·필지·조서·서류·도면). 마지막에 연 탭을 기억, 구역이 없으면 '구역 만들기'부터
  window.SideTabs = {
    show(k) {
      $$('#tab-area [data-stab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.stab === k)));
      $$('#tab-area [data-spane]').forEach(p => { p.hidden = p.dataset.spane !== k; });
      try { localStorage.setItem('jbs-area-side-tab', k); } catch (e) { /* 저장 못 해도 됨 */ }
    },
  };
  $$('#tab-area [data-stab]').forEach(b => { b.onclick = () => SideTabs.show(b.dataset.stab); });
  { let k = ''; try { k = localStorage.getItem('jbs-area-side-tab') || ''; } catch (e) { /* 없음 */ }
    SideTabs.show(S.area && S.area.geojson ? (k || 'pick') : 'zone'); }
  // 메시지가 다른 탭 안에서 바뀌면 그 탭으로 넘어가 보이게 (예: 지번 파일 읽기·필지 선택 결과)
  [['#jibunMsg', 'zone'], ['#pickMsg', 'pick'], ['#refMsg', 'draw'], ['#exportMsg', 'draw']].forEach(([sel, k]) => {
    const el = $(sel); if (!el) return;
    new MutationObserver(() => { if (el.textContent.trim() && el.closest('[data-spane]').hidden) SideTabs.show(k); }).observe(el, { childList: true, characterData: true, subtree: true });
  });

  // 지번 목록으로 구역 만들기
  const guessBase = () => {
    const m = String(S.meta.location || '').match(/^(.*?[가-힣]+(동|리|가))(\s|\d|$)/);
    return m ? m[1].trim() : '';
  };
  $('#btnAnchorZone').onclick = () => MapView.estimateFromAnchors(
    $('#jibunList').value.split(/[\n,;\t]+/),
    $('#jibunBase').value.trim() || guessBase(),
    num($('#anchorTarget').value),
    { threshold: num($('#snapThreshold').value) || 0.5, fillHoles: $('#optFillHoles').checked, bridge: $('#optBridge').checked, edgeRoad: ($('#optEdgeRoad') || {}).value || 'none' },
  );
  $('#btnSnapZone').onclick = () => MapView.snapToParcels({
    threshold: num($('#snapThreshold').value) || 0.5,
    fillHoles: $('#optFillHoles').checked, bridge: $('#optBridge').checked, edgeRoad: ($('#optEdgeRoad') || {}).value || 'none',
  });
  $('#btnCloseZone').onclick = () => MapView.closureCheck($('#jibunList').value.split(/[\n,;\t]+/), $('#jibunBase').value.trim() || guessBase());
  $('#btnJibunZone').onclick = () => {
    const base = $('#jibunBase').value.trim() || guessBase();
    const items = $('#jibunList').value.split(/[\n,;\t]+/);
    MapView.zoneFromJibuns(items, base, { fillHoles: $('#optFillHoles').checked, bridge: $('#optBridge').checked, edgeRoad: ($('#optEdgeRoad') || {}).value || 'none' });
  };
  // 파일(엑셀·CSV) → 지번 목록 → 바로 구역 만들기·조서 불러오기 (읽기 규칙은 js/zonekit.js, /urban과 같음)
  $('#btnJibunFile').onclick = () => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = '.xlsx,.xls,.xlsm,.csv,.txt';
    i.style.display = 'none';
    document.body.append(i);   // 문서에 붙여 두어야 고른 뒤 change가 빠짐없이 옴
    i.onchange = async () => {
      const f = i.files[0];
      i.remove();
      if (!f) return;
      const msg = $('#jibunMsg');
      SideTabs.show('zone');
      msg.textContent = `${f.name} 읽는 중…`;
      msg.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      let r;
      try { r = await ZoneKit.readJibunFile(f); }
      catch (e) { msg.textContent = `${f.name}을(를) 읽지 못했습니다: ${e.message}`; return; }
      if (!r.list.length) { msg.textContent = `${f.name}${r.sheet ? ` (${r.sheet} 시트)` : ''}에서 지번을 찾지 못했습니다. '지번' 제목이 있는 열이나 지번만 있는 열을 넣어 주세요.`; return; }
      $('#jibunList').value = r.list.join('\n');
      const base = ZoneKit.fullBase(r.base, $('#jibunBase').value.trim(), guessBase());
      const head = `${f.name}${r.sheet ? ` · ${r.sheet} 시트` : ''} ${r.how}에서 지번 ${r.list.length}개를 읽었습니다${r.skipped ? ` (지번 꼴이 아닌 칸 ${r.skipped}개 제외)` : ''}.`;
      if (!base) {
        if (!$('#jibunBase').value.trim() && r.base) $('#jibunBase').value = r.base;
        msg.textContent = head + ` 기준 동 주소를 시·구까지 넣고(예: 인천광역시 미추홀구 ${r.base || '용현동'}) "지번으로 구역 만들기"를 누르세요. 같은 동 이름이 다른 시에도 있을 수 있어서입니다.`;
        $('#jibunBase').focus();
        return;
      }
      $('#jibunBase').value = base;
      msg.textContent = head + ' 구역계를 만드는 중…';
      await MapView.zoneFromJibuns(r.list, base, { fillHoles: $('#optFillHoles').checked, bridge: $('#optBridge').checked, edgeRoad: ($('#optEdgeRoad') || {}).value || 'none' });
    };
    i.click();
  };
  $('#btnBaseToday').onclick = () => { S.criteria.baseDate = ''; App.update(true); };
  Assume.bind();
  $('#btnRoadCut').onclick = () => { LotCut.stop(); RoadCut.start(); };
  $('#btnLotCut').onclick = () => LotCut.start();
  $('#fitKeep').onclick = () => $('#fitDialog').close();
  $('#fitSnap').onclick = async () => {
    $('#fitDialog').close();
    App.go('area');
    await new Promise(r => setTimeout(r, 300));   // 지도가 그려진 뒤
    const jb = $('#jibunMsg');
    if (jb) jb.closest('details') && (jb.closest('details').open = true);
    MapView.snapToParcels({ threshold: 0.5, fillHoles: $('#optFillHoles').checked, bridge: $('#optBridge').checked, edgeRoad: ($('#optEdgeRoad') || {}).value || 'none' });
  };
  $('#regionSelect').onchange = e => {
    applyRegion(S.criteria, e.target.value);
    S.criteria.regionManual = true;
    bindInputs();
    App.update(true);
  };
  $('#btnSurveyXlsx').onclick = saveSurveyXlsx;
  renderDocButtons();
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-zdoc], .btn-zone-docs');
    if (!b || b.disabled) return;
    saveZoneDocs(b.dataset.zdoc || undefined, b.dataset.fmt || 'xlsx');
  });
  $('#btnSurveyPrint').onclick = printSurvey;

  App.show((location.hash || '#overview').slice(1));
  setTimeout(adoptProjectZone, 400);
}

// 구역 원본 맞추기(2026-11-10, shared/project.js): 다른 화면(/urban·검토 도구)에서 구역계를 바꿨으면 열 때 그 구역으로 바꾸고 필지·조서를 다시 불러옴
async function adoptProjectZone() {
  if (!window.JbsProject || !JbsProject.adoptFor || /예시/.test(S.meta.memo || '')) return;
  const mz = JbsProject.adoptFor('main', S.area.geojson); if (!mz) return;
  const prev = S.area.geojson ? JSON.parse(JSON.stringify(S.area.geojson)) : null;
  JbsProject.seenZone('main', mz.g);
  App.go('area');
  await new Promise(r => setTimeout(r, 300));   // 지도가 그려진 뒤
  MapView._placeReset = false;
  if (!(await MapView.setZoneGeo({ type: 'Feature', properties: {}, geometry: mz.g }, '다른 화면 구역', '다른 화면 구역', true))) return;
  // 띠는 바로(필지·조서 다시 불러오기는 브이월드라 몇 초 걸림). 위치가 바뀌어 설정을 초기화했으면 그 띠(되돌리기 = 예전 사업 통째로)를 그대로 둠
  if (!MapView._placeReset) JbsProject.noteAdopted(`${JbsProject.fromName(mz.from)} 화면에서 ${mz.at}에 바꾼 구역계로 이 화면 구역을 맞췄습니다. 필지·조서를 다시 불러옵니다.`, prev ? async () => {
    if (await MapView.setZoneGeo(prev, '예전 구역', '예전 구역', true)) { await MapView.importArea({ silent: true }); App.update(true); }
  } : null);
  await MapView.importArea({ silent: true });
  App.update(true);
}

document.addEventListener('DOMContentLoaded', boot);
