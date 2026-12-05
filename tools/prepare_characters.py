import os
"""Prepare current selectable heroes and outfits; immutable media copied/hardlinked locally."""
from pathlib import Path
import gzip,json,sqlite3,os,shutil,subprocess,hashlib
ROOT=Path(__file__).resolve().parents[1]
SOURCE=Path(os.environ.get('TRICKCAL_RESEARCH_ROOT', '../TrickcalRevive')).resolve()
CURRENT=SOURCE/'reports/story_research/device_current/decoded'
REFERENCE=(Path(os.environ.get('TRICKCAL_STORY_ROOT', '../TrickcalStoryteller')).resolve() / 'public')
ADB=os.environ.get('TRICKCAL_ADB', 'adb')
DEVICE='/sdcard/Android/data/com.bilibili.trickcalcn/files/AssetBundles/Android/'
SERIAL=os.environ.get('TRICKCAL_ADB_SERIAL', '')
def read(path):
    return json.load(gzip.open(path,'rt',encoding='utf8')) if path.suffix=='.gz' else json.loads(path.read_text(encoding='utf8'))
def link(source,target):
    target.parent.mkdir(parents=True,exist_ok=True)
    if not target.exists():
        try:os.link(source,target)
        except OSError:shutil.copyfile(source,target)
    return '/'+target.relative_to(ROOT/'public').as_posix()
