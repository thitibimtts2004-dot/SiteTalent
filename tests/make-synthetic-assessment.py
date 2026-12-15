import json, os, sys
from pathlib import Path
from collections import Counter
if (os.environ.get("SITETALENT_OPS_TEST_MODE") != "memory"
    or any(os.environ.get(v) for v in ("FIREBASE_SERVICE_ACCOUNT_PATH","GOOGLE_APPLICATION_CREDENTIALS","FIREBASE_CONFIG","K_SERVICE"))
    or any(p.name != ".env.example" for p in Path(".").glob(".env*"))
    or any(Path(".").glob("serviceAccount*.json"))):
    raise SystemExit("Run only in a credential-free copy with explicit memory mode.")
ids=[f's{i:02}' for i in range(1,18)]
inputs=[
 ('QA-001','ผู้ทดสอบอัลฟา','ไซต์ทดสอบ A','ทีมทดสอบ X','ช่าง A',{'s01':2,'s02':1,'s03':None}),
 ('QA-002','ผู้ทดสอบเบตา','ไซต์ทดสอบ A','ทีมทดสอบ X','ช่าง B',{'s01':1}),
 ('QA-003','ผู้ทดสอบแกมมา','ไซต์ทดสอบ B','ทีมทดสอบ Y','ช่าง A',{'s03':2}),
]
if "--with-cross-site-cohort" in sys.argv:
 inputs.extend((f"PRIVATE-B-WORKER-{i}",f"ทดสอบภาคใต้ {i}", "ไซต์ทดสอบ B", "ทีมทดสอบ Y", "ช่าง A", {"s01": 2}) for i in range(1,6))
workers=[]
for code,name,site,contractor,position,levels in inputs:
 skills={s:levels.get(s,0) for s in ids}
 c=Counter(skills.values())
 workers.append(dict(code=code,name=name,site=site,contractor=contractor,position=position,assessor='',assessedDate='2026-01-01',skills=skills,totals=dict(none=c[0],lvl1=c[1],lvl2=c[2],total=c[1]+c[2],score=c[1]+2*c[2])))
def roll(ws):
 summary={}
 for s in ids:
  c=Counter(w['skills'][s] for w in ws)
  summary[s]=dict(none=c[0],lvl1=c[1],lvl2=c[2])
  if c[None]: summary[s]["pending"]=c[None]
 return summary
def groups(key):
 result=[]
 for n in dict.fromkeys(w[key] for w in workers):
  w=[w for w in workers if w[key]==n]
  by=roll(w)
  result.append(dict(name=n,workers=len(w),bySkill=by,lvl2=sum(r['lvl2'] for r in by.values())))
 return sorted(result,key=lambda r:-r['workers'])
by=roll(workers); s=groups('site'); c=groups('contractor')
data=dict(overview=dict(workers=len(workers),sites=len(s),contractors=len(c),overallLvl2Pct=round(100*sum(r['lvl2'] for r in by.values())/(len(ids)*len(workers)),1)),bySkill=by,bySite=s,byContractor=c,workers=workers)
p=Path('data/normalized.json')
p.parent.mkdir(exist_ok=True,mode=0o700)
with p.open('x',encoding='utf-8') as f:
    json.dump(data,f,ensure_ascii=False)
