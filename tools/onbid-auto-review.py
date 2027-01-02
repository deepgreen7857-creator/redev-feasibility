# 공매 물건 자동 검토서 만들기 — data-onbid 묶음(목록·원문·회차·결과·실거래·감정서 글자)만으로 물건마다 4쪽 검토서 JSON(review-booklet.py 양식, 34칸 체크표)을 채우고 A4 4쪽 PDF까지 만든다.
#  사용자 요구(2026-12-09): "시세를 모르더라도 일단 모든 필지는 다 이렇게 4쪽짜리는 만들어 놔" — 사람 검토 전 '자동 1차' 검토서. 모르는 칸은 '남음'으로 두고 누가 어디서 확인할지 적는다.
#  python3 tools/onbid-auto-review.py <data-onbid 폴더> <출력 폴더> [--from "2026-12-09 18:00"] [--to "2026-12-16 23:59"] [--jobs 6] [--json-only]
#  출력: <출력>/json/<관리번호>.json, <출력>/pdf/<마감일>/<관리번호> <주소> A3 소책자.pdf(--a4면 A4 4쪽), <출력>/목록.csv, <출력>/목록.csv·목록.md
#  규칙 근거: review/물건검토-기본틀.md(쪽 구성), review/공매-종합검토-매뉴얼.md 10장(34칸), review/HANDOFF.md(세후 0.67·취득세)
import sys as _s, os as _o; _s.path.insert(0, _o.path.dirname(_o.path.abspath(__file__)))
from onbid_gbfill import fill_checks, fill_card, evidence
import json, os, shutil, re, sys, glob, statistics, subprocess, argparse, datetime, csv
from concurrent.futures import ThreadPoolExecutor

ap = argparse.ArgumentParser()
ap.add_argument('data'); ap.add_argument('out')
ap.add_argument('--from', dest='frm', default=None); ap.add_argument('--to', default=None)
ap.add_argument('--jobs', type=int, default=6); ap.add_argument('--json-only', action='store_true')
ap.add_argument('--a4', action='store_true', help='(예전 옵션 — 지금은 기본이 A4)'); ap.add_argument('--a3', action='store_true', help='4쪽을 A3 반 접기 소책자로')
ap.add_argument('--ids', default=None, help='관리번호를 쉼표로 — 이것만')
ap.add_argument('--gongbu', default=None, help='공부 받기 결과 폴더(data-gongbu 가지의 결과/) — 있으면 상송리 검토서처럼 지적도·인근 토지 현황을 넣음')
ap.add_argument('--roadview', default=None, help='로드뷰 그림 폴더(<폴더>/<관리번호>/rv*.jpg — tools/onbid-roadview.py) — 있으면 현장 사진 칸 맨 앞에 넣음')
ap.add_argument('--files', default=None, help='원본 묶음을 푼 폴더(<폴더>/<관리번호>/ — 릴리스 zip) — 있으면 감정서 위치도·현장 사진을 넣음')
a = ap.parse_args()
D = a.data.rstrip('/') + '/'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
now = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None) + datetime.timedelta(hours=9)
TODAY = now.strftime('%Y-%m-%d')
FRM = a.frm or now.strftime('%Y-%m-%d %H:%M')
TO = a.to or (now + datetime.timedelta(days=7)).strftime('%Y-%m-%d 23:59')

items = json.load(open(D + 'items.json'))
results = json.load(open(D + 'results.json'))
watched = json.load(open(D + 'watched.json')) if os.path.exists(D + 'watched.json') else {}
LAWD = {}   # 시도|시군구 → 법정동 코드 앞 5자리(지번이 없는 물건도 실거래 파일을 찾게 — 수집기 lawdOf와 같은 방식)
for _it in (items.values() if isinstance(items, dict) else items):
    _p = str(_it.get('pnu') or (_it.get('detail') or {}).get('pnu') or '')
    if len(_p) >= 10: LAWD.setdefault(f"{_it.get('sido')}|{_it.get('sgg')}", _p[:5])
res_all = {}
for f in sorted(glob.glob(D + 'results/*.json')):
    try:
        for k, v in json.load(open(f)).items() if isinstance(json.load(open(f)), dict) else []: res_all[k] = v
    except Exception: pass
docs = {os.path.basename(p)[:-4]: p for p in glob.glob(D + 'docs/*/*.txt')}
REV = ''
for f in glob.glob(os.path.join(ROOT, 'review', '*.json')) + glob.glob(os.path.join(ROOT, 'judge', 'picks*.json')):
    REV += open(f, encoding='utf-8').read()

by = {}
for x in items:
    by.setdefault(x['cltrMngNo'], []).append(x)
res_by = {}
for r in results:
    no = r.get('cltrMngNo') or r['id'].split('_')[1]
    res_by.setdefault(no, []).append(r)

TR = {}
def trades(code, kind):
    k = f'{code}-{kind}'
    if k not in TR:
        p = D + f'trades/{k}.json'
        TR[k] = json.load(open(p)) if os.path.exists(p) else None
    return TR[k]

def man(n):
    if n is None: return '—'
    n = float(n)
    if abs(n) >= 1e8:  # 억 단위도 반올림하지 않음(2026-12-10 사용자 — 회차표 첫 줄에서 감정가가 그대로 보여야)
        eok, rest = divmod(int(round(n)), 100000000)
        return f'{eok}억' + (f'{rest / 1e4:,.1f}만'.replace('.0만', '만') if rest >= 1000 else '')
    return f'{n / 1e4:,.1f}만'.replace('.0만', '만')

def won(n): return f'{n:,.0f}원' if n is not None else '—'
def d10(s): return (s or '')[:10]
def md(s): return f'{int(s[5:7])}.{int(s[8:10])}' if s and len(s) >= 10 else (s or '')

KIND = {'압류재산': '압류재산 공매(국세징수법)', '기타일반재산': '기타일반재산 공매(신탁·법인 등 — 공고문 확인)', '파산자산': '파산자산(파산관재인 매각)',
        '국유재산': '국유재산 매각', '공유재산': '공유재산 매각', '수탁재산': '수탁재산 공매'}
ZONE_RE = re.compile(r'(제[123]종(?:일반|전용)주거지역|준주거지역|(?:일반|근린|중심|유통)상업지역|(?:준|일반|전용)공업지역|(?:자연|생산|보전)녹지지역|(?:계획|생산|보전)관리지역|농림지역|자연환경보전지역)')
FLAGS = ['개발제한구역', '농업진흥구역', '농업보호구역', '토지거래계약에관한허가구역', '토지거래허가구역', '정비구역', '재정비촉진', '군사기지', '상수원보호', '자연공원', '문화재', '도시자연공원', '접도구역', '하천구역', '소하천', '보전산지']
SHAPE_RE = re.compile(r'(부정형|정방형|장방형|가로장방형|세로장방형|사다리형|세장형|삼각형|역삼각형|자루형|원형)[^\n]{0,25}?(평지|완경사지?|급경사지?|저지|고지|평탄)')
ROAD_RE = re.compile(r'[^\n]{0,60}(노폭[^\n]{0,40}|도로[^\n]{0,15}접[^\n]{0,30}|맹지[^\n]{0,30}|진입로[^\n]{0,40}|접면[^\n]{0,30}도로[^\n]{0,30})')

_KEY = r'(입지여건|입지조건|주위환경|주변환경|교통상황|교통사정|교통여건|교통의\s*사정|대중교통\s*(?:여건|상황|사정|이용|접근성)|접근성|교통\s*접근성)'
_END = r'(?:\s*(?:한|인)\s*편)?\s*(?:임|함|됨|시\s*됨|음|입니다|합니다|됩니다|습니다|이다|하다|된다)?\s*$'
_HOUSE = r'(?:주택|아파트|다세대|연립|빌라|다가구|공동주택|단독)'
_SURR = re.compile(r'^(주위|주변|부근|인근)\s*(?:은|는|으로는?|에는|:)?\s*(.+?)\s*(?:등\s*(?:이|가|으로)?|이|가|으로)?\s*(?:있는|소재하는|혼재하는|혼재한|혼재된|혼재되어\s*있는|형성된|형성되어\s*있는|분포하는|분포된|위치하는|밀집한|밀집된|밀집되어\s*있는|산재한|산재하는)\s*((?:주거|주택|농경|상업|공업|산림|임야|전원|취락|순수\s*\S+)?\s*(?:지역|지대|지))\s*(?:임|입니다|이다)?$')
def _surr(p):
    # 주위 환경 문장 → '주위: 단독·연립다세대주택, 근린생활시설 혼재 주거지역'(2026-12-10 사용자 '혼재·밀집을 잘 나눠서')
    m = _SURR.match(p)
    if not m: return None
    k, items, area = m.group(1), m.group(2), re.sub(r'\s+', '', m.group(3))
    items = re.sub(r'각종\s*|다수의\s*|여러\s*', '', items)
    parts = [x.strip() for x in re.split(r',\s*|\s+및\s+|\s*·\s*|\s+그리고\s+|\s*/\s*', items) if x.strip()]
    kinds = set('주택' if re.search(_HOUSE, x) else re.sub(r'\s.*$', '', x) for x in parts)
    if len(kinds) >= 2: verb = '혼재'               # 서로 다른 종류가 섞임
    elif kinds == {'주택'}: verb = '밀집'            # 주택 한 종류가 빽빽함
    else: verb = '형성'                             # 농경지·임야 등 한 종류로 이뤄짐
    return f'{k}: {", ".join(parts)} {verb} {area}'

def _clause(p):
    p = p.strip(' ,.')
    sv = _surr(re.sub(r'\s*(?:임|입니다|이다)\s*$', '', p))
    if sv: return [sv]
    # 'A은/는 B…' 또는 '…교통상황(은) 보통…' → 'A: B'
    m = re.search(r'(?:등\s*으로\s*볼\s*때\s*|고려할\s*때\s*|볼\s*때\s*)?' + _KEY + r'\s*(?:은|는|이|가)?\s*((?:다소|대체로|비교적|매우)?\s*[가-힣]+?)' + _END, p)
    if m:
        k = re.sub(r'\s+', ' ', m.group(1)); v = re.sub(r'(?:하|한|인|시|된|되)$', '', m.group(2).strip())
        head = p[:m.start()].strip(' ,')
        head = re.sub(r'\s*(?:등을?\s*)?(?:고려할|감안할|볼)\s*때.*$', '', head).strip(' ,')
        head = re.sub(r'\s*(?:하고\s*있는|있는|하는)?\s*점?\s*등\s*(?:을|으로)?\s*$', '', head).strip(' ,')
        head = re.sub(r'(소재|위치)(?:하고)?$', r'\1', head)
        return (_clause(head) if head else []) + [f'{k}: {v}']
    m = re.match(r'^([가-힣A-Za-z0-9\s·\'"()]{1,14}?)\s*(?:은|는)\s+(.{1,30}?)' + _END, p)
    if m and not re.search(r'(?:으로|에서|부터)$', m.group(1)):
        return [f'{m.group(1).strip()}: {_tail(m.group(2))}']
    return [_tail(p)]
def _tail(p):
    p = p.strip(' ,.')
    p = re.sub(r'\s*(?:이|가)\s*(?:있는|있음|있습니다)$', ' 있음', p)
    p = re.sub(r'\s*(?:되어|하여|해)\s*있(?:음|습니다|다|는\s*(?:상황|상태))?$', '', p)
    p = re.sub(r'\s*(?:하고|하며)\s*있(?:음|습니다|다)$', '', p)
    p = re.sub(r'\s*(?:하는|한|된)\s*(상황|상태)(?:임|입니다)?$', '', p)
    p = re.sub(r'(가능|불가능|불가|곤란|양호|보통|불편|무난|혼재|형성|소재|접함|인접|용이)(?:하|해|합|됨|됩|임|입)?(?:니다|함|며|고|다)?$', r'\1', p)
    p = re.sub(r'(소재|위치|인접)하여$', r'\1', p)
    p = re.sub(r'(\S+)할\s*수\s*있(?:음|습니다|다)?$', r'\1 가능', p)
    p = re.sub(r'(지대|지역|토지)\s*(?:으로서|로서|으로)$', r'\1', p)
    p = re.sub(r'\s*등이$', ' 등', p)
    p = re.sub(r'\s*(?:이|가)\s*있는\s*', ' 있는 ', p)
    p = re.sub(r'(?<!접)(?<!인접)(?:임|함|됨|음|입니다|합니다|됩니다|습니다)$', '', p)
    p = re.sub(r'\s*등이\s*소재(?:하는|하고)?$', ' 등 소재', p)
    p = re.sub(r'\s+(?:이|가)\s*$', '', p)
    return p.strip(' ,')
