# 공매 물건 로드뷰 사진 받기 — 카카오(다음)지도 로드뷰를 물건 쪽으로 돌려 찍어 소책자 사진 칸에 넣을 그림(rv1~3.jpg)을 만든다(2026-12-16 사용자 '사진자료가 있어야 감을 잡잖아, 다음지도·네이버지도 로드뷰를 찾아서 소책자에 실어야').
#  python3 tools/onbid-roadview.py <좌표 json {관리번호: [경도, 위도]}> <그림 폴더> [--shots 3]
#   · map.kakao.com/link/roadview/위도,경도 → 가장 가까운 파노라마로 감 → 주소창의 urlX·urlY(WCONGNAMUL = EPSG:5181 × 2.5)로 촬영 위치를 알아
#     물건 쪽 방위(pan)를 계산 → 그 방위와 ±45°로 찍음. 아래쪽 작은 지도는 잘라 냄. 화면이 거의 검으면(로드뷰 없음·그림 못 그림) 버림
#   · 결과: <그림 폴더>/<관리번호>/rv1.jpg … + rv.json {pano, date, dist_m, pans}
import json, os, sys, math, argparse, re, time
from urllib.parse import urlparse, parse_qs

ap = argparse.ArgumentParser()
ap.add_argument('coords'); ap.add_argument('out'); ap.add_argument('--shots', type=int, default=3)
a = ap.parse_args()
C = json.load(open(a.coords, encoding='utf-8'))
if not C: print('로드뷰: 좌표 없음'); sys.exit(0)
from pyproj import Transformer
from PIL import Image, ImageStat
from playwright.sync_api import sync_playwright
T = Transformer.from_crs(4326, 5181, always_xy=True)

def dark(p):
    st = ImageStat.Stat(Image.open(p).convert('L')); return st.mean[0] < 25 or st.stddev[0] < 8

done = 0
with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'])
    pg = br.new_page(viewport={'width': 800, 'height': 968}, locale='ko-KR')
    for no, (lon, lat) in C.items():
        od = os.path.join(a.out, no); os.makedirs(od, exist_ok=True)
        try:
            pg.goto(f'https://map.kakao.com/link/roadview/{lat},{lon}', wait_until='domcontentloaded', timeout=45000); pg.wait_for_timeout(7000)
            q = parse_qs(urlparse(pg.url).query)
            pano = (q.get('panoid') or [None])[0]; ux, uy = q.get('urlX'), q.get('urlY')
            if not (pano and ux and uy): print('로드뷰 없음', no); continue
            px, py = float(ux[0]) / 2.5, float(uy[0]) / 2.5
            tx, ty = T.transform(lon, lat)
            dist = math.hypot(tx - px, ty - py)
            if dist > 120: print('로드뷰가 너무 멂', no, round(dist)); continue
            b = (math.degrees(math.atan2(tx - px, ty - py)) + 360) % 360
            pans = [b, (b - 45) % 360, (b + 45) % 360][:a.shots]
            date = ''
            try: date = (re.search(r'20\d\d년\s*\d\d월', pg.inner_text('body')) or [''])[0]
            except Exception: pass
            n = 0
            for i, p in enumerate(pans, 1):
                pg.goto(f'https://map.kakao.com/?panoid={pano}&pan={p:.1f}&zoom=0&map_type=TYPE_MAP&map_attribute=ROADVIEW&urlX={ux[0]}&urlY={uy[0]}', wait_until='domcontentloaded', timeout=45000)
                pg.wait_for_timeout(6000)
                raw = os.path.join(od, f'_rv{i}.png'); pg.screenshot(path=raw)
                im = Image.open(raw).convert('RGB').crop((0, 80, 800, 705)); os.remove(raw)
                f = os.path.join(od, f'rv{i}.jpg'); im.save(f, quality=86)
                if dark(f): os.remove(f); continue
                n += 1
            json.dump({'pano': pano, 'date': date, 'dist_m': round(dist), 'pans': [round(p) for p in pans], 'n': n}, open(os.path.join(od, 'rv.json'), 'w', encoding='utf-8'), ensure_ascii=False)
            done += n > 0
            print('로드뷰', no, n, '장', date, f'{round(dist)}m')
        except Exception as e:
            print('로드뷰 실패', no, str(e)[:120])
    br.close()
print('로드뷰 받은 물건', done)
