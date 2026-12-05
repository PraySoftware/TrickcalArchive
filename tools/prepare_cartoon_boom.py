"""Incrementally resolve Cartoon_Boom_1 material/texture against current device hashes."""
from pathlib import Path
from prepare_assets import Preparer, ROOT, read_json, write_json, ref_key, unity_key


def main():
    prep=Preparer(incremental=True)
    source=read_json(ROOT/'public/data/effects/Cartoon_Boom_1.json')
    particles=[obj for obj in source['objects'] if obj['type']=='ParticleSystem' and obj['data']['EmissionModule']['enabled']]
    if len(particles)!=1:
        raise ValueError('Expected the exact one active smoke emitter')
    particle=particles[0]
    renderers=[obj for obj in source['objects'] if obj['type']=='ParticleSystemRenderer' and
               obj['data']['m_GameObject']['m_PathID']==particle['data']['m_GameObject']['m_PathID']]
    if len(renderers)!=1:
        raise ValueError('Particle renderer identity is ambiguous')
    renderer=renderers[0]
    material_key=renderer['resolvedReferences']['/m_Materials/0']
    material_row=prep.by_key(material_key)
    material_obj=prep.object(material_row)
    material=material_obj.read_typetree()
    texture_env=dict(material['m_SavedProperties']['m_TexEnvs'])['_MainTex']
    texture_key=ref_key(material_obj.assets_file,texture_env['m_Texture'])
    texture_row=prep.by_key(texture_key)
    texture_url=prep.export(texture_row,'effects/Cartoon_Boom_1',filename='FX_Seq_Smoke_Steam_01.png',suffix='.png')
    shader_key=ref_key(material_obj.assets_file,material['m_Shader'])
    shader_obj=next(obj for obj in prep.environment(material_row['source']).objects if unity_key(obj)==shader_key)
    parsed_shader=shader_obj.read_typetree()['m_ParsedForm']
    active_modules=[key for key,value in particle['data'].items() if isinstance(value,dict) and value.get('enabled')]
    transforms=[obj for obj in source['objects'] if obj['type'] in ['Transform','RectTransform']]
    ui=next(obj for obj in source['objects'] if obj['type']=='MonoBehaviour')
    runtime=dict(id='Cartoon_Boom_1',kind='UnityParticleSystem',sourcePrefabSha256=source['bundleSha256'],
        particleObjectKey=particle['objectKey'],particle=particle['data'],renderer=renderer['data'],
        materialObjectKey=unity_key(material_obj),material=material,textureObjectKey=texture_key,textureUrl=texture_url,
        shaderObjectKey=shader_key,shaderName=parsed_shader['m_Name'],
        shaderPassStates=[p['m_State'] for s in parsed_shader['m_SubShaders'] for p in s['m_Passes']],
        textureTransform=texture_env,transforms=transforms,uiParticle=ui,
        activeModules=active_modules,seed=0xC00FEE,
        randomPolicy='Explicit deterministic web seed; original autoRandomSeed is true. Active source modules are constant, so no random trajectory is synthesized.',
        pixelScale=100,scalingStatus='Root transform has scale 100. Upstream UIParticle normalizes its transform and applies parentScale when baking; the shipped fork scale calibration still needs a reference frame.',
        upstreamReference='https://github.com/mob-sakai/ParticleEffectForUGUI/blob/main/Runtime/UIParticle.cs',
        supportedScope='Single source smoke burst, source lifetime/size/color Hermite curves, 3x3 source texture sheet; no shape/velocity/noise/trails are enabled.')
    write_json(ROOT/'public/data/effects/Cartoon_Boom_1.runtime.json',runtime)
    prep.evidence['cartoonBoomRuntime']=dict(dataUrl='/data/effects/Cartoon_Boom_1.runtime.json',textureUrl=texture_url,
        textureObjectKey=texture_key,materialObjectKey=material_key,shaderObjectKey=shader_key,activeModules=active_modules,
        deterministicSeed=runtime['seed'],pixelScale=100,scalingStatus=runtime['scalingStatus'])
    source['runtimeImplemented']=True
    source['runtimeDefinitionUrl']='/data/effects/Cartoon_Boom_1.runtime.json'
    source['runtimeScope']=runtime['supportedScope']
    write_json(ROOT/'public/data/effects/Cartoon_Boom_1.json',source)
    prep.evidence['unsupportedRuntimeResources']=[record for record in prep.evidence.get('unsupportedRuntimeResources',[]) if record.get('resource')!='Cartoon_Boom_1']
    prep.evidence['supportedRuntimeResources']=[dict(resource='Cartoon_Boom_1',kind='UnityParticleSystem',
        dataUrl='/data/effects/Cartoon_Boom_1.runtime.json',scope=runtime['supportedScope'],
        seed=runtime['seed'],pixelParityVerified=False)]
    prep.save()
    print(dict(textureUrl=texture_url,shader=parsed_shader['m_Name'],activeModules=active_modules))


if __name__=='__main__':
    main()