LIM = 110
def gaejo(t):
    # 감정서 문장 → 개조식(2026-12-10 사용자 '대중교통 이용: 보통처럼 최대한 개조식 — 줄이 많아 그림이 작게 나옴')
    if not t: return t
    s = re.sub(r'\s+', ' ', str(t)).strip()
    s = re.sub(r'(^|[.。]\s*)[-*•]\s*', r'\1', s)
    s = re.sub(r'\.(?=[가-힣])', '. ', s)
    s = re.sub(r'([동서남북]측)\s*으로\s', r'\1 ', s); s = re.sub(r'\s*내외의\s*', ' ', s); s = re.sub(r'에\s*접(함|하며|하고|해\s*있음)', ' 접함', s)
    s = re.sub(r'^(?:인접\s*)?도로\s*상태\s*(?:대상물건|본건)?\s*', '', s)
    s = re.sub(r'^\s*(?:위치|소재지|위치\s*및\s*주위환경)\s*[:：]\s*', '', s)
    s = re.sub(r'(^|[.,]\s*)본\s*[건거]\s*(?:의\s*)?(?:지목)?\s*[은는]?\s+', r'\1', s)
    s = re.sub(r'\s*에\s*(?:위치|소재)(?:하고|해)\s*있(?:음|습니다)\s*\.?', '.', s)
    s = re.sub(r'\s*에\s*(?:위치|소재)(?:하는|한)\s*(?:부동산|토지|물건)?\s*(?:\([^)]*\))?\s*(?:으로서|로서)\s*,?\s*', '. ', s)
    s = re.sub(r'\s*에\s*(?:위치|소재)(?:하며|하고|하여|해\s*있으며)\s*,?\s*', '. ', s)
    s = re.sub(r'\s*에?\s*(?:위치|소재)(?:하고\s*있음|함|합니다|해\s*있음)?\s*(?=[.,]|$)', '', s)
    s = re.sub(r'(?:제반|일반적인|일반적|전반적인|전반적)\s*', '', s)
    s = re.sub(r'(?:하는|인)\s*바\s*,?\s*', '하는 바, ', s); s = re.sub(r'(?:^|[.,]\s*)(?:또한|그리고|아울러)\s*,?\s*(?=$|[.])', '', s); s = re.sub(r'(?:또한|그리고|아울러)\s*,?\s*$', '', s)
    # 자르는 곳: 마침표, '~하며,' '~이며,' '~고,'(쉼표 붙은 연결만), '바,'
    s = re.sub(r'(?:의\s*)?(?:토지|임야|대지|부동산)?\s*(?:으로서|로서)\s*,\s*', '. ', s)
    parts = re.split(r'(?<=[가-힣0-9)\'"])\s*[.。]\s+|(?<=[가-힣)\'"])\.$|(?<=가능|용이)하고\s+|(?:하며|이며|으며|되며|하고|이고|이나|으나|는\s*바)\s*,\s*|,\s*(?=(?:본건|인근|주위|주변|부근|대중|버스|차량)\S*)', s)
    out = []
    for p in parts:
        if p and p.strip(' ,.'): out += _clause(p)
    out = [re.sub(r'\s{2,}', ' ', x).strip(' ·') for x in out if x]
    r, n = [], 0
    for x in out:   # 칸이 넘치지 않게 항목 단위로 자름(가운데서 끊지 않음)
        if r and n + len(x) + 3 > LIM: break
        r.append(x); n += len(x) + 3
    return ' · '.join(r)

clean_loc = gaejo

def fac_short(df):
    # 도시계획시설 저촉을 '소로3-205호선 저촉(2022-12-29 결정)'처럼 짧게(개조식, 2026-12-10)
    if not df or not df.get('planFac'): return []
    out = []
    for t in df['planFac']:
        for m in re.finditer(r'(?:\((\d{4}-\d{2}-\d{2})\)\s*)?\(?([소중대광]로\s*\d\s*-\s*\d+\s*호선)\)\s*\((저촉|접합|접함|포함)\)', t):
            out.append(f"{re.sub(r'\\s+', '', m.group(2))} {m.group(3)}" + (f'({m.group(1)} 결정)' if m.group(1) else ''))
    return list(dict.fromkeys(out)) or ['도시계획시설 저촉(감정서)']
def org_short(o):
    o = re.sub(r'\(주\)|주식회사|㈜', '', str(o or '기관 미상'))
    o = re.sub(r'(감정평가법인|감정평가사사무소|감정평가)', '', o).strip()
    return o.split()[0] if o.split() else '기관 미상'
def date_dot(d):
    d = re.sub(r'\D', '', str(d or ''))
    return f'{d[:4]}.{d[4:6]}.{d[6:8]}' if len(d) == 8 else (d or '날짜 미상')

def doc_facts(no, lot=None):
    p = docs.get(no)
    if not p: return None
    t = open(p, encoding='utf-8', errors='ignore').read()
    t1 = re.sub(r'[ \t]+', ' ', t)
    f = {'len': len(t), 'path': os.path.relpath(p, D)}
    m = ZONE_RE.findall(t1); f['zone'] = sorted(set(m), key=m.index)[:3] if m else []
    f['flags'] = [k for k in FLAGS if k in t1.replace(' ', '')]
    # 도시계획시설(계획도로·공원 등) 저촉 — 매뉴얼 13-4 22-3(2026-12-10 사용자): 결정일·저촉 면적·집행 계획·수용 보상·잔여지 매수청구
    pf = []
    for m in re.finditer(r'저촉', t1):
        seg = re.sub(r'\s+', ' ', t1[max(0, m.start() - 70):m.end() + 1])
        if re.search(r'[소중대광]로|도시계획시설|공원|녹지|광장|주차장', seg) and not re.search(r'접근도로|규제정도', seg):
            pf.append(seg.strip())
    hs = [re.sub(r'^.*?((?:소로|중로|대로|광로)\s*\d?\s*류?|도시계획시설)', r'\1', x) for x in pf if '호선' in x]
    f['planFac'] = list(dict.fromkeys(hs or [x[-45:] for x in pf]))[:2]
    m = SHAPE_RE.search(t1); f['shape'] = m.group(0).strip() if m else None
    roads = [s.group(0).strip(' :-.') for s in ROAD_RE.finditer(t1)]
    roads = [r for r in roads if not re.search(r'접면도로\s*상황\s*$|접면도로 상태|각지, 2면획지|5\.\s*토지이용', r)]
    f['road'] = list(dict.fromkeys(roads))[:3]
    f['blind'] = bool(re.search(r'맹지', t1))
    f['nocar'] = bool(re.search(r'차량\s*(?:의\s*)?(?:진출입|출입|접근|진입)\s*(?:이\s*)?(?:불가|곤란|어려)', t1))
    # 개별공시지가(원/㎡): '개별공시지가' 표 머리 뒤 30줄 안의 첫 금액(감정서 표 모양이 제각각 → 자동 추출, 확인 필요)
    f['pub'] = None   # 본건 공시지가는 pub_of()로(면적이 같은 줄의 금액)
    f['text'] = t
    m = re.search(r'기준시점[^\n]{0,40}?(\d{4})\s*[.년-]\s*(\d{1,2})\s*[.월-]\s*(\d{1,2})', t1)
    f['basedate'] = f'{m.group(1)}.{int(m.group(2)):02d}.{int(m.group(3)):02d}' if m else None
    f['grave'] = bool(re.search(r'분묘', t1)); f['tower'] = bool(re.search(r'송전|철탑|고압선', t1))
    f['extra'] = bool(re.search(r'제시\s*외', t1)) and not re.search(r'제시\s*외[^\n]{0,30}(없음|해당\s*없)', t1)
    return f

CIRC = re.compile(r'[①-⑳㉠-㉭㈀-㈍]|사례|표준지')
def pub_of(t, area, appr):
    # 감정서에서 본건 개별공시지가(원/㎡) — 본건 면적이 적힌 줄(과 다음 줄)의 금액 중 감정 단가의 8~125%인 것.
    #  사례·표준지 표 줄(①②·㉠㉡ 표시, '사례'·'표준지')은 뺌. 여러 곳에서 나오면 문서 앞쪽에서 처음 나온 값. (2026-12-09 사용자 '여기 있잖아')
    if not t or not area or not appr: return None
    unit = appr / area
    forms = {f'{area:,.0f}', f'{area:.0f}'} if abs(area - round(area)) < 1e-9 else set()
    forms |= {f'{area:,.1f}', f'{area:.1f}', f'{area:,.2f}', f'{area:.2f}', f'{area:g}', f'{area:,.4f}'.rstrip('0').rstrip('.'), f'{area:.4f}'.rstrip('0').rstrip('.')}
    pat = re.compile(r'(?<![\d.,])(' + '|'.join(re.escape(x) for x in sorted(forms, key=len, reverse=True)) + r')(?![\d,]|\.\d)')
    L = t.split('\n'); cnt = {}
    for i, ln in enumerate(L):
        if not pat.search(ln) or CIRC.search(ln): continue
        for ln2 in [ln] + L[i + 1:i + 4] + L[max(0, i - 2):i]:   # 같은 줄 먼저, 표 칸이 줄을 나눠 쓰이면 아래 3줄·위 2줄
            if CIRC.search(ln2): continue
            for n in re.findall(r'(?<![\d.,(])(\d{1,3}(?:,\d{3})+|\d{3,6})(?![\d,]|\.\d|\s*[×xX㎡])', ln2):   # '(4,979× )' 같은 전체 면적은 뺌
                v = int(n.replace(',', ''))
                if v in (round(area), round(appr)) or abs(v - unit) / unit < 0.02: continue
                if 0.08 <= v / unit <= 1.25 and v >= 300: cnt[v] = cnt.get(v, 0) + 1; break
    return next(iter(cnt)) if cnt else None   # 문서 앞쪽(대상토지 개요 표)에서 처음 나온 값

def lot_of(pnu):
    if not pnu or len(pnu) < 19: return None
    m, s = int(pnu[11:15]), int(pnu[15:19])
    return (('산' if pnu[10] == '2' else '') + str(m) + ('' if s == 0 else f'-{s}'))

