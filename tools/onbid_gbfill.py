# 자동 소책자 보강 — 공부 받기(data-gongbu)·입찰정보(watched)·회차 행으로 체크표 칸과 기본 현황을 채운다(2026-12-16 사용자 '자동으로 만들어지는 소책자 완성도를 높이려고 사람 검토와 비교', 창원 서상동 대조).
#  onbid-auto-review.py build()가 부른다: fill_checks(...) → 칸 고치기, fill_card(...) → 1쪽 기본 현황
import math, re

SEOKNAM = (126.676, 37.507)    # 에스엔탁구장(인천 서구 석남동) — 어림
JANGSIM = (127.352, 37.338)    # 곤지암 장심리 — 어림

def _hav(a, b):
    R = 6371.0; (lo1, la1), (lo2, la2) = a, b
    p1, p2 = math.radians(la1), math.radians(la2); dp = p2 - p1; dl = math.radians(lo2 - lo1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))

def man(v):
    return f'{v / 1e4:,.0f}만' if v < 1e8 else f'{v / 1e8:,.2f}억'.replace('.00억', '억')

def facts(g):
    """공부 결과 한 건 → 대상 필지 요약."""
    T = g.get('targets') or []
    f = {'zone': set(), 'plans': [], 'jiga': 0, 'jiga_ok': True, 'road': [], 'use': [], 'ledger': [], 'touch_road': [], 'permit': False, 'center': g.get('center'), 'at': (g.get('at') or '')[:10]}
    for t in T:
        tk = (t.get('토지특성') or [{}])[-1]
        if tk.get('prposArea1Nm'): f['zone'].add(tk['prposArea1Nm'])
        try: f['jiga'] += float(tk.get('pblntfPclnd') or 0) * float(tk.get('lndpclAr') or t.get('area_m2') or 0)
        except Exception: f['jiga_ok'] = False
        if not tk.get('pblntfPclnd'): f['jiga_ok'] = False
        if tk.get('roadSideCodeNm'): f['road'].append(f"{t.get('jibun')} {tk['roadSideCodeNm']}")
        if tk.get('ladUseSittnNm'): f['use'].append(tk['ladUseSittnNm'])
        for u in t.get('토지이용계획') or []:
            n = u.get('prposAreaDstrcCodeNm') or ''; c = u.get('cnflcAtNm') or ''
            if '토지거래' in n and '허가' in n: f['permit'] = True
            if c in ('저촉', '접함') or re.search(r'[소중대광]로|공원|녹지|보호구역|정비구역|개발제한|군사|문화재|하천', n):
                s = f'{n}({c})'
                if s not in f['plans']: f['plans'].append(s)
        for b in t.get('건축물대장') or []:
            if b.get('주용도') or b.get('연면적'):
                f['ledger'].append(f"{t.get('jibun')} {b.get('주용도') or ''} {b.get('구조') or ''} {b.get('연면적') or ''}㎡ 사용승인 {str(b.get('사용승인') or '').strip() or '미상'}".replace('  ', ' '))
    f['corner_road'] = []; f['ditch'] = []
    for p in g.get('touching') or []:
        ow = (p.get('소유구분') or [{}])[-1].get('posesnSeCodeNm') or ''
        tm = float(p.get('touch_m') or 0)
        if p.get('jimok') == '도':   # 2m 안 되게 닿은 도로는 모서리로만 닿은 것 — 진입로로 치지 않음(2027-01-02 양평 동오리 82-6: 92-5 도 1m)
            (f['touch_road'] if tm >= 2 else f['corner_road']).append(f"{p.get('jibun')}({ow}) {p.get('touch_m')}m")
        elif p.get('jimok') in ('구', '천') and tm >= 2:
            f['ditch'].append(f"{p.get('jibun')}({ow}) {p.get('touch_m')}m")
    f['blind'] = bool(g.get('touching')) and not f['touch_road']   # 지적상 맹지(맞닿은 필지는 받았는데 2m 넘게 닿은 도로가 없음)
    return f

