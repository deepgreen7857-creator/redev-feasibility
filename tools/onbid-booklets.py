# 공매 소책자 자동 발행 — 수집 묶음(data-onbid)으로 7일 안 마감 물건 전부의 A3 검토 소책자를 만들어 GitHub 릴리스(onbid-booklet-<마감일>)에 <관리번호>.pdf로 올리고 목록(소책자목록.json)을 남긴다.
#  사용자 요구(2026-12-11): "공매자료를 근거로 소책자를 자동으로 만드는 게 홈페이지에서 돼야" — Claude 없이 GitHub 서버('공매 소책자' 작업, '공매 첨부 받기' 뒤)에서 돎. 화면은 /judge/booklets.html
#  python3 tools/onbid-booklets.py <data-onbid> <data-gongbu 결과 폴더> <data-onbid-files 폴더> [--days 7] [--max-zip 80] [--dry]
#   · 자동 1차(tools/onbid-auto-review.py) 전부 → 내용 지문이 지난번과 같으면 다시 안 만듦(올리기도 안 함)
#   · 사람 검토판: review/물건/*.json 중 "id"가 관리번호인 것은 자동판 대신 그것을 그림(사람 검토가 우선)
#   · 감정서 위치도·사진은 '조건부'·'이상 신호'·사람 검토 물건만 원본 묶음(릴리스 onbid-src-*)을 받아 넣음(전부 받으면 약 5GB)
import json, os, sys, glob, hashlib, subprocess, argparse, datetime, zipfile, shutil, re

ap = argparse.ArgumentParser()
ap.add_argument('data'); ap.add_argument('gongbu'); ap.add_argument('files_branch')
ap.add_argument('--days', type=int, default=7); ap.add_argument('--max-zip', type=int, default=80)
ap.add_argument('--jobs', type=int, default=4); ap.add_argument('--dry', action='store_true')
ap.add_argument('--no-upload', action='store_true', help='PDF까지만 만들고 릴리스·목록은 건드리지 않음(시험)')
ap.add_argument('--ids', default=None, help='시험: 이 관리번호만')
a = ap.parse_args()
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO = os.environ.get('GITHUB_REPOSITORY', 'deepgreen7857-creator/redev-feasibility')
WORK = os.path.join(ROOT, '_원본')            # review/물건/*.json의 그림 경로(../../_원본/…)와 맞춤
AUTO = os.path.join(WORK, 'auto')
now = datetime.datetime.utcnow() + datetime.timedelta(hours=9)
FRM, TO = now.strftime('%Y-%m-%d %H:%M'), (now + datetime.timedelta(days=a.days)).strftime('%Y-%m-%d 23:59')
LIST = os.path.join(a.files_branch, '소책자목록.json')
old = json.load(open(LIST, encoding='utf-8')) if os.path.exists(LIST) else {'items': {}}
man = (json.load(open(os.path.join(a.files_branch, '원본목록.json'), encoding='utf-8')).get('items') or {}) if os.path.exists(os.path.join(a.files_branch, '원본목록.json')) else {}
AR = [sys.executable, os.path.join(ROOT, 'tools', 'onbid-auto-review.py'), a.data]
sh = lambda *c: subprocess.run(list(c), capture_output=True, text=True)

# 1. 자동 1차 JSON 전부(PDF 없이)
shutil.rmtree(AUTO, ignore_errors=True)
r = subprocess.run(AR + [AUTO, '--from', FRM, '--to', TO, '--json-only'], capture_output=True, text=True)
print(r.stdout[-300:], r.stderr[-500:])
auto = {os.path.basename(p)[:-5]: json.load(open(p, encoding='utf-8')) for p in glob.glob(f'{AUTO}/json/*.json')}
if a.ids: auto = {k: v for k, v in auto.items() if k in a.ids.split(',')}

# 2. 사람 검토판
human = {}
for p in glob.glob(os.path.join(ROOT, 'review', '물건', '*.json')):
    try: d = json.load(open(p, encoding='utf-8'))
    except Exception: continue
    if isinstance(d, dict) and re.match(r'^\d{4}-\d{4,5}-\d{3,6}$', str(d.get('id', ''))) and d.get('checks'): human[d['id']] = p

