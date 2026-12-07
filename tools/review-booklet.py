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
maps = d.get('maps', [])
nb = d.get('neighbors')
nb_html = (f'<div class="cell"><div class="cellh">인근 토지 현황</div>' + table(nb['head'], [[E(x) for x in r] for r in nb['rows']], 'nb') + (f'<p class="note">{E(nb.get("note",""))}</p>' if nb.get('note') else '') + '</div>') if nb else ''
nb_html = (f'<h2>인근 토지 현황</h2>' + table(nb['head'], [[E(x) for x in r] for r in nb['rows']], 'nb') + (f'<p class="note">{E(nb.get("note",""))}</p>' if nb.get('note') else '')) if nb else ''
p2 = f'''<section>{header(2)}
<h2>① 기본 현황</h2>
{table(['항목','내용'], [[E(k), E(x)] for k, x in c.items()], 'kv')}
<div class="grow" style="--imgmin:{d.get('p2_min', 70)}mm"><div class="grid {'gmap' if len(maps) == 3 else 'g' + str(max(1, len(maps)))}">{''.join(fig(m) for m in maps)}</div></div>
{nb_html}
</section>'''

photos = d.get('photos', [])
p3 = f'''<section>{header(3)}
<h2>현장 사진 <small>{E(d.get('photo_note',''))}</small></h2>
<div class="grow" style="--imgmin:{d.get('p3_min', 95)}mm"><div class="grid g3">{''.join(fig(x) for x in photos)}</div></div>
<h2>② 체크표 <small>✔ 확인 · – 해당 없음 · ⏳ 남은 길(보수 가정)</small></h2>
{table(['묶음','','내용'], [[E(r[0]), ICON.get(r[1], E(r[1])), E(r[2])] for r in d["checks"]], 'checks')}
</section>'''

pt = d['profit_table']
p4 = f'''<section>{header(4)}
<h2>전 회차표</h2>
{table(['회차','마감','최저가','감정 대비','결과'], [[E(x) for x in r] for r in d["rounds"]], 'rounds')}
<h2>③ 1차 판정</h2><p>{E(d["first_judgment"])}</p>
<h2>④ 2차 판정 — 회차별 수익표</h2>
<p class="note">{E(pt["basis"])}</p>
{table(pt["head"], [[E(x) for x in r] for r in pt["rows"]], 'profit')}
<p><b>판단:</b> {E(pt["decision"])}</p>
<h2>출구 · 세금 · 거리</h2><ul>{''.join(f'<li>{E(x)}</li>' for x in d["exit"])}</ul>
<h2>원문</h2><ul>{''.join(f'<li>{E(x)}</li>' for x in d["sources"])}</ul>
{img(d.get("p4_image"))}
<h2>결과 기록 (채점)</h2>
<table class="score"><tr><td>실제 결과</td><td></td><td>낙찰가·응찰자</td><td></td></tr><tr><td>예측 맞음/틀림</td><td></td><td>틀린 원인(체크 칸)</td><td></td></tr></table>
</section>'''

