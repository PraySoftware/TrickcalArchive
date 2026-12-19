"""Export exact recovered Unity dialogue particle prefabs without accessing a device.

Output is a private resource-pack directory (data/ and media/), never Git assets.
The inventory records failures individually; unsupported rendering remains explicit.
"""
import argparse
import hashlib
import json
import math
import re
from pathlib import Path

import prepare_assets as assets
from prepare_filters import json_finite
from UnityPy.helpers.MeshHelper import MeshHandler


class RecoveredPreparer(assets.Preparer):
    def __init__(self, output, research, recovery):
        assets.ROOT = output
        assets.SOURCE = research
        assets.CURRENT = research / 'reports/story_research/device_current'
        self.recovered = {v['name']: v for v in json.loads(recovery.read_text('utf-8'))['files'] if v['status'] == 'verified'}
        self.verified_local = {}
        self.exported = {}
        self.shader_evidence = {}
        evidence_path = research.parent / 'TrickcalStoryteller/docs/evidence/asset-manifest.json'
        self.verified_snapshot = assets.read_json(evidence_path).get('bundles', {}) if evidence_path.exists() else {}
        super().__init__(incremental=True)

    def _remember(self, source, record):
        self.verified_local[source] = record
        self.bundles[source] = record
        return record

    def verify_bundle(self, source):
        if source in self.verified_local:
            return self.verified_local[source]
        name = source.removeprefix('source/device/AssetBundles/Android/')
        record = self.recovered.get(name)
        if not record:
            snapshot_path = assets.SOURCE / source
            if snapshot_path.is_file():
                return self._remember(source, dict(currentLocalPath=str(snapshot_path), deviceSha256=hashlib.sha256(snapshot_path.read_bytes()).hexdigest(), snapshotMatches=False))
            snapshot = self.verified_snapshot.get(source, {})
            snapshot_path = assets.SOURCE / source
            if snapshot.get('deviceSha256') and snapshot_path.is_file() and hashlib.sha256(snapshot_path.read_bytes()).hexdigest() == snapshot['deviceSha256']:
                return self._remember(source, dict(currentLocalPath=str(snapshot_path), deviceSha256=snapshot['deviceSha256'], snapshotMatches=False))
            raise ValueError('Bundle missing from verified recovery and matching snapshot: ' + name)
        path = Path(record['path'])
        if not path.is_absolute():
            path = assets.SOURCE / path
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        if digest != record['sha256']:
            raise ValueError('Recovered bundle digest mismatch: ' + name)
        return self._remember(source, dict(currentLocalPath=str(path), deviceSha256=digest, snapshotMatches=False))

    def export(self, row, category, filename=None, suffix=None):
        key = (row['object_key'], category, filename, suffix)
        if key not in self.exported:
            self.exported[key] = super().export(row, category, filename, suffix)
        return self.exported[key]


