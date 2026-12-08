# 고시문 글자에서 검증에 쓸 값 뽑기 + 자료 완비 판정
import re, json, os, sys, glob

ROOT = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else '/home/claude/verify/gosi_rows.json'
N = r'([\d,]+(?:\.\d+)?)'

def num(s):
    try: return float(s.replace(',', ''))
    except Exception: return None

def first(pats, t):
    for p in pats:
        for m in re.finditer(p, t):
            v = num(m.group(1))
            if v is not None: return v
    return None

def lastnum(line):
    xs = [num(x) for x in re.findall(r'\d[\d,]*(?:\.\d+)?', line)]
    xs = [x for x in xs if x is not None]
    return xs[-1] if xs else None

def rowv(name, txt):
    m = re.search(r'(?m)^[^\n]*?' + name + r'[^\d\n]*?(?:증\)\s*)?([\d,]+(?:\.\d+)?)', txt)
    return num(m.group(1)) if m else None

def grab(t):
    o = {}
    head = t[:4000]
    o['type'] = '재건축' if '재건축' in head else ('재개발' if '재개발' in head else None)
    i = t.find('토지이용계획'); lu = t[i:i + 3000] if i >= 0 else ''
    total = rowv(r'(?:합\s*계|\b계\b)', lu)
    a2 = first([r'구역\s*면적[^\d\n]{0,20}' + N, r'증\)\s*' + N + r'\s*(?:㎡|\n|\s)'], t)
    a3 = first([r'(?m)^[^\n]*신설[^\n]*증\)\s*[\d,.]+\s+' + N], t)
    o['area'] = total if total and total > 1000 else (a3 if a3 and a3 > 1000 else (a2 if a2 and a2 > 1000 else None))
    housing = rowv(r'공동주택\s*용지', lu) or rowv(r'획\s*지\s*1?\b', lu)
    o['infra'] = rowv(r'정비기반시설(?:\s*등)?(?:\s*용지)?', lu)
    if (not o['infra'] or (o['area'] and o['infra'] >= o['area'] * 0.6)) and o['area'] and housing and housing < o['area']:
        o['infra'] = round(o['area'] - housing, 1); o['infra_est'] = True
    if o['infra'] and o['area'] and o['infra'] >= o['area']: o['infra'] = None
    # 부산식 표: '공동주택용지(N) 면적 비율' 줄만 있고 합계 줄이 없음 → 면적 = 공동주택용지 합 ÷ 비율
    hs = re.findall(r'(?:택\s*지\s*(?:및\s*)?)?공동주택\s*용지\s*\d?\s+([\d,]{4,}(?:\.\d+)?)\s+(\d{1,2}\.\d)\b', t[:8000])
    if hs:
        hsum = sum(num(a) for a, p in hs); psum = sum(float(p) for a, p in hs)
        if 30 <= psum < 100:
            ab = round(hsum / psum * 100, 1)
            if not o['area'] or not (0.9 < o['area'] / ab < 1.1):
                o['area'] = ab; o['infra'] = round(ab - hsum, 1); o['infra_est'] = True; o['area_est'] = True
    o['old_facility'] = first([r'기존\s*도시계획시설\s*면적\(?\s*' + N], t)
    o['far_plan'] = first([r'(?:정비)?계획\s*용적률\s*[:：]?\s*' + N + r'\s*%', r'건축계획\s*용적률\s*[:：]?\s*' + N, r'용적률\s*[◦∙ㆍ·Ÿ]?\s*' + N + r'\s*%\s*이하'], t)
    o['far_max'] = first([r'법적\s*상한\s*용적률[^\d\n]{0,15}' + N + r'\s*%', r'상한\s*용적률\s*[\(:：]?\s*' + N + r'\s*%'], t)
    u = first([r'계획\s*세대수[는은]?\s*' + N + r'\s*세대', r'계획\s*세대수는\s*' + N, r'총\s*(?:건립)?\s*세대수?\s*[:：]?\s*' + N + r'\s*세대', N + r'\s*세대\s*(?:를\s*)?건립', N + r'\s*세대\s*\(\s*총\s*세대수', r'전체\s*세대수\s+' + N], t)
    if not u:
        for m in re.finditer(r'(?m)^\s*(?:세대수|계획\s*세대수?)\b[^\n]*$', t):
            v = lastnum(m.group(0))
            if v and v >= 30: u = v
    if not u: u = first([r'\(\s*\(?\s*' + N + r'\s*세대\s*[×x]'], t)
    if not u: u = first([r'계획\s*[:：]\s*' + N + r'\s*세대', r'(?:합\s*계|총\s*계)\s+' + N + r'\s*세대', r'(?m)^\s*계\s+' + N + r'\s*세대'], t)
    if not u: u = first([r'10\s*㎡\s*\+\s*\(\s*' + N + r'\s*[-−]\s*50'], t)   # 주민공동시설 산식의 세대수
    o['units'] = u if u and 30 <= u < 20000 else None
    o['ratio'] = first([r'추정\s*비례율\s*[:：(]?[^\d\n]{0,10}' + N + r'\s*%', r'비례율\s*[:：]\s*' + N + r'\s*%', r'비례율\s*\(C/D\)\s*' + N], t)
    if o['ratio'] and not (40 < o['ratio'] < 250): o['ratio'] = None
    # 총수입·총지출·종전자산(억원) — 단위 원·천원·백만원·억원
    def money(label):
        m = re.search(label + r'[^\d\n]{0,25}([\d,]{4,}(?:\.\d+)?)\s*(억\s*원|백만\s*원|천\s*원|원)', t)
        if not m: return None
        v = num(m.group(1)); u = re.sub(r'\s', '', m.group(2))
        return round(v / {'억원': 1, '백만원': 100, '천원': 1e5, '원': 1e8}[u], 1)
    o['rev'] = money(r'총\s*수입\s*(?:추정)?(?:액)?'); o['cost'] = money(r'총\s*(?:지출|사업비)\s*(?:추정)?(?:액)?'); o['prior'] = money(r'종전\s*자산\s*(?:총액)?\s*(?:추정)?(?:액)?')
    if o['rev'] and o['cost'] and o['prior'] and not o['ratio']: o['ratio'] = round((o['rev'] - o['cost']) / o['prior'] * 100, 2)
    for k in ('far_plan', 'far_max'):
        if o.get(k) and not (100 <= o[k] <= 800): o[k] = None
    if not o['far_plan'] and o['far_max']: o['far_plan'] = o['far_max']
    # 앞뒤 안 맞는 값은 버리고 사람이 확인(기반시설 0.3~60%, 세대당 구역면적 15~300㎡)
    if o['area'] and o.get('infra') and not (0.003 <= o['infra'] / o['area'] <= 0.6): o['infra'] = None
    if o['area'] and o.get('units') and not (15 <= o['area'] / o['units'] <= 300): o['units'] = None
    return o

