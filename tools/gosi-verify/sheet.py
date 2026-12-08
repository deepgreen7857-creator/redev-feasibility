# 사람이 확인할 요약: 고시마다 토지이용계획·용적률·세대수·비례율 줄만
import re, json, os, sys, glob
ROOT='/home/claude/dg'; seqs=sys.argv[1:]
for s in seqs:
    d=os.path.join(ROOT,s); m=json.load(open(d+'/meta.json'))
    t='\n'.join(open(x,encoding='utf8',errors='ignore').read() for x in sorted(glob.glob(d+'/*.txt')))
    oc='/home/claude/ocr/'+s+'.txt'
    if len(re.findall(r'[가-힣]',t))<3000 and os.path.exists(oc): t=open(oc,encoding='utf8',errors='ignore').read()
    L=[re.sub(r'\s+',' ',l).strip() for l in t.split('\n')]
    print('#####',s,m['title'][4:70],'| files',len(m['files']))
    i=next((k for k,l in enumerate(L) if '토지이용계획' in l and k>5),None)
    if i is not None: print(' LU:',' / '.join(l for l in L[i:i+16] if re.search(r'\d',l))[:500])
    def pick(pat,n=3,w=110): 
        xs=[l[:w] for l in L if re.search(pat,l)][:n]; return ' || '.join(xs)
    print(' 면적:',pick(r'(구역면적|정비구역.*㎡|증\)\s*[\d,]{5,})',2))
    print(' 용적:',pick(r'용적률.*\d{3}(\.\d+)?\s*%',4))
    print(' 세대:',pick(r'(총.*세대|전체\s*세대|세대수\s+[\d,-]|건립세대|계획세대)',4))
    print(' 비례:',pick(r'비례율.*\d',2))
