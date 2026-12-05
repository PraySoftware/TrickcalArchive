import os
"""Prepare this independent player's immutable media; never writes another project or the device."""
from pathlib import Path
import collections
import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import wave
import io

ROOT = Path(__file__).resolve().parents[1]
SOURCE = Path(os.environ.get('TRICKCAL_RESEARCH_ROOT', '../TrickcalRevive')).resolve()
ADB = os.environ.get('TRICKCAL_ADB', 'adb')
SERIAL = os.environ.get('TRICKCAL_ADB_SERIAL', '')
DEVICE = '/sdcard/Android/data/com.bilibili.trickcalcn/files/AssetBundles/Android/'

def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def save(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
def link(source, relative):
    target = ROOT/'public/assets'/relative
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists():return '/assets/'+relative
    try:os.link(source, target)
    except OSError:shutil.copyfile(source, target)
    return '/assets/'+relative
def output(row):
    for name in reversed(json.loads(row['outputs'])):
        p=SOURCE/name
        if p.exists():return p
    raise FileNotFoundError(row['name'])
def category(name):
    key=name.lower()
    if any(x in key for x in ['minigame','arcade','tricdice','minigame','shopgame']):return '迷你游戏'
    if any(x in key for x in ['battle','boss','raid','arena','dungeon','wwe','phase']):return '战斗'
    if any(x in key for x in ['theme','highlight','event','side','xmas']):return '活动'
    if any(x in key for x in ['lobby','title','worldtree','welcome']):return '大厅'
    return '剧情'

def main():
    (ROOT/'.cache').mkdir(exist_ok=True)
    db=sqlite3.connect('file:'+str(SOURCE/'reports/resource_catalog.sqlite')+'?mode=ro',uri=True)
    db.row_factory=sqlite3.Row
    rows=[dict(r) for r in db.execute("select * from resources where type='AudioClip' and source like '%/audio/bgm/%'")]
    by_source={r['source'].split('/Android/')[-1]:r for r in rows}
    cache=ROOT/'.cache/bgm-device-hashes.json'
    if cache.exists():hashes=json.loads(cache.read_text())
    else:
        command="find '"+DEVICE+"audio/bgm' -maxdepth 1 -type f -exec sha256sum {} \\;"
        r=subprocess.run([ADB,'-s',SERIAL,'shell',command],capture_output=True,text=True,check=True,timeout=90)
        hashes={path.removeprefix(DEVICE):digest for line in r.stdout.splitlines() for digest,path in [line.split(None,1)]}
        save(cache,hashes)
    tracks=[];unresolved=[];verified=0
    for source,expected in sorted(hashes.items()):
        row=by_source.get(source);bundle=SOURCE/'source/device/AssetBundles/Android'/source
        try:
            if row and bundle.exists() and sha(bundle)==expected:
                wav=output(row);name=row['name'];verified+=1
            else:
                import UnityPy
                target=ROOT/'.cache'/Path(source).name
                if not target.exists() or sha(target)!=expected:
                    subprocess.run([ADB,'-s',SERIAL,'pull',DEVICE+source,str(target)],check=True,capture_output=True,timeout=90)
                if sha(target)!=expected:raise ValueError('Bundle checksum mismatch')
                env=UnityPy.load(str(target));clips=[o.read() for o in env.objects if o.type.name=='AudioClip']
                # A bundle may expose .wav/.ogg aliases; use the exact named clip once.
                matches=[c for c in clips if c.m_Name.lower()==Path(source).name.lower()]
                if len(matches)!=1:raise ValueError('Ambiguous named AudioClip')
                clip=matches[0];name=clip.m_Name;samples=clip.samples
                if len(samples)!=1:raise ValueError('Ambiguous audio samples')
                wav=ROOT/'.cache'/(name+'.wav');wav.write_bytes(next(iter(samples.values())));verified+=1
            with wave.open(str(wav),'rb') as w:
                frames,rate,channels=w.getnframes(),w.getframerate(),w.getnchannels()
            if frames<=0:continue
            url=link(wav,'music/'+name+'.wav')
            tracks.append({'id':name,'name':name.removeprefix('BGM_').replace('_',' '),
                'filename':name+'.wav','url':url,'category':category(name),'duration':frames/rate,
                'sampleRate':rate,'channels':channels,'samples':frames,'bytes':wav.stat().st_size,
                'source':source,'sourceSha256':expected,'labelBasis':'source_filename'})
        except Exception as exc:
            unresolved.append({'source':source,'error':str(exc)});print('UNRESOLVED',source,str(exc),flush=True)
    backgrounds=[]
    for key,name in [('Fairy_bakery_afternoon','面包房的午后'),('Fairy_forest_night','月光森林'),('Fairy_kingdom_afternoon','仙灵王国'),('Dragon_diamondpalace_afternoon','钻石宫殿')]:
        row=dict(db.execute("select * from resources where type='Sprite' and name=?",(key,)).fetchone())
        backgrounds.append({'id':key,'name':name,'url':link(output(row),'backgrounds/'+key+'.png'),'source':row['source'],'people':False})
    for name,file in [('KNBobohei-Bold','game-cjk.ttf'),('ONE Mobile POP','game-pop.ttf')]:
        row=dict(db.execute("select * from resources where type='Font' and name=? order by source limit 1",(name,)).fetchone())
        link(output(row),'fonts/'+file)
    spine=next(s for s in json.loads((SOURCE/'reports/spine_manifest.json').read_text())['sets'] if s['source'].endswith('/erpin/erpin_standing'))
    link(SOURCE/spine['skeleton_output'],'spine/erpin.skel')
    link(SOURCE/spine['atlases'][0]['output'],'spine/erpin.atlas')
    for page in spine['atlases'][0]['pages']:link(SOURCE/page['output'],'spine/'+page['name'])
    # Use only immutable original UI exports. The player has its own renderer and assets.
    ui_manifest=json.loads((Path(os.environ.get('TRICKCAL_STORY_ROOT', '../TrickcalStoryteller')).resolve() / 'public/data/manifest.json').read_text())['ui']
    popup=json.loads((Path(os.environ.get('TRICKCAL_STORY_ROOT', '../TrickcalStoryteller')).resolve() / 'public/data/popups.json').read_text())['layouts']['popupdialoguesetting']
    headers=[i for i in popup['images'] if i['path'].endswith('/TitleBg') or i['path'].endswith('/HeaderBg')]
    if headers:
        source=(Path(os.environ.get('TRICKCAL_STORY_ROOT', '../TrickcalStoryteller')).resolve() / 'public')/ui_manifest[headers[0]['spriteKey']]['url'].lstrip('/')
        link(source,'ui/title-bg.png')
    tracks.sort(key=lambda t:(t['id']!='BGM_Lobby',t['id']))
    save(ROOT/'public/data/library.json',{'tracks':tracks,'backgrounds':backgrounds,'defaultTrack':'BGM_Lobby',
         'character':{'skeletonUrl':'/assets/spine/erpin.skel','atlasUrl':'/assets/spine/erpin.atlas','version':spine['version'],'skin':'Normal','animation':'Idle_1'},
         'counts':{'tracks':len(tracks),'verifiedBundles':verified,'unresolved':len(unresolved)},
         'classification':'Only current device audio/bgm resources; voice, SFX and FX are excluded by source path. Chinese labels are navigation aliases.'})
    save(ROOT/'docs/assets-evidence.json',{'tracks':len(tracks),'verifiedBundles':verified,'unresolved':unresolved,'backgrounds':backgrounds,'spineVersion':spine['version'],'mediaStorage':'Immutable files hardlinked or copied into this repository public/assets; no runtime dependency on Storyteller.'})
    from prepare_music_names import enrich_library
    enrich_library()
    print('PREPARED',len(tracks),'tracks;',verified,'verified device bundles;',len(unresolved),'unresolved',flush=True)

if __name__=='__main__':main()
