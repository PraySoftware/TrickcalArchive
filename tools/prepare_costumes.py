"""Export chapter cast outfits into independent, lazy-loadable catalogs. No device input/writes."""
import hashlib,json,os
from pathlib import Path
from prepare_assets import Preparer,ROOT,CURRENT,SOURCE,read_json,write_json,select_resource,digest,unity_key,resolve_tree_refs
from prepare_runtime_effects import RecoveredPreparer
from prepare_history_portraits import exact_hero_head
from prepare_interactions import decode_reaction,select_audio
from prepare_smash import prepare_effect

def cached_costume_bundles(prepared, source_tables):
    """Reuse captured device bundles only when both table revision and bytes match."""
    receipt_path = prepared / 'docs/evidence/costumes.json'
    if not receipt_path.is_file():
        return {}
    receipt = read_json(receipt_path)
    if receipt.get('sourceTables') != source_tables:
        return {}
    result = {}
    for source, record in receipt.get('bundles', {}).items():
        if not record.get('currentLocalPath') or not record.get('deviceSha256'):
            continue
        path = prepared / record['currentLocalPath']
        if path.is_file() and digest(path) == record['deviceSha256']:
            result[source] = {**record, 'currentLocalPath': str(path.resolve()), 'snapshotMatches': False}
    return result

