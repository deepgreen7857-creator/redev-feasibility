// 사업성 화면 3단계 토지·건축물 조서 탭(Tabs.survey — 구역이 바뀌면 조서 다시 불러오기·표) — Tabs는 app-tabs.js
'use strict';
Object.assign(Tabs, {
  survey: {
    lands: null,
    buildings: null,
    declinedKey: '',   // 자동 다시 불러오기를 거절한 구역 (이 구역이면 다시 묻지 않고 경고만)

    // 지금 2단계 구역이 조서를 불러온 구역과 다르면 true
    stale() {
      return !!S.area.geojson && S.area.importedKey !== zoneKey(S.area.geojson);
    },

    // 3단계 진입 시: 구역이 바뀌었으면 필지·건축물을 다시 불러옴
    //  지도에서 불러온 행이 없으면 바로, 있으면 한 번 물어봄 (직접 입력한 행은 유지)
    //  구역이 그대로면, 대장 면적을 아직 조회하지 않은 필지(이 기능 전에 불러온 필지)만 자동으로 조회
    async autoImport() {
      if (!VWorld.enabled || MapView.importing || MapView.ledgerBusy || MapView._placeAsking) return;   // 새 사업/구역만 바꾸기를 묻는 중이면 답을 받은 뒤 다시 부름
      if (!this.stale()) {
        if (S.lands.some(l => l.pnu && l.areaSrc === '연속지적' && !l.ledgerFail)) await this.refetchLedger();
        await this.bldgLedger();
        return;
      }
      const key = zoneKey(S.area.geojson);
      if (this.declinedKey === key) return;
      const hasAuto = S.lands.some(l => l.pnu) || S.buildings.some(b => b.auto);
      if (this._asking === key) return;   // 같은 물음이 이미 떠 있음(저장·새 사업 답 뒤에 두 번 불려 창이 겹치던 문제, 2026-12-10)
      this._asking = key;
      let yes;
      try { yes = !hasAuto || await (window.JbsProject && JbsProject.askYes ? JbsProject.askYes('구역이 바뀌었습니다', '조서를 지금 구역 기준으로 다시 불러올까요? 직접 입력한 행은 그대로 둡니다.', '다시 불러오기', '그대로 두기') : Promise.resolve(confirm('구역이 바뀌었습니다. 조서를 지금 구역 기준으로 다시 불러올까요? (직접 입력한 행은 유지)')));
      } finally { this._asking = null; }
      if (!yes) {
        this.declinedKey = key;
        this.sync();
        return;
      }
      await this.reimport();
    },

    async reimport() {
      this.declinedKey = '';
      const p = MapView.importArea({ silent: true, msg: $('#surveySyncMsg') });
      this.sync();   // 불러오는 중 표시
      await p;
      this.sync();
      await this.bldgLedger();
    },
    // 건축물대장(표제부·전유부)을 아직 조회하지 않은 필지가 있으면 이어서 자동 조회 — 아파트 세대수·호수(조합원 수 추정)·사용승인일이 여기서 채워짐
    async bldgLedger(force) {
      if (!Ledger.enabled || this._ledgerRun) return;
      const need = S.lands.some(l => /^\d{19}$/.test(String(l.pnu || '')) && (force ? true : l.ledgerEmpty !== true) && !S.buildings.some(b => b.ledger && b.pnu === l.pnu));
      if (!need) return;
      this._ledgerRun = true; this._ledgerT0 = Date.now();
      try { if (Tabs.quick && Tabs.quick.memSrc && $('#qk_memSrc')) Tabs.quick.memSrc(S.quick || {}); } catch (e) { /* 표시만 */ }
      try { await Ledger.fill(); } catch (e) { console.warn('건축물대장 자동 조회 실패', e); } finally { this._ledgerRun = false; }
      App.update(true);
    },

    // 상단 상태 줄
    sync() {
      const bar = $('#surveySync');
      if (!bar) return;
      let cls = '', html;
      if (!S.area.geojson) html = '2단계에서 구역을 먼저 그리면 필지·건축물이 자동으로 들어옵니다.';
      else if (MapView.importing) html = '구역 안 필지 불러오는 중…';
      else if (MapView.ledgerBusy) html = '토지대장 면적 조회 중…';
      else if (!VWorld.enabled) html = '지적 조회를 쓸 수 없어 조서를 직접 입력하거나 CSV로 불러와야 합니다.';
      else if (this.stale()) {
        cls = 'warn';
        html = '<b>2단계 구역이 조서를 불러온 구역과 다릅니다.</b> 아래 조서는 예전 구역 기준입니다. <button type="button" class="btn small" id="btnSurveyReimport">지금 구역으로 다시 불러오기</button>';
      } else {
        const n = S.lands.filter(l => l.pnu).length, m = S.buildings.filter(b => b.auto).length;
        const own = S.lands.length - n + S.buildings.length - m;
        html = n || m
          ? `2단계 구역 기준 필지 <b>${fmt(n)}개</b> · 건축물 <b>${fmt(m)}동</b>${S.area.importedAt ? ` (${esc(S.area.importedAt)} 불러옴)` : ''}${own ? ` · 직접 입력 ${fmt(own)}행` : ''}`
          : own
            ? `조서 필지 <b>${fmt(S.lands.length)}개</b> · 건축물 <b>${fmt(S.buildings.length)}동</b> (직접 입력하거나 파일에서 불러온 조서)`
            : '2단계 구역 안에서 불러온 필지가 없습니다. 필지를 추가하거나 CSV를 불러오세요.';
      }
      // 대장 면적을 아직 못 받은 지도 필지(예전 파일·조회 실패)
      const need = this.ledgerTodo();
      if (need.length && VWorld.enabled && !MapView.importing && !MapView.ledgerBusy) html += ` <span class="warn">· 연속지적 면적으로 들어간 필지 ${fmt(need.length)}개</span> <button type="button" class="btn small" id="btnLedgerRefetch">토지대장 면적 다시 조회</button>`;
      bar.className = 'sync-bar ' + cls;
      bar.innerHTML = html;
      const b = $('#btnSurveyReimport');
      if (b) b.onclick = () => this.reimport();
      const lb = $('#btnLedgerRefetch');
      if (lb) lb.onclick = () => this.refetchLedger();
    },

    ledgerTodo() {
      return S.lands.filter(l => l.pnu && (l.ledgerFail || (!(num(l.ledgerArea) > 0) && /연속지적/.test(l.areaSrc || ''))));
    },

    async refetchLedger() {
      const ls = this.ledgerTodo();
      const out = $('#surveySyncMsg');
      const p = MapView.fillLedger(ls, t => { out.textContent = t; });
      this.sync();
      const fail = await p;
      out.textContent = `토지대장 면적 ${fmt(ls.length - fail)}/${fmt(ls.length)}필지 조회했습니다.` + (fail ? ` ${fail}필지는 대장 자료가 없어 연속지적 면적으로 두었습니다(분할·합병 여부 확인).` : '');
      App.update(true);
    },

    render() {
      bindInputs($('#tab-survey'));
      this.lands = makeTable($('#landsTable'), {
        rows: S.lands,
        addLabel: '필지 추가',
        emptyText: '필지를 추가하거나 CSV를 불러오세요.',
        newRow: () => ({ id: uid(), jibun: '', jimok: '대', area: 0, ownerType: '사유지', owner: '', price: 0 }),
        onChange: () => App.update(),
        columns: [
          { key: 'no', label: '연번', computed: (r, i) => String(i + 1) },
          { key: 'jibun', label: '지번', width: 80 },
          { key: 'jimok', label: '지목', type: 'select', options: JIMOK },
          { key: 'ledgerArea', label: '대장 면적 (㎡)', computed: r => (num(r.ledgerArea) > 0 ? fmt(r.ledgerArea, 1) : '–') },
          { key: 'cadArea', label: '연속지적 면적 (㎡)', computed: r => (num(r.cadArea) > 0 ? fmt(r.cadArea, 1) : '–') },
          { key: 'inRatio', label: '편입비율', computed: r => (r.inRatio == null ? '–' : `${fmt(r.inRatio * 100, 1)}%`) },
          { key: 'area', label: '조서(편입) 면적 (㎡)', type: 'number', dec: 1, width: 90 },
          { key: 'areaSrc', label: '면적 출처', computed: r => landAreaSrc(r), cls: r => (/연속지적/.test(landAreaSrc(r)) ? 'tag warn' : 'tag') },
          { key: 'ownerType', label: '소유 구분', type: 'select', options: ['사유지', '국공유지'] },
          { key: 'owner', label: '소유자', width: 90 },
          { key: 'price', label: '공시지가 (원/㎡)', type: 'number', width: 120 },
          { key: 'value', label: '공시가격', computed: r => fmtEok(num(r.area) * num(r.price) / 10000, 2) },
          { key: 'small', label: '비고', computed: r => landNote(r), cls: () => 'tag' },
        ],
        footer: rows => ({ jibun: `${rows.length}필지`, ledgerArea: fmt(rows.reduce((a, r) => a + num(r.ledgerArea), 0), 1), cadArea: fmt(rows.reduce((a, r) => a + num(r.cadArea), 0), 1), area: fmt(rows.reduce((a, r) => a + num(r.area), 0), 1), value: fmtEok(Calc.officialLandValue(S), 2) }),
      });
      const year = new Date().getFullYear();
      this.buildings = makeTable($('#buildingsTable'), {
        rows: S.buildings,
        addLabel: '건축물 추가',
        emptyText: '건축물을 추가하거나 CSV를 불러오세요.',
        newRow: () => ({ id: uid(), jibun: '', use: '단독주택', structure: '조적', year: 0, floorArea: 0, units: 1 }),
        onChange: () => App.update(),
        columns: [
          { key: 'no', label: '연번', computed: (r, i) => String(i + 1) },
          { key: 'jibun', label: '지번', width: 80 },
          { key: 'name', label: '건물명', width: 110 },
          { key: 'use', label: '용도', type: 'select', options: BLDG_USES },
          { key: 'structure', label: '구조', type: 'select', options: STRUCTURES },
          { key: 'floors', label: '지상층', type: 'number', width: 55 },
          { key: 'year', label: '사용승인연도', type: 'number', width: 90 },
          { key: 'aprDate', label: '사용승인일', width: 100, placeholder: 'YYYY-MM-DD' },
          { key: 'floorArea', label: '연면적 (㎡)', type: 'number', dec: 1, width: 90 },
          { key: 'units', label: '호·세대수', type: 'number', width: 70 },
          { key: 'hoCount', label: '전유 호수', computed: r => (r.hoCount ? `${r.hoCount}호` : '') },
          {
            key: 'age', label: '경과연수 (노후 도래일)',
            computed: r => {
              const a = Calc.age(S, r);
              if (!isFinite(a)) return '–';
              const od = Calc.oldDate(S, r);
              return Calc.isOld(S, r) ? `${a}년` : `${a}년 (${od.toLocaleDateString('sv-SE')})`;
            },
          },
          { key: 'old', label: '노후 판정', computed: r => (Calc.isOld(S, r, year) ? '노후' : '–'), cls: r => (Calc.isOld(S, r, year) ? 'tag bad' : 'tag') },
          {
            key: 'check', label: '비고',
            computed: r => [r.ledger ? '대장' : '', r.yearSrc ? `${r.yearSrc} 기준 연도 추정` : '', BldgRows.isGhost(r) ? '공부 정보 없음 – 노후도 동수에서 뺌' : '', r.noLedger ? '대장 없음 – 무허가 등 확인' : '', r.noInfo && !num(r.year) ? '정보 없음 – 건축물대장 확인' : '', r.needUnits && !num(r.units) ? '세대수 확인 필요' : '', r.guessed ? '용도 추정' : ''].filter(Boolean).join(' · '),
            cls: r => ((r.noInfo && !num(r.year)) || (r.needUnits && !num(r.units)) ? 'tag warn' : 'tag'),
          },
        ],
        footer: rows => ({ jibun: `${rows.length}동`, floorArea: fmt(rows.reduce((a, r) => a + num(r.floorArea), 0), 1), units: fmt(rows.reduce((a, r) => a + num(r.units), 0)) }),
      });
      this.refresh();
    },
    refresh() {
      this.lands && this.lands.refresh();
      this.buildings && this.buildings.refresh();
      this.sync();
      refreshDocButtons();
      const sv = Calc.survey(S);
      $('#oldStats').innerHTML = `
        <div><span>건축물</span><b>${fmt(sv.count)}동</b></div>
        <div><span>기준일</span><b>${sv.base.toLocaleDateString('sv-SE')}${S.criteria.baseDate ? '' : ' (오늘)'}</b></div>
        <div><span>노후·불량건축물</span><b>${fmt(sv.old)}동</b></div>
        <div><span>1년 안에 노후 도래</span><b>${fmt(sv.soon1)}동</b></div>
        <div><span>3년 안에 노후 도래</span><b>${fmt(sv.soon3)}동</b></div>
        ${isFinite(sv.req) && sv.count ? `<div class="hl"><span>노후도 ${fmt(sv.req, 1)}% 요건</span><b class="${sv.needMore ? 'warn' : 'good'}">${sv.needMore ? (sv.reachDate ? `${sv.needMore}동 부족 → ${sv.reachDate.toLocaleDateString('sv-SE')} 충족 예상` : `${sv.needMore}동 부족 (도래 예정 건물로 충족 불가)`) : '충족'}</b></div>` : ''}
        ${sv.unknown ? `<div><span>사용승인연도 없음 (판정 불가)</span><b class="warn">${fmt(sv.unknown)}동</b></div>` : ''}
        ${sv.ghost ? `<div class="hl"><span>공부 정보 없는 지도 건물 ${S.criteria.ghostIn ? '(동수에 넣음)' : '(동수에서 뺌)'}</span><b class="warn">${fmt(sv.ghost)}동 <label style="font-weight:400;font-size:12px"><input type="checkbox" id="ghostIn" ${S.criteria.ghostIn ? 'checked' : ''}> 넣기</label></b></div>` : ''}
        <div class="hl"><span>노후도 (동수 기준)</span><b class="${sv.oldRatio >= 60 ? 'good' : ''}">${fmtPct(sv.oldRatio)}</b></div>
        <div><span>노후도 (연면적 기준)</span><b>${fmtPct(sv.oldAreaRatio)}</b></div>
        <div><span>단독·다가구</span><b>${fmt(sv.detached)}호</b></div>
        <div><span>공동주택</span><b>${fmt(sv.apartment)}세대</b></div>
        ${(S.exposUnits || []).length ? `<div><span>전유부 호수 (집합건물)</span><b>${fmt(S.exposUnits.length)}호 · ${fmt(new Set(S.exposUnits.map(u => u.pnu)).size)}필지</b></div>` : ''}
        <div><span>토지</span><b>${fmt(sv.landCount)}필지 · ${fmt(sv.landArea)}㎡</b></div>
        <div><span>국공유지</span><b>${fmt(sv.publicArea)}㎡ (${fmtPct(sv.landArea ? sv.publicArea / sv.landArea * 100 : NaN)})</b></div>
        <div><span>과소필지 (${fmt(num(S.criteria.smallLot) || 90)}㎡ 미만)</span><b>${fmt(sv.small)}필지</b></div>
        <div><span>토지 소유자</span><b>${fmt(sv.owners)}명</b></div>`;
      const gi = $('#ghostIn'); if (gi) gi.onchange = () => { S.criteria.ghostIn = gi.checked; App.update(true); };
      $('#reqTitle').textContent = `${TYPES[S.meta.type].label} 요건 검토`;
      const reqs = Calc.requirements(S, sv);
      $('#reqList').innerHTML = reqs.map(r => `
        <li class="${r.pass === true ? 'ok' : r.pass === false ? 'ng' : 'na'}">
          <span class="mark" aria-hidden="true">${r.pass === true ? '✓' : r.pass === false ? '✕' : '?'}</span>
          <div><b>${esc(r.label)}</b><small>현황 ${esc(r.value)} · 기준 ${esc(r.need)}</small>
          ${r.check ? `<label class="chk"><input type="checkbox" data-check="${r.check}" ${S.checks[r.check] ? 'checked' : ''}> 확인 완료로 표시</label>` : ''}</div>
        </li>`).join('');
      $$('#reqList [data-check]').forEach(c => { c.onchange = () => { S.checks[c.dataset.check] = c.checked; App.update(); }; });
    },
  },

});
