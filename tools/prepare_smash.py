"""Export current story DutchRub SFX and the exact four UI particle prefabs.

Run: python tools/prepare_smash.py. Device access is read-only SHA-256/pull.
"""
import hashlib
import json
import wave
from prepare_assets import Preparer, ROOT, SOURCE, read_json, write_json, unity_key, ref_key, digest
from prepare_filters import json_finite


def shader_evidence(tree, source_path):
    """Retain embedded GLES source rather than infer fragment math from property names."""
    import lz4.block
    blob = bytes(tree['compressedBlob'])
    raw = lz4.block.decompress(blob, uncompressed_size=tree['decompressedLengths'][0][0])
    programs = []
    for part in raw.split(b'\0'):
        start = part.find(b'#version')
        if start >= 0:
            code = part[start:].decode('utf8')
            if code not in programs:
                programs.append(code)
    result = dict(sourceDataUrl=source_path, compressedSha256=hashlib.sha256(blob).hexdigest(),
        decompressedSha256=hashlib.sha256(raw).hexdigest(), decompressedBytes=len(raw), programs=programs,
        reproduction='lz4.block.decompress(compressedBlob, uncompressed_size=decompressedLengths[0][0]); extract unique NUL-terminated #version strings.',
        currentMaterial=dict(alphaSelector='_Main_Tex_Alpha != 0 selects sampled A; zero selects sampled R.',
            rgb='pow(mainTex.rgb, Main_Tex_Pow1) * white Color_Tex * TEXCOORD1.w(1.2) * vertexColor.rgb; Main_Tex_Mul is not read in embedded fragment source.',
            alpha='clamp(whiteMask.r * baseAlpha * dissolveSmoothFactor * vertexAlpha,0,1); current Use_Dissovlve_Tex0 and custom.z0 give no active dissolve. Preserve texture alpha.',
            textureDefaults=dict(_Mask_Tex='white', _Color_Tex='white'),
            sourceLines=['u_xlat18 = (u_xlatb19) ? u_xlat16_0.w : u_xlat16_0.x;',
                         'u_xlat2.w = u_xlat16_1.x * u_xlat18;',
                         'u_xlat0.xyz = u_xlat0.xyz * vs_INTERP1.www;',
                         'u_xlat2.xyz = u_xlat0.xyz * vs_INTERP3.xyz;']))
    write_json(ROOT/'docs/evidence/interaction-smash-shader.json', result)
    return result