def fill_checks(C, ck, x, dt, cur, rows, g, watched_info, kind_name, odd_extra, conds_extra):
    """체크 칸 C([번호, 항목, 상태, 내용])를 고침. g = 공부 결과(없으면 None)."""
    get = lambda n: next((c for c in C if c[0] == n), None)
    pt = x.get('propertyTypeName') or ''
    # 4 입찰 조건 — 입찰정보(watched)가 있으면 그 값 그대로
    wi = watched_info or {}
    if wi.get('deposit') or wi.get('payTerm'):
        dep = wi.get('deposit') or '미상'; m = cur.get('minBid') or 0
        dep_v = f' ({man(m * 0.1)})' if '10%' in dep and m else ''
        ck(4, '입찰 조건', 'ok', f"입찰정보: 보증금 {dep}{dep_v} · 대금 {wi.get('payTerm') or '미상'} · 대리입찰 {'가능' if wi.get('proxyBid') else '불가'} · 공동입찰 {'가능' if wi.get('coBid') else '불가'} · 차순위 {'가능' if wi.get('nextRankApply') else '불가'} · {wi.get('bidCondition') or ''}")
        pay = wi.get('payTerm') or ''
        if re.search(r'(낙찰|매각).{0,4}(7|10)\s*일', pay):
            conds_extra.append({'check': [4, 25], 'what': '대금 기한 짧음', 'ask': f'대금 {pay} — 낙찰 날 기준 은행 영업일로 잔금·취득세를 미리 마련', 'then': '못 내면 보증금을 잃으므로 현금이 없으면 입찰 안 함'})
    # 5 취소 위험 — 압류재산만
    if pt and pt != '압류재산':
        ck(5, '공매 취소 위험', 'ok', f'{pt} — 체납 납부로 취소되는 압류재산 공매가 아님')
    # 2·29 같은 날 여러 회차, 마지막 회차(회차 번호 기준)
    same = [r for r in rows if (r.get('bidEnd') or '') == (cur.get('bidEnd') or '')]
    rn = lambda r: int(re.sub(r'\D', '', str(r.get('round') or '0')) or 0)
    if len(same) > 1:
        old = get(29)
        ck(29, '회차 전략', old[2] if old else 'wait', (old[3] + ' · ' if old else '') + f"같은 날 {len(same)}개 회차를 차례로 개찰 — 앞 회차에 누가 넣으면 뒤 회차는 안 열림(뒤 회차만 노리면 놓칠 위험)")
        o2 = get(2)
        if o2 and '마지막 게시 회차' in o2[3] and rn(cur) < max(rn(r) for r in rows):
            ck(2, '전 회차표', o2[2], re.sub(r' · 이번 .*?회차가 마지막 게시 회차.*$', '', o2[3]) + f' · 같은 날 1~{max(rn(r) for r in rows)}회 차례 개찰')
    o2 = get(2)
    if o2 and '마지막 게시 회차' in o2[3] and pt != '압류재산':
        ck(2, '전 회차표', o2[2], o2[3].replace('(압류재산은 세무서가 새 공매예정가격으로 재공고하거나 공매 중지, 국세징수법 제87조②)', '(다시 공고할지는 처분청 판단)'))
    # 지상 건물 등기 없음(원문) — 땅만 파는 물건
    notes = ' '.join(str(dt.get(k) or '') for k in ('extraNotes', 'cautions', 'conditions'))
    land_only = re.search(r'토지\s*(만|매각)', str(x.get('title') or '') + notes) or x.get('track') == 'B'
    if not g:
        if land_only and re.search(r'지상\s*건물', notes):
            ck(8, '확약·무잉여·지분·제시외·지상권', 'wait', '원문: 지상 건물 언급(' + re.search(r'[^.。\n]*지상\s*건물[^.。\n]*', notes).group(0).strip()[:60] + ') — 땅만 매각이면 법정지상권 위험, 건물 처리 확인')
        return None
    f = facts(g)
    # 13 주변 필지
    tp = [p for p in (g.get('touching') or [])]
    jm = {}
    for p in tp: jm[p.get('jimok') or '?'] = jm.get(p.get('jimok') or '?', 0) + 1
    ck(13, '주변 필지(연속지적)', 'ok', f"공부 받기({f['at']}): 맞닿은 {len(tp)}필지 — " + ', '.join(f'{k} {v}' for k, v in sorted(jm.items(), key=lambda kv: -kv[1])) + (f" · 도로 {', '.join(f['touch_road'][:3])}" if f['touch_road'] else ''))
    # 14 실제 진입로
    rs = '; '.join(f['road'])
    o14 = get(14)
    if o14 and o14[2] != 'no':
        if f['touch_road'] or re.search(r'(소로|중로|대로|광대)', rs):
            pub = [r for r in f['touch_road'] if re.search(r'국유|공유|도유|시유|군유|구유', r)]
            ck(14, '실제 진입로', 'ok' if pub else 'wait', f"지적 도로 맞닿음: {', '.join(f['touch_road']) or '없음'} · 토지특성: {rs}"
               + ('' if pub else (' — 맞닿은 도로가 모두 개인·법인 땅(사도): 건축법상 도로 지정 여부·통행·사용승낙 확인(감정서가 맹지로 본 이유일 수 있음)' if f['touch_road'] else ' — 현황 길 소유 확인')))
        elif re.search(r'맹지', rs) and not f['touch_road']:
            ck(14, '실제 진입로', 'wait', f'토지특성 맹지·지적 도로 안 맞닿음({rs}) — 현황 길·구거 점용 확인')
    if f.get('blind'):   # 공부로 본 지적상 맹지 — 감정서·토지특성에 관계없이 '문제'로(자동 제외, 목록에는 사유와 함께 남음)
        ck(14, '실제 진입로', 'no', '지적상 맹지(공부 받기 맞닿은 필지에 2m 넘게 닿은 도로 없음)'
           + (f" · 모서리로만 닿은 도로 {', '.join(f['corner_road'])}" if f['corner_road'] else '')
           + (f" · 구거 {', '.join(f['ditch'])} — 구거 점용허가로 진입로를 낼 수 있는지 시군 확인" if f['ditch'] else '')
           + ' · 현황 길이 있으면 사용승낙·통행권 확인')
    # 8·16·17 지상 건물(대장) — 땅만 매각
    if f['ledger'] or (land_only and re.search(r'지상\s*건물', notes)):
        txt = ('건축물대장: ' + '; '.join(f['ledger'][:3])) if f['ledger'] else '원문에 지상 건물 언급'
        if land_only:
            ck(8, '확약·무잉여·지분·제시외·지상권', 'wait', f'{txt} — 땅만 매각이면 건물 주인이 법정지상권(목조 15년·견고 30년)을 주장할 수 있음')
            ck(17, '남의 권리(분묘·송전·경작·통행)', 'wait', f'지상 건물 소유자({txt}) — 처분청(관재인·세무서)에 건물 포기·철거 동의·같이 매도 확인')
            conds_extra.insert(0, {'check': [8, 17], 'what': '지상 건물 처리', 'ask': f'처분청 담당: "땅 위 건물({txt[:40]})은 누구 것인가요? 철거 동의나 건물 포기, 아니면 같이 팔 수 있나요? 사는 사람이 있나요?"', 'then': '확답 없으면 법정지상권 위험으로 입찰 안 함'})
    # 18 토지이용계획
    o18 = get(18); keep = (o18[3].split(' ‖ ', 1)[1] if o18 and ' ‖ ' in o18[3] else '')
    has_cf = any('(저촉)' in p and re.search(r'[소중대광]로|공원|녹지', p) for p in f['plans'])
    ck(18, '토지이용계획', 'wait' if has_cf else 'ok', f"용도지역 {', '.join(sorted(f['zone'])) or '미상'}" + (f" · {', '.join(f['plans'][:6])}" if f['plans'] else '') + f" · 토지거래허가구역 {'안' if f['permit'] else '아님'}" + (' ‖ ' + keep if keep else ''))
    # 22 토지거래허가·부가세
    if x.get('track') == 'B':
        ck(22, '토지거래허가·부가세·관리비', 'wait' if f['permit'] and pt != '압류재산' else 'ok', f"토지거래허가구역 {'— 압류재산 공매는 면제' if f['permit'] and pt == '압류재산' else ('— 허가 필요 여부 공고문 확인' if f['permit'] else '아님')} · 토지라 부가세 없음 · 관리비 없음")
    # 23 공시가
    if f['jiga'] and f['jiga_ok']:
        o23 = get(23)
        tax = re.search(r'취득세[^·]*', o23[3]).group(0) if o23 and re.search(r'취득세[^·]*', o23[3]) else ''
        ck(23, '공시가·취득세·명의', 'ok', f"개별공시지가 합 약 {man(f['jiga'])}(공부 받기) · {tax}".strip(' ·'))
        m = cur.get('minBid') or 0
        if m:
            r = m / f['jiga']
            o28 = get(28)
            if o28 and ('감정가 없음' in o28[3] or '모름' in o28[3]):
                ck(28, '예상 낙찰가·경쟁', 'wait', f"감정가 없음 · 지금 최저가 = 공시지가 합의 {r * 100:.0f}% → " + ('경쟁 예상(공시지가 절반 아래)' if r < 0.5 else '유찰 가능성' if r > 0.9 else '보통'))
        # 24 시세 — 실거래 중앙이 공시지가의 1.8배를 넘으면(창원 서상동 2.5배를 놓침) 다른 땅 거래가 섞였다고 봄
        o24 = get(24)
        if o24 and o24[2] == 'ok':
            mm = re.search(r'중앙\s*([\d,.]+)만', o24[3])
            la = x.get('landArea') or 0
            if mm and la:
                mid = float(mm.group(1).replace(',', '')) * 1e4 * la
                if mid > f['jiga'] * 1.8:
                    odd_extra.append(f"실거래 중앙이 공시지가의 {mid / f['jiga']:.1f}배")
                    ck(24, '시세', 'wait', o24[3] + f" — 공시지가 합 {man(f['jiga'])}의 {mid / f['jiga']:.1f}배: 다른 용도·큰 땅 거래가 섞였을 가능성, 공시지가 1.0~1.3배로 다시 봄")
    # 32 출구 — 팔려면 살 사람이 있어야 함: 누가, 왜, 얼마까지(2026-12-16 사용자 '매도하려면 상대가 있어야, 상대 입장을 고려해야')
    ck(32, '출구', 'wait', exit_text(g, f, x))
    # 33 거리
    if f['center']:
        d1 = _hav(f['center'], SEOKNAM) * 1.3; d2 = _hav(f['center'], JANGSIM) * 1.3
        ck(33, '위치·거리', 'ok', f"석남동 약 {d1:,.0f}km · 장심리 약 {d2:,.0f}km(직선 × 1.3 어림, 시속 70km면 {d1 / 70:.1f}시간·{d2 / 70:.1f}시간)")
    return f

