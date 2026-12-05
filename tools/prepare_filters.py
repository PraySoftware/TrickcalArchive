"""Resolve the three acceptance filter prefabs and their exact current materials/textures."""
import math
from prepare_assets import Preparer, ROOT, write_json, ref_key, unity_key


def json_finite(value):
    if isinstance(value,float) and not math.isfinite(value):return 'Infinity' if value>0 else '-Infinity'
    if isinstance(value,dict):return {k:json_finite(v) for k,v in value.items()}
    if isinstance(value,(list,tuple)):return [json_finite(v) for v in value]
    return value


def main():
    prep=Preparer(incremental=True)
    material_cache={}
    sprite_cache={}
    for name in ['Spotlight_1','Cartoon_Focus_Filter_1','Cartoon_Focus_Filter_2']:
        source='source/device/AssetBundles/Android/prefab/fx/ui/fx_ui_dialogue_'+name.lower()
        env=prep.environment(source);objects=list(env.objects)
        trees={str(o.path_id):(o,o.read_typetree()) for o in objects if o.type.name not in ['Shader','Texture2D','AssetBundle']}
        gos={pid:tree for pid,(obj,tree) in trees.items() if obj.type.name=='GameObject'}
        transforms={pid:tree for pid,(obj,tree) in trees.items() if obj.type.name in ['Transform','RectTransform']}
        go_transforms={str(tree['m_GameObject']['m_PathID']):pid for pid,tree in transforms.items()}
        def path(gid):
            tree=transforms[go_transforms[gid]];parent=transforms.get(str(tree['m_Father']['m_PathID']))
            return (path(str(parent['m_GameObject']['m_PathID']))+'/' if parent else '')+gos[gid]['m_Name']
        order={}
        def walk(pid):
            tree=transforms[pid];order[str(tree['m_GameObject']['m_PathID'])]=len(order)
            for child in tree['m_Children']:walk(str(child['m_PathID']))
        for pid,tree in transforms.items():
            if not tree['m_Father']['m_PathID']:walk(pid)
        phases={gos[str(tree['m_GameObject']['m_PathID'])]['m_Name']:tree['lengthInSec'] for obj,tree in trees.values()
                if obj.type.name=='ParticleSystem' and gos[str(tree['m_GameObject']['m_PathID'])]['m_Name'] in ['Start','Loop','End']}
        renderers={str(tree['m_GameObject']['m_PathID']):(obj,tree) for obj,tree in trees.values() if obj.type.name=='ParticleSystemRenderer'}
        ui_by_particle={str(ptr['m_PathID']):tree for obj,tree in trees.values() if obj.type.name=='MonoBehaviour' and 'm_Particles' in tree for ptr in tree['m_Particles']}
        emitters=[]
        for pid,(obj,tree) in trees.items():
            if obj.type.name!='ParticleSystem' or not tree['EmissionModule']['enabled'] or pid not in ui_by_particle:continue
            gid=str(tree['m_GameObject']['m_PathID']);renderer_obj,renderer=renderers[gid]
            material_key=ref_key(renderer_obj.assets_file,renderer['m_Materials'][0])
            if material_key not in material_cache:
                row=prep.by_key(material_key);material_obj=prep.object(row);material=material_obj.read_typetree()
                tex_env=dict(material['m_SavedProperties']['m_TexEnvs'])['_MainTex'];texture_key=ref_key(material_obj.assets_file,tex_env['m_Texture'])
                texture_url=None
                if texture_key:
                    texture_row=prep.by_key(texture_key);texture_url=prep.export(texture_row,'filters',filename=texture_row['name']+'_'+str(texture_row['object_key'].rsplit(':',1)[1])+'.png',suffix='.png')
                shader_key=ref_key(material_obj.assets_file,material['m_Shader'])
                shader_source=next((o for o in prep.environment(row['source']).objects if unity_key(o)==shader_key),None)
                if shader_source is None:
                    sources={v['source'] for v in prep.rows('select * from resources where object_key like ?',(shader_key.rsplit(':',1)[0]+':%',))}
                    if len(sources)==1:
                        shader_source=next((o for o in prep.environment(next(iter(sources))).objects if unity_key(o)==shader_key),None)
                if shader_source is None:raise ValueError('Shader source unresolved: '+shader_key)
                shader=shader_source.read_typetree()['m_ParsedForm'];blend=shader['m_SubShaders'][0]['m_Passes'][0]['m_State']['rtBlend0']
                material_cache[material_key]=dict(objectKey=material_key,source=row['source'],data=material,textureKey=texture_key,textureUrl=texture_url,
                    textureTransform=tex_env,shaderKey=shader_key,shaderName=shader['m_Name'],shaderProperties=[v['m_Name'] for v in shader['m_PropInfo']['m_Props']],blend=blend)
            node_path=path(gid);phase=next((v for v in ['Start','Loop','End'] if '/'+v+'/' in node_path),'Loop')
            sprites=[]
            for reference in tree['UVModule'].get('sprites',[]):
                sprite_key=ref_key(obj.assets_file,reference['sprite'])
                if not sprite_key:continue
                if sprite_key not in sprite_cache:
                    row=prep.by_key(sprite_key);sprite_obj=prep.object(row);sprite=sprite_obj.read()
                    url=prep.export(row,'filters',filename=row['name']+'_'+sprite_key.rsplit(':',1)[1]+'.png',suffix='.png')
                    sprite_cache[sprite_key]=dict(objectKey=unity_key(sprite_obj),url=url,name=row['name'],width=sprite.m_Rect.width,height=sprite.m_Rect.height,
                        pivot=dict(x=sprite.m_Pivot.x,y=sprite.m_Pivot.y),pixelsPerUnit=sprite.m_PixelsToUnits)
                sprites.append(sprite_cache[sprite_key])
            emitters.append(dict(objectKey=unity_key(obj),path=node_path,phase=phase,order=order[gid],particle=tree,renderer=renderer,
                transform=transforms[go_transforms[gid]],uiParticle=ui_by_particle[pid],material=material_cache[material_key],sprites=sprites,pixelScale=100))
        definition=json_finite(dict(id=name,kind='UnityParticleFilter',source=source,sourceSha256=prep.bundles[source]['deviceSha256'],
            phaseDurations=phases,emitters=sorted(emitters,key=lambda v:v['order']),seed=0xF17E12,
            originalAutoRandomSeed=True,seedPolicy='Deterministic explicit web seed, not the original Unity random stream.',
            objects=[dict(objectKey=unity_key(o),type=o.type.name,data=t) for o,t in trees.values()]))
        write_json(ROOT/'public/data/filters'/f'{name}.runtime.json',definition)
        prep.evidence.setdefault('filterResources',{})[name]=dict(dataUrl=f'/data/filters/{name}.runtime.json',source=source,
            sourceSha256=definition['sourceSha256'],emitters=len(emitters),phaseDurations=phases,seed=definition['seed'])
        prep.save()
        print(name,'phases',phases,'emitters',[(v['phase'],v['path'].rsplit('/',1)[-1],v['material']['shaderName']) for v in emitters],flush=True)


if __name__=='__main__':main()