def prepare_effect(p, grade, name=None):
    name = name or 'FX_StandingUI_DutchRub_' + str(grade)
    source = 'source/device/AssetBundles/Android/prefab/fx/standing/' + name.lower()
    p.bundles.pop(source, None)
    p.verify_bundle(source)
    env = p.environment(source)
    entries = {str(o.path_id): (o, o.read_typetree()) for o in env.objects
               if o.type.name not in ['Shader', 'Texture2D', 'AssetBundle']}
    gos = {pid: t for pid, (o, t) in entries.items() if o.type.name == 'GameObject'}
    transforms = {pid: t for pid, (o, t) in entries.items() if o.type.name in ['Transform', 'RectTransform']}
    gt = {str(t['m_GameObject']['m_PathID']): pid for pid, t in transforms.items()}
    renderers = {str(t['m_GameObject']['m_PathID']): (o, t) for o, t in entries.values() if o.type.name == 'ParticleSystemRenderer'}
    ui = {str(ref['m_PathID']): t for o, t in entries.values() if o.type.name == 'MonoBehaviour' and 'm_Particles' in t for ref in t['m_Particles']}
    used, local = {source}, {unity_key(o): o for o in env.objects}
    materials, sprites, emitters = {}, {}, []

    def load(key):
        if key in local:
            return dict(object_key=key, source=source, name=local[key].read_typetree().get('m_Name')), local[key]
        try:
            row = p.by_key(key)
        except ValueError:
            sources = {r['source'] for r in p.rows('select distinct source from resources where object_key like ?', (key.rsplit(':',1)[0]+':%',))}
            if len(sources) != 1:
                raise ValueError('Unindexed exact object: ' + str(key))
            s = next(iter(sources))
            if s not in used:
                p.bundles.pop(s, None)
                p.verify_bundle(s)
                used.add(s)
            objects = [o for o in p.environment(s).objects if unity_key(o) == key]
            if len(objects) != 1:
                raise ValueError('Missing exact object in current verified bundle: ' + str(key))
            return dict(object_key=key, source=s, name=objects[0].read_typetree().get('m_Name')), objects[0]
        if row['source'] not in used:
            p.bundles.pop(row['source'], None)
            p.verify_bundle(row['source'])
            used.add(row['source'])
        return row, p.object(row)

    def export_texture(row, obj):
        filename = hashlib.sha256(unity_key(obj).encode()).hexdigest()[:16] + '.png'
        target = ROOT / 'public/media/interactions/smash' / filename
        target.parent.mkdir(parents=True, exist_ok=True)
        data=obj.read()
        if obj.type.name=='Sprite' and not data.m_SpriteAtlas.m_PathID and data.m_AtlasTags:
            data=p.resolve_sprite_atlas(row,data)
        data.image.save(target)
        # Local built-in objects can be intentionally absent from the global name index.
        url = '/media/interactions/smash/' + filename
        p.evidence['assets'].append(dict(url=url, sha256=digest(target), bytes=target.stat().st_size,
            objectKey=unity_key(obj), name=row['name'], bundle=row['source']))
        return url

    def chain(gid):
        t = transforms[gt[gid]]
        parent = transforms.get(str(t['m_Father']['m_PathID']))
        ancestors = chain(str(parent['m_GameObject']['m_PathID'])) if parent else []
        path = (ancestors[-1]['path'] + '/' if ancestors else '') + gos[gid]['m_Name']
        return ancestors + [dict(path=path, active=gos[gid]['m_IsActive'], transform=t)]

    ordered = []
    def walk(pid):
        t = transforms[pid]
        ordered.append(str(t['m_GameObject']['m_PathID']))
        for child in t['m_Children']:
            walk(str(child['m_PathID']))
    for pid, t in transforms.items():
        if not t['m_Father']['m_PathID']:
            walk(pid)
    for pid, (obj, particle) in entries.items():
        if obj.type.name != 'ParticleSystem':
            continue
        gid = str(particle['m_GameObject']['m_PathID'])
        ro, renderer = renderers[gid]
        material_key = ref_key(ro.assets_file, renderer['m_Materials'][0])
        if material_key not in materials:
            mr, mo = load(material_key)
            material = mo.read_typetree()
            texenvs = dict(material['m_SavedProperties']['m_TexEnvs'])
            populated = [(key,value) for key,value in texenvs.items() if value['m_Texture']['m_PathID']]
            texture_property = next((key for key in ['_MainTex','_BaseMap','_Main_Tex'] if key in texenvs),
                                    populated[0][0] if len(populated)==1 else None)
            texture = texenvs.get(texture_property)
            tk = ref_key(mo.assets_file, texture['m_Texture']) if texture else None
            url = None
            if tk:
                tr, to = load(tk)
                url = export_texture(tr, to)
            sk = ref_key(mo.assets_file, material['m_Shader'])
            _, so = load(sk)
            shader = so.read_typetree()['m_ParsedForm']
            shader_path = ROOT / 'public/data/shaders' / (hashlib.sha256(sk.encode()).hexdigest()[:16]+'.json')
            write_json(shader_path, so.read_typetree())
            if shader['m_Name'] == 'Custom/FX_Master_Mask':
                shader_evidence(so.read_typetree(), '/data/shaders/'+shader_path.name)
            materials[material_key] = dict(objectKey=material_key, source=mr['source'], data=material,
                textureKey=tk, textureUrl=url, textureProperty=texture_property, textureTransform=texture,
                shaderSourceDataUrl='/data/shaders/'+shader_path.name, shaderKey=sk, shaderName=shader['m_Name'],
                shaderProperties=[x['m_Name'] for x in shader['m_PropInfo']['m_Props']],
                blend=shader['m_SubShaders'][0]['m_Passes'][0]['m_State']['rtBlend0'])
        images = []
        for item in particle['UVModule'].get('sprites', []):
            key = ref_key(obj.assets_file, item['sprite'])
            if not key:
                continue
            if key not in sprites:
                sr, so = load(key)
                sprite = so.read()
                sprites[key] = dict(objectKey=unity_key(so), url=export_texture(sr, so), name=sr['name'],
                    width=sprite.m_Rect.width, height=sprite.m_Rect.height,
                    pivot=dict(x=sprite.m_Pivot.x, y=sprite.m_Pivot.y), pixelsPerUnit=sprite.m_PixelsToUnits)
            images.append(sprites[key])
        hierarchy = chain(gid)
        scale = 1
        for node in hierarchy:
            if node['path'] != hierarchy[0]['path'] and str(node['transform']['m_GameObject']['m_PathID']) not in {
                str(t['m_GameObject']['m_PathID']) for t in ui.values()}:
                scale *= node['transform']['m_LocalScale']['x']
        emitters.append(dict(objectKey=unity_key(obj), path=hierarchy[-1]['path'], phase='Loop', order=ordered.index(gid),
            particle=particle, renderer=renderer, transform=transforms[gt[gid]], hierarchy=hierarchy,
            activeInHierarchy=all(x['active'] for x in hierarchy), uiParticle=ui.get(pid), pixelScale=scale,
            material=materials[material_key], sprites=images))
    result = json_finite(dict(id=name, kind='UnityParticleFilter', source=source,
        sourceSha256=p.verify_bundle(source)['deviceSha256'], seed=0x5A45+grade, phaseDurations={},
        emitters=sorted(emitters, key=lambda e: e['order']), materials=materials, sprites=sprites, unresolved=[],
        objects=[dict(objectKey=unity_key(o), type=o.type.name, data=t) for o, t in entries.values()],
        scaleEvidence='Hierarchy retains source transforms. UIParticle UpdateTransformScale resets its own serialized scale to one. pixelScale is the product of remaining source local X scales excluding effect root; native effect localScale is Vector3.one.',
        placement='PlayStateEffect parents to controller, localPosition=(touchBone.worldX,touchBone.worldY,0)*Magnitude, localScale=Vector3.one; use current actor touch bone, not a fixed head offset.',
        randomPolicy='Explicit deterministic web seed; original autoRandomSeed flag is retained and trajectories are not claimed identical.'))
    url = '/data/interactions/' + name + '.runtime.json'
    write_json(ROOT / 'public' / url.lstrip('/'), result)
    return dict(dataUrl=url, source=source, sourceSha256=result['sourceSha256'],
                emitters=len(emitters), sprites=len(sprites), unresolved=[], bundles={s:p.verify_bundle(s) for s in sorted(used)})


