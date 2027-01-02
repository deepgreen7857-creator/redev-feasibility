# 물건 검토서 만들기 — 물건 하나의 검토 자료(JSON)로 A4 8쪽 PDF(단면 인쇄·필기용): 1~4쪽 검토서(글·표), 5~8쪽 자료(위치도·지적도·토지이용계획도·사진 — review_booklet_more.py). JBS_BOOKLET_PAGES=4면 예전 4쪽, JBS_BOOKLET_A3=1이면 4쪽을 A3 반 접기로도.
#  양식은 review/물건검토-기본틀.md(네 쪽 같은 글자 크기 · 머리 띠 · 핵심 숫자 칸 · 진입 회차 강조 · 남는 높이는 그림·메모 칸): 1쪽 기본 현황(카드·소축척·대축척·지적도·인근 지목) · 2쪽 현장 사진·체크표 · 3쪽 회차표·1차·2차 판정·출구 · 4쪽 결론·남은 조건·예측·채점
#  python3 tools/review-booklet.py <물건.json> <출력 폴더>   (Playwright 크로미움·pypdf 필요)
#  A3 인쇄: 양면, '짧은 쪽으로 넘김', 실제 크기 — 반으로 접으면 1→2→3→4쪽 순서.
import json, sys, html, os, base64, pathlib, re
from playwright.sync_api import sync_playwright
from pypdf import PdfReader, PdfWriter, PageObject, Transformation
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import review_booklet_more as MORE   # 5~8쪽(2027-01-02 사용자 'A4 8장짜리')
# 기본 A4 4쪽, 내용이 넘쳐 글자가 작아지면(10pt 미만) A4 8쪽으로 늘림(2027-01-02 사용자 '4장인데 내용이 부족하면 안 되니 넘으면 8장까지')
NPAGE = int(os.environ.get('JBS_BOOKLET_PAGES') or 8)   # 2027-01-02 사용자 결정: 1~4쪽 검토서(글·표만 꽉), 5~8쪽 자료(위치도·지적도·토지이용계획도·사진) — 늘 8쪽. JBS_BOOKLET_PAGES=4면 예전 4쪽(그림 포함)
MIN_FS = 0

src, out = sys.argv[1], sys.argv[2]
d = json.load(open(src, encoding='utf-8'))
os.makedirs(out, exist_ok=True)
E = lambda s: html.escape(str(s if s is not None else ''))
base = pathlib.Path(src).parent

def src_of(p):
    if not p: return None
    q = (base / p) if not os.path.isabs(p) else pathlib.Path(p)
    if not q.exists(): return None
    mime = 'image/jpeg' if q.suffix.lower() in ('.jpg', '.jpeg') else 'image/png'
    return f'data:{mime};base64,' + base64.b64encode(q.read_bytes()).decode()

def fig(f, cls='fig'):
    # f = {"img": 경로, "cap": 설명} — 그림은 칸을 꽉 채우고 아래에 설명
    if isinstance(f, str): f = {'img': f}
    u = src_of(f.get('img'))
    inner = f'<img src="{u}">' if u else f'<div class="noimg">그림 없음: {E(f.get("img"))}</div>'
    return f'<figure class="{cls}"><div class="pic">{inner}</div><figcaption>{E(f.get("cap",""))}</figcaption></figure>'

def img(p, h=None):
    return f'<div class="grow">{fig(p)}</div>' if p else ''

def table(head, rows, cls=''):
    th = ''.join(f'<th>{E(h)}</th>' for h in head)
    tr = ''.join('<tr>' + ''.join(f'<td>{c}</td>' for c in r) + '</tr>' for r in rows)
    return f'<table class="{cls}"><thead><tr>{th}</tr></thead><tbody>{tr}</tbody></table>'

ICON = {'ok': '<span class="st ok">확인</span>', 'na': '<span class="st na">해당 없음</span>', 'wait': '<span class="st wait">남음</span>', 'no': '<span class="st no">문제</span>'}
VERDICT_COLOR = {'입찰': '#1b7f3b', '조건부': '#b26a00', '보류': '#5b5b5b', '제외': '#b3261e', '탈락': '#b3261e'}

def header(page):
    return (f'<div class="hd"><span class="hk">{E(d["kind"])}</span><span class="ht">{E(d["id"])} {E(d["title"])}</span>'
            f'<span>검토 {E(d["date"])}</span><span class="pn">{page} / {NPAGE}</span></div>')

def kv(items):
    return '<table class="kv"><tbody>' + ''.join(f'<tr><th>{E(k)}</th><td>{E(x)}</td></tr>' for k, x in items) + '</tbody></table>'

