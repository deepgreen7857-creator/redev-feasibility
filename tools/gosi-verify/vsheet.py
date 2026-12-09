# 구역 하나: 지금 쓰는 값 + 원문 근거 줄(토지이용·용적률·세대·비례율·수입/지출/종전)
import json, sys, re, glob, os, subprocess
Z = {z['zone']: z for z in json.load(open('zones.json'))}
for name in sys.argv[1:]:
    z = next(v for k, v in Z.items() if k.startswith(name))
    print(f"@@@ {z['zone']} | {z['kind']} {z['region']} | seqs {z['seqs']}")
    print(f"   지금값: 면적 {z.get('area')} 기반 {z.get('infra')}({z.get('infra_pct')}%) 용적 계획{z.get('far_plan')} 상한{z.get('far_max')} 세대 {z.get('units')} 비례 {z.get('ratio')} 수입 {z.get('rev')} 지출 {z.get('cost')} 종전 {z.get('prior')}")
    for s in z['seqs']:
        out = subprocess.run(['python3', 'sheet.py', s], capture_output=True, text=True).stdout
        for l in out.splitlines()[1:]:
            if l.strip() and not l.strip().endswith(':'): print('  ', s, l.strip()[:330])
        t = '\n'.join(open(x, encoding='utf8', errors='ignore').read() for x in glob.glob(f'/home/claude/dg/{s}/*.txt'))
        for m in re.finditer(r'[^\n]{0,30}(총\s*수입|총\s*지출|종전\s*자산\s*총액)[^\n]{0,60}', t):
            l = re.sub(r'\s+', ' ', m.group(0))
            if re.search(r'\d{3},\d{3}', l): print('   $', l[:120])