def fill_card(card, f, x):
    """1쪽 기본 현황 칸(틀은 그대로) — 비어 있거나 '미상'인 칸만 공부 받기로 채움."""
    if not f: return
    empty = lambda k: (not card.get(k)) or re.search(r'미상|미확인|감정서에 없음', str(card.get(k)))
    if empty('용도지역·지구') and f['zone']: card['용도지역·지구'] = ', '.join(sorted(f['zone'])) + (f" · {', '.join(f['plans'][:3])}" if f['plans'] else '')
    if empty('접면 도로') and (f['road'] or f['touch_road']): card['접면 도로'] = '; '.join(f['road'][:2]) + (f" · 지적 도로 {', '.join(f['touch_road'][:2])}" if f['touch_road'] else ' · 지적 도로 안 맞닿음')
    if f['jiga'] and f['jiga_ok'] and re.search(r'공시지가 미확인', str(card.get('감정가·공시지가') or '')):
        card['감정가·공시지가'] = re.sub(r'공시지가 미확인', f"공시지가 합 약 {man(f['jiga'])}", card['감정가·공시지가'])
    if f['ledger'] and x.get('track') == 'B':
        card['이용 현황'] = (str(card.get('이용 현황') or '') + ' · 지상 건물 대장 있음').strip(' ·')
    if f['center'] and empty('교통'):
        card['교통'] = f"석남동 약 {_hav(f['center'], SEOKNAM) * 1.3:,.0f}km(어림)"