def nb_map(path, rows, target):
    # 인근 토지 현황을 지도 위에서 설명(2026-12-08 사용자): 공부 받기 연속지적 SVG에 표의 번호(①②…)를 필지마다 찍고 본건 둘레로 잘라 씀
    q = (base / path) if not os.path.isabs(path) else pathlib.Path(path)
    if not q.exists(): return None
    svg = q.read_text(encoding='utf-8')
    labels = [(float(x), float(y), t) for x, y, t in re.findall(r'<text x="([\d.]+)" y="([\d.]+)"[^>]*>([^<]+)</text>', svg)]
    def find(j):
        return [(x, y) for x, y, t in labels if re.match(re.escape(j.strip()) + r'(?![\d-])', t)]
    nums = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫'
    marks, pts = [], []
    for i, r in enumerate(rows):
        n = nums[i] if i < len(nums) else str(i + 1)
        jl = [x for x in re.split(r'[·,/ ]+', str(r[1])) if x]
        if len(jl) > 2 or '~' in str(r[1]): continue  # 여러 필지 묶음(마을·주변 밭)은 번호를 찍지 않고 설명에만 — 지도가 번호로 덮이지 않게
        for j in jl:
            m = re.match(r'^(산?)(\d+)(?:~(\d+))?(-\d+)?$', j)
            if not m: continue
            cands = [f'{m.group(1)}{k}' for k in range(int(m.group(2)), int(m.group(3)) + 1)] if m.group(3) else [j]
            for cj in cands:
                for x, y in find(cj):
                    marks.append((x, y, n)); pts.append((x, y))
    tg = find(target)
    pts += tg
    if not pts: return None
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    x0, x1, y0, y1 = min(xs) - 40, max(xs) + 40, min(ys) - 32, max(ys) + 22
    add = ''.join(f'<circle cx="{x:.1f}" cy="{y - 14:.1f}" r="7" fill="#1f4e79" stroke="#fff" stroke-width="1.2"/>'
                  f'<text x="{x:.1f}" y="{y - 10.6:.1f}" font-size="9.5" font-weight="700" text-anchor="middle" fill="#fff">{k}</text>' for x, y, k in marks)
    body = re.sub(r'^<svg[^>]*>', '', svg).replace('</svg>', '')
    body = re.sub(r'<text x="[\d.]+" y="7\d\d"[^>]*>[^<]*</text>', '', body)   # 원래 아래 범례·축척 글자는 빼고 표 밑 설명으로
    body = re.sub(r'<text x="870" y="30"[^>]*>[^<]*</text>', '', body)
    body = re.sub(r'<line[^>]*y1="7\d\d[^>]*/>', '', body)
    north = f'<text x="{x1 - 4:.1f}" y="{y0 + 13:.1f}" font-size="11" text-anchor="end" fill="#333">▲ 북</text>'
    return (f'<svg viewBox="{x0:.1f} {y0:.1f} {x1 - x0:.1f} {y1 - y0:.1f}" preserveAspectRatio="xMidYMid meet" '
            f'style="width:100%;height:100%;display:block">{body}{add}{north}</svg>')

def nb_section(nb):
    nums = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫'
    mp = nb_map(nb['map'], nb['rows'], d.get('target_jibun') or re.sub(r'^.*\s(\S+)$', r'\1', re.sub(r'\s*\(.*$', '', d['title']))) if nb.get('map') else None
    if not mp:
        out = sec('', '인근 토지 현황') + table(nb['head'], [[E(x) for x in r] for r in nb['rows']], 'nb')
        return out + (f'<p class="note">{E(nb["note"])}</p>' if nb.get('note') else '')
    items = ''.join(f'<li><i>{nums[i] if i < len(nums) else i + 1}</i><b>{E(r[1])} {E(r[2])}</b> <span>{E(r[0])}</span><br>{E(r[3])}</li>' for i, r in enumerate(nb['rows']))
    # 범례: 지도에 실제로 쓰인 색만(브이월드 연속지적 지목 색 — tools/gongbu-fetch.cjs와 같은 색)
    LEG = [('#ff7a7a', '본건'), ('#f5d76e', '도로'), ('#8ec5ff', '구거·하천'), ('#f4b6b6', '대'), ('#c8e6a0', '전'), ('#a8d8a0', '답'), ('#7fbf7f', '임야'), ('#e0d0f0', '묘지')]
    used = set(re.findall(r'fill="(#[0-9a-fA-F]{6})"', mp))
    leg = '<div class="nbleg">' + ''.join(f'<span><i style="background:{c}"></i>{t}</span>' for c, t in LEG if c in used) + '</div>'  # 출처는 아래 설명 줄에 한 번만
    return (sec('', '지적도 · 인근 토지 현황', '지도의 번호 = 오른쪽 설명')
            + f'<div class="nbwrap"><div><div class="nbmap">{mp}</div>{leg}</div><ol class="nblist">{items}</ol></div>'
            + (f'<p class="note">{E(nb["note"])}</p>' if nb.get('note') else ''))

