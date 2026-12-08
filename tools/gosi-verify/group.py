# 같은 구역의 고시(글 고시 + 지형도면 고시 등)를 묶어 구역 하나로 — 자료 완비 판정
import re, json, sys
rows = json.load(open('/home/claude/verify/gosi_rows.json'))
over = {}
try: over = json.load(open('/home/claude/verify/manual.json'))   # 사람이 고시문을 읽고 채운 값 {seq or 구역: {...}}
except Exception: pass

def zkey(t):
    t = re.sub(r'^\[신규\]\s*', '', t)
    t = re.split(r'\s*(?:주택정비형|도시정비형|생활권|장기전세주택)?\s*(?:주택)?(?:재개발|재건축)', t)[0]
    t = re.sub(r'\(.*?\)|\s|번지|일원|일대|구역|아파트', '', t)
    return t

def kind(t):
    if '도시정비형' in t: return '재개발(도시정비형)'
    if '재건축' in t: return '재건축'
    if '재개발' in t: return '재개발'
    return '기타'

def region(no):
    for k, v in [('인천', '인천'), ('서울', '서울'), ('부산', '부산'), ('대구', '대구'), ('울산', '울산'), ('대전', '대전'), ('광주광역', '광주')]:
        if k in no: return v
    if re.search(r'(부천|안산|시흥|성남|남양주|군포|수원|안성|광명|오산|안양|의정부|고양|용인|화성|평택|하남|구리|김포|의왕|과천|파주|광주시|포천|양주|이천)', no): return '경기'
    return '기타'
Z = {}
for r in rows:
    k = zkey(r['title'])
    z = Z.setdefault(k, {'zone': k, 'kind': kind(r['title']), 'seqs': [], 'org': r.get('org'), 'date': r.get('date'), 'has_map': False, 'readable': False})
    z['seqs'].append(r['seq']); z['has_map'] |= bool(r.get('has_map')); z['readable'] |= bool(r.get('readable'))
    for f in ('area', 'infra', 'far_plan', 'far_max', 'units', 'ratio', 'old_facility', 'rev', 'cost', 'prior'):
        if r.get(f) and not z.get(f): z[f] = r[f]
for k, z in Z.items():
    for key in [k] + z['seqs']:
        if key in over: z.update(over[key])
    z['infra_pct'] = round(z['infra'] / z['area'] * 100, 2) if z.get('infra') and z.get('area') else None
    no = json.load(open(f"/home/claude/dg/{z['seqs'][0]}/meta.json")).get('no', '')
    z['no'] = no; z['region'] = region(no)
    if z.get('prior') and z.get('area') and not (0.005 <= z['prior'] / z['area'] <= 1.0): z['prior'] = None
    z['complete'] = z.get('infra_pct') is not None and 0.3 <= z['infra_pct'] <= 60 and z['area'] >= 3000 and bool(z['readable'] and z['has_map'] and z.get('area') and z.get('infra') and z.get('far_plan'))
out = sorted(Z.values(), key=lambda z: (not z['complete'], z['kind'], z['zone']))
json.dump(out, open('/home/claude/verify/zones.json', 'w'), ensure_ascii=False, indent=1)
from collections import Counter
print('구역', len(out), '완비', sum(z['complete'] for z in out), Counter((z['kind'], z['complete']) for z in out))
