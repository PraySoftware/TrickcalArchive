import os
from pathlib import Path
import json,sqlite3,gzip,os,shutil,subprocess
ROOT=Path(__file__).resolve().parents[1];SOURCE=Path(os.environ.get('TRICKCAL_RESEARCH_ROOT', '../TrickcalRevive')).resolve();REF=Path(os.environ.get('TRICKCAL_STORY_ROOT', '../TrickcalStoryteller')).resolve()
def read(p):return json.load(gzip.open(p,'rt',encoding='utf8')) if p.suffix=='.gz' else json.loads(p.read_text(encoding='utf8'))
def link(src,url):
 dst=ROOT/'public'/url.lstrip('/');dst.parent.mkdir(parents=True,exist_ok=True)
 if not dst.exists():
  try:os.link(src,dst)
  except OSError:shutil.copyfile(src,dst)
 return url
def main():
 tables=SOURCE/'reports/story_research/device_current/decoded/tables';raw=read(tables/'HeroAffinityReaction.json.gz');heroes=read(tables/'HeroInfo.json.gz');npcs=read(tables/'NPCInfo.json.gz');skins=read(SOURCE/'reports/story_research/device_current/decoded/normalized/AllSkinInfo.json.gz')
 old=read(REF/'public/data/interactions.json');data={k:old[k] for k in ['reactionTypes','stateTypes','sfx','smash']};data.update(groups={},characters={},assets={})
 db=sqlite3.connect('file:'+str(SOURCE/'reports/resource_catalog.sqlite')+'?mode=ro',uri=True);db.row_factory=sqlite3.Row
 audio={}
 prefix='assets/02.resources/addressableresources/'
 for row in db.execute("select name,outputs,containers from resources where type='AudioClip'"):
  for path in json.loads(row['containers']):
   audio.setdefault(str(Path(path).with_suffix('')).replace('\\','/').lower(),[]).append(row)
 fields=['Uid','SkinUid','HeroUid','ReactionLv','Reaction','AffinityLv','Voice','StateType','VoiceUid','HeroSwapSlotOrder'];missing=[]
 for p in (ROOT/'public/data/characters').glob('*.json'):
  if p.name=='index.json':continue
  unit=read(p)
  if not unit['outfits']:continue
  data['characters'][str(unit['id'])]={'defaultSkinUid':next((o['id'] for o in unit['outfits'] if o['isDefault']),unit['outfits'][0]['id']),'skinUids':[o['id'] for o in unit['outfits']]}
  for outfit in unit['outfits']:
   skin=skins[str(outfit['id'])];sourceunit=heroes.get(str(unit['id'])) or npcs.get(str(unit['id']));resource=sourceunit[32 if str(unit['id']) in heroes else 8] or skin['SpineStanding'].replace('_Standing','');rows=[]
   for rawrow in raw.get(str(outfit['id']),[]):
    row=dict(zip(fields,rawrow));row['audioKey']=None
    if row['Voice']:
     path=prefix+f"audio/kor/voice/hero/{resource}/{row['Voice']}".lower();matches=audio.get(path,[])
     # Exported catalog can contain exact duplicate bundle observations.
     outputs={str(SOURCE/f) for m in matches for f in json.loads(m['outputs']) if (SOURCE/f).exists() and f.endswith('.wav')}
     if not outputs:
      relative=f"audio/kor/voice/hero/{resource}/{row['Voice']}".lower()
      target=ROOT/'public/assets/interaction-audio'/resource/(row['Voice']+'.wav')
      if target.exists():outputs={str(target)}
      else:
       try:
        import UnityPy
        bundle=ROOT/'.cache/character-audio-bundles'/relative;bundle.parent.mkdir(parents=True,exist_ok=True)
        if not bundle.exists():subprocess.run([os.environ.get('TRICKCAL_ADB', 'adb'),'-s',os.environ.get('TRICKCAL_ADB_SERIAL', ''),'pull','/sdcard/Android/data/com.bilibili.trickcalcn/files/AssetBundles/Android/'+relative,str(bundle)],check=True,capture_output=True,timeout=20)
        clip=next(o.read() for o in UnityPy.load(str(bundle)).objects if o.type.name=='AudioClip');samples=clip.samples
        if len(samples)!=1:raise ValueError('Ambiguous reaction clip')
        target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(next(iter(samples.values())));outputs={str(target)}
       except Exception:pass
     if len(outputs)==1:
      src=Path(next(iter(outputs)));key=f"{resource}/{row['Voice']}";url=link(src,f'/assets/interaction-audio/{resource}/{row["Voice"]}.wav');data['assets'][key]={'url':url};row['audioKey']=key
     else:missing.append({'skin':outfit['id'],'voice':row['Voice'],'matches':len(outputs)})
    rows.append(row)
   data['groups'][str(outfit['id'])]={'rows':rows}
 for key,asset in old['assets'].items():
  if key.startswith('SFX_'):data['assets'][key]={'url':link(REF/'public'/asset['url'].lstrip('/'),'/assets/interaction-audio/'+Path(asset['url']).name)}
 def deps(value):
  if isinstance(value,dict):
   for v in value.values():deps(v)
  elif isinstance(value,list):
   for v in value:deps(v)
  elif isinstance(value,str) and value.startswith('/') and (REF/'public'/value.lstrip('/')).is_file():
   src=REF/'public'/value.lstrip('/');link(src,value)
   if src.suffix=='.json':deps(read(src))
 for effect in data['smash']['effects'].values():deps(effect['dataUrl'])
 (ROOT/'public/data/interaction-audio.json').write_text(json.dumps(data,ensure_ascii=False),encoding='utf8')
 (ROOT/'docs/character-audio-assets.json').write_text(json.dumps({'groups':len(data['groups']),'assets':len(data['assets']),'unresolved':missing},ensure_ascii=False,indent=2),encoding='utf8')
 print(json.dumps({'groups':len(data['groups']),'assets':len(data['assets']),'unresolved':len(missing)}))
if __name__=='__main__':main()
