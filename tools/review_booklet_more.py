# 물건 검토서 5~8쪽 — 4쪽 틀(review-booklet.py)에 이어 지도·사진 크게, 시세·수익 근거, 원문·확인 기록·메모를 A4 네 쪽으로 더한다(2027-01-02 사용자 '4장으로 안 되면 8장짜리, A4로').
# 필기하며 읽으므로 칸마다 여백·빈 줄을 둠. 앞 4쪽 글자 크기 맞추기(FIT_JS)에는 안 들어감(section.more).
import re


def pages(d, E, fig, img, table, header, sec, nbmap_html=None):
    maps = d.get('maps') or []
    photos = d.get('photos') or []
    nb = d.get('neighbors') or {}
    pt = d.get('profit_table') or {'head': [], 'rows': [], 'basis': '', 'decision': ''}
    sp = d.get('summary_profit') or {'head': [], 'rows': []}
    ck = {r[0]: r for r in d.get('checks') or [] if len(r) == 4}
    line = lambda n: ''.join('<div class="wl"></div>' for _ in range(n))   # 필기 줄

    # 5쪽 — 위치·지적도 크게 + 맞닿은 필지
    nb_map = f'<div class="nbbig">{nbmap_html}</div>' if nbmap_html else ''
    big_maps = ''.join(f'<div class="bigfig">{fig(m)}</div>' for m in maps if m.get('img')) or (
        '<div class="blank"><span>위치도·지적도 없음 — 토지이음·디스코 지적도를 붙이거나 그려 넣기</span></div>')
    nb_tbl = table(nb.get('head', []), [[E(x) for x in r] for r in nb.get('rows', [])], 'ev') if nb.get('rows') else ''
    p5 = (f'<section class="more">{header(5)}{sec("⑥", "위치 · 지적도 크게", "맞닿은 필지·도로 확인용")}'
          f'<div class="grow mg">{nb_map or big_maps}</div>'
          + (f'{sec("", "맞닿은 필지", nb.get("note", ""))}{nb_tbl}' if nb_tbl else '')
          + f'{sec("", "도로·경계 메모")}<div class="wls">{line(5)}</div></section>')

    # 6쪽 — 사진 크게(로드뷰·감정서)
    ph = [x for x in photos if x.get('img')]
    ph_html = (f'<div class="grid g2 big">{"".join(fig(x) for x in ph[:6])}</div>' if ph else
               '<div class="blank tall"><span>사진 없음 — 로드뷰·위성 사진을 붙이거나 현장 스케치</span></div>')
    p6 = (f'<section class="more">{header(6)}{sec("⑦", "현장 사진 크게", d.get("photo_note", ""))}'
          f'<div class="grow">{ph_html}</div>'
          f'{sec("", "현장에서 볼 것")}<ul class="chk">'
          + ''.join(f'<li>☐ {E(t)}</li>' for t in ('지적 도로와 실제 길이 맞닿는지(차 진입)', '경계 말뚝·담장·옆 땅 침범', '분묘·송전선·경작·적치물',
                                                     '물(배수)·경사·성토 필요', '주변 시세(중개사 1곳 이상)', '석남동에서 걸린 시간'))
          + f'</ul><div class="wls">{line(3)}</div></section>')

    # 7쪽 — 시세·수익 근거
    c24 = ck.get(24); c26 = ck.get(26); c32 = ck.get(32)
    basis = ''.join(f'<p class="note"><b>{E(r[1])}</b> {E(r[3])}</p>' for r in (c24, c26, c32) if r)
    ev = ''.join(f'{sec("", e.get("title", "근거"), e.get("sub", ""))}' + table(e['head'], [[E(x) for x in r] for r in e['rows']], 'ev')
                 for e in (d.get('evidence') or []) if e.get('rows'))
    p7 = (f'<section class="more">{header(7)}{sec("⑧", "시세 · 수익 근거", pt.get("basis", ""))}{basis}'
          + table(pt.get('head', []), [[E(x) for x in r] for r in pt.get('rows', [])], 'profit')
          + f'<div class="box em"><b>판단</b>{E(pt.get("decision", ""))}</div>'
          + (f'{sec("", "세후 수익 (매도가별)")}' + table(sp['head'], [[E(x) for x in r] for r in sp['rows']], 'sum') if sp.get('rows') else '')
          + ev
          + f'{sec("", "출구 — 누가 얼마에 살까")}<ul>' + ''.join(f'<li>{E(x)}</li>' for x in d.get('exit') or []) + '</ul>'
          + f'<div class="grow"><div class="wls">{line(6)}</div></div></section>')

    # 8쪽 — 원문·확인 기록·메모
    conds = ''.join(f'<tr><td>{E(c["what"])}</td><td>{E(c["ask"])}</td><td class="ans"></td></tr>' for c in d.get('conditions') or [])
    calls = ''.join('<tr><td></td><td></td><td></td><td></td></tr>' for _ in range(6))
    p8 = (f'<section class="more">{header(8)}{sec("⑨", "확인 기록", "전화·방문으로 확인한 답을 적는 칸")}'
          f'<table class="cf"><thead><tr><th style="width:22%">확인할 것</th><th>어디에 묻나</th><th style="width:34%">답</th></tr></thead><tbody>{conds}</tbody></table>'
          f'{sec("", "전화·방문 기록")}<table class="cf calls"><thead><tr><th style="width:14%">날짜</th><th style="width:22%">기관·담당</th><th>물은 것</th><th style="width:34%">답</th></tr></thead><tbody>{calls}</tbody></table>'
          f'{sec("", "원문")}<ul class="src">' + ''.join(f'<li>{E(x)}</li>' for x in d.get('sources') or []) + '</ul>'
          + f'{sec("", "입찰 결정")}<div class="memo dec"><div><span>넣을지</span><span>☐ 넣음 ☐ 안 넣음 ☐ 다음 회차</span></div><div><span>입찰가</span><span></span></div></div>'
          + f'<div class="grow"><div class="memo"><span>메모</span></div></div></section>')
    return [p5, p6, p7, p8]


CSS = """
section.more .grow{flex:1 1 auto;min-height:0;display:flex;flex-direction:column}
section.more .mg img{max-height:150mm;width:100%;object-fit:contain}
section.more .nbbig{display:flex;justify-content:center}
section.more .nbbig svg{width:100%;height:auto;max-height:165mm}
section.more .bigfig img{max-height:118mm;width:100%;object-fit:contain}
section.more .grid.big img{height:74mm;width:100%;object-fit:cover}
section.more .blank{flex:1;border:1.5px dashed #9ab;border-radius:6px;display:flex;align-items:center;justify-content:center;color:#789;min-height:70mm}
section.more .blank.tall{min-height:150mm}
section.more .wls{flex:1 1 auto}
section.more .wl{border-bottom:1px solid #c9d3db;height:8.5mm}
section.more ul.chk{list-style:none;padding-left:0;columns:2;margin:1mm 0}
section.more table.cf{width:100%;border-collapse:collapse;margin:1mm 0}
section.more table.cf th,section.more table.cf td{border:1px solid #bcc8d2;padding:1.2mm 1.5mm;vertical-align:top}
section.more table.cf td.ans{height:12mm}
section.more table.calls td{height:10mm}
section.more .memo.dec{min-height:auto}
"""
