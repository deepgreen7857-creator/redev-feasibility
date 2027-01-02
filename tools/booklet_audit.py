# 검토서 검수 — 자료 작성자(자동 검토)가 만든 검토서 초안을 검토자 입장에서 매뉴얼(review/공매-종합검토-매뉴얼.md)대로 됐는지 다시 본다(2027-01-02 사용자 '초안이 나오면 검토자 입장에서 매뉴얼대로 이행됐는지 확인한 뒤에 보여줘야').
# audit(dj) → [{'level': '보완'|'주의', 'what': 문장}] — 검토서 4쪽 맨 아래 '검수' 칸, 소책자 목록·일일 보고서에 '검수 보완 N'으로 나감. 보완이 남은 검토서는 사람이 보기 전에 고칠 대상.
import re


def _ck(dj, n):
    return next((c for c in dj.get('checks') or [] if c[0] == n), None)


def audit(dj):
    A = []
    add = lambda lv, t: A.append({'level': lv, 'what': t})
    v = dj.get('verdict') or ''
    card = dj.get('card') or {}
    m = dj.get('_meta') or {}
    land = m.get('track') != 'A'
    excluded = v.startswith(('제외', '탈락'))
    txt = ' '.join(str(x) for x in card.values())

    # 1. 판정과 원문이 맞는가 — 맹지 문구가 있는데 통과(양평 동오리 82-6·185 사례)
    c14 = _ck(dj, 14)
    if land and not excluded and re.search(r'맹지', txt + ' ' + str((c14 or [''] * 4)[3])):
        if not (c14 and c14[2] == 'ok' and re.search(r'국유|공유|시유|군유|도유', c14[3])):
            add('보완', '감정서·카드에 "맹지" 문구가 있는데 제외가 아님 — 공부(맞닿은 도로 2m·소유)로 본건 맹지인지 확인하고 판정을 맞출 것(매뉴얼 13-3-0)')
    # 2. 공부 받기 — 땅 물건인데 맞닿은 필지 자료가 없음
    c13 = _ck(dj, 13)
    if land and not excluded and (not c13 or c13[2] != 'ok'):
        add('보완', '공부 받기(연속지적·맞닿은 필지·도로) 자료 없음 — 지적상 맹지·사도 여부를 못 봄(요청: tools/gongbu-requests.json)')
    # 3. 시세 근거
    c24 = _ck(dj, 24)
    if c24 and '[추정]' in str(c24[3]) and not excluded:
        add('주의', '시세가 추정값(같은 리 실거래 부족) — 같은 리 거래·중개사 문의로 시세부터 확인(매뉴얼 13-2-1)')
    # 4. 농지 명의
    if re.match(r'(전|답|과)', str(m.get('jimok') or '')) and not excluded:
        try: area = float(str(m.get('area') or '0').replace(',', ''))
        except ValueError: area = 0
        if area >= 1000: add('보완', f'농지 {area:g}㎡ — 법인 취득 불가, 개인 주말·체험영농은 세대 합산 1,000㎡ 미만만(명의부터 안 됨)')
    # 5. 그림 자료(5~8쪽)
    if not [x for x in dj.get('maps') or [] if x.get('img')]:
        add('주의', '위치도 그림 없음 — 감정서 원본 묶음(--files)이 안 붙음')
    if not [x for x in dj.get('photos') or [] if x.get('img')]:
        add('주의', '사진 없음 — 로드뷰·감정서 사진이 안 붙음')
    # 6. 남음 칸과 남은 조건이 이어지는가
    linked = {n for c in dj.get('conditions') or [] for n in (c.get('check') or [])}
    miss = [str(c[0]) for c in dj.get('checks') or [] if len(c) == 4 and c[2] == 'wait' and c[0] not in linked]
    if miss: add('보완', f'남음 칸 {", ".join(miss)}번에 남은 조건(누구에게 무엇을 물을지)이 없음')
    # 7. 회차·유찰·감정가 %(사용자 표기 규칙)
    e = dj.get('entry') or {}
    if not re.search(r'최초|\d+회 유찰', str(e.get('회차·마감', ''))):
        add('주의', '들어갈 회차에 "최초 / N회 유찰" 표기가 없음')
    if not m.get('appraisal'):
        add('주의', '감정가 없음 — 최저가를 감정가 몇 %로 말할 수 없음(처음 최저가 대비로 봄)')
    # 8. 살 사람(출구)
    c32 = _ck(dj, 32)
    if land and not excluded and c32 and '살 사람' not in str(c32[3]) and not dj.get('evidence'):
        add('주의', '출구(누가 얼마에 살까)가 비어 있음 — 맞닿은 필지 소유·도로 사정으로 살 사람 후보를 적을 것(매뉴얼 13-3-2)')
    return A


def summary(A):
    nb = sum(1 for a in A if a['level'] == '보완'); nw = len(A) - nb
    return '검수 통과' if not A else f'검수 보완 {nb} · 주의 {nw}' if nb else f'검수 주의 {nw}'