def kv2(items, long=24):
    # 기본 현황: 짧은 항목은 두 개씩 한 줄(4칸), 긴 항목은 한 줄 통째로 — 1쪽 지도 칸을 크게 남기려고(2026-12-08 사용자)
    rows, pend = [], []
    items = list(items); force = {a: b for a, b in d.get('card_pairs', [])}; skip = set(force.values())
    byk = dict(items)
    for k, x in items:
        if k in skip: continue
        if k in force and force[k] in byk:   # JSON card_pairs로 한 줄에 묶을 항목을 정함(2026-12-08 사용자 '이용 현황과 형상·지세를 한 줄로')
            if pend: rows.append(pend); pend = []
            rows.append([(k, x), (force[k], byk[force[k]])]); continue
        if len(str(x)) > long:
            if pend: rows.append(pend); pend = []
            rows.append([(k, x)])
        else:
            pend.append((k, x))
            if len(pend) == 2: rows.append(pend); pend = []
    if pend: rows.append(pend)
    tr = ''
    for r in rows:
        if len(r) == 2: tr += ''.join(f'<th>{E(k)}</th><td>{E(x)}</td>' for k, x in r).join(['<tr>', '</tr>'])
        else: tr += f'<tr><th>{E(r[0][0])}</th><td colspan="3">{E(r[0][1])}</td></tr>'
    return f'<table class="kv kv2"><colgroup><col class="c1"><col><col class="c1"><col></colgroup><tbody>{tr}</tbody></table>'

def mark_rows(rows, key):
    # 진입 회차 줄은 강조, 결과가 이미 난 줄(유찰 등)은 흐리게
    out = []
    for r in rows:
        cls = 'cur' if key and str(r[0]).startswith(key) else ''
        last = str(r[-1]).strip()
        if not cls and len(r) == 5 and last and not last.startswith(('입찰', '예정')): cls = 'past'
        out.append((cls, r))
    return out

def table_rows(head, rows, cls=''):
    th = ''.join(f'<th>{E(h)}</th>' for h in head)
    tr = ''.join(f'<tr class="{c}">' + ''.join(f'<td>{E(x)}</td>' for x in r) + '</tr>' for c, r in rows)
    return f'<table class="{cls}"><thead><tr>{th}</tr></thead><tbody>{tr}</tbody></table>'

def sec(n, t, sub=''):
    return f'<h2>{("<i>" + n + "</i>") if n else ""}{E(t)}{(" <small>" + E(sub) + "</small>") if sub else ""}</h2>'