def market(x, zone=None):
    """시세: 주택은 같은 지번·같은 면적(±3%) 중개거래 최근 24개월 2건 이상·중앙값 ±15% / 땅은 같은 읍면동·같은 지목 실거래 ㎡당 하위 25%·중앙값"""
    pnu = x.get('pnu') or (x.get('detail') or {}).get('pnu') or ''
    code = pnu[:5] or LAWD.get(f"{x.get('sido')}|{x.get('sgg')}", '')
    since = (now - datetime.timedelta(days=730)).strftime('%Y%m')
    if x['track'] == 'A':
        ut = ' '.join(str(v or '') for v in (x.get('usage'), x.get('usageSmall'), x.get('title'), (x.get('detail') or {}).get('buildingName')))
        lot = lot_of(pnu); ar = x.get('buildingArea') or 0
        t = None; rows = []
        for kind in (('apt', 'rh') if '아파트' in ut else ('rh', 'apt')):   # 제목에만 '아파트'가 있거나 종류가 애매하면 다른 쪽 파일도 봄(2026-12-18)
            tk = trades(code, kind)
            if tk is None: continue
            rk = [r for m, v in tk.items() if m >= since for r in v if r[4] == lot and ar and abs(r[1] - ar) / ar <= 0.03 and not r[7]]
            if t is None or (rk and not rows): t, rows = tk, rk
            if rows: break
        if t is None: return {'ok': False, 'why': f'실거래 파일 없음({code})'}
        brk = [r for r in rows if r[8] == '중개거래']
        if len(brk) < 2:   # 넓혀 보기(2026-12-18 사용자 '시세 미확정으로 보류는 별로'): ① 같은 지번 면적 ±15% ㎡당 ② 같은 동 같은 종류 면적 ±20% ㎡당 중개
            emd_ = x.get('emd') or ''
            for where, fn in ((f'같은 지번 면적 ±15%', lambda r: r[4] == lot and ar and abs(r[1] - ar) / ar <= 0.15),
                              (f'{emd_} 같은 종류 면적 ±20%', lambda r: emd_ and (r[9] or '').startswith(emd_) and ar and abs(r[1] - ar) / ar <= 0.20)):
                rr = [r for m, v in t.items() if m >= since for r in v if fn(r) and not r[7] and r[8] == '중개거래' and r[1] > 0]
                if len(rr) >= 3:
                    pm = sorted(r[0] / r[1] for r in rr); q1 = pm[len(pm) // 4]; medv = statistics.median(pm); q3 = pm[(len(pm) * 3) // 4]
                    return {'ok': True, 'est': where, 'low': q1 * ar, 'mid': medv * ar, 'high': q3 * ar, 'n': len(rr), 'rows': rr[:8],
                            'txt': f'[추정] 같은 지번·같은 면적 거래 부족 → {where} 중개 {len(rr)}건 ㎡당 중앙 {medv / 1e4:,.0f}만 × {ar:g}㎡ = {man(medv * ar)}(하위25%~상위25% {man(q1 * ar)}~{man(q3 * ar)})'}
            return {'ok': False, 'why': f'같은 지번·같은 면적(±3%) 중개거래 {len(brk)}건(직거래 포함 {len(rows)}건) — 2건 미만', 'rows': rows[:6]}
        ps = sorted(r[0] for r in brk); medv = statistics.median(ps)
        okp = [p for p in ps if abs(p - medv) / medv <= 0.15]
        if len(okp) < 2: return {'ok': False, 'why': f'중개거래 {len(brk)}건이 중앙값 ±15% 안에 2건 미만', 'rows': brk[:6]}
        return {'ok': True, 'low': min(okp), 'mid': statistics.median(okp), 'high': max(okp), 'n': len(okp),
                'txt': f'같은 지번·같은 면적 중개 {len(okp)}건 {man(min(okp))}~{man(max(okp))}(최근 24개월)', 'rows': brk[:8]}
    t = trades(code, 'land')
    if t is None: return {'ok': False, 'why': f'토지 실거래 파일 없음({code})'}
    dt = x.get('detail') or {}
    jm = dt.get('landCategory') or x.get('usageSmall') or ''
    la = x.get('landArea') or 0; emd = x.get('emd') or ''
    if not la: return {'ok': False, 'why': '면적 없음'}
    # 읍·면은 실거래 동 이름이 '장곡면 상송리'처럼 리까지 붙음 → 주소에서 리를 찾아 같은 리, 3건 미만이면 같은 읍·면
    addr = (dt.get('addressFull') or x.get('title') or '')
    m_ = re.search(re.escape(emd) + r'\s+(\S+리)\b', addr) if emd else None
    ri = f'{emd} {m_.group(1)}' if m_ else None
    def pick(fn): return [(m, r) for m, v in t.items() if m >= since for r in v if fn(r[9] or '') and (r[10] or '')[:1] == jm[:1] and not r[7] and r[1] > 0]
    scopes = []
    if ri: scopes.append((ri, lambda e: e == ri))
    if emd and emd.endswith(('읍', '면')): scopes.append((f'{emd}(같은 읍·면)', lambda e: e == emd or e.startswith(emd + ' ')))
    elif not ri: scopes.append((emd, lambda e: e == emd))
    for where, fn in scopes:   # 좁은 범위(같은 리)부터, 3건이 안 되면 넓힘
        rows0 = pick(fn)
        day = {}
        for m, r in rows0: day[(m, r[3])] = day.get((m, r[3]), 0) + 1
        bulk = max(day.values()) if day else 0
        rows = [r for m, r in rows0 if day[(m, r[3])] < 5]   # 같은 날 같은 동 5건 이상 = 시행사·일괄 매입 → 시세에서 뺌
        nb = len(rows0) - len(rows)
        if zone:   # 용도지역까지 같은 거래만(감정서에서 뽑은 용도지역)
            rows = [r for r in rows if (r[5] or '') == zone]
        if len(rows) >= 3: break
    if not scopes: rows, nb, bulk, where = [], 0, 0, emd
    emd = where or emd
    if len(rows) < 3:   # 시군구 전체 같은 지목(·용도지역)·면적 0.3~3배로 넓힘(2026-12-18 사용자 '시세 미확정으로 보류하는 건 별로')
        rows1 = [r for m, v in t.items() if m >= since for r in v if (r[10] or '')[:1] == jm[:1] and not r[7] and r[1] > 0 and 0.3 * la <= r[1] <= 3 * la and (not zone or (r[5] or '') == zone)]
        day = {}
        for r in rows1: day[(r[3], r[9])] = day.get((r[3], r[9]), 0) + 1
        rows1 = [r for r in rows1 if day[(r[3], r[9])] < 5]
        if len(rows1) >= 5:
            pm = sorted(r[0] / r[1] for r in rows1)
            q1 = pm[len(pm) // 4]; medv = statistics.median(pm); q3 = pm[(len(pm) * 3) // 4]
            return {'ok': True, 'est': '시군구', 'low': q1 * la, 'mid': medv * la, 'high': q3 * la, 'n': len(rows1), 'unit': (q1, medv, q3), 'bulk': 0,
                    'txt': f'[추정] {emd} 거래 {len(rows)}건뿐이라 시군구 전체 지목 {jm}{(" " + zone) if zone else ""}·면적 0.3~3배 실거래 {len(rows1)}건 ㎡당 하위25% {q1 / 1e4:,.1f}만·중앙 {medv / 1e4:,.1f}만·상위25% {q3 / 1e4:,.1f}만 × {la:g}㎡'}
        return {'ok': False, 'why': f'{emd} 지목 {jm or "?"}{(" " + zone) if zone else ""} 실거래 {len(rows)}건 — 3건 미만', 'rows': rows[:6]}
    pm = sorted(r[0] / r[1] for r in rows)
    q1 = pm[len(pm) // 4]; medv = statistics.median(pm); q3 = pm[(len(pm) * 3) // 4]
    return {'ok': True, 'low': q1 * la, 'mid': medv * la, 'high': q3 * la, 'n': len(rows), 'unit': (q1, medv, q3), 'bulk': bulk,
            'txt': f'{emd} 지목 {jm}{(" " + zone) if zone else ""} 실거래 {len(rows)}건 ㎡당 하위25% {q1 / 1e4:,.1f}만·중앙 {medv / 1e4:,.1f}만·상위25% {q3 / 1e4:,.1f}만 × {la:g}㎡'
                   + (f' (같은 날 묶음 거래 {nb}건은 시행사·일괄 매입으로 보고 뺌)' if nb else '')}

def tax_rate(x, jm):
    if x['track'] == 'A': return 0.011, '1.1% 가정(법인·공시가 1억 이하·정비구역 밖·과밀억제권역 중과 아님일 때만 — 공시가 미확인. 아니면 12.4%)'
    if re.match(r'(전|답|과)', jm or ''): return 0.034, '농지 3.4%(법인·개인 같음, 농취증 전제)'
    return 0.046, '토지 4.6%'

def profit(bid, sale, tr, cost):
    cash = bid * (1 + tr) + cost
    pre = sale * (1 - 0.0055) - cash
    return cash, (pre * 0.67 if pre > 0 else pre)

def fmt_profit(v): return (f'{man(v)}' if v >= 0 else f'손실 {man(-v)}')

def nth_of(rows, rounds, r, appr):
    # 몇 번째 입찰인지(2026-12-11 상주 611-10에서 자동판이 '3번째(2회 유찰)'로 틀림 — 수집이 043부터라 앞 회차가 빠짐)
    #  ① 압류재산은 매 회차 감정가의 10%씩 내림 → 최저가 ÷ 감정가가 10% 단위면 (1 − 비율)×10 + 1  ② 목록의 유찰 수(failCount) + 1  ③ 수집된 회차표에서 100% 회차부터 센 순번
    if appr and r.get('minBid'):
        k = (1 - r['minBid'] / appr) * 10
        if abs(k - round(k)) < 0.02 and 0 <= round(k) <= 9: return round(k) + 1
    fc = [x.get('failCount') for x in rows if str(x.get('round')) == str(r.get('round')) and isinstance(x.get('failCount'), int)]
    if fc: return max(fc) + 1
    real = [v for v in rounds if v[1] != '—']
    st = max([i for i, v in enumerate(real) if str(v[3]).strip() == '100%'] or [0])
    idx = next((i for i, v in enumerate(real) if str(v[0]) == str(r['round'])), None)
    return (idx - st + 1) if idx is not None and idx >= st else None

def nfail_of(rows, rounds, cur, appr):
    n = nth_of(rows, rounds, cur, appr)
    return (n - 1) if n else len([v for v in rounds if v[4].startswith('유찰')])

def build(no, rows):
    rows = sorted(rows, key=lambda r: r.get('bidEnd') or '')
    x = next((r for r in rows if r.get('bidEnd', '') >= FRM), rows[-1])
    dt = x.get('detail') or {}
    fl = dt.get('flags') or {}
    jm = dt.get('landCategory') or x.get('usageSmall') or ''
    la = x.get('landArea'); ba = x.get('buildingArea')
    addr = dt.get('addressFull') or x.get('title')
    if ',' in str(dt.get('location') or '') and re.search(r'\d', str(dt.get('location'))): addr = str(dt.get('location')).replace(', ', '·').replace(',', '·')   # 여러 필지면 제목에 모두(창원 서상동 385·386-2)
    area_txt = (f'A={la:g}㎡ ({la / 3.3058:,.1f}평)' if la else '') + (f' · 건물 {ba:g}㎡' if ba and x['track'] != 'B' else '')
    title = f'{addr} (지목 {jm or "미상"}, 면적 {area_txt or "미상"})'
    kind = KIND.get(x.get('propertyTypeName'), x.get('propertyTypeName') or '공매')
    df = doc_facts(no, lot_of(x.get('pnu') or dt.get('pnu') or ''))
    if df and x['track'] != 'A': df['pub'] = pub_of(df.get('text'), x.get('landArea'), x.get('appraisal'))
    if df: df.pop('text', None)
    mk = market(x, (df['zone'][0] if df and len(df['zone']) == 1 else None))
    appr = x.get('appraisal'); mb = x.get('minBid')
    tr, trtxt = tax_rate(x, jm)
    cost = 500_000 if x['track'] != 'A' else 1_500_000
    reviewed = no in REV

    # ── 회차표: 같은 관리번호 목록 행 + 결과 + 입찰정보 이력
    rd = {}
    w = ((watched.get(no) or {}).get('info') or {}).get('history') or []
    for h in w:
        rd[(h['round'], d10(h['openAt']))] = [h['round'], md(d10(h['openAt'])), man(h['minBid']), f'{h["minBid"] / appr * 100:.0f}%' if appr and h.get('minBid') else '—',
                                              h['status'] + (f' {man(h["soldPrice"])}' if h.get('soldPrice') else '')]
    for r in res_by.get(no, []):
        rr = r['result']
        k = (r['round'], d10(rr['openAt']))
        rd[k] = [r['round'], md(d10(rr['openAt'])), man(rr['minBid']), f'{rr["minBid"] / appr * 100:.0f}%' if appr and rr.get('minBid') else '—',
                 rr['status'] + (f' {man(rr["soldPrice"])}·{rr.get("bidders")}명' if rr.get('soldPrice') else '')]
    for r in rows:
        k = (r['round'], d10(r['bidEnd']))
        if not any(kk[0] == r['round'] and abs((datetime.date.fromisoformat(kk[1]) - datetime.date.fromisoformat(k[1])).days) <= 3 for kk in rd if kk[1] and k[1]):
            st = '입찰 진행' if r.get('bidStart', '') <= now.strftime('%Y-%m-%d %H:%M') <= r.get('bidEnd', '') else ('예정' if r.get('bidEnd', '') >= now.strftime('%Y-%m-%d %H:%M') else '미수집')
            rd[k] = [r['round'], md(d10(r['bidEnd'])), man(r['minBid']), f'{r["minBid"] / appr * 100:.0f}%' if appr and r.get('minBid') else '—', st]
    rounds = [v for k, v in sorted(rd.items(), key=lambda kv: kv[0][1])]
    # 빈 회차(번호가 건너뜀)는 상송리 검토서처럼 한 줄로 — '037~042 · 회차 없음(중지·취소·재공고)'(2026-12-10 사용자)
    _rr = []
    for i, v in enumerate(rounds):
        if i and str(rounds[i - 1][0]).isdigit() and str(v[0]).isdigit():
            a_, b_ = int(rounds[i - 1][0]), int(v[0])
            if b_ - a_ > 1:
                _rr.append([f'{a_ + 1:03d}~{b_ - 1:03d}' if b_ - a_ > 2 else f'{a_ + 1:03d}', '—', '—', '—', '없음(중지)'])
        _rr.append(v)
    rounds = _rr
    future = [r for r in rows if (r.get('bidEnd') or '') >= FRM and r.get('minBid')]
    sold_before = [v for v in rounds if v[4].startswith('낙찰')]

    # ── 권리
    rights = dt.get('rights') or []; leases = dt.get('leases') or []; occ = dt.get('occupants') or []
    rdates = [r['date'] for r in rights if r.get('date') and r.get('kind') not in ('위임기관',)]
    base_date = min(rdates) if rdates else None
    risky = []
    for l in leases:
        mi = l.get('moveIn')
        if mi and base_date and mi < base_date: risky.append(l)
        elif mi and not base_date: risky.append(l)
    lease_txt = '; '.join(f'{l.get("kind") or ""} {l.get("tenant") or ""} 보증금 {man(l["deposit"]) if l.get("deposit") else "미상"} 전입 {l.get("moveIn") or "미상"} 확정 {l.get("fixedDate") or "—"} 배분요구 {l.get("claimed") if l.get("claimed") is not None else "미상"}' for l in leases) or '임차인 기록 없음'
    rights_txt = ', '.join(f'{r.get("kind")} {r.get("date") or ""}{(" " + man(r["amount"])) if r.get("amount") else ""}' for r in rights) or '권리 기록 없음'
    txt_all = ' '.join(str(dt.get(k) or '') for k in ('cautions', 'conditions', 'usageStatus', 'location', 'extraNotes', 'survivingRights', 'superficies', 'shareText'))

    problems = []   # 확인된 결함('문제' 칸) — 탈락 사유
    if x.get('share') or fl.get('share'): problems.append((8, '지분 매각 — 공유자 우선매수·단독 처분 불가'))
    if fl.get('survivingRights') or dt.get('survivingRights'): problems.append((6, f'매각으로 소멸하지 않는 권리: {str(dt.get("survivingRights") or "")[:80]}'))
    if fl.get('superficies') or dt.get('superficies'): problems.append((8, f'지상권·법정지상권 관련: {str(dt.get("superficies") or "")[:80]}'))
    if re.search(r'대지권\s*(미등기|없)', txt_all): problems.append((8, '대지권 미등기·없음'))
    if re.search(r'토지\s*(만|제외)|건물\s*(만|제외)', txt_all) and x['track'] != 'P': problems.append((8, '토지·건물 일부만 매각'))
    # 매각에서 빠지는 제시외 건물(남의 건물이 선 땅) — 2026-12-09 사용자 지적(산청 신천리 543-3을 '자동 1차 통과'로 낸 일)
    soft_extra = None
    m_ex = re.search(r'(매각|평가)에서\s*제외되는\s*제시외\s*건물[^.。]{0,25}|제시외\s*건물[^.。]{0,25}(매각|평가)\s*(에서\s*)?제외', txt_all)
    if m_ex:
        if re.search(r'비닐|하우스|컨테이너|천막|가설', m_ex.group(0) + txt_all[m_ex.end():m_ex.end() + 20]):
            soft_extra = '매각에서 빠지는 가설물(비닐하우스·컨테이너 등)이 있음 — 주인과 철거·이전 협의 필요'
        else:
            problems.append((8, '매각에서 빠지는 남의 건물(제시외건물)이 서 있음 — 법정지상권·철거 협상 대상, 빈 땅 시세로 계산할 수 없음'))
    if risky: problems.append((7, f'대항력 가능 임차인 {len(risky)}명(전입이 최선순위 권리 {base_date or "미상"}보다 앞섬) — 배분요구·보증금 확인 전 인수로 봄'))
    if df and df['nocar']: problems.append((14, '감정서: 차량 진입 불가·곤란'))
    if re.search(r'맹지', txt_all) or (df and df['blind'] and not df['road']): problems.append((14, '맹지(원문 문구)'))
    elif df and df['road'] and re.search(r'본건은\s*맹지', ' '.join(df['road'])): problems.append((14, '맹지(감정서 — 본건은 맹지)'))
    elif df and df['road'] and la:   # 감정서 표의 본건 줄(숫자 기호 + 지목 + 이 물건 면적 + 맹지) — A·가 같은 글자 기호는 비교표준지라 뺌(2026-12-31 양평 동오리 185 '2 전 258 묵전 … 맹지'가 조건부로 통과)
        for rt in df['road']:
            for mm in re.finditer(r'(?:^|\s)(\d{1,2})\s+(?:[가-힣]{1,6}\s+)?(?:산?\d+(?:-\d+)?\s+)?(전|답|과수원|과|대|임야|임|잡종지|잡|목장용지|창고용지|공장용지|묘지|묘|공업용)\s+([\d,.]+)\s[^/]{0,30}?맹지|(?:^|\s)(\d{1,2})\s+([\d,.]+)\s+(?:전|답|과|대|임|잡|묘|임야|묘지)\s[^/]{0,20}?맹지', rt):
                try: ar_ = float((mm.group(3) or mm.group(5)).replace(',', ''))
                except ValueError: continue
                if abs(ar_ - la) <= max(1, la * 0.01): problems.append((14, f'맹지(감정서 본건 줄 — 기호 {mm.group(1) or mm.group(4)} {mm.group(2) or ""} {mm.group(3) or mm.group(5)}㎡)')); break
            else: continue
            break

    # ── 34칸
    C = []
    def ck(n, item, st, txt):
        C[:] = [r for r in C if r[0] != n]; C.append([n, item, st, txt])
    court = x.get('court') or ''; req = dt.get('requestOrg') or ''
    ck(1, '물건 종류·처분청', 'ok', f'{kind} — {court}{(" · 위임 " + req) if req else ""}')
    ck(2, '전 회차표', 'ok' if w or res_by.get(no) else 'wait',
       f'목록 {len(rows)}개 회차 행' + (f' + 입찰정보 이력 {len(w)}건' if w else '') + (f' + 결과 {len(res_by.get(no, []))}건' if res_by.get(no) else '') + (' — 지난 회차 결과는 수집 전(온비드 입찰결과로 확인)' if not (w or res_by.get(no)) else ''))
    ck(3, '지난 낙찰·재공매·미납', 'wait' if sold_before else ('ok' if (w or res_by.get(no)) else 'wait'),
       ('지난 낙찰 뒤 다시 나옴: ' + ', '.join(f'{v[0]}회 {v[4]}' for v in sold_before) + ' — 미납·취소 사유 캠코 확인') if sold_before else ('수집된 이력에 낙찰 없음' if (w or res_by.get(no)) else '지난 이력 없음 — 온비드 물건 화면 입찰 이력 확인'))
    ck(4, '입찰 조건', 'wait', f'보증금: 압류재산 최저가 10%(재공매 20% 여부), 그 밖은 공고문 · 대금 납부: 압류재산 매각결정 뒤 3천만 미만 7일·이상 30일, 그 밖은 공고문 · 입찰 방식 {dt.get("bidMethod") or x.get("bidMethod") or "미상"} — 입찰정보 화면으로 확인')
    ck(5, '공매 취소 위험', 'wait', f'배분요구 종기 {dt.get("distributionDeadline") or "미상"} — 체납액·배분요구표는 공매재산명세서(이 클라우드는 PDF 못 받음). 매각결정 전 체납 납부 시 취소')
    ck(6, '공매재산명세서', 'no' if any(p[0] == 6 for p in problems) else ('ok' if dt else 'wait'),
       f'권리: {rights_txt} · 임차: {lease_txt} · 점유: {len(occ)}건' + (f' · 유의: {str(dt.get("cautions"))[:120]}' if dt.get('cautions') else '') + ('' if dt else ' — 온비드 원문 없음'))
    ck(7, '대항력·인수 금액', 'no' if risky else ('ok' if dt else 'wait'),
       (f'최선순위 권리 {base_date} · ' if base_date else '') + (f'대항력 가능 {len(risky)}명: ' + '; '.join(f'{l.get("tenant")} 전입 {l.get("moveIn")} 보증금 {man(l["deposit"]) if l.get("deposit") else "미상"}' for l in risky) if risky else ('인수 0원(명세서 요약 기준)' if dt else '원문 없음')))
    p8 = [p[1] for p in problems if p[0] == 8]
    ck(8, '확약·무잉여·지분·제시외·지상권', 'no' if p8 else ('wait' if (soft_extra or (df and df['extra'])) else 'ok'),
       '; '.join(p8) if p8 else (soft_extra or ('감정서에 제시외 물건 언급 — 매각 포함 여부 확인' if (df and df['extra']) else '지분 아님 · 지상권·소멸 안 되는 권리 표시 없음(목록 요약)')))
    ck(9, '공고문 조건', 'na' if x.get('propertyTypeName') == '압류재산' else 'wait',
       '압류재산 — 국세징수법 공매(별도 공고 조건 없음)' if x.get('propertyTypeName') == '압류재산' else f'{kind}: 공고문(매수자 부담 — 말소비·관리비·부가세·명도·토지거래허가) 확인 필요 · 조건: {str(dt.get("conditions") or "없음")[:120]}')
    ck(10, '등기부', 'wait', '입찰 직전 열람(말소사항 포함, 1,100원) — 명세서와 같은지, 앞선 가처분·가등기')
    gap = re.search(r'공부상\s*지목[^\n]{0,40}', txt_all)
    ck(11, '용도·면적', 'wait' if gap else 'ok', (gap.group(0) if gap else f'지목 {jm or "미상"} · {area_txt}') + (' · 지분 ' + str(dt.get('shareText')) if dt.get('shareText') else ''))
    ck(12, '감정서', 'ok' if df else 'wait',
       (f'감정 {man(appr)} ({dt.get("appraisalOrg") or "기관 미상"}, {dt.get("appraisalDate") or "날짜 미상"}) · 글자 {df["len"]:,}자 자동 판독' + (f' · 기준시점 {df["basedate"]}' if df.get('basedate') else '')) if df else f'감정 {man(appr)} — 감정서 글자 없음(PDF가 그림이거나 미수집)')
    ck(13, '주변 필지(연속지적)', 'wait', '연속지적·맞닿은 필지 지목 — 이 클라우드는 브이월드에 못 닿음(공부 받기 data-gongbu 또는 디스코)')
    if any(p[0] == 14 for p in problems):
        ck(14, '실제 진입로', 'no', '; '.join(p[1] for p in problems if p[0] == 14))
    else:
        rtxt = ' / '.join(df['road']) if df and df['road'] else ''
        ck(14, '실제 진입로', 'wait', (f'감정서: {rtxt[:160]}' if rtxt else '감정서에서 접면 도로 문구를 못 찾음') + ' — 지적 도로와 맞닿는지·현황 길 소유는 미확인')
    ck(15, '형상·지세', 'ok' if (df and df['shape']) else 'wait', (df['shape'] if df and df['shape'] else '감정서 문구 없음') + (f' · 현황: {str(dt.get("usageStatus"))[:80]}' if dt.get('usageStatus') else ''))
    ck(16, '점유·명도', 'wait' if occ or leases else 'ok' if dt else 'wait',
       (f'점유 {len(occ)}건·임차 {len(leases)}건 — 인도명령 없음(협의·명도소송)' if occ or leases else '점유·임차 기록 없음(현장 확인 전)') + (f' · {str(dt.get("deliveryDuty"))} 명도 책임' if dt.get('deliveryDuty') else ''))
    sp = [k for k, v in (('분묘', df and df['grave']), ('송전선', df and df['tower'])) if v]
    ck(17, '남의 권리(분묘·송전·경작·통행)', 'wait', ('감정서 언급: ' + '·'.join(sp) + ' — ' if sp else '') + '위성·현장 확인 전')
    zl = ', '.join(df['zone']) if df and df['zone'] else '미상'
    ck(18, '토지이용계획', 'ok' if df and df['zone'] and not df.get('planFac') else 'wait', f'용도지역(감정서 자동 추출): {zl}' + (f' · 언급된 규제: {", ".join(df["flags"])}' if df and df['flags'] else '') + (f' · 도시계획시설 저촉(감정서): {" / ".join(df["planFac"])} — 결정일·결정 사유·저촉 면적·남는 땅 모양·집행 계획 확인(수용 보상·잔여지 매수청구 가능성), 노선 수혜 필지는 경계 계산으로, 띠 모양 통로 필지면 사실상 사도(보상 1/3) — 매뉴얼 13-4 22-3' if df and df.get('planFac') else '') + ' — 토지이음으로 확인')
    farm = bool(re.match(r'(전|답|과)', jm or ''))
    ck(19, '농취증', 'wait' if farm else 'na', ('농지 — 농취증(도시지역 주거·상업·공업지역이면 불필요), 매각결정 전 제출·심의 기간 확인 · 법인(농업법인 아님) 취득 불가 → 개인 명의' + (f' · {la:g}㎡ — 주말·체험영농은 세대 합산 1,000㎡ 미만만(넘으면 농업인 자격·영농계획서 필요, 농업진흥지역은 주말·체험영농 불가)' if (la or 0) >= 500 else ' · 주말·체험영농은 세대 합산 1,000㎡ 미만, 농업진흥지역 불가')) if farm else '농지 아님')
    ck(20, '건축·분할', 'wait' if x['track'] != 'A' else 'na', '접도 기준·조례 도로 지정 — 시군 건축과' if x['track'] != 'A' else '집합건물')
    ck(21, '이용 여건', 'wait', '물·하수·전기·꺼리는 시설·재해 — 사진·위성·현장')
    ck(22, '토지거래허가·부가세·관리비', 'ok' if x.get('propertyTypeName') == '압류재산' else 'wait',
       '압류재산 공매 — 토지거래허가 면제, 부가세 없음(일반)' + (' · 관리비 공용부분 3년 승계' if x['track'] == 'A' else '') if x.get('propertyTypeName') == '압류재산' else '신탁·파산·국공유 — 토지거래허가·부가세·관리비 전액 여부 공고문 확인')
    pubv = df['pub'] if df else None
    ck(23, '공시가·취득세·명의', 'wait' if x['track'] == 'A' or not pubv else 'ok',
       (f'개별공시지가 ㎡당 {pubv:,}원(감정서 본건 줄에서 읽음) × {la:g}㎡ = {man(pubv * la)}' if pubv and la and x['track'] != 'A' else '공시가 미확인(이 클라우드는 공시가 조회 불가)') + f' · 취득세 {trtxt}')
    _la = x.get('landArea') or 0   # 공시지가 합(땅) — 시세 추정과 '후보 등급'에 같이 씀
    _pub = (pubv * _la) if pubv and _la and x['track'] != 'A' else None
    if not _pub:
        _g = gb_of(x)
        if _g and x['track'] != 'A':
            try: _pub = sum(float((t.get('토지특성') or [{}])[-1].get('pblntfPclnd') or 0) * float(t.get('area_m2') or 0) for t in _g.get('targets') or []) or None
            except Exception: _pub = None
    if not mk['ok']:   # 실거래가 모자라도 보류로 빼지 않고 공시지가·감정가로 추정(신뢰 낮음 표시)
        if _pub or appr:
            mid = (_pub * 1.4) if _pub else appr * 0.8
            if _pub and appr: mid = min(mid, appr)
            mk = {'ok': True, 'est': '공시지가', 'low': mid * 0.75, 'mid': mid, 'high': mid * 1.2, 'n': 0, 'rows': mk.get('rows'),
                  'txt': f"[추정] 실거래 부족({mk['why']}) → " + (f'공시지가 합 {man(_pub)} × 1.4(현실화율 약 70% 가정)' if _pub else f'감정가 {man(appr)} × 0.8') + (f', 감정가 {man(appr)} 넘지 않게' if _pub and appr else '') + f' = 중심 {man(mid)}(하단 × 0.75·상단 × 1.2)'}
    ck(24, '시세', ('wait' if mk.get('est') else 'ok') if mk['ok'] else 'wait', mk['txt'] if mk['ok'] else f'시세 미확정 — {mk["why"]}')
    cur = future[0] if future else x
    if not cur.get('minBid'): cur = dict(cur, minBid=0)
    cash0, _ = profit(cur['minBid'] + 10000, 0, tr, cost)
    ck(25, '비용·필요 현금', 'ok', f'{cur["round"]}회차 최저 {man(cur["minBid"])}+1만 → 필요 현금 약 {man(cash0)}(취득세 {tr * 100:.1f}%·부대 {man(cost)}) · 보증금 약 {man(cur["minBid"] * 0.1)}')

    # 수익표: 시세가 있으면 하단·중심·상단, 없으면 가정 매도가(공시지가·감정 70%·감정가)
    if problems:
        sales = []
        basis = '확인된 결함이 있어 수익을 계산하지 않음(제외 물건)'
    elif mk['ok']:
        sales = [('시세 하단×0.93', mk['low'] * 0.93), ('시세 중심', mk['mid']), ('시세 상단', mk['high'])]
        basis = '매도가 = 실거래 기준'
    else:
        sales = []
        if pubv and la and x['track'] != 'A': sales.append(('공시지가', pubv * la))
        if appr: sales += [('감정 70%', appr * 0.7), ('감정가', appr)]
        basis = '시세 미확정 → 가정 매도가(공시지가·감정 70%·감정가) — 판단 근거로 쓰지 말 것'
    head = ['회차', '마감', '입찰가', '필요 현금', '세후 (' + ' / '.join(s[0] for s in sales) + ')' if sales else '세후', '판단']
    prow = []; best = None
    for r in future[:6]:
        bid = r['minBid'] + 10000
        cash, _ = profit(bid, 0, tr, cost)
        outs = [profit(bid, s[1], tr, cost)[1] for s in sales]
        mark = ''
        if outs:
            low = outs[0]
            mark = '세후 500만 이상(하단)' if low >= 5_000_000 else ('손실 가능' if low < 0 else '하단 500만 미만')
            if best is None and low >= 5_000_000 and cash <= 50_000_000: best = (r, bid, cash, outs)
        prow.append([r['round'], md(d10(r['bidEnd'])), man(bid), man(cash), ' / '.join(fmt_profit(v) for v in outs) if outs else '—', mark])
    be = None
    if future:
        bid = future[0]['minBid'] + 10000
        be = (bid * (1 + tr) + cost) / (1 - 0.0055)
    ck(26, '세후 수익표', 'ok' if mk['ok'] else 'wait', (f'{basis} · 손익분기 매도가(첫 회차) 약 {man(be)}' if be else basis))
    ck(27, '세금 심화', 'wait', '법인 세후 = 세전×0.67(법인세·지방세·비사업용 토지·주택 추가세 포함 어림) — 결손금·같은 해 양도·주택 수 따로')
    ratio = (cur['minBid'] / appr) if appr else None
    nfail = nfail_of(rows, rounds, cur, appr)
    pred = ('유찰 가능성 큼' if ratio and ratio > 0.7 else '낙찰 가능' if ratio and ratio <= 0.4 else '모름') if ratio else '감정가 없음 — 모름'
    ck(28, '예상 낙찰가·경쟁', 'wait', f'유찰 {nfail}회(수집 이력) · 지금 최저가 감정 대비 {ratio * 100:.0f}% → {pred}(자동 어림)' if ratio else f'유찰 {nfail}회 · {pred}')
    ck(29, '회차 전략', 'wait' if not best else 'ok', (f'세후 하단 500만 넘는 첫 회차 {best[0]["round"]}({md(d10(best[0]["bidEnd"]))}) — 사람 검토 전' if best else '진입 회차 못 정함(시세 미확정이거나 수익 미달)'))
    ck(30, '독립 반박', 'wait', '자동 검토서 — 독립 반박 안 함')
    ck(31, '판정', 'ok', '자동 1차 판정(아래) — 사람 검토로 바뀔 수 있음')
    ck(32, '출구', 'wait', '누가 살까(이웃·시행사·실수요)·매도 채널·기간 — 사람 검토')
    ck(33, '위치·거리', 'wait', f'{dt.get("location") or x.get("address")}'[:150] + ' — 석남동·장심리 거리는 지도로')
    ck(34, '원문 목록', 'ok', '온비드 목록·원문 요약(data-onbid) · ' + (f'감정서 글자 {df["path"]}' if df else '감정서 글자 없음') + (' · 실거래 trades' if mk.get('rows') or mk['ok'] else ''))

    # ── 계획도로 노선 수혜·통로 의심·개발 징후·마지막 회차(2026-12-16 사용자 '기본 소책자에 검토로 반영해야지' — 매뉴얼 13-4 22-3, 상주 신봉동 611-10 사례)
    longhold = False
    for r in planroads_of(x):
        if r.get('관계') != '저촉': continue
        agg = r.get('집계') or {}; pct = (r.get('대상_편입_비율') or 0) * 100
        lst = lambda k: ', '.join(agg.get(k) or []) or '없음'
        old = next((c[3] for c in C if c[0] == 18), '')
        ck(18, '토지이용계획', 'wait', (old + ' ‖ ' if old else '') + f"[노선 계산] {r.get('이름')} — 이 땅 편입 약 {r.get('대상_편입_m2')}㎡({pct:.0f}%) · 노선 주변: 맹지 해소 {lst('맹지 해소')} / 길 나도 맹지 {lst('길 나도 맹지')} / 세로(불)→새 길 {lst('세로(불)→새 길')} / 이미 길 있음 {len(agg.get('이미 길 있음(새 길에도 닿음)') or [])}필지" + (f" · 모서리로만 닿음 {', '.join(r.get('모서리') or [])}" if r.get('모서리') else '') + ' — 맹지 해소 필지가 적거나 노선 반대쪽 끝으로도 나갈 수 있으면 이 땅은 꼭 필요한 땅이 아님')
        sig = r.get('징후') or []
        ck(32, '출구', 'wait', f"계획도로 저촉 땅 — 출구는 집행 때 보상(편입 {pct:.0f}%) 또는 뒤쪽 땅 개발자 매입 · 개발 징후(노선 주변 3년 안 매매·법인·신탁): {'; '.join(sig[:6]) if sig else '없음'}")
        if pct >= 60 and df and re.search(r'세장|띠|대상', str(df.get('shape') or '')):
            old14 = next((c[3] for c in C if c[0] == 14), '')
            ck(14, '실제 진입로', 'wait', (old14 + ' ‖ ' if old14 else '') + '띠 모양 땅을 노선이 따라감 — 분할 때 남긴 통로(사실상 사도) 의심: 감정서 사진이 이웃 건물 사이 통로·주차면 사용료·통행 차단·이웃 매도 출구 없음(배타적 사용·수익권 포기, 대법원 2019.1.24. 전원합의체), 보상은 인근 토지 평가액의 1/3 이내(토지보상법 시행규칙 제26조)')
            longhold = True
        if not agg.get('맹지 해소') or pct >= 60: longhold = True
    gb_odd, gb_conds = [], []
    GB_F = fill_checks(C, ck, x, dt, cur, rows, gb_of(x), (watched.get(no) or {}).get('info'), None, gb_odd, gb_conds)
    if GB_F and GB_F.get('blind') and x['track'] != 'A' and not any(p[0] == 14 for p in problems):
        problems.append((14, '지적상 맹지(공부 — 2m 넘게 닿은 도로 없음' + (', 구거만 닿음' if GB_F.get('ditch') else '') + ')'))
    _rn = lambda r: int(re.sub(r'\D', '', str(r.get('round') or '0')) or 0)
    last = cur.get('bidEnd') and all((r.get('bidEnd') or '') <= (cur.get('bidEnd') or '') for r in rows) and _rn(cur) >= max(_rn(r) for r in rows)   # 같은 날 여러 회차면 번호가 가장 큰 회차만 마지막
    if last:
        old2 = next((c[3] for c in C if c[0] == 2), '')
        ck(2, '전 회차표', next((c[2] for c in C if c[0] == 2), 'wait'), old2 + f" · 이번 {cur.get('round')}회차가 마지막 게시 회차 — 유찰되면 다음 회차 없음" + ('(세무서가 새 공매예정가격으로 재공고하거나 공매 중지, 국세징수법 제87조②)' if x.get('propertyTypeName') == '압류재산' else '(다시 공고할지는 처분청 판단)'))
    if longhold:
        old29 = next((c[3] for c in C if c[0] == 29), '')
        ck(29, '회차 전략', 'wait', old29 + ' · 장기 보관용(보상만 기다림) — 입찰은 져도 되는 값(최저가+1만), 경쟁을 따라가지 않음' + (' · 마지막 회차' if last else ''))

    # ── 이상 신호(사용자 2026-10-25: '유찰 횟수가 많거나 수익률이 500% 이상이면 문제가 있다고 보는 시각') — 2026-12-11 상주 611-10(9회 유찰·감정가 10%, 실제는 이웃 통로)을 자동판이 세후 8,200만으로 냄
    odd = []
    if nfail >= 5: odd.append(f'유찰 {nfail}회')
    odd += gb_odd
    if best and best[2] and best[3][0] >= best[2] * 5: odd.append(f'세후가 필요 현금의 {best[3][0] / best[2]:.0f}배')
    if odd and not problems and mk['ok'] and best:
        ck(24, '시세', 'wait', f'이상 신호({" · ".join(odd)}) — 실거래 시세를 그대로 믿지 않음. 숨은 결함(통로·도로 저촉·분묘·지분·건물 등) 확인 전 시세 미확정 · 참고: {mk["txt"]}'[:300])
        best_odd, best = best, None
    else: best_odd = None
    # 주택: 실거래 시세가 감정가보다 높으면(서울 아파트는 감정 뒤 시세가 올라 자주 생김 — 2026-12-18 사용자) 수익 미달·후보 C로 묻지 않음
    prem = None
    if x['track'] == 'A' and mk.get('ok') and appr and mk.get('est') != '공시지가':
        r_ = mk['mid'] / appr
        if r_ >= (1.15 if mk.get('est') else 1.05): prem = r_
    # ── 판정
    if problems:
        verdict = '제외 — ' + problems[0][1][:40]
        why = '확인된 결함: ' + ' / '.join(p[1] for p in problems) + '. (자동 판독 — 원문 문구로 걸렀으니 억울한 탈락이면 사람 검토로 되살림)'
    elif mk['ok'] and best:
        verdict = f'조건부 — 자동 1차 통과{"(시세 추정)" if mk.get("est") else ""}, {best[0]["round"]}회차 {md(d10(best[0]["bidEnd"]))}'
        why = (f'시세 추정({mk["est"]} 기준 — 실거래 부족)으로 ' if mk.get('est') else '시세가 확정되고 ') + f'{best[0]["round"]}회차 입찰가 {man(best[1])}에 세후 하단 {man(best[3][0])} — 사람 검토(권리·진입로·출구)와 독립 반박 전'
    elif best_odd:
        verdict = f'보류 — 이상 신호({" · ".join(odd)})'
        why = f'실거래로 계산하면 {best_odd[0]["round"]}회차 {man(best_odd[1])}에 세후 하단 {man(best_odd[3][0])}이지만, 이렇게 싸게 남아 있는 데는 이유가 있다고 봄 — 원문(감정서 사진·요항표·공법상 제한)·현장으로 결함을 찾은 뒤에 시세를 정함. 사람 검토 우선 대상.'
    elif prem:
        verdict = f'후보 A — 시세가 감정가보다 높음(시세 중앙 = 감정가의 {prem * 100:.0f}%, {nfail}회 유찰' + (' · 최초' if nfail == 0 else '') + ')'
        why = f'{mk["txt"]} — 감정 시점보다 시세가 올라 최저가가 시세보다 낮음. 비용·세금 넣은 수익표로는 조건 미달이어도 빼지 않음. 최근 3개월 같은 단지·같은 평형 호가와 거래로 시세부터 다시 확인.'
    elif mk['ok'] and not mk.get('est'):
        verdict = '보류 — 시세 대비 수익 미달(지금 회차)'
        why = f'{mk["txt"]} 기준 남은 회차 중 세후 하단 500만·현금 5,000만 조건을 넘는 회차 없음'
    else:   # 시세 근거가 약하면 빼지 않고 '후보'로 남겨 싼 정도로 등급(2026-12-18 사용자 '좋은 것도 시세 자료 없다고 빼면 뭘로 골라')
        mb = cur['minBid'] or 0
        rp = (mb / _pub) if _pub and mb else None          # 최저가 ÷ 공시지가 합
        ra = (mb / appr) if appr and mb else None           # 최저가 ÷ 감정가
        _mb0 = max([r.get('minBid') or 0 for r in rows] + [0])   # 감정가도 없으면 지금까지 가장 높았던 최저가(대개 최초)와 견줌 — 유찰될수록 등급이 오름(2026-12-18 사용자 '유찰이 많아져도 못 보는 건 별로')
        r0 = (mb / _mb0) if not ra and _mb0 and mb and _mb0 > mb else None
        ra2 = ra if ra is not None else r0
        g = 'A' if (rp is not None and rp <= 1.0) or (ra2 is not None and ra2 <= 0.5) or nfail >= 6 else 'B' if (rp is not None and rp <= 1.5) or (ra2 is not None and ra2 <= 0.7) or nfail >= 3 else 'C'
        gtxt = ' · '.join(t for t in ((f'공시지가 합의 {rp * 100:.0f}%' if rp else ''), (f'감정가의 {ra * 100:.0f}%' if ra else ''), (f'처음 최저가의 {r0 * 100:.0f}%' if r0 else '')) if t) or '비교 근거 없음'
        verdict = f'후보 {g} — 시세 확인 필요(최저가 {gtxt}, {nfail}회 유찰' + (' · 이상 신호 — 결함 먼저' if nfail >= 5 else ' · 최초 — 시세가 먼저' if nfail == 0 else '') + ')'
        why = (f'실거래가 모자라 시세를 추정({mk["txt"][:120]})했으니 수익 계산으로 빼지 않음. ' if mk.get('ok') else f'{mk.get("why", "시세 근거 없음")} — 수익 계산 못 함. ') + \
              f'싼 정도로 등급: A = 최저가가 공시지가 합 이하 또는 감정가(없으면 처음 최저가) 50% 이하 또는 유찰 6회 이상, B = 공시지가 1.5배·감정가 70% 이하 또는 유찰 3회 이상, C = 그 밖 — 유찰될 때마다 다시 매겨 올라감. 지금 {gtxt} → {g}. A부터 사람이 시세(같은 리 거래·중개사 문의)를 확인해 고름.'
    if reviewed: why += ' ※ 사람 검토 기록 있음(review·judge 파일) — 그쪽 결론이 우선.'

    conds = []
    def cond(chks, what, ask, then):
        chks = [c for c in chks if any(r[0] == c and r[2] in ('wait', 'no') for r in C)]
        if chks: conds.append({'check': chks, 'what': what, 'ask': ask, 'then': then})
    cond([24, 26, 28, 29], '시세', '같은 건물·같은 평형 중개 실거래(국토부 실거래가·호갱노노·디스코), 땅은 같은 리 같은 지목·도로 조건 거래', '시세 하단×0.93 매도에도 세후 500만이면 입찰 후보')
    cond([23], '공시가', '부동산공시가격알리미(주택)·토지이음(공시지가)', '주택 공시가 1억 초과·정비구역이면 취득세 12.4% → 수익표 다시')
    cond([4, 5, 6, 9, 22], '공고문·명세서·입찰 조건', f'온비드 관리번호 {no} → 공매재산명세서·공고문·입찰정보(보증금·대금 기한)', '인수 금액·매수자 부담이 나오면 비용에 넣음')
    cond([2, 3, 28], '지난 회차·낙찰', f'온비드 {no} 입찰 이력', '낙찰 뒤 미납 재공매면 사유 확인 전 상한을 낮춤')
    cond([7, 16], '점유·임차인', '전입세대열람·현장', '대항력 임차인이 보증금 미배분이면 인수 → 제외')
    cond([8, 11, 12], '감정서 원문', '온비드 감정평가서 PDF(요항표·사진)', '제시외·공부 차이가 있으면 비용·위험 반영')
    conds.extend(gb_conds)
    if any(r.get('관계') == '저촉' for r in planroads_of(x)):
        cond([18, 32], '계획도로 집행·맹지 해소 요청', '시군 도시과 — 단계별 집행계획, 결정 사유(맹지 해소 요청이면 요청 필지), 노선 주변 개발행위허가·실시계획 신청', '집행 계획·개발 움직임 없으면 장기 보관용(최저가+1만)으로만')
        cond([14], '통로 여부', '시군 건축과 — 이 땅이 이웃 건물 허가 때 건축법 도로로 지정·공고됐는지', '지정·통로면 사용료·이웃 매도 출구 없음, 보상만')
    cond([13, 14, 15, 17, 20, 21, 33], '현장·지도', '디스코·토지이음·로드뷰(지적 도로 맞닿음, 현황 길 소유, 분묘·송전선)', '지적상 맹지·차량 진입 불가면 제외')
    cond([18, 19], '토지이용계획·농취증', '토지이음 · 농지면 시군 농지 부서(매각결정 전 발급 가능 여부)', '진흥지역·면적 미달이면 농취증 불가 → 제외')
    if df and df.get('planFac'):
        cond([18, 20, 32], '도시계획시설 저촉(계획도로 등)', '토지이음 지도(저촉 위치·면적) · 시군 도시계획과(연차별 집행 계획, 이웃 보상 협의 시작 여부)', '절반 넘게 걸치고 집행 계획 없음 → 보류(20년 실효까지 묶임) / 몇 년 안 집행 → 걸친 부분 보상(제한 없는 상태로 평가) + 남는 땅이 못 쓸 모양이면 잔여지 매수청구까지 출구로')
    cond([10], '등기부', '인터넷등기소(입찰 직전)', '명세서에 없는 가처분·가등기면 제외')
    cond([27, 30, 32], '사람 검토', '독립 반박·출구·세금 심화', '견디면 조건부 → 입찰')
    if problems:
        for p in problems:
            if not any(p[0] in c['check'] for c in conds):
                conds.append({'check': [p[0]], 'what': '결함 다시 보기', 'ask': '원문 확인', 'then': '결함이 아니면 되살림'})

    ent_r = best[0] if best else cur
    bid = (best[1] if best else cur['minBid'] + 10000)
    def nth_txt(r):  # 상송리 검토서 표기(사용자 '최초 → 1회 유찰 → 2회 유찰') — nth_of
        n = nth_of(rows, rounds, r, appr)
        dd = d10(r['bidEnd']); wd = '월화수목금토일'[datetime.date.fromisoformat(dd).weekday()] if dd else ''
        when = f'{md(dd)}({wd}) {int(r["bidEnd"][11:13])}시' if dd and r['bidEnd'][11:13].isdigit() else md(dd)
        return (f'{n}번째 입찰({n - 1}회 유찰) · ' if n and n > 1 else ('최초 입찰 · ' if n == 1 else '')) + when
    entry = {'회차·마감': nth_txt(ent_r), '입찰가': f'{man(bid)} (최저+1만, 자동)',
             '명의': '법인 가정' + (' — 농지면 법인 취득 제한 확인' if farm else ''), '입찰보증금': f'{man(ent_r["minBid"] * 0.1)} (최저가 10% 가정)',
             '필요 현금': f'약 {man(profit(bid, 0, tr, cost)[0])}', '대금 납부': '압류재산 매각결정 뒤 7일(3천만 미만)·30일 / 그 밖 공고문'}
    sp_rows = []
    if future:
        b0 = future[0]['minBid'] + 10000
        for s in sales: sp_rows.append([f'{s[0]} {man(s[1])}', fmt_profit(profit(b0, s[1], tr, cost)[1])])
    exits = ['자동 검토서 — 출구는 사람 검토에서', f'취득세 {trtxt}', '세후 = (매도가 − 중개 0.55% − 필요 현금) × 0.67']
    if mk['ok'] and mk.get('bulk', 0) >= 5: exits.insert(0, '같은 날 묶음 거래(시행사 매입 가능) — 사업 구역 안이면 시행사가 출구, 밖이면 일반 매도')
    src = [f'data-onbid items.json {x["id"]} (목록·원문 요약, 수집 {x.get("lastSeen")})']
    if df: src.append(f'감정서 글자 {df["path"]} (자동 판독)')
    if w: src.append('data-onbid watched.json 입찰정보 이력')
    if res_by.get(no): src.append('data-onbid results.json')
    if mk['ok'] or mk.get('rows'): src.append('국토부 실거래(data-onbid trades)')
    src.append('지도·사진·연속지적·공시가: 이 클라우드에서 못 받음(온비드·브이월드·공시가 사이트 접속 불가)')

    m_ri = re.search(re.escape(x.get('emd') or '@@') + r'\s+(\S+리)\b', addr or '')
    # 파일 이름 = 관리번호 + 시·도부터 지번까지 전체 주소 + 검토서(2026-12-09 사용자 'A3 소책자 만들 때 지역을 다 써 줘, 어딘지 헷갈려')
    fname = re.sub(r'[^\w가-힣 .-]', ' ', f'{no} {x.get("sido") or ""} {x.get("sgg") or ""} {x.get("emd") or ""} {m_ri.group(1) if m_ri else ""} {lot_of(x.get("pnu") or "") or ""} 검토서').strip()
    fname = re.sub(r'\s+', ' ', fname)
    dj = {
        'file': fname, 'title': title, 'kind': kind + ' · 자동 검토서', 'id': no, 'date': TODAY,
        'verdict': verdict, 'why': why, 'entry': entry,
        'summary_profit': {'head': ['매도가', f'세후({future[0]["round"]}회차)' if future else '세후'], 'rows': sp_rows,
                           'note': basis},
        'conditions': conds,
        'prediction': f'{cur["round"]}회차({md(d10(cur["bidEnd"]))}): {pred} — 자동 어림(유찰 {nfail}회, 최저가 감정 대비 {ratio * 100:.0f}%)' if ratio else f'{pred}',
        'card': {
            '종류': re.sub(r'한국자산관리공사', '캠코', f'{kind} · {court}' + (f' · 위임 {req}' if req else '')),
            '위치': gaejo(str(dt.get('location') or x.get('address')))[:110],
            '지목': f'{jm or "미상"}' + (f' ({gap.group(0)[:40]})' if gap else ''),
            '면적': area_txt or '미상',
            '용도지역·지구': ' · '.join([zl] + (df['flags'][:5] if df and df['flags'] else []) + fac_short(df)),
            '건폐율·용적률': '미확인(시군 계획 조례)',
            '이용 현황': gaejo(str(dt.get('usageStatus') or '미상'))[:110],
            '형상·지세': (gaejo(df['shape']) if df and df['shape'] else '미상'),
            '접면 도로': (' · '.join(dict.fromkeys(gaejo(r) for r in df['road'] if not re.search(r'\d{1,3},\d{3}|비교표준지|격차|접근도로의\s*상태|가로조건', r)))[:110] or '감정서에 없음') if df and df['road'] else '감정서에 없음',
            '교통': (next((gaejo(t.strip(' -')) for t in re.split(r'[\n.]', str(dt.get('location') or '')) if re.search(r'교통|버스|차량', t)), '감정서에 없음') + ' · 거리 미확인'),
            '감정가·공시지가': (f'감정 {won(appr)}' + (f'({org_short(dt.get("appraisalOrg"))}, {date_dot(dt.get("appraisalDate"))}' + (f', ㎡당 {man(appr / la)}' if la else '') + ')') if appr else '감정가 없음')
                         + (f' · 공시지가 ㎡당 {pubv:,}원(합 {man(pubv * la)})' if pubv and la and x['track'] != 'A' else ' · 공시지가 미확인'),
            '과거 매매 연혁': (' → '.join(f'{v[1]} {v[0]}회차 {v[4]}' for v in sold_before) or '기록 없음(디스코·등기부 확인)'),
        },
        'card_pairs': [['종류', '위치'], ['이용 현황', '형상·지세']],
        'rounds': rounds,
        'rounds_note': f'목록 행·결과·입찰정보 이력을 합침(자동). 지난 회차 결과가 비면 온비드 입찰 이력 확인.',
        'sources': src,
        'checks': C,
        'first_judgment': ('제외 — ' + ' / '.join(p[1] for p in problems)) if problems else '대상 — 원문 요약에서 제외할 결함(지분·소멸 안 되는 권리·지상권·대항력·맹지·차량 진입 불가)을 못 찾음. 남음 칸은 사람 확인.',
        'profit_table': {'basis': f'법인 · 세후 = 세전×0.67 · 취득세 {tr * 100:.1f}% · 부대 {man(cost)} · {basis}', 'head': head, 'rows': prow,
                         'decision': (f'{best[0]["round"]}회차가 세후 하단 500만·현금 5,000만 안에 드는 첫 회차' if best else ('시세 미확정 — 진입 회차를 정하지 않음' if not mk['ok'] else '남은 회차 모두 조건 미달'))},
        'exit': exits,
        'maps': [{'img': '', 'cap': '위치도·지적도 — 이 클라우드는 온비드·브이월드에 못 닿아 그림 없음(감정서 PDF 위치도 참고)'}],
        'photos': [{'img': '', 'cap': '현장 사진 — 온비드 물건 화면'}],
        'photo_note': '자동 검토서',
        'entry_round': ent_r['round'],
        '_meta': {'track': x['track'], 'bidEnd': cur['bidEnd'], 'minBid': cur['minBid'], 'appraisal': appr, 'market': mk['ok'], 'problems': len(problems), 'reviewed': reviewed,
                  'addr': addr, 'jimok': jm, 'area': la or ba, 'verdict': verdict},
    }
    fill_card(dj['card'], GB_F, x)
    ev = evidence(GB_F, planroads_of(x))
    if ev: dj['evidence'] = ev
    nb = neighbors_of(x)
    if nb:
        dj['neighbors'] = nb
        dj['target_jibun'] = re.sub(r'^.*\s(\S+)$', r'\1', re.sub(r'\s*\(.*$', '', str(x.get('title') or '').replace(' 매각', '')))
        dj['sources'].append('공부 받기(data-gongbu) 연속지적·토지특성·소유구분')
    return dj

def attach_files(dj, no):
    """원본 묶음(감정서 PDF·사진)에서 1쪽 위치도 2장(광역·상세)과 2쪽 현장 사진(최대 6장)을 뽑아 검토서에 넣음(2026-12-09 사용자 'A3 소책자')."""
    src = os.path.join(a.files, no)
    if not os.path.isdir(src): return
    dst = os.path.join(a.out, 'img', no); os.makedirs(dst, exist_ok=True)
    rel = lambda f: os.path.relpath(f, os.path.join(a.out, 'json'))
    big = lambda fs: sorted(fs, key=os.path.getsize, reverse=True)
    maps, ph_pages = [], []
    for pdf in big(glob.glob(os.path.join(src, '*.pdf'))):
        try: pages = subprocess.run(['pdftotext', '-layout', pdf, '-'], capture_output=True, text=True, timeout=120).stdout.split('\f')
        except Exception: continue
        if not any('감정' in t for t in pages[:5]): continue   # 감정평가서만(검토서 PDF 등은 건너뜀)
        want = [(i + 1, '광역위치도' if '광역' in t else '상세위치도') for i, t in enumerate(pages) if re.search(r'위\s*치\s*도', t)][:2]
        ph_pages = [i + 1 for i, t in enumerate(pages) if re.search(r'사\s*진\s*용\s*지', t)][:3]
        for pg, cap in want:
            tmp = os.path.join(dst, f'p{pg}')
            subprocess.run(['pdfimages', '-j', '-f', str(pg), '-l', str(pg), pdf, tmp], capture_output=True)
            ims = big(glob.glob(tmp + '-*'))
            if ims: maps.append({'img': rel(ims[0]), 'cap': f'{cap} (감정서 {pg}쪽)'})
        photos_from_pdf = []
        for pg in ph_pages:
            tmp = os.path.join(dst, f's{pg}')
            subprocess.run(['pdfimages', '-j', '-f', str(pg), '-l', str(pg), pdf, tmp], capture_output=True)
            photos_from_pdf += [f for f in sorted(glob.glob(tmp + '-*')) if os.path.getsize(f) > 30000]
        break
    else:
        photos_from_pdf = []
    if not maps:   # 스캔 감정서(글자 없음): 색이 많은 쪽 = 지도·사진 → 앞의 두 쪽을 위치도로(광역 → 상세 순이 보통)
        pdfs = big(glob.glob(os.path.join(src, '*.pdf')))
        if pdfs:
            try:
                from PIL import Image
                tmp = os.path.join(dst, 'thumb')
                subprocess.run(['pdftoppm', '-r', '12', '-png', pdfs[0], tmp], capture_output=True, timeout=180)
                col = []
                for f in sorted(glob.glob(tmp + '-*.png')):
                    im = Image.open(f).convert('RGB').resize((40, 56)); px = list(im.getdata())
                    col.append((int(re.search(r'-(\d+)\.png$', f).group(1)), sum(1 for r, g, b in px if max(r, g, b) - min(r, g, b) > 40) / len(px)))
                    os.remove(f)
                npg = max([pg for pg, _ in col] or [1])
                picks = [pg for pg, c in col if pg > max(1, npg * 0.5) and c > 0.2][:2]   # 위치도는 뒤쪽에, 색칠된 표(0.15 안팎)보다 색이 많음
                for k, pg in enumerate(picks):
                    out = os.path.join(dst, f'map{k + 1}')
                    subprocess.run(['pdftoppm', '-r', '90', '-jpeg', '-f', str(pg), '-l', str(pg), '-singlefile', pdfs[0], out], capture_output=True, timeout=120)
                    if os.path.exists(out + '.jpg'):
                        maps.append({'img': rel(out + '.jpg'), 'cap': f"{'광역' if k == 0 else '상세'}위치도로 보이는 쪽(스캔 감정서 {pg}쪽 — 자동 선택, 확인 필요)"})
            except Exception as e:
                print('지도 쪽 고르기 실패', no, e)
    jpgs = [f for f in sorted(glob.glob(os.path.join(src, '*.jpg')) + glob.glob(os.path.join(src, '*.png'))) if os.path.getsize(f) > 30000]
    photos = (jpgs or photos_from_pdf)[:6]
    if maps: dj['maps'] = maps
    if photos:
        dj['photos'] = [{'img': rel(f), 'cap': ('온비드 사진' if f in jpgs else '감정서 사진')} for f in photos]   # 설명은 짧게 — 길면 사진이 작아짐(2026-12-16 사용자)
        dj['photo_note'] = '온비드 첨부 원본'
    dj['sources'].append('원본 묶음(감정서 PDF·사진) — GitHub 릴리스 보관분')

def attach_roadview(dj, no):
    """카카오 로드뷰(tools/onbid-roadview.py)를 현장 사진 칸 맨 앞에 넣음(2026-12-16 사용자 '사진자료가 있어야 감을 잡잖아')."""
    if not a.roadview: return
    rv = sorted(glob.glob(os.path.join(a.roadview, no, 'rv*.jpg')))
    if not rv: return
    meta = {}
    try: meta = json.load(open(os.path.join(a.roadview, no, 'rv.json'), encoding='utf-8'))
    except Exception: pass
    dst = os.path.join(a.out, 'img', no); os.makedirs(dst, exist_ok=True)
    rel = lambda f: os.path.relpath(f, os.path.join(a.out, 'json'))
    out = []
    for i, f in enumerate(rv):
        q = os.path.join(dst, os.path.basename(f)); shutil.copyfile(f, q)
        out.append({'img': rel(q), 'cap': '로드뷰(물건 쪽)' if i == 0 else '로드뷰(옆)'})
    old = [p for p in (dj.get('photos') or []) if p.get('img')]
    dj['photos'] = (out + old)[:6]
    d8 = re.sub(r'\D', '', meta.get('date') or '')
    dj['photo_note'] = ('카카오 로드뷰' + (f' {d8[2:4]}.{d8[4:6]}' if len(d8) >= 6 else '') + (' · 온비드 첨부' if old else ''))
    dj['sources'].append(f"카카오(다음)지도 로드뷰 {meta.get('date') or ''} — 물건에서 약 {meta.get('dist_m', '?')}m 지점 파노라마")
    if (meta.get('dist_m') is not None) and meta['dist_m'] <= 3 and not re.search(r'아파트|빌라|주택|건물|상가|오피스텔', str((dj.get('card') or {}).get('이용 현황') or '') + str(dj.get('title') or '')):   # 로드뷰 촬영점이 땅 위 = 차가 다니는 땅일 수 있음(2026-12-18 동두천 송내동 342-9)
        old = next((c for c in dj['checks'] if c[0] == 21), None)
        if old: old[2] = 'wait'; old[3] = (old[3] + ' ‖ ' if old[3] else '') + f"로드뷰 촬영점이 땅에서 {meta['dist_m']}m — 도로로 쓰이는 땅일 수 있음(미불용지면 시군 매수·사용료가 출구)"
        dj['conditions'].append({'check': [21], 'what': '도로로 쓰이는 땅인지', 'ask': '시군 도로(건설)과: "이 땅이 도로 부지로 쓰이나요? 보상(편입)한 적 있나요? 미불용지 보상 계획은?"', 'then': '미불용지면 시군 매수·사용료로 출구, 이미 보상·기부채납됐으면 입찰 안 함'})

# 지적도·인근 토지 현황(상송리 검토서 틀, 2026-12-10 사용자 '상송리 소책자처럼 자동검토') — data-gongbu 결과가 있으면
GB = a.gongbu or next((q for q in [os.path.join(ROOT, '..', 'gongbu-data', '결과')] if os.path.isdir(q)), None)
GBJ = {}; GBA = {}   # GBA: 지번 코드가 없는 물건용 — '시군구 읍면동(리) 지번' 글자로 찾음(2027-01-02 양평 동오리 82-6 외)
def _akey(s):
    m = re.search(r'(\S+[시군구])\s+(?:\S+[읍면]\s+)?(\S+[동리가로])\s+(산\s?\d+(?:-\d+)?|\d+(?:-\d+)?)', str(s or ''))
    return (m.group(1), m.group(2), m.group(3).replace(' ', '')) if m else None
if GB:
    for f in glob.glob(os.path.join(GB, '*.json')):
        try:
            g = json.load(open(f, encoding='utf-8'))
            for t in g.get('targets') or []:
                if t.get('pnu'): GBJ.setdefault(t['pnu'][:10] + t['pnu'][11:], (f, g))  # 11번째 자리(대장 구분)는 온비드가 0, 브이월드가 1
            for ad in (g.get('addr') if isinstance(g.get('addr'), list) else [g.get('addr')]) + [g.get('name')]:
                k = _akey(ad)
                if k: GBA.setdefault(k, (f, g))
        except Exception: pass

def _gb_hit(x):
    pn = str(x.get('pnu') or (x.get('detail') or {}).get('pnu') or ''); hit = GBJ.get(pn[:10] + pn[11:]) if len(pn) == 19 else None
    if not hit:
        dt = x.get('detail') or {}
        for s_ in (dt.get('addressFull'), dt.get('location'), x.get('address'), x.get('title')):
            k = _akey(s_)
            if k and k in GBA: hit = GBA[k]; break
    return hit

def gb_of(x):
    hit = _gb_hit(x)
    return hit[1] if hit else None

def planroads_of(x):
    """공부 받기 결과의 계획도로 노선 분석(plan_roads — tools/gongbu-planroad.cjs)."""
    hit = _gb_hit(x)
    return (hit[1].get('plan_roads') or []) if hit else []

def neighbors_of(x):
    hit = _gb_hit(x)
    if not hit: return None
    f, g = hit
    svgp = f[:-5] + '.svg'
    pos = {}
    if os.path.exists(svgp):
        for xx, yy, t in re.findall(r'<text x="([\d.]+)" y="([\d.]+)"[^>]*>([^<]+)</text>', open(svgp, encoding='utf-8').read()):
            pos.setdefault(re.sub(r'\s*\S*$', '', t.strip()) or t.strip(), (float(xx), float(yy)))
    tj = re.sub(r'\s.*$', '', g['targets'][0].get('jibun', ''))
    tp = next((v for k, v in pos.items() if k.startswith(tj)), None)
    def bearing(j):
        q = next((v for k, v in pos.items() if k == j or k.startswith(j)), None)
        if not (q and tp): return '맞닿음'
        dx, dy = q[0] - tp[0], tp[1] - q[1]
        import math
        a8 = ['동', '북동', '북', '북서', '서', '남서', '남', '남동'][int(((math.degrees(math.atan2(dy, dx)) + 22.5) % 360) // 45)]
        return a8
    rows = []
    for p_ in sorted(g.get('touching') or [], key=lambda z: -(z.get('touch_m') or 0)):
        tk = (p_.get('토지특성') or [{}])[-1]; ow = (p_.get('소유구분') or [{}])[-1]
        j = re.sub(r'\s*[가-힣]+$', '', p_.get('jibun', '')).strip()
        plans = [u['prposAreaDstrcCodeNm'] + '(' + u['cnflcAtNm'] + ')' for u in (p_.get('토지이용계획') or []) if re.search(r'[소중대광]로\d?류', u['prposAreaDstrcCodeNm'])]
        rows.append([bearing(j), j, p_.get('jimok') or '', ' · '.join(z for z in [f"{p_.get('touch_m')}m" if p_.get('touch_m') else '', ow.get('posesnSeCodeNm') or '', tk.get('ladUseSittnNm') or '', tk.get('roadSideCodeNm') or '', ', '.join(dict.fromkeys(plans))] if z)])
    return {'head': ['방향', '지번', '지목', '맞닿은 길이·소유·현황'], 'rows': rows[:10],
            'note': f"브이월드 연속지적·토지특성·소유구분({(g.get('at') or '')[:10]} 공부 받기, data-gongbu). 맞닿은 필지 {len(g.get('touching') or [])}개.",
            'map': os.path.abspath(svgp) if os.path.exists(svgp) else None}

ids = set(a.ids.split(',')) if a.ids else None
# 수집이 한 번 실패해 앞으로 마감 물건이 거의 다 '빠짐(gone)'으로 찍혔으면 그 표시를 믿지 않음(2027-01-02 목록 0건 사고)
_fut = [r for v in by.values() for r in v if (r.get('bidEnd') or '') >= FRM]
IGNORE_GONE = bool(_fut) and sum(1 for r in _fut if r.get('gone')) > len(_fut) * 0.5
if IGNORE_GONE:
    print(f'앞으로 마감 {len(_fut)}건 중 절반 넘게 gone — 수집 실패로 보고 gone 표시를 무시함', file=sys.stderr)
    for v in by.values():
        for r in v: r.pop('gone', None)
targets = {}
for no, rows in by.items():
    if ids and no not in ids: continue
    if not ids and not any(FRM <= (r.get('bidEnd') or '') <= TO and not r.get('gone') for r in rows): continue
    targets[no] = [r for r in rows if not r.get('gone')] or rows

os.makedirs(a.out + '/json', exist_ok=True)
out = []
for no, rows in sorted(targets.items()):
    try:
        dj = build(no, rows)
    except Exception as e:
        print('실패', no, e); continue
    if a.files: attach_files(dj, no)
    attach_roadview(dj, no)
    json.dump(dj, open(f'{a.out}/json/{no}.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    try:   # 검수 — 검토자 입장에서 매뉴얼대로 됐는지(tools/booklet_audit.py)
        import booklet_audit as _BA
        dj['audit'] = _BA.audit(dj); dj['audit_sum'] = _BA.summary(dj['audit'])
        json.dump(dj, open(f'{a.out}/json/{no}.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    except Exception as e_: print('검수 실패', no, e_)
    out.append(dj)
print('검토서 JSON', len(out), '건')

def render(dj):
    dd = f'{a.out}/pdf/{dj["_meta"]["bidEnd"][:10]}'
    os.makedirs(dd, exist_ok=True)
    if os.path.exists(f'{dd}/{dj["file"]} A4 8쪽.pdf') or os.path.exists(f'{dd}/{dj["file"]} A4 4쪽.pdf') or os.path.exists(f'{dd}/{dj["file"]} A3 소책자.pdf'): return 0
    r = subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'review-booklet.py'), f'{a.out}/json/{dj["id"]}.json', dd],
                       capture_output=True, text=True, env={**os.environ, 'JBS_BOOKLET_A4_ONLY': '1', 'JBS_BOOKLET_NO_HTML': '1'})
    if r.returncode: print('PDF 실패', dj['id'], r.stderr[-300:]); return r.returncode
    a4 = f'{dd}/{dj["file"]} A4 4쪽.pdf'
    # 기본 A4 단면 4쪽(넘치면 8쪽) — 2027-01-02 사용자. 예전 A3 반 접기는 --a3일 때만
    if os.path.exists(a4) and getattr(a, 'a3', False): to_a3(a4); os.remove(a4)
    return 0

def to_a3(a4):
    # A3 반 접기 소책자: 앞면 [4|1], 뒷면 [2|3] — 양면 '짧은 쪽으로 넘김'(tools/review-booklet.py와 같은 배치)
    from pypdf import PdfReader, PdfWriter, PageObject, Transformation
    p = PdfReader(a4).pages
    W, H = float(p[0].mediabox.width), float(p[0].mediabox.height)
    w = PdfWriter()
    for l, rr in ((3, 0), (1, 2)):
        sh = PageObject.create_blank_page(width=W * 2, height=H)
        sh.merge_transformed_page(p[l], Transformation().translate(0, 0))
        sh.merge_transformed_page(p[rr], Transformation().translate(W, 0))
        w.add_page(sh)
    w.compress_identical_objects(remove_duplicates=True, remove_unreferenced=True)
    out3 = a4.replace(' A4 4쪽.pdf', ' A3 소책자.pdf'); w.write(out3)
    import shutil
    if shutil.which('qpdf'):   # 글꼴 묶음 압축(약 900KB → 300KB)
        subprocess.run(['qpdf', '--object-streams=generate', '--recompress-flate', '--compression-level=9', '--replace-input', out3], capture_output=True)

if not a.json_only:
    with ThreadPoolExecutor(a.jobs) as ex:
        bad = sum(1 for rc in ex.map(render, out) if rc)
    print('PDF 실패', bad, '건')

# 목록
out.sort(key=lambda d: (d['_meta']['bidEnd'], d['verdict'][:2] != '조건', d['id']))
with open(f'{a.out}/목록.csv', 'w', encoding='utf-8-sig', newline='') as f:
    wr = csv.writer(f)
    wr.writerow(['마감', '관리번호', '구분', '주소', '지목', '면적', '최저가', '감정가', '판정', '시세', '사람 검토 기록', '파일'])
    for d in out:
        m = d['_meta']
        wr.writerow([m['bidEnd'], d['id'], {'A': '주택', 'B': '땅', 'P': '파산'}.get(m['track'], m['track']), m['addr'], m['jimok'], m['area'], m['minBid'], m['appraisal'], m['verdict'],
                     '확정' if m['market'] else '미확정', '있음' if m['reviewed'] else '', f'pdf/{m["bidEnd"][:10]}/{d["file"]} ' + ('A4 4쪽.pdf' if a.a4 else 'A3 소책자.pdf')])
print('목록', f'{a.out}/목록.csv')
