# 물건 검토서 4쪽 소책자 만들기 — 물건 하나의 검토 자료(JSON)로 A4 4쪽 PDF와, A3 한 장을 반 접어 양면으로 읽는 소책자 PDF(앞면: 4쪽|1쪽, 뒷면: 2쪽|3쪽)를 만든다.
#  양식은 review/물건검토-기본틀.md: 1쪽 결론 · 2쪽 기본사항 카드(전 회차표·원문·위치) · 3쪽 체크표 · 4쪽 회차별 수익표·출구·채점 칸
#  python3 tools/review-booklet.py <물건.json> <출력 폴더>   (Playwright 크로미움·pypdf 필요)
#  A3 인쇄: 양면, '짧은 쪽으로 넘김', 실제 크기 — 반으로 접으면 1→2→3→4쪽 순서.
import json, sys, html, os, base64, pathlib
from playwright.sync_api import sync_playwright
from pypdf import PdfReader, PdfWriter, PageObject, Transformation

src, out = sys.argv[1], sys.argv[2]
d = json.load(open(src, encoding='utf-8'))
os.makedirs(out, exist_ok=True)
E = lambda s: html.escape(str(s if s is not None else ''))
base = pathlib.Path(src).parent

def img(p, h):
    if not p: return ''
    q = (base / p) if not os.path.isabs(p) else pathlib.Path(p)
    if not q.exists(): return f'<div class="noimg">그림 없음: {E(p)}</div>'
    b = base64.b64encode(q.read_bytes()).decode()
    return f'<img src="data:image/png;base64,{b}" style="max-height:{h}mm;max-width:100%">'

def table(head, rows, cls=''):
    th = ''.join(f'<th>{E(h)}</th>' for h in head)
    tr = ''.join('<tr>' + ''.join(f'<td>{c}</td>' for c in r) + '</tr>' for r in rows)
    return f'<table class="{cls}"><thead><tr>{th}</tr></thead><tbody>{tr}</tbody></table>'

ICON = {'ok': '<b class="ok">✔</b>', 'na': '<b class="na">–</b>', 'wait': '<b class="wait">⏳</b>', 'no': '<b class="no">✘</b>'}
VERDICT_COLOR = {'입찰': '#1b7f3b', '조건부': '#b26a00', '보류': '#5b5b5b', '제외': '#b3261e'}

def header(page):
    return f'<div class="hd"><span>{E(d["title"])}</span><span>{E(d["kind"])} · {E(d["id"])} · 검토 {E(d["date"])}</span><span>{page}/4</span></div>'

v = d['verdict']; vc = next((c for k, c in VERDICT_COLOR.items() if v.startswith(k)), '#333')
e = d['entry']
p1 = f'''<section>{header(1)}
<h1>{E(d["title"])}</h1>
<div class="verdict" style="border-color:{vc};color:{vc}">{E(v)}</div>
<p class="why">{E(d["why"])}</p>
<h2>들어가기</h2>
{table(['항목','내용'], [[E(k), E(x)] for k, x in e.items()], 'kv')}
<h2>세후 수익 (요약)</h2>
{table(d["summary_profit"]["head"], [[E(c) for c in r] for r in d["summary_profit"]["rows"]])}
<p class="note">{E(d["summary_profit"].get("note",""))}</p>
<h2>남은 조건 — 답에 따라</h2>
<ul>{''.join(f'<li><b>{E(c["what"])}</b> — {E(c["ask"])}<br><span class="if">→ {E(c["then"])}</span></li>' for c in d["conditions"])}</ul>
<h2>다음 회차 예측</h2><p>{E(d["prediction"])}</p>
<p class="foot">결론은 예측입니다. 입찰 직전 등기부(말소사항 포함) 확인, 잔금 뒤 이전·말소 확인.</p>
</section>'''

c = d['card']
p2 = f'''<section>{header(2)}
<h2>① 기본사항 카드</h2>
{table(['항목','내용'], [[E(k), E(x)] for k, x in c.items()], 'kv')}
<h2>전 회차표</h2>
{table(['회차','마감','최저가','감정 대비','결과'], [[E(x) for x in r] for r in d["rounds"]], 'rounds')}
<h2>원문</h2><ul>{''.join(f'<li>{E(x)}</li>' for x in d["sources"])}</ul>
<div class="imgs">{img(d.get("map_image"), 70)}</div>
</section>'''

