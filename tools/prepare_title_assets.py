"""Resolve title RawImages from current prefab PPtrs; export the original film texture.

Run: python tools/prepare_title_assets.py
Only reads the device. Existing layout/components are preserved, including string PPtrs.
"""
from pathlib import Path
import hashlib
import sys
sys.path.insert(0,str(Path(__file__).resolve().parent))
from prepare_assets import Preparer,ROOT,read_json,write_json,digest,unity_key,stringify_pointer_ids

WINDOW_SOURCE='source/device/AssetBundles/Android/prefab/window/windowdialogue'
STORY_SOURCE='source/device/AssetBundles/Android/story/assetbundles'
FRAME_ROOT='WindowDialogue/TitleText/TitleText/Panel/CinemaFrameGroup/'
FRAME_NAMES={'Frame_Top','Frame_Btm','Frame_Center'}


def raw_binding(component,node,texture_key,url,texture_tree):
    resolved=component.get('resolvedReferences',{}).get('/m_Texture')
    if not resolved or texture_key!=resolved:
        raise ValueError('Missing/mismatched exact RawImage texture PPtr: '+str(resolved))
    data=component['data']
    return stringify_pointer_ids(dict(url=url,width=texture_tree['m_Width'],height=texture_tree['m_Height'],
        objectKey=texture_key,name=texture_tree['m_Name'],componentId=component['componentId'],texturePointer=data['m_Texture'],
        uvRect=data['m_UVRect'],color=data['m_Color'],enabled=data.get('m_Enabled',1),raycastTarget=data.get('m_RaycastTarget'),maskable=data.get('m_Maskable'),
        textureSettings=texture_tree.get('m_TextureSettings',{}),rectTransform=node['transform'],
        uvOrigin='Unity bottom-left; exported PNG uses top-left pixel coordinates',
        uvLayout='RawImage uvRect(1,1) maps one complete texture across the whole rect; repeat scrolling uses normalized UV units, not native PNG pixel size.'))


def main():
    preparer=Preparer(incremental=True)
    # Refresh only these two device hashes; do not assume the old snapshot is current.
    for source in [WINDOW_SOURCE,STORY_SOURCE]:
        preparer.bundles.pop(source,None);preparer.verify_bundle(source)
    layout_path=ROOT/'public/data/ui-layout.json';layout=read_json(layout_path)
    bundle=preparer.bundles[WINDOW_SOURCE]
    if layout['sha256']!=bundle['deviceSha256']:raise ValueError('Current layout and current WindowDialogue bundle versions differ')
    env=preparer.environment(WINDOW_SOURCE);objects={unity_key(obj):obj for obj in env.objects}
    nodes={n['path']:n for n in layout['nodes']}
    components=[c for c in layout['components'] if c['className']=='RawImage' and c['path'].startswith(FRAME_ROOT) and c['path'].removeprefix(FRAME_ROOT) in FRAME_NAMES]
    if len(components)!=3:raise ValueError('Expected exactly three original title RawImages')
    raw_images={};textures={}
    for component in components:
        key=component['resolvedReferences'].get('/m_Texture');obj=objects.get(key)
        if not obj or obj.type.name!='Texture2D':raise ValueError('Unresolved exact original Texture2D: '+str(key))
        tree=obj.read_typetree()
        if key not in textures:
            name=tree['m_Name'];target=ROOT/'public/media/ui/raw'/f'{name}.png';target.parent.mkdir(parents=True,exist_ok=True)
            obj.read().image.save(target)
            textures[key]=dict(url='/media/ui/raw/'+target.name,objectKey=key,name=name,width=tree['m_Width'],height=tree['m_Height'],sha256=digest(target),bytes=target.stat().st_size,
                sourceBundle=WINDOW_SOURCE,bundleSha256=bundle['deviceSha256'],textureFormat=tree['m_TextureFormat'],textureSettings=tree['m_TextureSettings'],streamData=tree.get('m_StreamData'))
        binding=raw_binding(component,nodes[component['path']],key,textures[key]['url'],tree)
        binding.update(sourceBundle=WINDOW_SOURCE,bundleSha256=bundle['deviceSha256'],pngSha256=textures[key]['sha256'])
        raw_images[component['path']]=binding
    # Revalidate the runtime chapter-1 sprite against the exact story bundle/container.
    number_evidence=[]
    for name in ['Story_NumberFont_White_1','Story_NumberFont_Base_1']:
        rows=preparer.rows("select * from resources where type='Sprite' and name=? and source=?",(name,STORY_SOURCE))
        if len(rows)!=1:raise ValueError('Missing/ambiguous exact story number Sprite: '+name)
        row=rows[0];url=preparer.export(row,'ui/runtime',filename=name+'.png',suffix='.png');obj=preparer.object(row);sprite=obj.read();border=sprite.m_Border
        info=dict(url=url,objectKey=unity_key(obj),name=name,width=sprite.m_Rect.width,height=sprite.m_Rect.height,border=[border.x,border.y,border.z,border.w])
        preparer.manifest['ui'][row['object_key']]=info;preparer.manifest['ui'][info['objectKey']]=info;preparer.manifest['ui'][name]=info
        number_evidence.append(dict(resource=info,bundle=STORY_SOURCE,bundleSha256=preparer.bundles[STORY_SOURCE]['deviceSha256'],containers=read_json_value(row['containers']),pngSha256=digest(ROOT/'public'/url.lstrip('/')),
            sourceSpritePointerWasNull=True,runtimeUse='Number_White uses White_1; Number_Base uses Base_1 for chapter number 1. This is an available runtime resource, not a serialized prefab assignment.'))
    preparer.manifest.setdefault('uiRawImages',{}).update(raw_images)
    layout['rawImages']=[r for r in layout.get('rawImages',[]) if r.get('path') not in raw_images]+[dict(path=path,**binding) for path,binding in raw_images.items()]
    evidence=dict(sourceBundle=WINDOW_SOURCE,bundleSha256=bundle['deviceSha256'],rawImages=raw_images,textures=textures,chapterOneNumberSprites=number_evidence,
        notes=['Texture identities come from resolved RawImage m_Texture references, never names.','Serialized UV y=0. Animator m_UVRect.y curves are supplied separately by title-animation.json.','All original RectTransforms and component PPtrs remain intact.','Texture wrap enum 0 is Repeat on U/V/W; filter enum 1 is Bilinear.'])
    # Merge into the latest files so unrelated agent additions are retained.
    manifest=read_json(ROOT/'public/data/manifest.json');manifest.setdefault('uiRawImages',{}).update(raw_images)
    for record in number_evidence:
        info=record['resource'];manifest['ui'][info['name']]=info;manifest['ui'][info['objectKey']]=info
    write_json(ROOT/'public/data/manifest.json',manifest)
    write_json(layout_path,layout);write_json(ROOT/'docs/evidence/ui-layout.json',layout)
    write_json(ROOT/'docs/evidence/title-assets.json',evidence)
    assets=read_json(ROOT/'docs/evidence/asset-manifest.json');assets['titleRawImages']=evidence
    for source in [WINDOW_SOURCE,STORY_SOURCE]:assets.setdefault('bundles',{})[source]=preparer.bundles[source]
    write_json(ROOT/'docs/evidence/asset-manifest.json',assets)
    print('PREPARED',len(raw_images),'RawImage nodes',len(textures),'original textures',len(number_evidence),'number Sprites')
    print('TEXTURES',textures)


def read_json_value(value):
    import json
    return json.loads(value) if isinstance(value,str) else value

if __name__=='__main__':main()
