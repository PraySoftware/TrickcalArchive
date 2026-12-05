"""Prepare current original PopupCommonEffect particle data and textures, no fitted artwork."""
from prepare_assets import Preparer, ROOT, read_json, write_json, unity_key, ref_key, digest
from prepare_filters import json_finite


def prepare_runtime(p, env, source):
    """Reuse the filter emitter schema; retain unsupported modules and original hierarchy."""
    import hashlib
    from UnityPy.helpers.MeshHelper import MeshHandler
    entries = {str(o.path_id): (o, o.read_typetree()) for o in env.objects if o.type.name not in ['Shader', 'Texture2D', 'AssetBundle']}
    gos = {pid: tree for pid, (obj, tree) in entries.items() if obj.type.name == 'GameObject'}
    transforms = {pid: tree for pid, (obj, tree) in entries.items() if obj.type.name in ['Transform', 'RectTransform']}
    gt = {str(t['m_GameObject']['m_PathID']): pid for pid, t in transforms.items()}
    renderers = {str(t['m_GameObject']['m_PathID']): (o, t) for o, t in entries.values() if o.type.name == 'ParticleSystemRenderer'}
    ui = {str(ptr['m_PathID']): t for o, t in entries.values() if o.type.name == 'MonoBehaviour' and 'm_Particles' in t for ptr in t['m_Particles']}
    materials, sprites, meshes, emitters, unresolved, used_sources = {}, {}, {}, [], [], {source}

    def path(gid):
        t = transforms[gt[gid]]
        parent = transforms.get(str(t['m_Father']['m_PathID']))
        return (path(str(parent['m_GameObject']['m_PathID'])) + '/' if parent else '') + gos[gid]['m_Name']

    def hierarchy(gid):
        t = transforms[gt[gid]]
        parent = transforms.get(str(t['m_Father']['m_PathID']))
        return (hierarchy(str(parent['m_GameObject']['m_PathID'])) if parent else []) + [dict(path=path(gid), active=gos[gid]['m_IsActive'], transform=t)]

    def load(key):
        try:
            row = p.by_key(key)
        except ValueError as error:
            sources = {r['source'] for r in p.rows('select distinct source from resources where object_key like ?', (key.rsplit(':', 1)[0] + ':%',))}
            if len(sources) != 1:
                raise ValueError('Unindexed exact key ' + str(key)) from error
            candidate_source = next(iter(sources))
            if candidate_source not in used_sources:
                p.bundles.pop(candidate_source, None)
                p.verify_bundle(candidate_source)
                used_sources.add(candidate_source)
            candidates = [o for o in p.environment(candidate_source).objects if unity_key(o) == key]
            if len(candidates) != 1:
                raise ValueError('Missing exact current object in verified bundle: ' + str(key)) from error
            return dict(object_key=key, source=candidate_source, type=candidates[0].type.name), candidates[0]
        if row['source'] not in used_sources:
            p.bundles.pop(row['source'], None)
            p.verify_bundle(row['source'])
            used_sources.add(row['source'])
        return row, p.object(row)

    for pid, (obj, particle) in entries.items():
        if obj.type.name != 'ParticleSystem' or pid not in ui:
            continue
        gid = str(particle['m_GameObject']['m_PathID'])
        renderer_obj, renderer = renderers[gid]
        try:
            material_key = ref_key(renderer_obj.assets_file, renderer['m_Materials'][0])
            if material_key not in materials:
                row, material_obj = load(material_key)
                material = material_obj.read_typetree()
                tex_envs = dict(material['m_SavedProperties']['m_TexEnvs'])
                populated = [(name, value) for name, value in tex_envs.items() if value['m_Texture']['m_PathID']]
                texture_property = '_MainTex' if '_MainTex' in tex_envs else '_BaseMap' if '_BaseMap' in tex_envs else populated[0][0] if len(populated) == 1 else None
                tex_env = tex_envs.get(texture_property)
                texture_key = ref_key(material_obj.assets_file, tex_env['m_Texture']) if tex_env else None
                texture_url = None
                if texture_key:
                    tr, to = load(texture_key)
                    texture_url = p.export(tr, 'ui/popup-effects', filename=hashlib.sha256(texture_key.encode()).hexdigest()[:12] + '.png', suffix='.png')
                shader_key = ref_key(material_obj.assets_file, material['m_Shader'])
                shader_obj = next((o for o in p.environment(row['source']).objects if unity_key(o) == shader_key), None)
                if shader_obj is None:
                    _, shader_obj = load(shader_key)
                shader = shader_obj.read_typetree()['m_ParsedForm']
                shader_data_file = ROOT / 'public/data/shaders' / (hashlib.sha256(shader_key.encode()).hexdigest()[:12] + '.json')
                write_json(shader_data_file, shader_obj.read_typetree())
                shader_file = ROOT / 'public/media/ui/popup-effects' / (hashlib.sha256(shader_key.encode()).hexdigest()[:12] + '.shader.txt')
                shader_file.parent.mkdir(parents=True, exist_ok=True)
                shader_file.write_text(shader_obj.read().export(), 'utf8')
                materials[material_key] = dict(objectKey=material_key, source=row['source'], data=material, textureKey=texture_key, textureUrl=texture_url,
                    textureTransform=tex_env, textureProperty=texture_property, shaderKey=shader_key, shaderName=shader['m_Name'], shaderProperties=[x['m_Name'] for x in shader['m_PropInfo']['m_Props']],
                    shaderExportUrl='/media/ui/popup-effects/' + shader_file.name, shaderExportSha256=digest(shader_file),
                    shaderSourceDataUrl='/data/shaders/' + shader_data_file.name, shaderSourceDataSha256=digest(shader_data_file),
                    blend=shader['m_SubShaders'][0]['m_Passes'][0]['m_State']['rtBlend0'], sourceShader=shader)
            emitter_sprites = []
            for reference in particle['UVModule'].get('sprites', []):
                key = ref_key(obj.assets_file, reference['sprite'])
                if not key:
                    continue
                if key not in sprites:
                    row, sprite_obj = load(key)
                    sprite = sprite_obj.read()
                    url = p.export(row, 'ui/popup-effects', filename=hashlib.sha256(key.encode()).hexdigest()[:12] + '.png', suffix='.png')
                    sprites[key] = dict(objectKey=unity_key(sprite_obj), url=url, name=row['name'], width=sprite.m_Rect.width, height=sprite.m_Rect.height,
                                        pivot=dict(x=sprite.m_Pivot.x, y=sprite.m_Pivot.y), pixelsPerUnit=sprite.m_PixelsToUnits)
                emitter_sprites.append(sprites[key])
            mesh_key = ref_key(renderer_obj.assets_file, renderer.get('m_Mesh', {}))
            if mesh_key and renderer['m_RenderMode'] == 4 and mesh_key not in meshes:
                row, mesh_obj = load(mesh_key)
                mesh = mesh_obj.read()
                handler = MeshHandler(mesh)
                handler.process()
                meshes[mesh_key] = dict(objectKey=mesh_key, name=row['name'], vertices=handler.m_Vertices, uv0=handler.m_UV0, uv1=handler.m_UV1,
                                        normals=handler.m_Normals, triangles=handler.get_triangles(), sourceMesh=mesh_obj.read_typetree())
            chain = hierarchy(gid)
            root_scale = next((h['transform']['m_LocalScale']['x'] for h in chain if h['path'].endswith('/Root')), 1)
            emitters.append(dict(objectKey=unity_key(obj), path=path(gid), phase='Loop', order=0, particle=particle, renderer=renderer,
                transform=transforms[gt[gid]], uiParticle=ui[pid], material=materials[material_key], sprites=emitter_sprites, meshKey=mesh_key,
                pixelScale=root_scale, hierarchy=chain, activeInHierarchy=all(h['active'] for h in chain),
                group='butterfly' if '/FX_UI_Common_Popup_Butterfly/' in path(gid) else 'background',
                note='pixelScale is the source Root scale, not an assumed100. Full hierarchy retains BG offset and runtime UIParticle scale-zero behavior.'))
        except Exception as error:
            unresolved.append(dict(path=path(gid), error=str(error)))
    # Hierarchy order, not serialized object ID order.
    ordered_paths = []
    def walk(pid):
        t = transforms[pid]
        ordered_paths.append(path(str(t['m_GameObject']['m_PathID'])))
        for pointer in t['m_Children']:
            walk(str(pointer['m_PathID']))
    for pid, t in transforms.items():
        if not t['m_Father']['m_PathID']:
            walk(pid)
    for emitter in emitters:
        emitter['order'] = ordered_paths.index(emitter['path'])
    result = json_finite(dict(id='PopupCommonEffect', kind='UnityParticleFilter', source=source, sourceSha256=p.bundles[source]['deviceSha256'],
        seed=0xC0FFEE, phaseDurations={}, emitters=sorted(emitters, key=lambda e: e['order']), meshes=meshes, materials=materials, sprites=sprites,
        originalAutoRandomSeed=True, seedPolicy='Explicit deterministic web seed differs from original Unity auto-random stream.',
        nativeLifecycle=dict(parent='PopupRoot/Dim', scope='One PopupMgr shared instance selected by the highest active UseDim popup EffectName.',
            enabledFor=['PopupDialogueSetting', 'PopupDialogueSkip', 'PopupDialogueNext'], disabledFor=['PopupDialogueLog', 'PopupDialogueEnd'],
            create='Nonempty EffectName: instantiate Prefab/PopupEffect/+name if absent or changed; Init(dim), rename to EffectName, SetActive(true), OnActive.',
            empty='Empty EffectName: existing instance SetActive(false), OnInActive; it is cached, not destroyed.',
            sameName='Existing matching name is reused. Active(true) still invokes OnActive: timestamp, child SetActive(true), random pose. No explicit Stop/Clear/Simulate in StartButterFly; already-active ParticleSystem restart is not implied.',
            butterfly=dict(restartSeconds=20, hideAfterSeconds=19, clock='Time.realtimeSinceStartup@0xee7b260, checked from FixedUpdate.', start='OnActive calls StartButterFly; stores realtimeSinceStartup; activates child and randomizes position/rotation.')),
        uiParticleScale=dict(method='UIParticleUpdater.Refresh@0x873522c calls UIParticle.UpdateTransformScale@0x87307c0 before UpdateRenderers.',
            operation='transform.localScale=Vector3.one; serialized UIParticle RectTransform scale0 must not zero the web emitter.',
            sourceParentScale=50, sourceUiScale3D=dict(x=1,y=1,z=1), backgroundParentLocalY=-253.8000030517578,
            note='Original full hierarchy and UIParticle.scale3D remain in every emitter. pixelScale50 is the source Root scale; do not also multiply Root50 a second time.'),
        unsupportedByCurrentGenericSampler=['Mesh renderMode4', 'SubModule birth emitters', 'NoiseModule', 'ClampVelocityModule', 'RotationBySpeedModule', 'InheritVelocityModule', 'Particle custom data / shader deformation', 'Hierarchy transforms / native Butterfly random placement'],
        unresolved=unresolved))
    write_json(ROOT / 'public/data/filters/PopupCommonEffect.runtime.json', result)
    write_json(ROOT / 'docs/evidence/popup-common-effect-runtime.json', result)
    return dict(url='/data/filters/PopupCommonEffect.runtime.json', emitters=len(emitters), meshes=len(meshes), sprites=len(sprites), unresolved=unresolved,
                bundles={s: p.bundles[s] for s in used_sources})