def exit_text(g, f, x):
    """살 사람 후보(이웃·공공·일반)와 그 사람 입장, 보유 쓰임새를 한 칸에."""
    la = float(x.get('landArea') or 0)
    cand = []
    for p in g.get('touching') or []:
        jm = p.get('jimok') or ''
        if jm in ('도', '구', '천', '유', '제', '철'): continue
        tk = (p.get('토지특성') or [{}])[-1]; ow = (p.get('소유구분') or [{}])[-1]
        who = ow.get('posesnSeCodeNm') or '?'; rs = tk.get('roadSideCodeNm') or ''; use = tk.get('ladUseSittnNm') or ''
        why = []
        if re.search(r'맹지', rs): why.append('맹지 — 이 땅을 사면 길이 생김')
        elif re.search(r'불', rs): why.append('세로(불) — 이 땅을 사면 차 다니는 길에 닿음')
        if (p.get('area_m2') or 0) and p['area_m2'] < 200: why.append(f"작은 땅({p['area_m2']}㎡) — 합치면 반듯")
        if p.get('건축물대장'): why.append('건물 있음 — 마당·주차·증축')
        if re.search(r'국유|시|도유|군유|공유', who): why.append('공공 소유 — 정리·합필 상대')
        score = len(why) + (2 if re.search(r'맹지|불', rs) else 0) + (1 if (p.get('touch_m') or 0) >= 5 else 0)
        if why:
            cand.append((score, f"{p.get('jibun')}({who}, {use}, {rs or '도로 미상'}, {p.get('touch_m')}m 맞닿음): {' · '.join(why)}"))
            f.setdefault('buyers', []).append((score, [p.get('jibun'), who, f'{use} · {rs or "도로 미상"}', f"{p.get('touch_m')}m", ' · '.join(why)]))
    cand.sort(key=lambda c: -c[0])
    keep = ''
    if la:
        zone = ', '.join(sorted(f['zone']))
        bc = 0.6 if '주거' in zone else 0.2 if '관리' in zone or '녹지' in zone else 0.5
        keep = f" ‖ 보유: 바닥 약 {la * bc:.0f}㎡(건폐율 {bc * 100:.0f}% 가정) — 근생·소형 주택·창고 쓰임새"
    pick = cand[:3] + [c for c in cand[3:] if '공공 소유' in c[1]][:1]   # 공공 땅(시·국유)은 순위 밖이어도 하나 넣음 — 합필·정리 상대
    head = '살 사람(맞닿은 필지 기준, 동기 강한 순): ' + (' / '.join(c[1] for c in pick) if cand else '맞닿은 이웃에서 뚜렷한 동기 없음 — 일반 매수자(중개)만')
    return head + ' ‖ 그 사람 입장: 공시지가 1.0~1.3배 안팎이면 응할 만, 지상 건물·점유·도로 문제는 우리가 풀어 놓아야 값을 받음' + keep