rows = []
for d in sorted(glob.glob(os.path.join(ROOT, '*/'))):
    mp = os.path.join(d, 'meta.json')
    if not os.path.exists(mp): continue
    meta = json.load(open(mp, encoding='utf8'))
    txts = sorted(glob.glob(os.path.join(d, '*.txt')))
    t = '\n'.join(open(x, encoding='utf8', errors='ignore').read() for x in txts)
    oc = '/home/claude/ocr/' + meta['seq'] + '.txt'
    if len(re.findall(r'[가-힣]', t)) < 3000 and os.path.exists(oc): t = open(oc, encoding='utf8', errors='ignore').read(); ocr = True
    else: ocr = False
    readable = len(re.findall(r'[가-힣]', t)) > 3000
    files = meta.get('files', [])
    names = ' '.join((f.get('name') or '') for f in files)
    has_map = bool(re.search(r'도면|지형|위치도|결정도', names)) or len(files) > 1 or '지형도면' in meta.get('title', '')
    o = grab(t) if readable else {}
    o.update(ocr=ocr, seq=meta['seq'], title=meta.get('title', ''), org=meta.get('org'), date=meta.get('date'), files=len(files), readable=readable, has_map=has_map, chars=len(t))
    need = ['area', 'infra', 'far_plan', 'units']
    o['missing'] = [k for k in need if not o.get(k)] + ([] if has_map else ['map']) + ([] if readable else ['text'])
    o['complete'] = not o['missing']
    rows.append(o)
json.dump(rows, open(OUT, 'w'), ensure_ascii=False, indent=1)
print(len(rows), 'complete', sum(r['complete'] for r in rows))
