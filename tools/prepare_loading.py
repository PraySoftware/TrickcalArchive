"""Export the verified 1.7 stage loading page. Research inputs are read-only."""
from pathlib import Path
import json,shutil,hashlib,gzip,zipfile
from prepare_assets import Preparer,write_json,SOURCE,ROOT

R=SOURCE/'reports/loading_research'
def read(name):return json.loads((R/name).read_text('utf8'))

def main():
    layout=read('builtin-layout.json');components=read('verified-components.json');sprites=read('verified-sprites.json')
    target=ROOT/'public/media/loading';target.mkdir(parents=True,exist_ok=True)
    ui={}
    for s in sprites:
        source=R/s['png'];assert hashlib.sha256(source.read_bytes()).hexdigest()==s['pngSha256']
        shutil.copy2(source,target/source.name);d=s['data']
        ui[s['objectKey']]={'url':'/media/loading/'+source.name,'width':d['m_Rect']['width'],'height':d['m_Rect']['height'],'border':list(d['m_Border'].values()),'name':s['name']}
    archive=zipfile.ZipFile(SOURCE/'reports/story_research/device_current/base-1.7.0.apk')
    import UnityPy
    env=UnityPy.load(archive.read('assets/bin/Data/7b04cb608c888864eaafb370d79be6e2'));file=next(o.assets_file for o in env.objects)
    def key(pointer):return (file.externals[pointer['m_FileID']-1].path.split('/')[-1] if pointer['m_FileID'] else file.name)+':'+str(pointer['m_PathID'])
    paths={n['id']:n['path'] for n in layout}
    result={'nodes':[{'path':n['path'],'gameObjectId':n['id'],'active':n['active'],'transform':n['transform'],'components':[str(c['component']['m_PathID']) for c in n['components']]} for n in layout], 'images':[],'texts':[],'components':[]}
    for c in components:
        path=paths[c['gameObjectId']];d=c['data'];result['components'].append({'path':path,'className':c['class'],'componentId':c['id'],'data':d})
        if c['class'] in ['Image','BetterImage'] and d['m_Sprite']['m_PathID']:result['images'].append({'path':path,'spriteKey':key(d['m_Sprite']),'image':d})
        if c['class']=='TextMeshProUGUI':result['texts'].append({'path':path,'style':d,'fontKey':key(d['m_fontAsset']),'materialKey':key(d['m_sharedMaterial'])})
    animations=[]
    for clip in read('transition-clips.json'):
        d=clip['data'];mc=d['m_MuscleClip']
        animations.append({'name':d['m_Name'],'rootPath':'Transition','duration':mc['m_StopTime']-mc['m_StartTime'],'data':mc['m_Clip'].get('data',mc['m_Clip']),'bindings':d['m_ClipBindingConstant']})
    result['animations']=animations
    prep=Preparer(incremental=True)
    pool=read('loading-character-pool.json')
    hero_info=json.loads(gzip.decompress((SOURCE/'reports/story_research/device_current/decoded/tables/HeroInfo.json.gz').read_bytes()))
    dictionaries={locale:json.loads((ROOT/f'public/data/locales/{locale}.json').read_text('utf8')) for locale in ['zh-CN','zh-TW','en','ja']}
    skins=json.loads(gzip.decompress((SOURCE/'reports/story_research/device_current/decoded/normalized/AllSkinInfo.json.gz').read_bytes()))
    heroes=[]
    for row in pool['rows']:
        aid='loading_'+str(row['Uid'])
        matches=[s for s in prep.spines if s['source'].lower().endswith('/'+row['SpineName'].lower())]
        assert len(matches)==1, row['SpineName']
        prep.spine_asset(aid,matches[0])
        # HeroInfo serialized Name is field 14, verified by its backing fields/formatter.
        name=hero_info[str(row['Uid'])][14];assert name.startswith('Hero_Name_')
        locales={locale:{'name':texts[name],'title':texts[row['SceneChangeTitle']],'quote':texts[row['SceneChangeLine']]} for locale,texts in dictionaries.items()}
        defaults=[s for s in skins.values() if s['UnitUid']==row['Uid'] and s['IsDefault']]
        assert len(defaults)==1 and defaults[0]['SpineStanding']==row['SpineName'], row['Uid']
        heroes.append({'uid':row['Uid'],'actor':prep.manifest['actors'][aid],'skin':defaults[0]['SpineStandingSkinName'],'locales':locales,'loadingAnimation':row['SceneChange'],'completeAnimation':row['SceneChangeEnd'],'position':row['SceneChangePos']})
        prep.envs.clear()
        print('Exported loading hero',row['Uid'],row['SpineName'],flush=True)
    fonts=json.loads((ROOT/'public/data/builtin-fonts.json').read_text('utf8'))
    # Loading already references the builtin presets themselves. The story's
    # foreign-font replacement aliases must not collapse Outlined back to Normal.
    for material in read('verified-materials.json'):
        if material['objectKey'] in fonts.get('textMaterials',{}):fonts.setdefault('materialNameAliases',{})[material['name']]=material['objectKey']
    # Bootstrap only needs the loader's source glyphs; never parse 18 MB of unrelated
    # character tables before showing the very screen intended to cover that work.
    chars=set(''.join(chr(x) for x in range(32,127))+'准备回放整理资源文件加载解码画面完成失败重试阶段当前重新正在载入界面剧情语音韩日简繁中文本字体骨骼图片音频特效构建资源清单')
    for hero in heroes:
        for strings in hero['locales'].values():chars.update(''.join(strings.values()))
    for f in fonts['fonts'].values():
        data=f['data'];ct=[x for x in data['m_CharacterTable'] if chr(x['m_Unicode']) in chars];ids={x['m_GlyphIndex'] for x in ct}
        data['m_CharacterTable']=ct;data['m_GlyphTable']=[x for x in data['m_GlyphTable'] if x['m_Index'] in ids];data['m_FontFeatureTable']={'m_GlyphPairAdjustmentRecords':[]}
        for unused in ['m_CreationSettings','m_UsedGlyphRects','m_FreeGlyphRects']:data.pop(unused,None)
    data={'layout':result,'ui':ui,'fonts':fonts,'heroes':heroes,'source':{'version':'1.7.0','layoutSha256':'3ff4e948f4e82a6ab2a5f2a3822c4471359610604577b584b70b75513465e41f','displayScale':2,'protectedRuntimeColorSlots':['0xfbea0a0','0xfbea0b0','0xfbea0e0']}}
    write_json(ROOT/'public/data/loading-screen.json',data)
    assets=[a for a in prep.evidence['assets'] if any('/loading_'+str(h['uid'])+'/' in a['url'] for h in heroes)]
    sources={a['bundle'] for a in assets}|{s['source'] for s in prep.spines if any(s['source'].lower().endswith('/'+r['SpineName'].lower()) for r in pool['rows'])}
    fallback={'function':'LoadingHero.SetSpineAni','providerAddress':'0x07111f5c','sourceSha256':hashlib.sha256((R/'decompiled/LoadingHero_SetSpineAni.c').read_bytes()).hexdigest(),'rule':'FindAnimation(requested), otherwise SkeletonData.Animations[0].Name','tableNamesAbsentFromDefaultStanding':{'10015':'Idle_3','10071':'Angry_7_5'}}
    evidence={'source':data['source'],'pool':pool,'animationFallback':fallback,'sprites':[{k:v for k,v in s.items() if k in ['objectKey','rawSha256','pngSha256','name']} for s in sprites],'standingAssets':assets,'standingBundles':{k:v for k,v in prep.bundles.items() if k in sources},'nativeMaterials':read('verified-materials.json'),'nativeController':read('transition-controller.json')[0]['data']}
    skin_table=SOURCE/'reports/story_research/device_current/decoded/normalized/AllSkinInfo.json.gz'
    evidence['defaultStandingSkins']={'tableSha256':hashlib.sha256(skin_table.read_bytes()).hexdigest(),'rows':[{'unitUid':h['uid'],'skin':h['skin']} for h in heroes]}
    write_json(ROOT/'docs/evidence/loading-screen.json',evidence)
    print('Exported loading screen:',len(ui),'sprites,',len(animations),'source clips;', (ROOT/'public/data/loading-screen.json').stat().st_size,'JSON bytes')

if __name__=='__main__':main()
