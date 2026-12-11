// 사업성 화면 2단계 구역계 탭(Tabs.area — 주소 필지로 구역·구역 막대·구역 지정 완료) — Tabs는 app-tabs.js
'use strict';
Object.assign(Tabs, {
  area: {
    // 검색한 주소의 필지로 바로 구역 만들기(처음 쓰는 사람용) + 기준 동 주소 자동
    parcelParts() {
      const pa = String(S.meta.parcel || ''); if (!pa) return null;
      const m = pa.match(/^(.*?[동리가])\s+((산\s*)?\d+(-\d+)?)\s*$/); if (!m) return null;
      let base = m[1].trim();
      if (!/[시도]\s/.test(base)) { const pre = (String(S.meta.location || '').match(/^(\S+[시도]\s+\S+[구군시])/) || [])[1]; if (pre) base = pre + ' ' + base; }
      return { base, jibun: m[2].replace(/\s+/g, '') };
    },
    // 2026-11-08 사용자 요구 '처음부터 구역계 지정이 매끄럽지 않아': 구역이 없으면 방법 세 가지만 먼저 보이고 나머지는 접어 둠
    chooser(pp, label, make) {
      const box = $('#addrParcelBox'); box.hidden = false;
      const opt = (id, t, d, dis) => `<button type="button" class="zk-opt" id="${id}"${dis ? ' disabled style="opacity:.55"' : ''}><b>${t}</b><small>${d}</small></button>`;
      box.innerHTML = `<div class="zk-choose"><h3>어떻게 구역을 정할까요?</h3>
        ${pp ? `<p class="note" style="margin:0 0 2px">대표 지번: <b>${label}</b> <span class="note">(지도에 빨간 선)</span></p>` : `<p class="note warn" style="margin:0 0 2px">대표 지번이 없습니다 — ①~③은 <a href="#" id="zkGoOv">1단계에서 대표 지번</a>을 먼저 정하세요.</p>`}
        ${opt('zkFile', '① 토지조서·지번 목록 넣기', '토지조서 엑셀·CSV 파일을 넣거나 지번을 붙여넣으면 그 필지로 바로 구역계·조서')}
        ${opt('zkDrag', '② 마우스로 감싸기 (사각·원)', '대표 지번 근처에서 지도를 끌어 구역을 대략 감싼 뒤, 지번 찍기·경계 도로 정리로 다듬기', !pp)}
        ${opt('zkOne', '③ 한 단지·한 필지', '재건축 아파트처럼 대표 지번 필지 하나가 구역', !pp)}
        <p class="note" style="margin:6px 0 0">그 밖에: <a href="#" id="zkEdge">끝 지번 찍기</a> · <a href="#" id="zkPick">필지를 하나씩 눌러 넣기</a> · <a href="#" id="zkList">지번 붙여넣기</a></p>
        <p class="note" style="margin:8px 0 0">대략 그리기·면적으로 추정 등은 아래 '고급'에 있습니다.</p></div>`;
      const on = (id, fn) => { const b = $('#' + id); if (b) b.onclick = e => { e.preventDefault(); fn(); }; };
      on('zkGoOv', () => App.go('overview'));
      if (make) { on('zkOne', () => make(false)); on('zkPick', () => make(true)); }
      on('zkEdge', () => ZoneGrow.edgeStart());
      on('zkDrag', () => ZoneDrag.start());
      on('zkFile', () => { const b = $('#btnJibunFile'); if (b) b.click(); });
      if (pp && !this._repFit && typeof ZoneDrag !== 'undefined') { this._repFit = true; ZoneDrag.goRep(); }   // 구역이 없으면 대표 지번 근처로 들어감
      on('zkList', () => { const d = $('#zkJibun'); if (d) { d.open = true; d.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } const t = $('#jibunList'); if (t) setTimeout(() => t.focus(), 300); });
    },
    // 지도 아래 막대: 구역 면적·필지 수·[구역 지정 완료 → 빠른 사업성] — 오른쪽 상자 안을 스크롤하지 않아도 보이게
    zoneBar() {
      const bar = $('#zoneBar'); if (!bar) return;
      if ((typeof ZoneDrag !== 'undefined') && ZoneDrag.on) { ZoneDrag.bar(bar); return; }   // 마우스로 감싸기 중(js/zone-drag.js)
      // 끝 지번 찍기 중(js/zone-grow.js) — 구역이 없어도 이 막대로
      if ((typeof ZoneGrow !== 'undefined') && ZoneGrow.edgeOn) {
        const oi = $('#zbJibun'), ov = oi ? oi.value : '', of = oi && document.activeElement === oi;
        bar.className = 'zone-bar';
        this.setBar(bar, `<span class="zb-stat">끝 지번 찍기 · 끝 필지 <b>${ZoneGrow.edges.length}</b>개${ZoneGrow.found ? ` → 필지 <b>${fmt(ZoneGrow.found.found.size)}</b>개` : ''}</span><span class="zb-act"><span class="note">구역 맨 끝 필지를 차례로 누르세요</span><input id="zbJibun" placeholder="끝 지번 (예: 512-3)" style="width:150px;padding:4px 6px;border:1px solid #b8c2cc;border-radius:6px"><button class="btn small" id="zbJibunAdd">찍기</button><button class="btn small primary" id="zbEdgeMake"${ZoneGrow.found ? '' : ' disabled'}>이대로 구역 만들기</button><button class="btn small" id="zbEdgeStop">그만</button></span>`);
        { const ni = $('#zbJibun'); if (ni && ov) ni.value = ov; if (ni && of) ni.focus(); }
        const go = () => { const i = $('#zbJibun'); if (i && i.value.trim()) { const v = i.value; i.value = ''; ZoneGrow.edgeJibuns(v).then(() => this.zoneBar()); } };
        $('#zbJibunAdd').onclick = go; $('#zbJibun').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
        $('#zbEdgeMake').onclick = () => ZoneGrow.edgeMake().then(() => this.refresh());
        $('#zbEdgeStop').onclick = () => ZoneGrow.edgeStop();
        return;
      }
      if (!S.area.geojson) { bar.className = 'zone-bar'; this.setBar(bar, '<span class="zb-stat">구역이 아직 없습니다 — 오른쪽 <b>어떻게 구역을 정할까요?</b>에서 방법을 고르세요.</span>'); return; }
      const nL = S.lands.length, sig = this.zoneSig(), done = S.area.confirmedSig && S.area.confirmedSig === sig, holes = this.zoneHoles();
      const area = Calc.siteArea(S);
      const stat = `<span class="zb-stat">구역 면적 <b>${fmt(area)}㎡</b> (${fmt(area / 3.305785)}평) · 필지 <b>${fmt(nL)}</b>개${holes ? ` · <span class="warn">빈칸 ${holes}곳</span>` : ''}${this.zonePieces() > 1 ? ` · <span class="warn">떨어진 덩어리 ${this.zonePieces()}개</span>` : ''}</span>`;
      let act;
      const rep = !!this.parcelParts();
      if (MapView.picking) act = `<span class="note">지도에서 필지를 누르거나 지번을 적어 넣으세요</span><input id="zbJibun" placeholder="지번 (예: 521-3, 522-1)" style="width:170px;padding:4px 6px;border:1px solid #b8c2cc;border-radius:6px"><button class="btn small" id="zbJibunAdd">넣기</button>${rep ? '<button class="btn small" id="zbEdge">끝 지번 찍기</button>' : ''}<button class="btn small on" id="zbPickEnd">필지 넣고 빼기 끝내기</button>`;
      else if (done) act = `<span class="good">✓ 구역 지정 완료</span><button class="btn small" id="zbReopen">필지 다시 고치기</button><button class="btn small primary" id="zbNext">다음: 빠른 사업성 →</button>`;
      // 2026-12-09: 구역을 그린 뒤 [필지에 맞추기]·[경계 도로 정리]가 '구역 만들기' 탭의 닫힌 '고급' 안에만 있어 찾기 어렵던 것 → 막대에도
      else act = (S.area.roughGeo ? '' : `<button class="btn small" id="zbSnap" title="그린 선에 50% 이상 들어간 필지로 구역계를 다시 그립니다">필지에 맞추기</button>`)
        + `<button class="btn small" id="zbRoad" title="경계에 걸친 도로·작은 필지를 하나씩 보며 중심선까지·도로 전체·빼기·선대로 중에 고릅니다">경계 도로 정리</button><button class="btn small" id="zbCut" title="끝점을 찍어 선을 긋고, 튀어나온 도로 등 잘라낼 부분을 구역에서 뺍니다(필지 일부만 넣기도 여기서)">끝점 찍어 잘라내기</button>`
        + (rep ? `<button class="btn small" id="zbEdge" title="대표 지번을 가운데 두고 구역 맨 끝 필지들을 차례로 누르면 그 안 필지로 구역을 만듭니다">끝 지번 찍기</button><button class="btn small" id="zbFromRep" title="대표 지번 필지 하나에서 시작해 지번·필지를 하나씩 넣어 구역을 키웁니다">대표 지번에서 다시</button>` : '')
        + `<button class="btn small" id="zbDrag" title="지도를 사각·원으로 끌어 필지를 한꺼번에 넣거나 뺍니다">마우스로 감싸기</button><button class="btn small" id="zbAdd">필지 더 넣기·빼기</button><button class="btn small primary" id="zbDone">구역 지정 완료 → 빠른 사업성</button>`;
      bar.className = 'zone-bar' + (done ? ' done' : '');
      const oi = $('#zbJibun'), ov = oi ? oi.value : '', of = oi && document.activeElement === oi;   // 다시 그릴 때 적던 지번이 지워지지 않게
      this.setBar(bar, stat + `<span class="zb-act">${act}</span>`);
      { const ni = $('#zbJibun'); if (ni && ov) ni.value = ov; if (ni && of) ni.focus(); }
      const on = (id, fn) => { const b = $('#' + id); if (b) b.onclick = fn; };
      on('zbPickEnd', () => { MapView.setPicking(false); this.refresh(); });
      on('zbAdd', () => { const pz = $('#pickZone'); if (pz) pz.checked = true; MapView.setPicking(true); this.refresh(); });
      on('zbFromRep', () => ZoneGrow.startFromRep().then(() => this.refresh()));
      on('zbEdge', () => ZoneGrow.edgeStart());
      on('zbDrag', () => ZoneDrag.start());
      const ja = () => { const i = $('#zbJibun'); if (i && i.value.trim()) { const v = i.value; i.value = ''; ZoneGrow.addJibuns(v).then(() => this.refresh()); } };
      on('zbJibunAdd', ja);
      { const i = $('#zbJibun'); if (i) i.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); ja(); } }; }
      on('zbReopen', () => { S.area.confirmedSig = ''; App.persist(); const pz = $('#pickZone'); if (pz) pz.checked = true; MapView.setPicking(true); this.refresh(); });
      on('zbNext', () => App.go('quick'));
      on('zbSnap', () => { const b = $('#btnSnapZone'); if (b) b.click(); });
      on('zbRoad', () => { const b = $('#btnRoadCut'); if (b) b.click(); });
      on('zbCut', () => LotCut.startZone());
      on('zbDone', async () => {
        if (!(await this.doneOk(holes))) return;
        S.area.confirmedSig = sig; S.area.confirmedAt = new Date().toLocaleString('sv-SE').slice(0, 16); App.persist(); App.go('quick');
      });
    },
    addrParcel() {
      const box = $('#addrParcelBox'); if (!box) return;
      const pp = this.parcelParts();
      if (pp && $('#jibunBase') && !$('#jibunBase').value) $('#jibunBase').value = pp.base;
      this.repMark(pp);
      if (!pp) { if (!S.area.geojson) this.chooser(null, '', null); else box.hidden = true; return; }
      const label = `${esc(pp.base)} ${esc(pp.jibun)}`;
      const BOX = 'border:1px solid #c8322b;border-radius:8px;padding:10px 12px;margin-bottom:12px;background:#fff7f3';
      // 대표 지번(1단계에서 정함)으로 구역 만들기: 이 필지 하나로 / 이 필지에서 시작해 지도에서 필지 더하기
      const make = async (thenAdd) => {
        $('#jibunBase').value = pp.base; $('#jibunList').value = pp.jibun;
        box.innerHTML = `<div style="${BOX}"><b>대표 지번(${label}) 필지로 구역을 만드는 중…</b></div>`;
        const pz = $('#pickZone'); if (pz) pz.checked = true;
        await MapView.zoneFromJibuns([pp.jibun], pp.base, { fillHoles: $('#optFillHoles').checked, bridge: $('#optBridge').checked, edgeRoad: ($('#optEdgeRoad') || {}).value || 'none' });
        if (thenAdd && S.area.geojson) MapView.setPicking(true);
        this.refresh();
      };
      if (!S.area.geojson) { this.chooser(pp, label, make); return; }
      // 구역은 있는데 대표 지번이 그 안에 없으면(다른 곳의 예전 구역) 어떻게 할지 물음
      let outside = false;
      const pt = S.meta.addrPt;
      if (pt && window.turf) { try { outside = !turf.booleanPointInPolygon(turf.point(pt), S.area.geojson.type === 'Feature' ? S.area.geojson : turf.feature(S.area.geojson)); } catch (e) { outside = false; } }
      if (outside && S.meta.addrZoneOk !== S.meta.parcel) {
        box.hidden = false;
        box.innerHTML = `<div style="border:2px solid #c8322b;border-radius:8px;padding:10px 12px;margin-bottom:12px;background:#fff7f3">
          <b>지금 지도의 구역은 대표 지번(${label})이 아닌 다른 곳의 구역입니다.</b>
          <p class="note" style="margin:4px 0 8px">지우면 예전 구역과 토지·건축물 조서가 비워집니다(지우기 전 자동 백업 — [작업 저장·불러오기]에서 되돌림).</p>
          <button class="btn small primary" id="btnAddrNew">예전 구역 지우기</button>
          <button class="btn small" id="btnAddrKeep">지금 구역 그대로 쓰기</button></div>`;
        $('#btnAddrNew').onclick = async () => {
          $('#btnAddrNew').disabled = true; $('#btnAddrNew').textContent = '예전 작업 백업 중…';
          if (window.JbsWork) { try { await JbsWork.backup('주소 바꾸기 전 자동 백업'); } catch (e) { /* 백업 실패해도 진행 */ } }
          S.area.geojson = null; S.area.drawnArea = 0; S.area.importedKey = ''; S.area.mode = 'ledger';
          S.lands = []; S.buildings = [];
          if (MapView.items) MapView.items.clearLayers();
          App.persist(); App.update(true); this.refresh();
        };
        $('#btnAddrKeep').onclick = () => { S.meta.addrZoneOk = S.meta.parcel; App.persist(); this.refresh(); };
        return;
      }
      // 구역이 있으면: 면적 두 가지(도형·대장)를 나란히 보이고, 필지 추가 → '더 넣을 필지 없음' 확인 → 구역 지정 완료 순서로 안내(2026-11-06)
      box.hidden = false;
      const drawn = num(S.area.drawnArea), led = Calc.landTotal(S), nL = S.lands.length;
      const diff = led > 0 ? drawn - led : 0, dPct = drawn > 0 ? Math.abs(diff) / drawn * 100 : 0;
      const partial = S.lands.filter(l => l.inRatio != null && num(l.inRatio) < 0.999).length;
      const areaLine = `<p style="margin:0 0 6px">대표 지번 <b>${label}</b></p>
        <table style="width:100%;font-size:13px;border-collapse:collapse;margin:0 0 6px">
          <tr><td>구역계 도형 면적(선택한 필지를 합한 연속지적도상 총면적)</td><td style="text-align:right"><b>${fmt(drawn)}㎡</b></td></tr>
          <tr><td>토지대장 면적 합계(조서 ${fmt(nL)}필지${partial ? `, 걸친 필지 ${partial}개는 편입면적` : ''}) <span class="note">← 적용 면적</span></td><td style="text-align:right"><b>${led > 0 ? fmt(led) + '㎡' : '조회 전'}</b></td></tr>
          ${led > 0 ? `<tr><td>차이</td><td style="text-align:right">${diff >= 0 ? '+' : '−'}${fmt(Math.abs(diff))}㎡ (${dPct.toFixed(1)}%)</td></tr>` : ''}
        </table>
        ${led > 0 ? `<p class="note" style="margin:0 0 8px"><b>구역계 도형 면적</b>은 선택한 필지를 합한 연속지적도상 총면적이고, <b>토지대장 면적 합계</b>는 대표 지번을 포함한 토지조서 필지들의 토지대장 면적을 모두 더한 면적입니다. 두 값은 같을 수도 있지만 다를 수도 있습니다(연속지적도는 측량 성과가 아니라 대장 면적과 어긋나는 경우가 많음 — 지적 불부합). 사업성·조서·동의율에는 토지대장 면적 합계를 씁니다.${dPct >= 3 ? ' <b class="warn">차이가 3% 이상입니다 — 빠지거나 남은 필지가 없는지 [필지·조서] 탭에서 확인하세요.</b>' : ''}</p>` : ''}`;
      const sig = this.zoneSig();
      const done = S.area.confirmedSig && S.area.confirmedSig === sig;
      const holes = this.zoneHoles();
      let act;
      if (MapView.picking) {
        act = `<button class="btn small on" id="btnAddrAdd">필지 추가·빼기 끝내기</button> <span class="note">지도에서 더하거나 뺄 필지를 누르세요</span>`;
      } else if (done) {
        act = `<p style="margin:0 0 6px"><b class="good">✓ 구역 지정 완료</b> <span class="note">${esc(S.area.confirmedAt || '')} · 필지 ${fmt(nL)}개</span></p>
          <button class="btn small primary" id="btnZoneNext">다음: 빠른 사업성 →</button> <button class="btn small" id="btnZoneReopen">필지 다시 고치기</button>
          <a class="btn small" href="arch/?project=1&go=bird" target="_blank" rel="noopener" title="이 구역계로 개략 배치안을 만든 뒤 조감도까지 바로 그립니다(새 창, 큰 구역은 1~2분)">이 구역으로 조감도 보기 ↗</a>`;
      } else {
        act = `<p style="margin:0 0 6px"><b>더 넣을 필지가 있나요?</b></p>
          ${holes ? `<p class="warn" style="margin:0 0 6px">구역 안에 빠진 빈칸이 ${holes}곳 있습니다 — 갇힌 필지가 아닌지 지도에서 확인하세요.</p>` : ''}
          <button class="btn small" id="btnAddrAdd">네, 필지 더 넣기</button>
          <button class="btn small primary" id="btnZoneDone">아니요, 구역 지정 완료</button>`;
      }
      box.innerHTML = `<div style="border:1px solid #c9d3dc;border-radius:8px;padding:8px 12px;margin-bottom:12px;background:#f7f9fb">${areaLine}${act}</div>`;
      const on = (id, fn) => { const b = $('#' + id); if (b) b.onclick = fn; };
      on('btnAddrAdd', () => { const pz = $('#pickZone'); if (pz) pz.checked = true; MapView.setPicking(!MapView.picking); this.refresh(); });
      on('btnZoneDone', async () => {
        if (!(await this.doneOk(holes))) return;
        S.area.confirmedSig = sig; S.area.confirmedAt = new Date().toLocaleString('sv-SE').slice(0, 16); App.persist(); this.refresh();
      });
      on('btnZoneReopen', () => { S.area.confirmedSig = ''; App.persist(); MapView.setPicking(true); this.refresh(); });
      on('btnZoneNext', () => App.go('quick'));
    },
    // 이미 불러온 필지·건축물을 이 탭에서 바로 보이게(2026-11-06) — 전체 조서는 4단계 조서·요건
    loadedBox() {
      const box = $('#loadedBox'); if (!box) return;
      const L = S.lands.filter(l => !l.sample), B = S.buildings.filter(b => !b.sample);
      const btn = $('#btnImportArea'); if (btn) btn.textContent = L.length ? '구역 안 필지·건축물 다시 불러오기' : '구역 안 필지·건축물 불러오기';
      if (!L.length && !B.length) { box.innerHTML = ''; return; }
      const led = L.reduce((a, l) => a + num(l.area), 0), fa = B.reduce((a, b) => a + num(b.floorArea), 0);
      const rows = L.slice(0, 30).map(l => {
        const r = l.inRatio == null ? 1 : num(l.inRatio), la = num(l.ledgerArea) || num(l.area);
        return `<tr><td>${esc(l.jibun || '')}</td><td>${esc(l.ledgerJimok || l.jimok || '')}</td><td style="text-align:right">${fmt(la, 1)}</td><td style="text-align:right">${r < 0.999 ? fmt(num(l.area), 1) + ` <span class="note">(${fmt(r * 100, 1)}%)</span>` : fmt(num(l.area), 1)}</td></tr>`;
      }).join('');
      box.innerHTML = `<div style="border:1px solid #c9d3dc;border-radius:8px;padding:8px 12px;margin:8px 0;background:#f7f9fb">
        <p style="margin:0 0 6px"><b>이미 불러온 자료</b> — 필지 ${fmt(L.length)}개 · 토지대장 면적 합계 <b>${fmt(led, 1)}㎡</b>(위 적용 면적) · 건축물 ${fmt(B.length)}동 · 연면적 ${fmt(fa)}㎡</p>
        <div style="max-height:220px;overflow:auto"><table style="width:100%;font-size:13px;border-collapse:collapse">
          <thead><tr><th style="text-align:left">지번</th><th style="text-align:left">지목</th><th style="text-align:right">대장 면적㎡</th><th style="text-align:right">편입 면적㎡</th></tr></thead>
          <tbody>${rows}</tbody></table>${L.length > 30 ? `<p class="note">외 ${L.length - 30}필지</p>` : ''}</div>
        <button class="btn small" id="btnLoadedGo" style="margin-top:6px">토지·건축물 조서 전체 보기 (4단계 조서·요건) →</button></div>`;
      $('#btnLoadedGo').onclick = () => App.go('survey');
    },
    // 구역계가 바뀌었는지 알아보는 표시(면적·꼭짓점 수) — 바뀌면 '구역 지정 완료'가 풀림
    zoneSig() {
      const g = S.area.geojson; if (!g) return '';
      const geom = g.type === 'Feature' ? g.geometry : g;
      const n = JSON.stringify(geom.coordinates).split('],[').length;
      return `${Math.round(num(S.area.drawnArea))}:${n}:${S.lands.length}`;
    },
    // 구역 다각형 안의 구멍(빠진 빈칸) 수
    // 구역 막대 그리기 + [접기·펴기](2026-12-10 사용자 '막대를 접어' — 좁은 창에서 지도를 가림). 접힘 여부는 이 브라우저에만(localStorage 'jbsui:zbFold' — 작업 파일에 안 들어감)
    setBar(bar, html) {
      let fold = false; try { fold = localStorage.getItem('jbsui:zbFold') === '1'; } catch (e) { /* 저장 못 하면 펼침 */ }
      bar.innerHTML = html + `<button class="btn small zb-fold" id="zbFold" title="${fold ? '구역 막대 펴기' : '구역 막대 접기 — 지도를 넓게 봅니다'}">${fold ? '▴ 펴기' : '▾ 접기'}</button>`;
      bar.classList.toggle('folded', fold);
      $('#zbFold').onclick = () => { try { localStorage.setItem('jbsui:zbFold', fold ? '0' : '1'); } catch (e) { /* 무시 */ } this.zoneBar(); };
    },
    // 떨어진 덩어리 수(1이면 한 덩어리). 2026-12-09 가정동 시험 — 2,668㎡ 조각이 떨어져 있는데도 아무 알림 없이 구역 지정 완료가 됨
    zonePieces() {
      const g = S.area.geojson; if (!g) return 0;
      const geom = g.type === 'Feature' ? g.geometry : g;
      return geom.type === 'MultiPolygon' ? geom.coordinates.length : 1;
    },
    // 구역 지정 완료 전 확인(빈칸·떨어진 덩어리). 계속하면 true
    async doneOk(holes) {
      const pc = this.zonePieces(), msg = [];
      if (holes) msg.push(`구역 안에 빈칸이 ${holes}곳 있습니다.`);
      if (pc > 1) msg.push(`구역이 ${pc}덩어리로 떨어져 있습니다(결합 정비구역이 아니면 한 덩어리여야 합니다).`);
      if (!msg.length) return true;
      return askYes(`${msg.join(' ')} 그대로 구역 지정을 마칠까요?\n[필지 더 넣기·빼기]로 빈칸을 채우거나 떨어진 조각을 빼거나 이을 수 있습니다.`, '그대로 마치기', '돌아가기');
    },
    zoneHoles() {
      const g = S.area.geojson; if (!g) return 0;
      const geom = g.type === 'Feature' ? g.geometry : g;
      const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
      return polys.reduce((a, p) => a + Math.max(0, p.length - 1), 0);
    },
    // 구역이 없을 때 대표 지번 필지를 지도에 빨간 선으로 보여 줌
    async repMark(pp) {
      const m = MapView.map; if (!m) return;
      const want = pp && !S.area.geojson && S.meta.addrPt ? S.meta.parcel : '';
      if (this._repKey === want) return;
      this._repKey = want;
      if (this._repLayer) { this._repLayer.remove(); this._repLayer = null; }
      if (!want || !VWorld.enabled) return;
      try {
        const f = await VWorld.parcelAt(S.meta.addrPt[1], S.meta.addrPt[0]);
        if (!f || this._repKey !== want) return;
        this._repLayer = L.geoJSON(f, { style: { color: '#c8322b', weight: 3, fillOpacity: 0.08 }, interactive: false }).addTo(m);
        m.fitBounds(this._repLayer.getBounds(), { padding: [120, 120], maxZoom: 18 });
      } catch (e) { /* 못 그려도 됨 */ }
    },
    render() {
      bindInputs($('#tab-area'));
      MapView.init();
      MapView.drawParcels();
      this.refresh();
    },
    refresh() {
      this.addrParcel(); this.zoneBar();
      $('#drawnArea').textContent = S.area.drawnArea ? `${fmt(S.area.drawnArea)}㎡` : '(없음)';
      $('#ledgerArea').textContent = S.lands.length ? `${fmt(Calc.landTotal(S), 1)}㎡` : '(조서 없음)';
      this.areaDiff();
      const site = Calc.siteArea(S);
      $('#siteArea').innerHTML = `${fmt(site)}㎡ <em>${fmt(site / PY)}평</em><br><em style="font-size:12px;font-weight:400">${esc(S.area.mode === 'ledger' ? (Calc.landTotal(S) > 0 ? '토지대장 면적 합계(편입면적 기준)' : '토지조서가 없어 연속지적도상 면적') : ({ drawn: '연속지적 도형 면적(참고)', manual: '직접 입력' }[S.area.mode] || ''))}</em>${S.area.drawnArea && Calc.landTotal(S) > 0 ? `<br><em style="font-size:12px;font-weight:400">연속지적도상 면적 ${fmt(S.area.drawnArea)}㎡ (차이 ${S.area.drawnArea - Calc.landTotal(S) >= 0 ? '+' : '−'}${fmt(Math.abs(S.area.drawnArea - Calc.landTotal(S)))}㎡)</em>` : ''}`;
      $('#pickBox').hidden = !VWorld.enabled;
      $('#vworldOff').hidden = VWorld.enabled;
      refreshDocButtons();
      $('#zoneSyncNote').hidden = !(S.area.geojson && VWorld.enabled && S.area.importedKey !== zoneKey(S.area.geojson));
      $('#btnPick').textContent = MapView.picking ? '필지 선택 끄기' : '필지 선택 켜기';
      $('#btnPick').classList.toggle('on', MapView.picking);
      MapView.updateInZone();
      const picked = S.lands.filter(l => l.geom), sel = picked.filter(l => !l.inZone);
      $('#pickCount').textContent = `지도 필지 ${picked.length}개 · 구역에 합쳐짐 ${picked.length - sel.length}개 · 선택만 됨 ${sel.length}개`;
      $('#btnParcelsToArea').textContent = `선택 필지 ${sel.length}개 → 구역계로 합치기`;
      $('#btnParcelsToArea').disabled = !sel.length;
      $('#showParcels').checked = !!S.area.showParcels;
      this.loadedBox();
      this.summary();
    },
    // 토지대장 합계(조서 편입면적)와 연속지적 도형(그린 구역) 면적 차이
    areaDiff() {
      const el = $('#areaDiff');
      const L = Calc.landTotal(S), D = num(S.area.drawnArea);
      if (!L || !D) { el.hidden = true; return; }
      const d = D - L, pct = Math.abs(d) / L * 100;
      const text = `대장 합계 ${fmt(L, 1)}㎡ / 연속지적 도형 ${fmt(D, 1)}㎡ (차이 ${d > 0 ? '+' : ''}${fmt(d, 1)}㎡, ${fmt(pct, 2)}%)`;
      el.hidden = false;
      el.className = pct <= 0.1 ? 'note' : 'note warn-box';
      if (pct <= 0.1) { el.textContent = text; return; }
      // 대장·연속지적 차이가 가장 큰 필지
      const gap = l => (num(l.ledgerArea) > 0 && num(l.cadArea) > 0 ? Math.abs(l.ledgerArea - l.cadArea) * (l.inRatio ?? 1) : 0);
      const worst = S.lands.filter(l => l.geom && gap(l) > 0.05).sort((a, b) => gap(b) - gap(a))[0];
      el.innerHTML = `<b>${esc(text)}</b><br>구역선과 조서 필지가 맞지 않거나(빠진·남은 필지), 공부와 도면 면적이 다른 필지가 있습니다.`
        + (worst ? ` <a href="#" id="areaDiffGo">차이 큰 필지: ${esc(worst.jibun)} (대장 ${fmt(worst.ledgerArea, 1)}㎡ / 연속지적 ${fmt(worst.cadArea, 1)}㎡)</a>` : '');
      if (worst) $('#areaDiffGo').onclick = e => { e.preventDefault(); MapView.focusLand(worst); };
    },
    // 면적 요약: 구역 → 기반시설 공제 → 건축 대지 → 연면적
    summary() {
      bindInputs($('.area-summary'));
      const mode = S.plan.infraMode;
      const site = Calc.siteArea(S), inf = Calc.infra(S), net = Calc.netSite(S), gfa = Calc.gfa(S);
      // 2026-11-08: 비율 칸은 계산에 실제로 쓰일 때만(비율 방식, 또는 조서·/urban 값이 없어 비율로 대신할 때) — 예전엔 안 쓰이는데도 20이 보였음
      const useRatio = mode === 'ratio' || !!inf.fallback;
      $('#infraRatioBox').hidden = !useRatio;
      const rl = $('#infraRatioBox').firstChild; if (rl && rl.nodeType === 3) rl.textContent = mode === 'ratio' ? '기반시설 비율 (%)' : '조서·계획값이 없을 때 쓸 비율 (%)';
      $('#infraAreaBox').hidden = mode !== 'area';
      const modeName = S.area.mode === 'ledger'
        ? (Calc.landTotal(S) > 0 ? '토지대장 면적 합계(편입면적 기준)' : '토지조서가 없어 지도에서 그린 면적')
        : { drawn: '연속지적 도형 면적(참고)', manual: '직접 입력' }[S.area.mode] || '';
      // 설계 연면적: 체크 상태는 따로 저장하지 않고 gfaManual > 0 으로 판단
      const manual = num(S.plan.gfaManual) > 0;
      const est = net * num(S.plan.far) / 100 * num(S.plan.gfaFactor);
      const chk = $('#gfaUseManual'), gin = $('#gfaManualInput');
      if (!chk.dataset.open) chk.checked = manual;   // 켠 직후 값을 넣는 중에는 그대로 둠
      gin.disabled = !chk.checked;
      if (!chk._bound) {
        chk._bound = true;
        chk.onchange = () => {
          if (chk.checked) { chk.dataset.open = '1'; gin.disabled = false; gin.focus(); return; }
          delete chk.dataset.open;
          S.plan.gfaManual = 0;
          App.update(true);
        };
        gin.addEventListener('change', () => { if (num(S.plan.gfaManual) > 0) delete chk.dataset.open; });
      }
      const estText = `건축 대지 ${fmt(net)}㎡ × 용적률 ${fmt(num(S.plan.far))}% × 배율 ${fmt(num(S.plan.gfaFactor), 2)}`;
      const row = (label, v, basis, cls = '') => `<tr class="${cls}"><td>${label}</td><td class="num">${site ? fmt(v) : '–'}</td><td class="num">${site ? fmt(v / PY) : '–'}</td><td>${esc(basis)}</td></tr>`;
      $('#areaSummary').innerHTML = !site
        ? '<tr><td colspan="4" class="muted">구역을 그리거나 면적을 입력하면 계산됩니다.</td></tr>'
        : row('구역면적', site, modeName)
          + row('− 정비기반시설', inf.area, `${inf.basis}${site ? ` (구역의 ${fmt(inf.area / site * 100, 1)}%)` : ''}`)
          + row('= 건축 대지면적', net, '구역면적 − 정비기반시설', 'strong')
          + row('계획 연면적', gfa, manual ? `설계 연면적 직접 입력 (참고: 추정값 ${fmt(est)}㎡ = ${estText})` : `${estText} (추정)`, 'strong');
    },
  },

});