def main():
    p=RecoveredPreparer(ROOT,SOURCE,SOURCE/'reports/main_story_recovery/s1/recovery.json')
    def native_row(source,kind):
        objects=[o for o in p.environment(source).objects if o.type.name==kind]
        if len(objects)!=1:raise ValueError('Native object is not unique: '+source+' / '+kind)
        obj=objects[0];d=obj.read_typetree()
        return {'source':source,'object_key':unity_key(obj),'type':kind,'name':d.get('m_Name',kind),'containers':'[]'}
    def new_standing(name,aid):
        base='source/device/AssetBundles/Android/spine/standing/'+name.removesuffix('_Standing').lower()+'/'
        stem=name.removesuffix('_Standing').lower()
        skeleton_row=native_row(base+stem+'.skel','TextAsset')
        skeleton=p.export(skeleton_row,'actors/'+aid,filename=aid+'.skel')
        atlas=p.export(native_row(base+stem+'.atlas','TextAsset'),'actors/'+aid,filename=aid+'.atlas')
        atlas_text=(ROOT/'public'/atlas.lstrip('/')).read_text('utf8')
        page=next(v.strip() for v in atlas_text.splitlines() if v.strip())
        p.export(native_row(base+stem,'Texture2D'),'actors/'+aid,filename=page,suffix='.png')
        metadata=[(o,o.read_typetree()) for o in p.environment(base+name.lower()).objects if o.type.name=='MonoBehaviour']
        metadata=[(o,d) for o,d in metadata if 'scale' in d and 'skeletonJSON' in d]
        if len(metadata)!=1 or metadata[0][1]['scale']<=0:raise ValueError('Native skeleton import scale missing: '+name)
        obj,tree=metadata[0];ref=resolve_tree_refs(obj.assets_file,tree)['/skeletonJSON']
        if ref!=skeleton_row['object_key']:raise ValueError('Native SkeletonDataAsset refers to another skeleton: '+name)
        evidence.setdefault('newStandingAssets',[]).append({'source':base+name.lower(),'skeletonDataObjectKey':unity_key(obj),'skeletonJSON':ref,'unitySkeletonScale':tree['scale']})
        return {'id':aid,'skeletonUrl':skeleton,'atlasUrl':atlas,'unitySkeletonScale':tree['scale']}
    skins=read_json(CURRENT/'decoded/normalized/AllSkinInfo.json.gz')
    items=read_json(CURRENT/'decoded/tables/SkinItem.json.gz')
    heroes=read_json(CURRENT/'decoded/tables/HeroInfo.json.gz');npcs=read_json(CURRENT/'decoded/tables/NPCInfo.json.gz')
    reactions=read_json(CURRENT/'decoded/tables/HeroAffinityReaction.json.gz')
    ids=sorted({int(skin['UnitUid']) for skin in skins.values() if str(skin['UnitUid']) in heroes or str(skin['UnitUid']) in npcs})
    texts={lang:read_json(ROOT/f'public/data/locales/{lang}.json') for lang in ['zh-CN','zh-TW','en','ja']}
    portrait_rows=p.rows("select * from resources where type='Sprite' and containers like '%rawsprites/dialogue/herohead/%'")
    evidence={'units':{},'assets':[],'missingVoices':[],'sourceTables':{name:digest(CURRENT/('decoded/normalized/AllSkinInfo.json.gz' if name=='AllSkinInfo' else 'decoded/tables/'+name+'.json.gz')) for name in ['AllSkinInfo','SkinItem','HeroAffinityReaction']},'uiReference':'WindowHeroSkin / HeroSkinSlot, original 1120x398 horizontal outfit cards'}
    previous = Path(os.environ.get('TRICKCAL_STORY_ROOT', str(SOURCE.parent / 'TrickcalStoryteller')))
    for source, record in cached_costume_bundles(previous, evidence['sourceTables']).items():
        name = source.removeprefix('source/device/AssetBundles/Android/')
        if name not in p.recovered and not (SOURCE / source).is_file():
            p.verified_local[source] = p.bundles[source] = record
    exported={};effect_defs={}
    for uid in ids:
        unit=heroes.get(str(uid)) or npcs.get(str(uid))
        name=unit[14] if str(uid) in heroes else unit[1] if unit else ''
        data={'unitUid':uid,'names':{lang:t.get(name,p.manifest['characters'].get(str(uid),{}).get('displayName',str(uid))) for lang,t in texts.items()},'outfits':[],'ui':{}}
        for skin in sorted((s for s in skins.values() if s['UnitUid']==uid and s['Active'] and s['IsEquippable']),key=lambda s:(s['SortingOrder'],s['Uid'])):
            aid='costume_'+str(skin['Uid']);matches=[s for s in p.spines if '/Android/spine/standing/' in s['source'] and s['source'].lower().endswith('/'+skin['SpineStanding'].lower())]
            if skin['IsDefault'] and str(uid) in p.manifest['characters']:
                actor=p.manifest['actors'][p.manifest['characters'][str(uid)]['assetId']]
            else:
                try:
                    if len(matches)==1:p.spine_asset(aid,matches[0]);actor=p.manifest['actors'][aid]
                    elif not matches:actor=new_standing(skin['SpineStanding'],aid)
                    else:raise ValueError('Ambiguous costume standing: '+skin['SpineStanding'])
                except (ValueError,FileNotFoundError) as error:
                    evidence.setdefault('missingOutfits',[]).append({'uid':skin['Uid'],'skinKey':skin['SkinKey'],'reason':str(error)});continue
            try:row=exact_hero_head(portrait_rows,skin['SkinIcon'])
            except ValueError:row=native_row('source/device/AssetBundles/Android/rawsprites/dialogue/herohead/'+skin['SkinIcon'].lower(),'Sprite')
            key='costume-portrait:'+str(skin['Uid'])
            obj=p.object(row);sprite=obj.read();url=p.export(row,'costumes/portraits',filename=str(skin['Uid'])+'.png',suffix='.png')
            border=sprite.m_Border;data['ui'][key]={'url':url,'width':sprite.m_Rect.width,'height':sprite.m_Rect.height,'border':[border.x,border.y,border.z,border.w],'name':skin['SkinIcon']}
            item=items.get(str(skin['ItemUid']),[[None,None,'','']])[0]
            rs=[decode_reaction(r) for r in reactions.get(str(skin['Uid']),[])];audio={'kor':{},'jpn':{}}
            resource=unit[32] if str(uid) in heroes else unit[8] if unit else skin['SpineStanding'].replace('_Standing','')
            for r in rs:
                voice=r['Voice'];r['audioKey']=None
                if not voice:continue
                rows=p.rows("select * from resources where type='AudioClip' and name=?",(voice,))
                key_audio='costume:'+str(uid)+':'+voice
                for language in ['kor','jpn']:
                    choices=[v for v in rows if '/'+language+'/' in v['source'].lower()]
                    if not choices:
                        try:chosen=native_row('source/device/AssetBundles/Android/audio/'+language+'/voice/hero/'+resource.lower()+'/'+voice.lower(),'AudioClip')
                        except ValueError:evidence['missingVoices'].append({'skinUid':skin['Uid'],'language':language,'name':voice});continue
                    else:
                        try:chosen=select_audio(choices,'Audio/'+language+'/Voice/Hero/'+resource+'/'+voice)
                        except ValueError:chosen=select_resource(choices,language=language)
                    identity=(language,chosen['object_key'])
                    if identity not in exported:exported[identity]=p.export(chosen,'audio/costumes/'+language,filename=voice+'.wav',suffix='.wav')
                    audio[language][key_audio]=exported[identity]
                if key_audio in audio['kor']:r['audioKey']=key_audio
            effects=[{'name':effect,'bone':skin[side+'StandingEffectSlotName'][i] or 'root','front':side=='Front'} for side in ['Front','Back'] for i,effect in enumerate(skin[side+'StandingEffectUIName']) if effect]
            ready=[]
            for effect in effects:
                try:
                    if effect['name'] not in effect_defs:effect_defs[effect['name']]=prepare_effect(p,0,name=effect['name'])
                    effect['url']=effect_defs[effect['name']]['dataUrl'];ready.append(effect)
                except (ValueError,KeyError,AttributeError,FileNotFoundError) as error:
                    evidence.setdefault('missingEffects',[]).append({'skinUid':skin['Uid'],'name':effect['name'],'reason':str(error)})
            effects=ready
            data['outfits'].append({'uid':skin['Uid'],'skinKey':skin['SkinKey'],'isDefault':skin['IsDefault'],'actor':actor,'spineSkin':skin['SpineStandingSkinName'],'portrait':key,'names':{lang:t.get(item[2],texts['zh-CN'].get(item[2],skin['SkinKey'])) for lang,t in texts.items()},'descriptions':{lang:t.get(item[3],'') for lang,t in texts.items()},'reactions':rs,'audio':audio,'effects':effects})
            p.envs.clear()
        write_json(ROOT/f'public/data/costumes/{uid}.json',data)
        evidence['units'][str(uid)]={'outfits':[o['uid'] for o in data['outfits']],'source':f'/data/costumes/{uid}.json'}
        print(uid,len(data['outfits']),'outfits',flush=True)
    evidence['assets']=[a for a in p.evidence['assets'] if '/costume_' in a['url'] or '/costumes/' in a['url']]
    sources={a['bundle'] for a in evidence['assets'] if 'bundle' in a}|{a['source'] for a in evidence.get('newStandingAssets',[])}
    evidence['bundles']={k:v for k,v in p.bundles.items() if k in sources}
    write_json(ROOT/'docs/evidence/costumes.json',evidence)

if __name__=='__main__':main()