def fp(o):
    o = {k: v for k, v in o.items() if k not in ('date',)}
    return hashlib.sha1(json.dumps(o, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:16]

items, todo = {}, []
for no, d in auto.items():
    h = fp(json.load(open(human[no], encoding='utf-8'))) + 'h' if no in human else fp(d)
    m = d['_meta']; tag = 'onbid-booklet-' + m['bidEnd'][:10]
    prev = old['items'].get(no) or {}
    items[no] = {'addr': m['addr'], 'jimok': m['jimok'], 'area': m['area'], 'track': m['track'], 'bidEnd': m['bidEnd'], 'minBid': m['minBid'], 'appraisal': m['appraisal'],
                 'verdict': (json.load(open(human[no], encoding='utf-8')).get('verdict') if no in human else d['verdict']), 'human': no in human,
                 'entry': (d.get('entry') or {}).get('회차·마감', ''), 'tag': tag, 'url': f'https://github.com/{REPO}/releases/download/{tag}/{no}.pdf',
                 'hash': h, 'at': prev.get('at') if prev.get('hash') == h and prev.get('tag') == tag else None}
    if items[no]['at'] is None: todo.append(no)
print('물건', len(items), '· 새로 만들 것', len(todo), '· 사람 검토판', len([x for x in todo if x in human]))

# 3. 원본 묶음(위치도·사진) — 조건부·이상 신호·사람 검토만, 마감 가까운 순
want = [no for no in sorted(todo, key=lambda n: items[n]['bidEnd']) if no in human or items[no]['verdict'].startswith('조건부') or '이상 신호' in items[no]['verdict']]
fdir = os.path.join(WORK, 'files'); got = []; ASSETS = {}
for no in want[:a.max_zip]:
    e = man.get(no)
    if not e or a.dry: continue
    zd = os.path.join(WORK, 'zip'); os.makedirs(zd, exist_ok=True)
    zp = os.path.join(zd, e['asset'])
    if e['tag'] not in ASSETS:   # REST로(GraphQL을 안 쓰는 길 — 어디서나 됨)
        rr = sh('gh', 'api', '--paginate', f'repos/{REPO}/releases/tags/{e["tag"]}', '--jq', '.assets[]|[.name,.id]|@tsv')
        ASSETS[e['tag']] = dict(l.split('\t') for l in rr.stdout.splitlines() if '\t' in l)
    aid = ASSETS[e['tag']].get(e['asset'])
    if aid:
        with open(zp, 'wb') as f: rr = subprocess.run(['gh', 'api', '-H', 'Accept: application/octet-stream', f'repos/{REPO}/releases/assets/{aid}'], stdout=f, stderr=subprocess.PIPE)
    if not aid or rr.returncode or not os.path.getsize(zp): print('원본 못 받음', no); continue
    od = os.path.join(fdir, no); os.makedirs(od, exist_ok=True)
    with zipfile.ZipFile(zp) as z:
        for i in z.infolist():
            n = i.filename if i.flag_bits & 0x800 else i.filename.encode('cp437').decode('utf-8', 'replace')
            open(os.path.join(od, os.path.basename(n)), 'wb').write(z.read(i))
    os.remove(zp); got.append(no)
print('원본 묶음', len(got), '건')

# 4. PDF 만들기 — 자동판(원본 있는 것은 --files, 공부 받기 있으면 --gongbu)
outp = os.path.join(WORK, 'out')
shutil.rmtree(outp, ignore_errors=True)
pdfs = {}
if todo and not a.dry:
    for ids, extra in ((got, ['--files', fdir]), ([n for n in todo if n not in got], [])):
        if not ids: continue
        for i in range(0, len(ids), 150):
            part = ids[i:i + 150]
            rr = subprocess.run(AR + [outp, '--ids', ','.join(part), '--gongbu', a.gongbu, '--jobs', str(a.jobs)] + extra, capture_output=True, text=True)
            print(rr.stdout[-200:], rr.stderr[-300:])
    for p in glob.glob(f'{outp}/pdf/*/*.pdf'):
        no = os.path.basename(p).split(' ')[0]; pdfs[no] = p
    # 사람 검토판은 자동판 대신(그림은 위 --files 실행이 _원본/out/img에 꺼내 둠 → 사람 JSON의 ../../_원본/img 경로로 맞춤)
    if os.path.isdir(f'{outp}/img'):
        shutil.rmtree(os.path.join(WORK, 'img'), ignore_errors=True); shutil.copytree(f'{outp}/img', os.path.join(WORK, 'img'))
    for no in [n for n in todo if n in human]:
        hd = os.path.join(WORK, 'human', no); os.makedirs(hd, exist_ok=True)
        rr = subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'review-booklet.py'), human[no], hd], capture_output=True, text=True, cwd=ROOT)
        a3 = glob.glob(f'{hd}/*A3 소책자.pdf')
        if a3: pdfs[no] = a3[0]
        else: print('사람 검토판 실패', no, rr.stderr[-300:])

# 5. 릴리스에 올리기(<관리번호>.pdf — 릴리스 파일 이름은 영문·숫자만 안전)
made = set()
for no in todo:
    p = pdfs.get(no)
    if not p or a.dry or a.no_upload: continue
    tag = items[no]['tag']
    if tag not in made:
        if sh('gh', 'release', 'view', tag, '-R', REPO).returncode:
            sh('gh', 'release', 'create', tag, '-R', REPO, '--title', f'공매 소책자 {tag[-10:]} 마감', '--notes', '자동 발행(tools/onbid-booklets.py). 목록은 data-onbid-files 가지 소책자목록.json, 화면은 /judge/booklets.html', '--latest=false')
        made.add(tag)
    up = os.path.join(WORK, 'up'); os.makedirs(up, exist_ok=True); q = os.path.join(up, f'{no}.pdf'); shutil.copyfile(p, q)
    rr = sh('gh', 'release', 'upload', tag, q, '--clobber', '-R', REPO)
    if rr.returncode: print('올리기 실패', no, rr.stderr[-200:]); continue
    items[no]['at'] = now.strftime('%Y-%m-%d %H:%M'); items[no]['file'] = os.path.basename(p)

# 6. 목록 — 지난 목록 중 마감이 14일 안 지난 것은 남김(지난 결과 대조용)
keep = (now - datetime.timedelta(days=14)).strftime('%Y-%m-%d')
for no, v in old['items'].items():
    if no not in items and (v.get('bidEnd') or '') >= keep and v.get('at'): items[no] = v
items = {k: v for k, v in items.items() if v.get('at')}
if not (a.dry or a.no_upload):
    json.dump({'about': '공매 소책자 자동 발행 목록 — tools/onbid-booklets.py가 만듦. PDF는 릴리스 onbid-booklet-<마감일>의 <관리번호>.pdf', 'at': now.strftime('%Y-%m-%d %H:%M'),
               'window': [FRM, TO], 'items': dict(sorted(items.items(), key=lambda kv: (kv[1]['bidEnd'], kv[0])))},
              open(LIST, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
print('발행', len([n for n in todo if items.get(n, {}).get('at')]), '건 · 목록', len(items), '건')
