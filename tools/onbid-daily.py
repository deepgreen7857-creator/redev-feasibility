# 공매 일일 보고서 — 수집 묶음(data-onbid) 전 물건(앞으로 60일 마감)을 자동 1차로 판정해 '오늘 사람이 볼 것'을 한 장으로 정리하고, 지난 보고서와 비교해 새 물건·등급 오른 물건을 표시한다.
# 2026-12-18 사용자 '공매 검토를 매일 보고서로 돌리고 자동화'. Claude 토큰을 쓰지 않음(GitHub Actions '공매 소책자' 뒤에 돎).
# 사용: python tools/onbid-daily.py <data-onbid 폴더> <data-gongbu 결과 폴더> <data-onbid-files 폴더> [--out 보고서.md]
#   → <files>/일일보고/<날짜>.md · 최신.json(관리번호 → 판정·최저가 — 다음 비교용), 표준 출력 = 보고서(이슈 본문)
import argparse, datetime, glob, json, os, re, subprocess, sys

ap = argparse.ArgumentParser()
ap.add_argument('data'); ap.add_argument('gongbu'); ap.add_argument('files')
ap.add_argument('--days', type=int, default=60); ap.add_argument('--out', default=None)
a = ap.parse_args()
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KST = datetime.timezone(datetime.timedelta(hours=9))
now = datetime.datetime.now(KST)
FRM = now.strftime('%Y-%m-%d %H:%M'); TO = (now + datetime.timedelta(days=a.days)).strftime('%Y-%m-%d 23:59')
WORK = os.path.join(os.environ.get('RUNNER_TEMP', '/tmp'), 'onbid-daily')

r = subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'onbid-auto-review.py'), a.data, WORK, '--from', FRM, '--to', TO, '--json-only']
                   + (['--gongbu', a.gongbu] if os.path.isdir(a.gongbu) else []), capture_output=True, text=True)
if r.returncode: print(r.stderr[-800:], file=sys.stderr)
auto = {}
for p in glob.glob(f'{WORK}/json/*.json'):
    d = json.load(open(p, encoding='utf-8')); auto[d['id']] = d

booklets = {}
try: booklets = json.load(open(os.path.join(a.files, '소책자목록.json'), encoding='utf-8')).get('items', {})
except Exception: pass
DIR = os.path.join(a.files, '일일보고'); os.makedirs(DIR, exist_ok=True)
prev = {}
try: prev = json.load(open(os.path.join(DIR, '최신.json'), encoding='utf-8')).get('items', {})
except Exception: pass

man = lambda v: '—' if not v else (f'{v / 1e8:,.2f}억' if v >= 1e8 else f'{v / 1e4:,.0f}만')
def rank(v):   # 판정 순위(작을수록 위)
    if '시세가 감정가보다 높음' in v: return 0
    if v.startswith('조건부'): return 1
    if v.startswith('후보 A') and '이상 신호' not in v: return 2
    if v.startswith('후보 B') and '이상 신호' not in v: return 3
    if v.startswith('후보 A'): return 4
    if '이상 신호' in v: return 5
    if v.startswith('후보 B'): return 6
    if v.startswith('후보 C'): return 7
    if v.startswith('보류'): return 8
    return 9
def nfail(d):
    m = re.search(r'(\d+)회 유찰', d['verdict'] + ' ' + json.dumps(d.get('entry') or {}, ensure_ascii=False))
    return int(m.group(1)) if m else None
def line(no, d, why=''):
    m = d['_meta']; b = booklets.get(no) or {}
    pct = f"감정가의 {m['minBid'] / m['appraisal'] * 100:.0f}%" if m.get('appraisal') and m.get('minBid') else '감정가 없음'
    nf = nfail(d); nft = '최초' if nf == 0 else f'{nf}회 유찰' if nf else ''
    link = f" · [소책자]({b['url']})" if b.get('url') else ''
    title = re.sub(r'\s*\(지목.*$', '', d['title'])[:44]
    return f"- **{title}** — {nft} · 최저가 {man(m['minBid'])}({pct}) · 마감 {m['bidEnd'][5:10].replace('-', '.')} · {d['verdict'].split(' — ')[0]}{(' — ' + d['verdict'].split(' — ', 1)[1][:46]) if ' — ' in d['verdict'] else ''}{why}{link}"

live = {no: d for no, d in auto.items() if (d['_meta'].get('bidEnd') or '') >= FRM}
cnt = {}
for d in live.values():
    k = d['verdict'].split(' — ')[0].split('(')[0].strip(); cnt[k] = cnt.get(k, 0) + 1
new = [no for no in live if no not in prev]
up = [no for no in live if no in prev and rank(live[no]['verdict']) < rank(prev[no]['v'])]
soon = (now + datetime.timedelta(days=3)).strftime('%Y-%m-%d 23:59')
top = sorted([no for no, d in live.items() if rank(d['verdict']) <= 3], key=lambda n: (live[n]['_meta']['bidEnd'], rank(live[n]['verdict'])))

L = [f"# 공매 일일 보고서 {now.strftime('%Y-%m-%d %H:%M')}", '',
     f"앞으로 {a.days}일 안 마감 {len(live)}건 · " + ' · '.join(f'{k} {v}' for k, v in sorted(cnt.items(), key=lambda kv: -kv[1])), '',
     '보는 순서: 시세가 감정가보다 높음 → 조건부 → 후보 A → 후보 B (이상 신호가 붙은 것은 싸게 남은 이유부터)', '',
     f'## 1. 오늘 사람이 볼 것 ({len(top)}건, 마감 가까운 순)']
L += [line(no, live[no]) for no in top[:40]] or ['- 없음']
if len(top) > 40: L.append(f'- … 그 밖 {len(top) - 40}건은 목록 화면')
L += ['', f'## 2. 마감 3일 안 (사람 검토 대상)']
L += [line(no, live[no]) for no in top if live[no]['_meta']['bidEnd'] <= soon] or ['- 없음']
L += ['', f'## 3. 등급이 오른 물건 ({len(up)}건 — 유찰·시세 변화)']
L += [line(no, live[no], f" (전: {prev[no]['v'].split(' — ')[0]})") for no in sorted(up, key=lambda n: rank(live[n]['verdict']))[:30]] or ['- 없음']
newtop = sorted([n for n in new if rank(live[n]['verdict']) <= 6], key=lambda n: rank(live[n]['verdict']))
L += ['', f'## 4. 새로 올라온 물건 ({len(new)}건 중 후보 이상 {len(newtop)}건)' if prev else '## 4. 새로 올라온 물건 (첫 보고서 — 다음부터 비교)']
L += [line(no, live[no]) for no in newtop[:30]] or ['- 없음']
L += ['', '목록·소책자: https://www.jbslab.co.kr/judge/booklets.html · 기준: review/공매-종합검토-매뉴얼.md 13-2-1']
txt = '\n'.join(L)

day = now.strftime('%Y-%m-%d')
open(os.path.join(DIR, f'{day}.md'), 'w', encoding='utf-8').write(txt)
json.dump({'at': FRM, 'items': {no: {'v': d['verdict'], 'min': d['_meta'].get('minBid'), 'end': d['_meta'].get('bidEnd')} for no, d in live.items()}},
          open(os.path.join(DIR, '최신.json'), 'w', encoding='utf-8'), ensure_ascii=False)
for p in sorted(glob.glob(os.path.join(DIR, '20*.md')))[:-60]: os.remove(p)   # 보고서는 60일치만
if a.out: open(a.out, 'w', encoding='utf-8').write(txt)
print(txt)