def main():
    p = Preparer(incremental=True)
    source = 'source/device/AssetBundles/Android/prefab/popupeffect/popupcommoneffect'
    p.bundles.pop(source, None)
    p.verify_bundle(source)
    env = p.environment(source)
    scripts = {unity_key(o): o.read_typetree().get('m_ClassName') for o in env.objects if o.type.name == 'MonoScript'}
    records, textures = [], {}
    for obj in env.objects:
        kind = obj.type.name
        if kind in ['GameObject', 'RectTransform', 'Transform', 'MonoBehaviour', 'ParticleSystem', 'ParticleSystemRenderer', 'Material']:
            tree = obj.read_typetree()
            records.append(dict(objectKey=unity_key(obj), className=scripts.get(ref_key(obj.assets_file, tree.get('m_Script', {})), kind), data=tree))
        elif kind == 'Texture2D':
            tree = obj.read_typetree()
            name = tree['m_Name']
            target = ROOT / 'public/media/ui/popup-effects' / (name + '.png')
            target.parent.mkdir(parents=True, exist_ok=True)
            obj.read().image.save(target)
            textures[unity_key(obj)] = dict(url='/media/ui/popup-effects/' + target.name, name=name, width=tree['m_Width'], height=tree['m_Height'],
                                            textureSettings=tree['m_TextureSettings'], sha256=digest(target))
    result = dict(name='PopupCommonEffect', sourceBundle=source, bundleSha256=p.bundles[source]['deviceSha256'], objects=records, textures=textures,
                  notes=['Original 8 ParticleSystems, renderers, UIParticle components, hierarchy, materials and embedded textures are retained.',
                         'Native PopupCommonEffect.OnActive starts Butterfly; FixedUpdate restarts at 20 seconds and deactivates Butterfly during last one second.',
                         'Particle renderer support and protected trigonometric imports must be verified separately; preparation does not claim all decoration is rendered.'])
    write_json(ROOT / 'public/data/ui-popup-effect.json', result)
    write_json(ROOT / 'docs/evidence/ui-popup-effect.json', result)
    runtime = prepare_runtime(p, env, source)
    manifest = read_json(ROOT / 'public/data/manifest.json')
    manifest.setdefault('uiPopupEffects', {})['PopupCommonEffect'] = dict(url='/data/ui-popup-effect.json', runtimeUrl=runtime['url'], bundleSha256=result['bundleSha256'])
    write_json(ROOT / 'public/data/manifest.json', manifest)
    evidence = read_json(ROOT / 'docs/evidence/asset-manifest.json')
    evidence['popupCommonEffectRuntime'] = runtime
    evidence['bundles'].update(runtime['bundles'])
    write_json(ROOT / 'docs/evidence/asset-manifest.json', evidence)
    print('PREPARED PopupCommonEffect', sum(o['className'] == 'ParticleSystem' for o in records), 'ParticleSystems', len(textures), 'original textures')
    print('RUNTIME', runtime['emitters'], 'emitters', runtime['meshes'], 'meshes', runtime['sprites'], 'sprites', runtime['unresolved'])


if __name__ == '__main__':
    main()