def export_definition(prep, name, source, native=False):
    objects = [(o, o.read_typetree()) for o in prep.environment(source).objects if o.type.name not in ['Shader', 'Texture2D', 'AssetBundle']]
    gos = {str(o.path_id): t for o, t in objects if o.type.name == 'GameObject'}
    transforms = {str(o.path_id): t for o, t in objects if o.type.name in ['Transform', 'RectTransform']}
    by_go = {str(t['m_GameObject']['m_PathID']): t for t in transforms.values()}
    renderers = {str(t['m_GameObject']['m_PathID']): (o, t) for o, t in objects if o.type.name == 'ParticleSystemRenderer'}
    hierarchy_order = {}
    def visit(transform):
        hierarchy_order[str(transform['m_GameObject']['m_PathID'])] = len(hierarchy_order)
        for child in transform['m_Children']:
            visit(transforms[str(child['m_PathID'])])
    for transform in transforms.values():
        if not transform['m_Father']['m_PathID']:
            visit(transform)
    ui = {str(ptr['m_PathID']): t for o, t in objects if o.type.name == 'MonoBehaviour' and 'm_Particles' in t for ptr in t['m_Particles']}
    def node_path(gid):
        parent = transforms.get(str(by_go[gid]['m_Father']['m_PathID']))
        return (node_path(str(parent['m_GameObject']['m_PathID'])) + '/' if parent else '') + gos[gid]['m_Name']
    phases = {gos[str(t['m_GameObject']['m_PathID'])]['m_Name']: t['lengthInSec'] for o, t in objects if o.type.name == 'ParticleSystem' and gos[str(t['m_GameObject']['m_PathID'])]['m_Name'] in ['Start', 'Loop', 'End']}
    emitters = []
    meshes = {}
    for obj, particle in objects:
        if obj.type.name != 'ParticleSystem' or not particle['EmissionModule']['enabled']:
            continue
        pid = str(obj.path_id)
        if pid not in ui and not native:
            raise ValueError('Non-UI particle renderer requires native mesh projection: ' + pid)
        gid = str(particle['m_GameObject']['m_PathID'])
        renderer_obj, renderer = renderers[gid]
        material_key = assets.ref_key(renderer_obj.assets_file, renderer['m_Materials'][0])
        material_obj = prep.object(prep.by_key(material_key))
        material = material_obj.read_typetree()
        texture_slots = dict(material['m_SavedProperties']['m_TexEnvs'])
        primary_slot = next((key for key in ['_MainTex', '_Main_Tex', '_MainTexture', '_BaseMap'] if key in texture_slots), None)
        env = texture_slots.get(primary_slot, dict(m_Texture=dict(m_FileID=0, m_PathID=0), m_Scale=dict(x=1, y=1), m_Offset=dict(x=0, y=0)))
        texture_key = assets.ref_key(material_obj.assets_file, env['m_Texture'])
        texture_url = None
        if texture_key:
            row = prep.by_key(texture_key)
            texture_url = prep.export(row, 'runtime-particles', filename=row['name'] + '_' + texture_key.rsplit(':', 1)[1] + '.png', suffix='.png')
        resolved_textures = {}
        for slot, slot_env in texture_slots.items():
            slot_key = assets.ref_key(material_obj.assets_file, slot_env['m_Texture'])
            if slot_key:
                row = prep.by_key(slot_key)
                settings = prep.object(row).read_typetree().get('m_TextureSettings', {})
                resolved_textures[slot] = dict(url=prep.export(row, 'runtime-particles', filename=row['name'] + '_' + slot_key.rsplit(':', 1)[1] + '.png', suffix='.png'), objectKey=slot_key, transform=slot_env,
                                               sampler=dict(wrapU=settings.get('m_WrapU', 0), wrapV=settings.get('m_WrapV', 0), filterMode=settings.get('m_FilterMode', 1)))
        shader_key = assets.ref_key(material_obj.assets_file, material['m_Shader'])
        shader_obj = next((o for o in prep.environment(prep.by_key(material_key)['source']).objects if assets.unity_key(o) == shader_key), None)
        if shader_obj is None:
            shader_sources = {v['source'] for v in prep.rows('select source from resources where object_key like ?', (shader_key.rsplit(':', 1)[0] + ':%',))}
            if len(shader_sources) == 1:
                shader_obj = next((o for o in prep.environment(next(iter(shader_sources))).objects if assets.unity_key(o) == shader_key), None)
        if shader_obj is None:
            raise ValueError('Exact shader identity unavailable: ' + shader_key)
        shader = shader_obj.read_typetree()['m_ParsedForm']
        if shader_key not in prep.shader_evidence:
            shader_target = assets.ROOT / 'evidence/shaders' / (re.sub(r'[^A-Za-z0-9_.-]', '_', shader['m_Name']) + '.shader')
            shader_target.parent.mkdir(parents=True, exist_ok=True)
            try:
                shader_text = shader_obj.read().export()
                shader_target.write_text(shader_text, 'utf-8')
                if shader['m_Name'].startswith('Shader Graphs/') and '#version' not in shader_text:
                    raise ValueError('UnityPy shader export omitted GPU programs')
                prep.shader_evidence[shader_key] = str(shader_target)
            except Exception as error:
                # New Unity blob layouts can exceed UnityPy's ShaderProgram
                # reader. Preserve literal compressed-platform GLSL independently.
                from UnityPy.helpers import CompressionHelper
                shader_data = shader_obj.read()
                extracted = []
                for index, platform in enumerate(shader_data.platforms):
                    def entry(values):
                        value = values[index]
                        return value[0] if isinstance(value, list) else value
                    offset, length, expanded = entry(shader_data.offsets), entry(shader_data.compressedLengths), entry(shader_data.decompressedLengths)
                    blob = CompressionHelper.decompress_lz4(bytes(shader_data.compressedBlob)[offset:offset + length], expanded)
                    programs = [blob[match.start():].split(b'\0', 1)[0].decode('utf-8', 'replace') for match in re.finditer(b'#version', blob)]
                    if programs:
                        target = shader_target.with_suffix('.platform' + str(platform) + '.glsl')
                        target.write_text('\n\n'.join(programs), 'utf-8')
                        extracted.append(str(target))
                prep.shader_evidence[shader_key] = extracted or 'Unity shader export unavailable: ' + str(error)
        native_shader = None
        native_shader_names = {
            'Shader Graphs/FX_Glitch_OldTV',
            'Shader Graphs/FX_Simple_Dissolve_Step',
            'Shader Graphs/FX_Simple_Dissolve_Smoothstep',
            'Shader Graphs/FX_UV_Offset_ab',
            'Shader Graphs/FX_Simple_Dissolve_Gradient',
            'Shader Graphs/FX_TEX_Tint_Front',
        }
        if shader['m_Name'] in native_shader_names:
            evidence = prep.shader_evidence[shader_key]
            paths = evidence if isinstance(evidence, list) else [evidence]
            mat_floats = dict(material.get('m_SavedProperties', {}).get('m_Floats', []))
            wants_alpha = mat_floats.get('_DstBlend', 10.0) == 10.0
            for evidence_path in paths:
                if not Path(evidence_path).is_file():
                    continue
                for program in Path(evidence_path).read_text('utf-8').split('#version'):
                    marker = '_GlitchStrength' if shader['m_Name'] == 'Shader Graphs/FX_Glitch_OldTV' else '_Main_Tex'
                    if marker not in program or 'SV_Target0' not in program or 'void main()' not in program:
                        continue
                    if shader['m_Name'] == 'Shader Graphs/FX_Simple_Dissolve_Smoothstep' and wants_alpha and 'vs_INTERP2.w' not in program:
                        continue
                    start = program.index('{', program.index('void main()'))
                    balance = 1
                    end = start
                    while balance and end + 1 < len(program):
                        end += 1
                        balance += (program[end] == '{') - (program[end] == '}')
                    fragment = '#version' + program[:end + 1]
                    native_shader = dict(language='GLSL300ES', fragment=fragment, sourceSha256=hashlib.sha256(fragment.encode('utf-8')).hexdigest())
                    break
                if native_shader:
                    break
        sprites = []
        for ref in particle['UVModule'].get('sprites', []):
            key = assets.ref_key(obj.assets_file, ref['sprite'])
            if not key:
                continue
            row = prep.by_key(key)
            sprite = prep.object(row).read()
            url = prep.export(row, 'runtime-particles', filename=row['name'] + '_' + key.rsplit(':', 1)[1] + '.png', suffix='.png')
            sprites.append(dict(url=url, name=row['name'], width=sprite.m_Rect.width, height=sprite.m_Rect.height, pivot=dict(x=sprite.m_Pivot.x, y=sprite.m_Pivot.y)))
        mesh_key = assets.ref_key(obj.assets_file, renderer.get('m_Mesh', {}))
        if mesh_key and int(renderer.get('m_RenderMode', 0)) == 4 and mesh_key not in meshes:
            if mesh_key.endswith(':10202'):
                meshes[mesh_key] = dict(objectKey=mesh_key, name='Unity Built-in Quad',
                    vertices=[[-.5, -.5, 0], [.5, -.5, 0], [.5, .5, 0], [-.5, .5, 0]],
                    uv0=[[0, 0], [1, 0], [1, 1], [0, 1]], uv1=[[0, 0], [1, 0], [1, 1], [0, 1]],
                    normals=[[0, 0, -1]] * 4, triangles=[[0, 1, 2], [0, 2, 3]])
            else:
                row = prep.by_key(mesh_key)
                handler = MeshHandler(prep.object(row).read())
                handler.process()
                meshes[mesh_key] = dict(objectKey=mesh_key, name=row['name'], vertices=handler.m_Vertices, uv0=handler.m_UV0, uv1=handler.m_UV1,
                                        normals=handler.m_Normals, triangles=handler.get_triangles())
        path = node_path(gid)
        phase = next((v for v in ['Start', 'Loop', 'End'] if '/' + v + '/' in path), 'Loop')
        ancestors = []
        parent = transforms.get(str(by_go[gid]['m_Father']['m_PathID']))
        while parent:
            ancestors.append(parent)
            parent = transforms.get(str(parent['m_Father']['m_PathID']))
        # UI particle meshes use the containing phase's canvas scale. Child local
        # scale can be zero in the serialized prefab and is driven by UIParticle.
        pixel_scale = 1
        canvas = dict(a=1, b=0, c=0, d=1, tx=0, ty=0)
        use_canvas = False
        for ancestor in ancestors:
            scale = ancestor['m_LocalScale']
            pixel_scale *= scale['x']
            position = ancestor.get('m_AnchoredPosition', ancestor['m_LocalPosition'])
            q = ancestor['m_LocalRotation']
            if not native and any(abs(q[k]) > 1e-5 for k in ['x', 'y']):
                raise ValueError('3D particle ancestor rotation requires mesh projection: ' + path)
            use_canvas |= abs(scale['x'] - scale['y']) > 1e-5 or scale['x'] < 0 or any(abs(position[k]) > 1e-5 for k in ['x', 'y']) or abs(q['z']) > 1e-5
            angle = 2 * math.atan2(q['z'], q['w'])
            a, b, c, d = math.cos(angle) * scale['x'], math.sin(angle) * scale['x'], -math.sin(angle) * scale['y'], math.cos(angle) * scale['y']
            canvas = dict(a=a * canvas['a'] + c * canvas['b'], b=b * canvas['a'] + d * canvas['b'], c=a * canvas['c'] + c * canvas['d'], d=b * canvas['c'] + d * canvas['d'],
                          tx=a * canvas['tx'] + c * canvas['ty'] + position['x'], ty=b * canvas['tx'] + d * canvas['ty'] + position['y'])
        canvas_transform = None
        if use_canvas:
            pixel_scale = 1
            canvas_transform = dict(a=canvas['a'], b=-canvas['b'], c=-canvas['c'], d=canvas['d'], tx=canvas['tx'], ty=-canvas['ty'])
        emitters.append(dict(objectKey=assets.unity_key(obj), path=path, phase=phase, order=hierarchy_order[gid], particle=particle, renderer=renderer,
                             transform=by_go[gid], ancestors=ancestors, pixelScale=pixel_scale, canvasTransform=canvas_transform, sprites=sprites, meshKey=mesh_key if int(renderer.get('m_RenderMode', 0)) == 4 else None, uiParticle=ui.get(pid, dict(runtimeAdded=True)),
                             material=dict(shaderName=shader['m_Name'], nativeShader=native_shader, shaderEvidence=prep.shader_evidence[shader_key], shaderProperties=[v['m_Name'] for v in shader['m_PropInfo']['m_Props']], data=material,
                                           textureUrl=texture_url, textureRole=primary_slot, textures=resolved_textures, textureTransform=env, blend=shader['m_SubShaders'][0]['m_Passes'][0]['m_State']['rtBlend0'])))
    if not emitters:
        raise ValueError('No emitted UI particles in source prefab')
    return json_finite(dict(id=name, kind='UnityParticleFilter', source=source, sourceSha256=prep.verify_bundle(source)['deviceSha256'], phaseDurations=phases,
                            nativeProjection=dict(verified=True, reason='EffectResourceType=2 applies EffectScale*100 in EffectLayer; prefab ancestor scale/position applied here. Global canvas scale is 1; 3D tilt is not independently verified.') if native else None,
                            seed=0xF17E12, seedPolicy='Explicit deterministic web seed; not the native Unity random stream.', meshes=meshes, emitters=sorted(emitters, key=lambda value: value['order'])))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--research', type=Path, default=assets.SOURCE)
    parser.add_argument('--recovery', type=Path)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--include-combat', action='store_true', help='Export S1-used combat prefab definitions for explicit native-projection validation')
    parser.add_argument('--all-combat', action='store_true', help='Export combat prefab definitions used across all chapters')
    parser.add_argument('--only', action='append', help='Export selected exact resource names')
    args = parser.parse_args()
    recovery = args.recovery or args.research / 'reports/main_story_recovery/s1/recovery.json'
    prep = RecoveredPreparer(args.output.resolve(), args.research.resolve(), recovery.resolve())
    table = assets.read_json(assets.CURRENT / 'decoded/normalized/DialogueEffect.json.gz')
    inventory = dict(resources=[], errors=[], effectRows=len(table), distinctEffectResources=len({v['EffectType'] for v in table.values()}))
    sources = [dict(source=v['source'], native=False) for v in prep.rows("select distinct source from resources where source like '%/prefab/fx/ui/fx_ui_dialogue_%'")]
    names = {v['EffectType'].lower(): v['EffectType'] for v in table.values()}
    filter_names = {}
    recovered_episodes = {str(v['uid']) for v in assets.read_json(recovery)['episodes']}
    combat_names = set()
    for chapter_path in (assets.CURRENT / 'decoded/chapters').glob('*.json.gz'):
        chapter = assets.read_json(chapter_path)
        for episode_uid, episode in chapter.get('episodes', {}).items():
            for event in episode.get('events', {}).values():
                for filter_name in event.get('Filter', []):
                    if filter_name:
                        filter_names[filter_name.lower()] = filter_name
                if args.all_combat or episode_uid in recovered_episodes:
                    for uid in event.get('EffectUid', []):
                        effect = table.get(str(uid), {})
                        if effect.get('EffectResourceType') == 2:
                            combat_names.add(effect['EffectType'])
    if args.include_combat or args.all_combat:
        sources += [dict(source='source/device/AssetBundles/Android/prefab/prefabeffectunit/' + name.lower(), native=True, name=name) for name in sorted(combat_names)]
    for row in sources:
        source = row['source']
        suffix = source.rsplit('fx_ui_dialogue_', 1)[-1]
        name = row.get('name', names.get(suffix, filter_names.get(suffix, '_'.join(s.capitalize() for s in suffix.split('_')))))
        if args.only and name not in args.only:
            continue
        category = 'effects' if row['native'] or suffix in names else 'filters'
        target = args.output / 'public/data' / category / (name + '.runtime.json')
        try:
            definition = export_definition(prep, name, source, native=row['native'])
            assets.write_json(target, definition)
            inventory['resources'].append(dict(name=name, category=category, source=source, emitters=len(definition['emitters']), phaseDurations=definition['phaseDurations']))
            print('exported', name, len(definition['emitters']), flush=True)
        except Exception as error:
            # A failed re-export must not leave an older definition looking usable.
            if not target.resolve().is_relative_to(args.output.resolve()):
                raise ValueError('Runtime definition escaped output directory') from error
            target.unlink(missing_ok=True)
            inventory['errors'].append(dict(name=name, source=source, reason=str(error)))
            print('unresolved', name, str(error), flush=True)
    assets.write_json(args.output / 'inventory.json', inventory)


if __name__ == '__main__':
    main()