def evidence(f, plans):
    """3쪽 남는 자리에 넣을 근거 표(살 사람 후보·계획도로 노선 필지)."""
    ev = []
    if f and f.get('buyers'):
        rows = [r for _, r in sorted(f['buyers'], key=lambda b: -b[0])][:6]
        ev.append({'title': '근거 — 살 사람 후보', 'sub': f"맞닿은 필지(공부 받기 {f.get('at') or ''})", 'head': ['필지', '소유', '현황·도로', '맞닿음', '살 이유'], 'rows': rows})
    for r in plans or []:
        if r.get('관계') != '저촉': continue
        rows = [[p['jibun'], p.get('수혜') or '', f"{p.get('편입_m2', 0):g}㎡", f"{p.get('접함_m', 0):g}m", p.get('도로') or '', (p.get('소유') or '') + ' ' + (p.get('변동일') or '')]
                for p in r.get('필지') or [] if p.get('수혜') and p.get('수혜') not in ('이미 길 있음', '모름')][:10]
        if rows: ev.append({'title': f"근거 — {r.get('이름')} 노선 주변 필지", 'sub': '편입·접함은 결정선×연속지적 계산', 'head': ['필지', '길 나면', '편입', '새 길 접함', '지금 도로', '소유·변동'], 'rows': rows})
    return ev