def main():
    db=sqlite3.connect('file:'+str(SOURCE/'reports/resource_catalog.sqlite')+'?mode=ro',uri=True);db.row_factory=sqlite3.Row
    skins=read(CURRENT/'normalized/AllSkinInfo.json.gz');heroes=read(CURRENT/'tables/HeroInfo.json.gz');npcs=read(CURRENT/'tables/NPCInfo.json.gz');items=read(CURRENT/'tables/SkinItem.json.gz');texts=read(CURRENT/'tables/ZhChsText.json.gz')
    sets=[s for s in read(SOURCE/'reports/spine_manifest.json')['sets'] if '/spine/standing/' in s['source'] and s['status']=='complete']
    by_name={s['source'].split('/')[-1].lower():s for s in sets}
    portraits={}
    for row in db.execute("select * from resources where type='Sprite' and containers like '%rawsprites/dialogue/herohead/%'"):
        portraits.setdefault(row['name'].lower(),row)
    units={};unresolved=[];sources=[]
    def output(row):
        for p in reversed(json.loads(row['outputs'])):
            q=SOURCE/p
            if q.exists() and q.suffix=='.png':return q
        raise ValueError('No image export '+row['name'])
    def bundle(rel):
        p=SOURCE/'source/device/AssetBundles/Android'/rel
        if p.exists():return p
        p=ROOT/'.cache/character-bundles'/rel
        if not p.exists():
            p.parent.mkdir(parents=True,exist_ok=True)
            subprocess.run([ADB,'-s',SERIAL,'pull',DEVICE+rel,str(p)],check=True,capture_output=True,timeout=70)
        return p
    def new_asset(skin,target):
        import UnityPy
        stem=skin['SpineStanding'].removesuffix('_Standing').lower();base='spine/standing/'+stem+'/'
        def objects(rel,kind):return [o for o in UnityPy.load(str(bundle(base+rel))).objects if o.type.name==kind]
        skel=objects(stem+'.skel','TextAsset');atlas=objects(stem+'.atlas','TextAsset')
        if len(skel)!=1 or len(atlas)!=1:raise ValueError('Ambiguous standing data')
        def raw(obj):
            value=obj.read().m_Script
            return value.encode('utf8',errors='surrogateescape') if isinstance(value,str) else value
        target.mkdir(parents=True,exist_ok=True)
        (target/'actor.skel').write_bytes(raw(skel[0]));(target/'actor.atlas').write_bytes(raw(atlas[0]));
        textures=objects(stem,'Texture2D')
        for obj in textures:
            texture=obj.read();texture.image.save(target/(texture.m_Name+'.png'))
        metadata=[o.read_typetree() for o in objects(('laika_skeletondata' if stem=='laika' else skin['SpineStanding'].lower()),'MonoBehaviour')]
        metadata=[d for d in metadata if 'scale' in d and 'skeletonJSON' in d]
        if len(metadata)!=1 or not metadata[0]['scale']>0:raise ValueError('Missing original skeleton import scale')
        return metadata[0]['scale']
    for skin in sorted(skins.values(),key=lambda s:(s['UnitUid'],s['SortingOrder'],s['Uid'])):
        if not skin['Active'] or not skin['IsEquippable']:continue
        uid=str(skin['UnitUid']);unit=heroes.get(uid) or npcs.get(uid)
        if not unit:continue
        name_key=unit[14] if uid in heroes else unit[2]
        record=units.setdefault(uid,{'id':int(uid),'name':texts.get(name_key,name_key),'outfits':[]})
        target=ROOT/'public/assets/characters'/str(skin['Uid'])
        try:
            source=by_name.get(skin['SpineStanding'].lower())
            if source:
                meta=db.execute('select * from resources where object_key=?',(source['skeleton_data'],)).fetchone()
                if not meta:raise ValueError('Missing SkeletonDataAsset')
                scale=None
                for output_path in json.loads(meta['outputs']):
                    path=SOURCE/output_path
                    if not path.exists() or path.suffix!='.json':continue
                    data=read(path);tree=data.get('objects',{}).get(source['skeleton_data'],{}).get('data',data.get('data',data))
                    if 'scale' in tree:scale=tree['scale'];break
                if scale is None or not scale>0:raise ValueError('Unverified skeleton units')
                link(SOURCE/source['skeleton_output'],target/'actor.skel')
                if len(source['atlases'])!=1:raise ValueError('Multiple atlases unsupported')
                atlas=source['atlases'][0];link(SOURCE/atlas['output'],target/'actor.atlas')
                for page in atlas['pages']:link(SOURCE/page['output'],target/page['name'])
                sources.append({'outfit':skin['Uid'],'source':source['source'],'skeletonSha256':source['skeleton_sha256'],'unitySkeletonScale':scale})
            else:
                try:
                    ref=read(REFERENCE/f'data/costumes/{uid}.json');old=next(o for o in ref['outfits'] if o['uid']==skin['Uid'])
                    src=REFERENCE/old['actor']['skeletonUrl'].lstrip('/');directory=src.parent
                    for p in directory.iterdir():link(p,target/('actor.skel' if p.suffix=='.skel' else 'actor.atlas' if p.suffix=='.atlas' else p.name))
                    scale=old['actor']['unitySkeletonScale']
                except (FileNotFoundError,StopIteration):scale=new_asset(skin,target)
                sources.append({'outfit':skin['Uid'],'source':skin['SpineStanding'],'unitySkeletonScale':scale})
            portrait=None;row=portraits.get(skin['SkinIcon'].lower())
            if row:
                try:portrait=link(output(row),target/'portrait.png')
                except ValueError:pass
            if not portrait:
                try:
                    import UnityPy
                    env=UnityPy.load(str(bundle('rawsprites/dialogue/herohead/'+skin['SkinIcon'].lower())))
                    sprite=next(o.read() for o in env.objects if o.type.name=='Sprite');sprite.image.save(target/'portrait.png');portrait='/assets/characters/'+str(skin['Uid'])+'/portrait.png'
                except Exception:pass
            item=items.get(str(skin['ItemUid']),[[None,None,'','']])[0]
            record['outfits'].append({'id':skin['Uid'],'name':texts.get(item[2],skin['SkinKey']),'isDefault':skin['IsDefault'],'portrait':portrait,'skin':skin['SpineStandingSkinName'] or 'default',
                'actor':{'id':'skin_'+str(skin['Uid']),'skeletonUrl':'/assets/characters/'+str(skin['Uid'])+'/actor.skel','atlasUrl':'/assets/characters/'+str(skin['Uid'])+'/actor.atlas','unitySkeletonScale':scale}})
        except Exception as error:unresolved.append({'unit':uid,'outfit':skin['Uid'],'error':str(error)})
    (ROOT/'.cache').mkdir(exist_ok=True);(ROOT/'public/data/characters').mkdir(parents=True,exist_ok=True)
    (ROOT/'.cache/character-export.json').write_text(json.dumps({'units':list(units.values()),'sources':sources,'unresolved':unresolved},ensure_ascii=False),encoding='utf8')
    subprocess.run(['node',str(ROOT/'tools/inspect_character_spines.mjs')],check=True,cwd=ROOT)
if __name__=='__main__':main()