def main():
    p = Preparer(incremental=True)
    interaction_path = ROOT / 'public/data/interactions.json'
    interactions = read_json(interaction_path)
    assets = {}
    for name in ['SFX_DutchRub_Default', 'SFX_DutchRub_Max']:
        row = p.rows("select * from resources where type='AudioClip' and name=?", (name,))
        if len(row) != 1:
            raise ValueError('SFX exact identity missing/ambiguous: ' + name)
        row = row[0]
        p.bundles.pop(row['source'], None)
        p.verify_bundle(row['source'])
        url = p.export(row, 'audio/interactions/kor', filename=name+'.wav', suffix='.wav')
        exported = p.evidence['assets'][-1]
        assets[name] = dict(url=url, objectKey=exported['objectKey'], sha256=exported['sha256'], bytes=exported['bytes'],
                            bundle=row['source'], bundleSha256=p.bundles[row['source']]['deviceSha256'],
                            containers=json.loads(row['containers']))
        with wave.open(str(ROOT/'public'/url.lstrip('/')),'rb') as audio:
            assets[name]['wave'] = dict(channels=audio.getnchannels(), sampleRate=audio.getframerate(),
                sampleWidth=audio.getsampwidth(), frames=audio.getnframes(), duration=audio.getnframes()/audio.getframerate())
    effects = {'FX_StandingUI_DutchRub_'+str(g):prepare_effect(p, g) for g in range(1, 5)}
    manifest = read_json(ROOT / 'public/data/manifest.json')
    manifest['audio'].update({key:value['url'] for key,value in assets.items()})
    manifest.setdefault('interactionEffects', {}).update(effects)
    interactions = read_json(interaction_path)
    interactions['assets'].update(assets)
    interactions['sfx']['smash'] = dict(end='SFX_DutchRub_Default', max='SFX_DutchRub_Max')
    interactions['smash'] = dict(grades=[dict(grade=g, minimumStack=lo, maximumStack=hi,
        sfxKey='SFX_DutchRub_Max' if g==4 else 'SFX_DutchRub_Default', effectId='FX_StandingUI_DutchRub_'+str(g))
        for g,lo,hi in [(1,0,2),(2,3,6),(3,7,10),(4,11,None)]], effects=effects,
        trigger=dict(reaction=3,stateType=2), soundMethod='GetDutchRubEndSoundName@0x7205738',
        gradeMethod='GetDutchRubStackGrade@0x7205904', effectMethod='GetDutchRubEndEffectName@0x72057dc',
        effectFormat='Prefab/FX/Standing/FX_StandingUI_DutchRub_{grade}')
    write_json(ROOT / 'public/data/manifest.json', manifest)
    write_json(interaction_path, interactions)
    evidence = read_json(ROOT / 'docs/evidence/asset-manifest.json')
    evidence['bundles'].update(p.bundles)
    evidence['assets'] = list({x['url']:x for x in evidence['assets']+p.evidence['assets']}.values())
    evidence['interactionEffects'] = effects
    write_json(ROOT / 'docs/evidence/asset-manifest.json', evidence)
    report = dict(smash=interactions['smash'], audio=assets,
        nativeSource=str(SOURCE/'reports/storyteller_reference/camera_analysis/decompiled_interaction_state'),
        soundLiterals=[dict(address='0xfbea3f8',value='SFX_DutchRub_Default'),dict(address='0xfbea3f0',value='SFX_DutchRub_Max')],
        existingVoices={key:[r for r in interactions['groups'][key]['rows'] if r['Reaction']==3]
                        for key in ['1000601','1001601']},
        note='Existing exact skin voice rows/media retained; no affinity-level or reaction-level selection is synthesized here.')
    report['sourceFiles'] = {str(path):digest(path) for path in [
        SOURCE/'reports/storyteller_reference/camera_analysis/decompiled_interaction_state/IState_DutchEffectName.c',
        SOURCE/'reports/storyteller_reference/camera_analysis/decompiled_interaction_state/IState_Grade.c',
        SOURCE/'reports/storyteller_reference/camera_analysis/decompiled_interaction_state/IState_PlayEffect.c',
        SOURCE/'reports/storyteller_reference/camera_analysis/decompiled_interaction_bubble/INT_Base_DutchRubSound.c']}
    write_json(ROOT / 'docs/evidence/interaction-smash.json', report)
    print('EXPORTED',len(assets),'SFX',len(effects),'effects',[(k,v['emitters'],v['sprites']) for k,v in effects.items()])


if __name__ == '__main__':
    main()
