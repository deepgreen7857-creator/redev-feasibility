# 물건 검토서 5~8쪽 자료 — 1~4쪽 검토서(review-booklet.py, 글·표만)에 이어 그림을 빠짐없이 크게: 5 위치도 · 6 지적도·토지이용계획도 · 7 로드뷰·현장 사진 · 8 감정서·위성 사진·확인 기록(2027-01-02 사용자 '검토서는 4장에 꽉 채우고 사진·도면은 나머지 4장으로').
# 자료가 없는 칸은 비우지 않고 '자료 없음 — 어디서 받을지'를 적어 빠진 것이 보이게 함. 앞 4쪽 글자 크기 맞추기(FIT_JS)에는 안 들어감(section.more).


def _no(what, where):
    return f'<div class="blank"><span><b>{what} 자료 없음</b><br>{where}</span></div>'


def pages(d, E, fig, img, table, header, sec, nbmap_html=None):
    maps = [m for m in d.get('maps') or [] if m.get('img')]
    photos = [x for x in d.get('photos') or [] if x.get('img')]
    rv = [x for x in photos if '로드뷰' in (x.get('cap') or '')]
    other = [x for x in photos if x not in rv]
    lu = d.get('landuse_map')           # 토지이용계획도(공부 받기에서 그릴 예정) — {img, cap}
    nb = d.get('neighbors') or {}
    grid = lambda xs, cls='': f'<div class="grid g{min(2, len(xs))} {cls}">{"".join(fig(x) for x in xs)}</div>'

    # 5쪽 — 위치도(넓은 지역·가까운 지역)
    loc = [m for m in maps if not any(k in (m.get('cap') or '') for k in ('지적', '토지이용'))] or maps
    p5 = (f'<section class="more">{header(5)}{sec("자료 1", "위치도", "넓은 지역 · 가까운 지역")}'
          + (f'<div class="grow col">{"".join(f"<div class=bigfig>{fig(m)}</div>" for m in loc[:2])}</div>' if loc else
             _no('위치도', '감정서 PDF 위치도 · 카카오맵·네이버지도 캡처 · 온비드 물건 화면 지도'))
          + '</section>')

    # 6쪽 — 지적도(맞닿은 필지) · 토지이용계획도
    jj = f'<div class="nbbig">{nbmap_html}</div>' if nbmap_html else (
        ''.join(f'<div class=bigfig>{fig(m)}</div>' for m in maps if '지적' in (m.get('cap') or '')) or
        _no('지적도', '공부 받기(data-gongbu) 요청 · 토지이음 · 디스코'))
    luh = f'<div class="bigfig">{fig(lu)}</div>' if lu and lu.get('img') else _no('토지이용계획도', '토지이음(eum.go.kr) 토지이용계획 열람 그림 — 용도지역·저촉 선')
    p6 = (f'<section class="more">{header(6)}{sec("자료 2", "지적도 · 토지이용계획도", nb.get("note", "")[:60])}'
          f'<div class="half">{jj}</div><div class="half">{luh}</div></section>')

    # 7쪽 — 로드뷰·현장 사진
    allp = rv + other
    first = allp[:4]
    p7 = (f'<section class="more">{header(7)}{sec("자료 3", "로드뷰 · 현장 사진", d.get("photo_note", ""))}'
          + (f'<div class="grow">{grid(first, "big")}</div>' if first else _no('사진', '카카오·네이버 로드뷰 · 감정서 현장 사진 · 현장 방문'))
          + '</section>')

    # 8쪽 — 나머지 사진(감정서·위성) + 현장 점검·전화 기록
    rest = allp[4:8]
    calls = ''.join('<tr><td></td><td></td><td></td><td></td></tr>' for _ in range(5))
    p8 = (f'<section class="more">{header(8)}{sec("자료 4", "감정서 · 위성 사진", "")}'
          + (grid(rest, 'mid') if rest else _no('더 볼 사진', '감정서 PDF 사진면 · 위성(카카오 스카이뷰) 캡처'))
          + f'{sec("", "현장에서 볼 것")}<ul class="chk">'
          + ''.join(f'<li>☐ {E(t)}</li>' for t in ('지적 도로와 실제 길이 맞닿는지(차 진입)', '경계 말뚝·담장·옆 땅 침범', '분묘·송전선·경작·적치물',
                                                     '물(배수)·경사·성토 필요', '주변 시세(중개사 1곳 이상)', '석남동에서 걸린 시간'))
          + f'</ul>{sec("", "전화·방문 기록")}<table class="cf calls"><thead><tr><th style="width:13%">날짜</th><th style="width:22%">기관·담당</th><th>물은 것</th><th style="width:34%">답</th></tr></thead><tbody>{calls}</tbody></table>'
          + f'<div class="grow"><div class="memo"><span>메모</span></div></div></section>')
    return [p5, p6, p7, p8]


CSS = """
section.more .grow{flex:1 1 auto;min-height:0;display:flex;flex-direction:column}
section.more .col{gap:3mm}
section.more .bigfig{flex:1 1 0;min-height:0;display:flex}
section.more .bigfig figure{flex:1;display:flex;flex-direction:column;margin:0}
section.more .bigfig .pic{flex:1;min-height:0}
section.more .bigfig img{width:100%;height:100%;object-fit:contain}
section.more .half{flex:1 1 0;min-height:0;display:flex;flex-direction:column;margin-bottom:2mm}
section.more .nbbig{flex:1;min-height:0;display:flex;justify-content:center}
section.more .nbbig svg{width:100%;height:100%}
section.more .grid.big img{height:118mm;width:100%;object-fit:cover}
section.more .grid.mid img{height:66mm;width:100%;object-fit:cover}
section.more .blank{flex:1;border:1.5px dashed #9ab;border-radius:6px;display:flex;align-items:center;justify-content:center;text-align:center;color:#678;min-height:60mm;padding:4mm}
section.more ul.chk{list-style:none;padding-left:0;columns:2;margin:1mm 0}
section.more table.cf{width:100%;border-collapse:collapse;margin:1mm 0}
section.more table.cf th,section.more table.cf td{border:1px solid #bcc8d2;padding:1.2mm 1.5mm;vertical-align:top}
section.more table.calls td{height:9mm}
"""