# 쪽 순서(사용자 결정 2026-12-07): 1 기본 현황 → 2 현장 사진·체크표 → 3 회차표·1차·2차 판정 → 4 결론
v = d['verdict']; vc = next((c for k, c in VERDICT_COLOR.items() if v.startswith(k)), '#333')
e = d['entry']; c = {k: re.sub(r'\s*·?\s*관리번호\s*' + re.escape(str(d['id'])) + r'\s*·?', ' · ', str(x)).strip(' ·') for k, x in d['card'].items()};  # 관리번호는 제목줄에만(2026-12-08 사용자)
maps = d.get('maps', []); nb = d.get('neighbors'); pt = d['profit_table']
m_ = re.search(r'(\d{3})', v); entry_round = d.get('entry_round') or (m_.group(1) if m_ else None)  # 캠코 회차 번호는 표에만(2026-12-08 사용자 '044회차가 너무 계속 나온다')
sp = d.get('summary_profit') or {'head': [], 'rows': []}
mid = sp['rows'][len(sp['rows']) // 2] if sp.get('rows') else None
short = lambda x: re.split(r'\s*\(', str(x))[0] if x else x
tiles = [('판정', v.split(' — ')[0]), ('회차 · 마감', e.get('회차·마감')), ('입찰가', short(e.get('입찰가'))), ('필요 현금', short(e.get('필요 현금')))]
if mid: tiles.append((f'세후 (매도 {mid[0]})', mid[1]))
strip = '<div class="strip">' + ''.join(
    f'<div class="tile{" vt" if i == 0 else ""}" style="--vc:{vc}"><div class="tl">{E(k)}</div><div class="tv">{E(x)}</div></div>'
    for i, (k, x) in enumerate(tiles) if x) + '</div>'

nb_html = nb_section(nb) if nb else ''
grid_cls = 'gmap' if len(maps) == 3 else 'g' + str(max(1, len(maps)))
if NPAGE == 8:   # 그림은 5~8쪽으로 — 1쪽은 기본 현황·인근 토지 표(지도 번호 대신 표)
    nb_tbl = (sec('', '인근 토지 현황', '지적도는 6쪽') + table(nb['head'], [[E(x) for x in r] for r in nb['rows']], 'nb') + (f'<p class="note">{E(nb["note"])}</p>' if nb.get('note') else '')) if nb and nb.get('rows') else ''
    p1 = (f'<section>{header(1)}<h1><span class="mng">{E(d["id"])}</span> {E(d["title"])}</h1>{strip}{sec("①", "기본 현황", "위치도 5쪽 · 지적도·토지이용계획도 6쪽 · 사진 7~8쪽")}{kv2(c.items())}'
          f'{nb_tbl}' + sec('', '전 회차표') + table_rows(['회차', '마감', '최저가', '%', '결과'], mark_rows(d['rounds'], entry_round), 'rounds')
          + (f'<p class="note">{E(d["rounds_note"])}</p>' if d.get('rounds_note') else '') + '<div class="memo grow"><span>첫인상 · 위치 메모</span></div></section>')
else:
    p1 = (f'<section>{header(1)}<h1><span class="mng">{E(d["id"])}</span> {E(d["title"])}</h1>{strip}{sec("①", "기본 현황")}{kv2(c.items())}'
      f'<div class="grow" style="--imgmin:50mm"><div class="grid {grid_cls}">{"".join(fig(m) for m in maps)}</div></div>'
      f'{nb_html}</section>')

photos = d.get('photos', [])
# 쪽 배치(2026-12-08 사용자): 2쪽 = 현장 사진 → 전 회차표 → ② 체크표(32칸) / 3쪽 = 체크표 이어서 → ③ 1차 판정 → ④ 2차 판정 → 출구·원문
#  체크표는 2쪽에 다 넣고, 넘치는 줄만 3쪽 첫머리로 옮긴다(FIT_JS의 reflow)
exit_ul = '<ul>' + ''.join(f'<li>{E(x)}</li>' for x in d['exit']) + '</ul>'
src_ul = '<ul class="src">' + ''.join(f'<li>{E(x)}</li>' for x in d['sources']) + '</ul>'
n4 = bool(d['checks']) and len(d['checks'][0]) == 4
ck_head = ['#', '항목', '상태', '내용'] if n4 else ['묶음', '상태', '내용']
ck_rows = [[E(r[0]), E(r[1]), ICON.get(r[2], E(r[2])), E(r[3])] if n4 else [E(r[0]), ICON.get(r[1], E(r[1])), E(r[2])] for r in d['checks']]
nwait = sum(1 for r in d['checks'] if (r[2] if n4 else r[1]) == 'wait')
ck_cls = 'checks n4' if n4 else 'checks'
p2 = (f'<section>{header(2)}'
      # 현장 사진(왼쪽)과 전 회차표(오른쪽)를 두 단으로(2026-12-08 사용자 '회차표 칸 낭비가 심하다') — 8쪽이면 사진은 7쪽, 회차표만
      + (('<div class="p2top"><div class="p2ph">' + sec('', '현장 사진', d.get('photo_note', '')) + f'<div class="grid g2 ph">{"".join(fig(x) for x in photos)}</div></div>'
          + '<div class="p2rd">' + sec('', '전 회차표')
          + table_rows(['회차', '마감', '최저가', '%', '결과'], mark_rows(d['rounds'], entry_round), 'rounds rd2') + (f'<p class="note">{E(d["rounds_note"])}</p>' if d.get('rounds_note') else '') + '</div></div>') if NPAGE != 8 else '')   # 8쪽이면 회차표는 1쪽으로 — 2쪽은 체크표만
      + sec('②', '체크표', f'{len(d["checks"])}칸 · 남음 {nwait}칸(보수 가정으로 계산, 4쪽 남은 조건)')
      + table(ck_head, ck_rows, ck_cls + ' ckA')
      + '</section>')

p3 = (f'<section>{header(3)}'
      + f'<div class="ckBwrap">{sec("", "② 체크표 (이어서)")}' + table(ck_head, [], ck_cls + ' ckB') + '</div>'
      + sec('③', '1차 판정 — 대상인가') + f'<div class="box">{E(d["first_judgment"])}</div>'
      + sec('④', '2차 판정 — 언제 들어가나', pt['basis'])
      + table_rows(pt['head'], mark_rows(pt['rows'], entry_round), 'profit')
      + f'<div class="box em"><b>판단</b>{E(pt["decision"])}</div>'
      + f'<div class="cols"><div>{sec("", "출구 · 세금 · 거리")}{exit_ul}</div><div>{sec("", "원문")}{src_ul}</div></div>'
      + ''.join(f'{sec("", ev.get("title", "근거"), ev.get("sub", ""))}' + table(ev['head'], [[E(x) for x in r] for r in ev['rows']], 'ev') for ev in (d.get('evidence') or []) if ev.get('rows'))   # 남는 자리를 근거 표로(2026-12-16 사용자 '빈 공간이 너무 많은데')   # 남는 자리를 근거 표로(2026-12-16 사용자 '빈 공간이 너무 많은데')
      + (img(d.get('p3_image')) or '<div class="memo"><span>현장 메모</span></div>')
      + '</section>')

# 체크표 규칙 검사(매뉴얼 10장 '걸러지는 규칙') — 어기면 경고를 찍고 검토서 맨 아래에도 붉게 적음
warns = []
if n4:
    st = {r[0]: r[2] for r in d['checks']}
    if len(d['checks']) != 34: warns.append(f'체크표가 34칸이 아님({len(d["checks"])}칸)')
    for r in d['checks']:
        if not str(r[3]).strip(): warns.append(f'{r[0]}번 칸 내용 없음')
    linked = set(n for c in d['conditions'] for n in (c.get('check') or []))
    for r in d['checks']:
        if r[2] == 'wait' and r[0] not in linked: warns.append(f'{r[0]}번({r[1]})이 남음인데 남은 조건이 없음')
    for c in d['conditions']:
        if not c.get('check'): warns.append(f"남은 조건 '{c['what']}'에 체크 번호가 없음")
        for n in c.get('check') or []:
            if st.get(n) not in ('wait', 'no'): warns.append(f"남은 조건 '{c['what']}'이 가리키는 {n}번이 남음·문제가 아님")
    if any(r[2] == 'wait' for r in d['checks']) and not v.startswith(('조건부', '보류', '제외', '탈락')): warns.append("남음 칸이 있는데 판정이 '조건부'가 아님")
try:   # 검수(검토자 입장 — tools/booklet_audit.py): 자동판은 JSON에 audit가 있고, 사람 검토판도 여기서 다시 봄
    import booklet_audit as _BA
    _aud = d.get('audit') if d.get('audit') is not None else _BA.audit(d)
    warns += [f"검수 {x['level']}: {x['what']}" for x in _aud]
except Exception: pass
for w_ in warns: print('경고:', w_)
cond_ol = '<ol class="cond">' + ''.join(
    f'<li><b>{E(x["what"])}</b>' + (f' <span class="ck">체크 {"·".join(str(n) for n in x["check"])}</span>' if x.get('check') else '') + f'<span class="ask">{E(x["ask"])}</span><span class="if">→ {E(x["then"])}</span></li>' for x in d['conditions']) + '</ol>'
score = ('<div class="memo score"><div><span>실제 결과</span><span>낙찰가 · 응찰자 수</span></div>'
         '<div><span>예측 맞음 / 틀림</span><span>틀린 원인 (체크 칸)</span></div></div>')
p4 = (f'<section>{header(4)}{sec("⑤", "결론")}'
      f'<div class="vcard" style="--vc:{vc}"><div class="vbig">{E(v)}</div><p>{E(d["why"])}</p></div>'
      f'<div class="cols c46"><div>{sec("", "들어가기")}{kv(e.items())}</div>'
      f'<div>{sec("", "세후 수익 (요약)")}' + table(sp['head'], [[E(x) for x in r] for r in sp['rows']], 'sum')
      + (f'<p class="note">{E(sp.get("note", ""))}</p>' if sp.get('note') else '')
      + f'{sec("", "다음 회차 예측")}<div class="box">{E(d["prediction"])}</div></div></div>'
      + sec('', '남은 조건 — 답에 따라') + cond_ol
      + sec('', '결과 기록 (채점)') + score
      + (''.join(f'<p class="warn">⚠ {E(w_)}</p>' for w_ in warns)) + '<p class="foot">결론은 예측입니다. 입찰 직전 등기부(말소사항 포함) 확인, 잔금 뒤 이전·말소 확인.</p></section>')

css = """@page{size:A4;margin:6mm 7mm}  /* 2026-12-10 사용자 '눈이 안 좋아 글씨를 키우고 자간·공간을 줄여 틀 안에' */
:root{--fs:9.4pt;--ink:#1f2328;--sub:#59636e;--line:#d8dee4;--soft:#f6f8fa;--acc:#1f4e79}
body{font-family:"Noto Sans CJK KR","Noto Sans KR",sans-serif;font-weight:500;color:var(--ink);margin:0;font-size:var(--fs);line-height:1.3;letter-spacing:-.035em;word-spacing:-.04em;font-feature-settings:"palt" 1}  /* Medium(획이 굵어 잘 보임) + 문장부호 반각(palt) + 자간 줄임 */
section{page-break-after:always;height:285mm;overflow:hidden;display:flex;flex-direction:column}
section>*{flex:none}
section:last-child{page-break-after:auto}
.hd{display:flex;gap:3mm;align-items:center;font-size:.8em;color:var(--sub);border-bottom:.6mm solid var(--acc);padding-bottom:1mm;margin-bottom:1.8mm}
.hd .hk{background:var(--acc);color:#fff;border-radius:1mm;padding:.15em .6em;font-weight:600;white-space:nowrap}
.hd .ht{flex:1;color:var(--ink);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hd .pn{font-weight:700;color:var(--acc);white-space:nowrap}
h1{font-size:1.45em;margin:0 0 1.6mm;letter-spacing:-.01em;white-space:nowrap;overflow:hidden}
h1 .mng{color:var(--acc);margin-right:.25em}
h2{font-size:1.08em;margin:.6em 0 .25em;color:var(--acc);display:flex;align-items:baseline;gap:.5em}
h2 i{font-style:normal}
h2 small{font-size:.8em;color:var(--sub);font-weight:400}
h2::after{content:"";flex:1;border-bottom:1px solid var(--line);transform:translateY(-.3em)}
.strip{display:flex;gap:2mm}
.tile:nth-child(1){flex:1.1}
.tile:nth-child(2){flex:2.1}
.tile:nth-child(n+3){flex:.85}
.tile .tv{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tile{flex:1;border:1px solid var(--line);border-radius:1.5mm;padding:1mm 1.8mm;background:var(--soft);min-width:0}
.tile .tl{font-size:.8em;color:var(--sub)}
.tile .tv{font-weight:700;line-height:1.3}
.tile.vt{background:var(--vc);border-color:var(--vc);color:#fff}.tile.vt .tl{color:rgba(255,255,255,.8)}
table{border-collapse:collapse;width:100%;margin:.15em 0}
th,td{border-bottom:1px solid var(--line);padding:.18em .4em;vertical-align:top;text-align:left}
thead th{border-bottom:1.4px solid var(--ink);font-weight:700;white-space:nowrap}
tbody tr:nth-child(even) td{background:#fbfcfd}
table.kv2 col.c1{width:25.5mm}
table.kv2{table-layout:fixed}
table.kv2 th,table.kv2 td{padding:.1em .4em;line-height:1.25}  /* 1쪽 기본 현황 줄 간격을 좁혀 위치도·지적도 칸을 키움(2026-12-08 사용자) */
table.kv th{text-align:justify;text-align-last:justify;text-justify:inter-character;padding-right:1.2em}  /* 항목 이름 양쪽 맞춤(2026-12-08 사용자) */
table.kv th{width:25mm;font-weight:600;color:var(--sub);background:var(--soft);white-space:nowrap}
table.n4 td:first-child{width:5mm;color:var(--sub);text-align:right}
table.n4 td:nth-child(2){width:30mm;font-weight:600}
table.n4 td:nth-child(3){width:12mm;white-space:nowrap}
table.n4 th:first-child{text-align:right}
table.n4 td{padding:.1em .35em;line-height:1.25}
table.checks:not(.n4) td:first-child{width:17mm;font-weight:600;white-space:nowrap}
table.checks:not(.n4) td:nth-child(2){width:14mm;white-space:nowrap}
.st{display:inline-block;border-radius:.8mm;padding:0 .45em;font-size:.82em;font-weight:700}
.st.ok{background:#e3f2e8;color:#1b7f3b}.st.na{background:#eef0f2;color:#6a737d}.st.wait{background:#fff1d6;color:#9a5b00}.st.no{background:#fde4e2;color:#b3261e}
tr.cur td{background:#e8f0f8!important;font-weight:700}
tr.past td{color:#8a939c}
.note{font-size:.9em;color:var(--sub);margin:.25em 0}
.box{border-left:1mm solid var(--line);background:var(--soft);padding:1mm 2mm;margin:.15em 0}
.box.em{border-color:var(--acc)}
.box b{color:var(--acc);margin-right:.5em}
ul,ol{margin:.2em 0;padding-left:4.5mm}li{margin:.18em 0}
ul.src{font-size:.88em;color:var(--sub)}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:5mm}
.cols.c46{grid-template-columns:1.15fr 1fr}
.cols h2{margin-top:.8em}
.vcard{border:1px solid var(--vc);border-left:2.2mm solid var(--vc);border-radius:1.5mm;padding:1.2mm 2.5mm}
.vcard .vbig{font-size:1.45em;font-weight:800;color:var(--vc)}
.vcard p{margin:.3em 0 0;font-size:1.02em}
ol.cond li{margin:.2em 0}
ol.cond b{display:inline}
ol.cond .ck{font-size:.8em;color:#9a5b00;background:#fff1d6;border-radius:.8mm;padding:0 .4em;margin-left:.3em}
ol.cond .ask{display:block;color:var(--sub)}
ol.cond .if{display:block;color:var(--acc);font-weight:600}
.grow{flex:1 1 0;min-height:var(--imgmin,34mm);margin:1.2mm 0 .8mm;display:flex}
.grow>*{flex:1;min-height:0}
.grid{display:grid;gap:2mm;width:100%;height:100%}
.g1{grid-template-columns:1fr}
.g2{grid-template-columns:1fr 1fr;grid-auto-rows:1fr}
.g2>figure:last-child:nth-child(odd){grid-column:span 2}   /* 사진이 홀수면 마지막 사진을 두 칸 너비로 — 빈 칸 없게 */
table.ev td,table.ev th{padding:.1em .3em;line-height:1.25;font-size:.92em}
.g3{grid-template-columns:1fr 1fr 1fr;grid-auto-rows:1fr}
figure{margin:0;display:flex;flex-direction:column;min-height:0;border:1px solid var(--line);border-radius:1mm;overflow:hidden}
.pic{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;background:var(--soft)}
.pic{position:relative}
.pic img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}  /* 그림 원래 크기가 칸 높이를 밀어내지 않게 */
.gmap{grid-template-columns:1.25fr 1fr;grid-template-rows:1fr 1fr}
.gmap figure:nth-child(2){grid-column:1;grid-row:1/3}
.gmap figure:nth-child(1){grid-column:2;grid-row:1}
.gmap figure:nth-child(3){grid-column:2;grid-row:2}
.grid.g2 .pic img,section:nth-of-type(2) .pic img{object-fit:contain}
figcaption{font-size:.78em;color:var(--sub);padding:.3em .5em;text-align:center;border-top:1px solid var(--line)}
table.nb td:nth-child(-n+3){white-space:nowrap}
.noimg{color:#a0a8b0;font-size:.8em}
.memo{flex:1 1 0;min-height:8mm;margin:2mm 0 0;border:1px dashed #b8c0c8;border-radius:1.5mm;padding:1.5mm 2.5mm;color:var(--sub);font-size:.8em;background:repeating-linear-gradient(transparent 0 6.5mm,#eef1f4 6.5mm 6.65mm)}
.memo.score{display:grid;grid-template-rows:1fr 1fr;min-height:16mm;background:none;padding:0}
.memo.score>div{display:grid;grid-template-columns:1fr 1fr;border-bottom:1px dashed #b8c0c8}
.memo.score>div:last-child{border:0}
.memo.score span{padding:1.5mm 2.5mm}
.memo.score span+span{border-left:1px dashed #b8c0c8}
.nbwrap{display:grid;grid-template-columns:1.25fr 1fr;gap:3mm;align-items:stretch}
.nbmap{border:1px solid var(--line);border-radius:1mm;height:58mm;background:#fff;overflow:hidden}
.nbleg{display:flex;flex-wrap:wrap;gap:.2em .9em;font-size:.8em;color:var(--sub);margin-top:1mm}
.nbleg i{display:inline-block;width:.95em;height:.95em;border:1px solid #888;vertical-align:-.12em;margin-right:.3em}
.nbleg .src{margin-left:auto}
ol.nblist{list-style:none;margin:0;padding:0;font-size:.92em}
ol.nblist li{margin:0 0 .12em;padding-left:1.4em;position:relative;line-height:1.22}
ol.nblist i{position:absolute;left:0;font-style:normal;color:#1f4e79;font-weight:700}
ol.nblist span{color:var(--sub);font-size:.9em}
.p2top{display:grid;grid-template-columns:1.25fr .75fr;gap:4mm;align-items:stretch}
.p2top.one{grid-template-columns:1fr}
.p2ph{display:flex;flex-direction:column}
.p2rd{display:flex;flex-direction:column}
.p2rd table.rd2{flex:1;height:100%}  /* 회차표를 사진 칸 높이에 맞춰 세로로 늘림(2026-12-08 사용자) */
.p2rd table.rd2 td{vertical-align:middle}
.grid.ph{flex:1;min-height:88mm;grid-template-rows:repeat(3,1fr)}  /* 현장 사진이 알아볼 만한 크기(2026-12-08 사용자) */
table.rd2 td,table.rd2 th{padding:.12em .3em;line-height:1.25;font-size:.92em}
table.rd2 td{white-space:nowrap}
.warn{color:#b3261e;font-weight:700;margin:.2em 0}
.foot{margin-top:1.5mm;font-size:.76em;color:var(--sub)}"""

# 네 쪽을 같은 글자 크기로: 모든 쪽이 넘치지 않는 가장 큰 글자(8~13pt, 2026-12-10 위 10.5 → 13). 남는 높이는 그림·메모 칸이 채움
FIT_JS = """() => {
  const secs = [...document.querySelectorAll('section:not(.more)')];
  const set = fs => document.documentElement.style.setProperty('--fs', fs + 'pt');
  const A = document.querySelector('table.ckA tbody'), B = document.querySelector('table.ckB tbody'), Bw = document.querySelector('.ckBwrap');
  const need = s => { s.style.height = 'auto'; const h = s.getBoundingClientRect().height; s.style.height = ''; return h; };
  const reflow = () => { if (!A || !B) return; while (B.firstElementChild) A.appendChild(B.firstElementChild); Bw.style.display = 'none';
    const s2 = A.closest('section'); const H = s2.clientHeight;
    while (need(s2) > H - 4 && A.children.length > 1) { B.insertBefore(A.lastElementChild, B.firstElementChild); }
    Bw.style.display = B.children.length ? '' : 'none'; };
  const fits = fs => { set(fs); reflow();
    return secs.every(s => { const H = s.clientHeight; s.style.height = 'auto'; const need = s.getBoundingClientRect().height; s.style.height = ''; return need <= H - 4; }); };
  let lo = 8, hi = 13;
  if (!fits(lo)) { set(lo); return [lo, 'over']; }
  if (fits(hi)) return [hi, 'ok', A ? A.children.length : 0];
  for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2; (fits(m) ? lo = m : hi = m); }
  set(lo); reflow(); return [+lo.toFixed(2), 'ok', A ? A.children.length : 0];
}"""
# 제목은 한 줄 — 넘치면 글자를 조금씩 줄여 맞춤(2026-12-16 사용자 '제목은 한줄로 쓸수 없어?')
FIT = '<script>document.querySelectorAll("h1").forEach(function(h){var s=parseFloat(getComputedStyle(h).fontSize);while(h.scrollWidth>h.clientWidth+1&&s>9){s-=0.5;h.style.fontSize=s+"px";}});</script>'
def _raw_svg(p):   # 5쪽은 공부 받기 지도 전체(축척·범례 그대로 — 1쪽은 본건 둘레만 잘라 씀)
    q = (base / p) if p and not os.path.isabs(p) else pathlib.Path(p or '')
    if not p or not q.exists(): return None
    t = q.read_text(encoding='utf-8'); t = re.sub(r'<\?xml[^>]*\?>', '', t)
    return re.sub(r'<svg([^>]*?)\s(width|height)="[^"]*"', r'<svg\1', re.sub(r'<svg([^>]*?)\s(width|height)="[^"]*"', r'<svg\1', t, 1), 1)
def _crop(t, target, half=190):   # 본건 지번 글자를 가운데로 380×380(원래 900) — 1쪽보다 넓게, 글자는 읽을 만하게
    if not t: return t
    tg = target.strip()
    m = next((mm for mm in re.finditer(r'<text x="([\d.]+)" y="([\d.]+)"[^>]*>([^<]+)</text>', t) if re.match(re.escape(tg) + r'(?![\d-])', mm.group(3))), None)
    if not m: return t
    cx, cy = float(m.group(1)), float(m.group(2))
    return re.sub(r'viewBox="[^"]*"', f'viewBox="{cx - half:.0f} {cy - half:.0f} {2 * half} {2 * half}"', t, 1)
_nbm = _crop(_raw_svg(nb.get('map')), d.get('target_jibun') or re.sub(r'^.*\s(\S+)$', r'\1', re.sub(r'\s*\(.*$', '', d['title']))) if nb else None
more = ''.join(MORE.pages(d, E, fig, img, table, header, sec, _nbm)) if NPAGE == 8 else ''
html_doc = f'<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>{css}{MORE.CSS}</style></head><body>{p1}{p2}{p3}{p4}{more}{FIT}</body></html>'
# 파일 이름: JSON 'file'이 없으면 관리번호 + 전체 주소(제목에서 괄호 앞) + 검토서 — 어느 지역 물건인지 이름만 보고 알게(2026-12-09 사용자)
_addr = re.sub(r'\s*\(.*$', '', d.get('title', ''))
name = d.get('file') or re.sub(r'\s+', ' ', re.sub(r'[^\w가-힣 .-]', ' ', str(d.get('id', '')) + ' ' + _addr + ' 검토서')).strip()
hp = os.path.join(out, f'{name}.html'); open(hp, 'w', encoding='utf-8').write(html_doc)
a4 = os.path.join(out, f'{name} A4 {NPAGE}쪽.pdf')
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(); pg.set_viewport_size({'width': 733, 'height': 1070}); pg.goto('file://' + os.path.abspath(hp)); pg.emulate_media(media='print')
    fit = pg.evaluate(FIT_JS); print('글자 크기(앞 네 쪽 같음)', fit)
    if NPAGE == 4 and MIN_FS and (fit[1] == 'over' or fit[0] < MIN_FS):
        b.close(); os.remove(hp); print(f'4쪽에 다 안 들어감(글자 {fit[0]}pt) → 8쪽으로')
        os.execve(sys.executable, [sys.executable] + sys.argv, {**os.environ, 'JBS_BOOKLET_PAGES': '8'})
    pg.pdf(path=a4, format='A4', print_background=True, prefer_css_page_size=True); b.close()

if os.environ.get('JBS_BOOKLET_NO_HTML'): os.remove(hp)   # 자동 검토서 대량 만들기(tools/onbid-auto-review.py)는 PDF만
if NPAGE == 8 and os.environ.get('JBS_BOOKLET_A3'):   # A3 두 장 양면(수동 양면 — TC-21 Free Layout Plus) → 겹쳐 반 접으면 A4 8쪽 책자: 1장 앞[8|1] 뒤[2|7], 2장 앞[6|3] 뒤[4|5]
    r = PdfReader(a4); pp = r.pages; W, H = float(pp[0].mediabox.width), float(pp[0].mediabox.height); w = PdfWriter()
    for l, rr in ((7, 0), (1, 6), (5, 2), (3, 4)):
        sh = PageObject.create_blank_page(width=W * 2, height=H)
        sh.merge_transformed_page(pp[l], Transformation().translate(0, 0)); sh.merge_transformed_page(pp[rr], Transformation().translate(W, 0)); w.add_page(sh)
    a3 = os.path.join(out, f'{name} A3 양면 책자.pdf'); w.write(a3); print(a4); print(a3); sys.exit(0)
if os.environ.get('JBS_BOOKLET_A4_ONLY') or NPAGE != 4 or not os.environ.get('JBS_BOOKLET_A3'): print(a4); sys.exit(0)   # A4 단면 그대로 인쇄(2027-01-02 — A3 반 접기 판은 JBS_BOOKLET_A3=1일 때만)
# A3 소책자: 앞면 [4|1], 뒷면 [2|3]
r = PdfReader(a4); pages = r.pages
if len(pages) != 4: print('주의: 4쪽이 아님', len(pages))
W, H = float(pages[0].mediabox.width), float(pages[0].mediabox.height)
w = PdfWriter()
for left, right in ((3, 0), (1, 2)):
    sheet = PageObject.create_blank_page(width=W * 2, height=H)
    sheet.merge_transformed_page(pages[left], Transformation().translate(0, 0))
    sheet.merge_transformed_page(pages[right], Transformation().translate(W, 0))
    w.add_page(sheet)
a3 = os.path.join(out, f'{name} A3 소책자.pdf'); w.write(a3)
print(a4); print(a3)
