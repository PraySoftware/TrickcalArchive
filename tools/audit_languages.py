import os
import json, gzip, sqlite3
from pathlib import Path
R=Path(__file__).resolve().parents[1]
S=Path(os.environ.get('TRICKCAL_RESEARCH_ROOT', '../TrickcalRevive')).resolve()
def read(p):
    return json.loads((gzip.open(p,'rt',encoding='utf8') if str(p).endswith('.gz') else open(p,encoding='utf8')).read())
chapter=read(R/'public/data/chapters/101001.json')
events=[e for ep in chapter['episodes'].values() for e in ep['events'].values()]
keys={k for e in events for k in [e.get('TextIndex'),e.get('SenderName'),*(e.get('BranchTexts') or [])] if k and k!='Player'}
for locale,files in {'en':['EnText','ScenarioTextEn'],'ja':['JpText','ScenarioTextJp'],'zh-TW':['ZhChtText','ScenarioTextZh_cht']}.items():
    data={}
    for f in files:data.update(read(S/f'reports/global_research/decoded/tables/{f}.json.gz'))
    missing=sorted(k for k in keys if not data.get(k))
    print(locale,'keys',len(keys),'missing',len(missing),missing[:12])
db=sqlite3.connect(S/'reports/resource_catalog.sqlite');db.row_factory=sqlite3.Row
interaction=read(R/'public/data/interactions.json')
names={e['Voice'] for e in events if e.get('Voice')}
ins={row['Voice'] for group in interaction['groups'].values() for row in group['rows'] if row.get('Voice')}
for label,values in [('story',names),('interactions',ins)]:
    missing=[];found={}
    for name in values:
        rows=[dict(r) for r in db.execute('select * from resources where type="AudioClip" and name=?',(name,)) if '/jpn/' in r['source'].lower()]
        if rows:found[name]=rows
        else:missing.append(name)
    print(label,len(values),'jpn',len(found),'missing',missing[:10])
    (R/f'output/language-{label}-resources.json').write_text(json.dumps(found,ensure_ascii=False),encoding='utf8')