css = '''@page{size:A4;margin:7mm 8mm}
:root{--fs:9.6pt}
body{font-family:"Noto Sans CJK KR","Noto Sans KR",sans-serif;color:#1d1d1f;line-height:var(--lh,1.42);margin:0}
section{page-break-after:always;height:283mm;overflow:hidden;display:flex;flex-direction:column;font-size:var(--fs);line-height:var(--lh,1.42)}
section>*{flex:none}
section:last-child{page-break-after:auto}
.hd{display:flex;justify-content:space-between;font-size:.78em;color:#777;border-bottom:1px solid #ccc;padding-bottom:1.2mm;margin-bottom:2mm}
h1{font-size:1.75em;margin:1mm 0 2mm}
h2{font-size:1.14em;margin:.9em 0 .35em;border-left:3px solid #1d1d1f;padding-left:2mm}
h2 small{font-size:.7em;color:#777;font-weight:400}
.verdict{align-self:flex-start;border:2.5px solid;border-radius:2mm;padding:1.2mm 4mm;font-size:1.55em;font-weight:700}
.why{font-size:1.04em;margin:.4em 0}
table{border-collapse:collapse;width:100%;margin:.2em 0}
th,td{border:1px solid #c9c9c9;padding:.25em .5em;vertical-align:top;text-align:left}
th{background:#f1f1f1;font-weight:600}
table.kv td:first-child{width:26mm;background:#fafafa;font-weight:600}
table.checks td:first-child{width:18mm;font-weight:600}
table.checks td:nth-child(2){width:6mm;text-align:center}
.ok{color:#1b7f3b}.na{color:#888}.wait{color:#b26a00}.no{color:#b3261e}
.note{font-size:.85em;color:#555;margin:.2em 0}
.if{color:#333}
ul{margin:.2em 0;padding-left:5mm}li{margin:.15em 0}
.grow{flex:1 1 0;min-height:var(--imgmin,38mm);margin:2mm 0 1mm;display:flex}
.grow>*{flex:1;min-height:0}
.grid{display:grid;gap:2mm;width:100%;height:100%}
.g2{grid-template-columns:1fr 1fr;grid-auto-rows:1fr}
.g3{grid-template-columns:1fr 1fr 1fr;grid-auto-rows:1fr}
figure{margin:0;display:flex;flex-direction:column;min-height:0;border:1px solid #ddd}
.pic{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;background:#f6f6f6}
.pic img{width:100%;height:100%;object-fit:cover}
.g1{grid-template-columns:1fr}
.gmap{grid-template-columns:1.25fr 1fr;grid-template-rows:1fr 1fr}
.gmap figure:nth-child(2){grid-column:1;grid-row:1/3}
.gmap figure:nth-child(1){grid-column:2;grid-row:1}
.gmap figure:nth-child(3){grid-column:2;grid-row:2}
.grid.g2 .pic img,section:nth-of-type(2) .pic img{object-fit:contain}
figcaption{font-size:.8em;color:#444;padding:.3em .5em;text-align:center}
.cell{display:flex;flex-direction:column;min-height:0;overflow:hidden}
.cellh{font-weight:700;font-size:.95em;margin-bottom:.2em}
table.nb td:nth-child(-n+3){white-space:nowrap}
.noimg{color:#999;font-size:8pt}
.score td{height:2.4em}.score td:nth-child(odd){width:24mm;background:#fafafa;font-size:.85em}
.foot{margin-top:auto;padding-top:2mm;font-size:.78em;color:#777}'''


# 쪽마다 글자 크기를 찾아 빈 여백 없이 채운다: 넘치지 않는 가장 큰 글자(7~14pt) → 남는 높이는 그림이 채움
FIT_JS = """() => {
  const out = [];
  for (const s of document.querySelectorAll('section')) {
    const H = s.clientHeight; const fits = fs => { s.style.setProperty('--fs', fs + 'pt'); s.style.height = 'auto'; const need = s.getBoundingClientRect().height; s.style.height = ''; return need <= H - 8; };
    const used = fs => { s.style.setProperty('--fs', fs + 'pt');
      let h = 0; for (const c of s.children) { if (c.classList.contains('grow')) continue; const r = c.getBoundingClientRect(); h = Math.max(h, r.bottom - s.getBoundingClientRect().top); } return h; };
    const hasImg = !!s.querySelector('.grow');
    let lo = 7, hi = 14;
    if (!fits(lo)) { out.push([lo, 'over']); continue; }
    for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; (fits(m) ? lo = m : hi = m); }
    s.style.setProperty('--fs', lo + 'pt');
    if (!hasImg) { let a = 1.42, z = 2.0; for (let i = 0; i < 14; i++) { const m = (a + z) / 2; s.style.setProperty('--lh', m); s.style.height = 'auto'; const need = s.getBoundingClientRect().height; s.style.height = ''; (need <= H - 8 ? a = m : z = m); } s.style.setProperty('--lh', a); }
    out.push([+lo.toFixed(2), hasImg]);
  }
  return out;
}"""
html_doc = f'<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>{css}</style></head><body>{p1}{p2}{p3}{p4}</body></html>'
name = d.get('file', 'review')
hp = os.path.join(out, f'{name}.html'); open(hp, 'w', encoding='utf-8').write(html_doc)
a4 = os.path.join(out, f'{name} A4 4쪽.pdf')
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(); pg.set_viewport_size({'width':733,'height':1070}); pg.goto('file://' + os.path.abspath(hp)); pg.emulate_media(media='print'); print('글자 크기', pg.evaluate(FIT_JS)); pg.pdf(path=a4, format='A4', print_background=True, prefer_css_page_size=True); b.close()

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