p3 = f'''<section>{header(3)}
<h2>② 체크표 <small>✔ 확인 · – 해당 없음 · ⏳ 남은 길(보수 가정)</small></h2>
{table(['묶음','','내용'], [[E(r[0]), ICON.get(r[1], E(r[1])), E(r[2])] for r in d["checks"]], 'checks')}
<h2>③ 1차 판정</h2><p>{E(d["first_judgment"])}</p>
</section>'''

pt = d['profit_table']
p4 = f'''<section>{header(4)}
<h2>④ 2차 판정 — 회차별 수익표</h2>
<p class="note">{E(pt["basis"])}</p>
{table(pt["head"], [[E(x) for x in r] for r in pt["rows"]], 'profit')}
<p><b>판단:</b> {E(pt["decision"])}</p>
<h2>출구 · 세금 · 거리</h2><ul>{''.join(f'<li>{E(x)}</li>' for x in d["exit"])}</ul>
<div class="imgs">{img(d.get("photo_image"), 62)}</div>
<h2>결과 기록 (채점)</h2>
<table class="score"><tr><td>실제 결과</td><td></td><td>낙찰가·응찰자</td><td></td></tr><tr><td>예측 맞음/틀림</td><td></td><td>틀린 원인(체크 칸)</td><td></td></tr></table>
</section>'''

css = '''@page{size:A4;margin:12mm 12mm 12mm 12mm}
body{font-family:"Noto Sans CJK KR","Noto Sans KR",sans-serif;font-size:9.6pt;color:#1d1d1f;line-height:1.45;margin:0}
section{page-break-after:always;height:270mm;overflow:hidden;position:relative}
section:last-child{page-break-after:auto}
.hd{display:flex;justify-content:space-between;font-size:7.5pt;color:#777;border-bottom:1px solid #ccc;padding-bottom:1.5mm;margin-bottom:3mm}
h1{font-size:17pt;margin:2mm 0 3mm}
h2{font-size:11pt;margin:4mm 0 1.5mm;border-left:3px solid #1d1d1f;padding-left:2mm}
h2 small{font-size:7.5pt;color:#777;font-weight:400}
.verdict{display:inline-block;border:2.5px solid;border-radius:2mm;padding:1.5mm 4mm;font-size:15pt;font-weight:700}
.why{font-size:10pt;margin:2mm 0}
table{border-collapse:collapse;width:100%;margin:1mm 0}
th,td{border:1px solid #c9c9c9;padding:1mm 1.6mm;vertical-align:top;text-align:left}
th{background:#f1f1f1;font-weight:600}
table.kv td:first-child{width:24mm;background:#fafafa;font-weight:600}
table.checks td:first-child{width:18mm;font-weight:600}
table.checks td:nth-child(2){width:6mm;text-align:center}
.ok{color:#1b7f3b}.na{color:#888}.wait{color:#b26a00}.no{color:#b3261e}
.note{font-size:8pt;color:#555;margin:1mm 0}
.if{color:#333}
ul{margin:1mm 0;padding-left:5mm}li{margin:0.6mm 0}
.imgs{text-align:center;margin-top:2mm}
.noimg{color:#999;font-size:8pt}
.score td{height:9mm}.score td:nth-child(odd){width:24mm;background:#fafafa;font-size:8pt}
.foot{position:absolute;bottom:0;font-size:7.5pt;color:#777}'''

html_doc = f'<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>{css}</style></head><body>{p1}{p2}{p3}{p4}</body></html>'
name = d.get('file', 'review')
hp = os.path.join(out, f'{name}.html'); open(hp, 'w', encoding='utf-8').write(html_doc)
a4 = os.path.join(out, f'{name} A4 4쪽.pdf')
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(); pg.goto('file://' + os.path.abspath(hp)); pg.pdf(path=a4, format='A4', print_background=True, prefer_css_page_size=True); b.close()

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
