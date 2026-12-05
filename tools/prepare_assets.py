import os
"""Prepare offline story assets, preserving Unity identity and device-version evidence.

Only reads the Android device. No game launch, input, installation, or device writes.
Run: python tools/prepare_assets.py [--data-only] [--refresh-hashes]
"""
from pathlib import Path
import argparse
import base64
import gzip
import hashlib
import json
import math
import re
import shutil
import shlex
import sqlite3
import subprocess
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
SOURCE = Path(os.environ.get('TRICKCAL_RESEARCH_ROOT', '../TrickcalRevive')).resolve()
CURRENT = SOURCE / 'reports/story_research/device_current'
ADB = Path(os.environ.get('TRICKCAL_ADB', 'adb'))
SERIAL = os.environ.get('TRICKCAL_ADB_SERIAL', '')
DEVICE = '/sdcard/Android/data/com.bilibili.trickcalcn/files/AssetBundles/Android/'


def read_json(path):
    if str(path).endswith('.gz'):
        with gzip.open(path, 'rt', encoding='utf-8') as stream:
            return json.load(stream)
    return json.loads(Path(path).read_text('utf-8'))


def write_json(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(stringify_pointer_ids(value), ensure_ascii=False, separators=(',', ':')), 'utf-8')


def stringify_pointer_ids(value):
    """Unity path IDs are int64; JS must never parse them as floating-point numbers."""
    if isinstance(value, dict):
        return {key: str(child) if key in ['m_PathID', 'path_id'] else stringify_pointer_ids(child) for key, child in value.items()}
    if isinstance(value, list):
        return [stringify_pointer_ids(child) for child in value]
    if isinstance(value, (bytes, bytearray)):
        return dict(encoding='base64', data=base64.b64encode(value).decode('ascii'))
    return value


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def select_resource(rows, object_key=None, language=None):
    rows = [dict(row) for row in rows]
    if object_key:
        rows = [row for row in rows if row['object_key'] == object_key]
    if language:
        rows = [row for row in rows if '/' + language + '/' in row['source'].lower()]
    unique = {row['object_key']: row for row in rows}
    if len(unique) != 1:
        raise ValueError(('missing' if not unique else 'ambiguous') + ' exact resource: ' + str(list(unique)))
    return next(iter(unique.values()))


def existing_output(root, row, suffix=None):
    outputs = row['outputs']
    if isinstance(outputs, str):
        outputs = json.loads(outputs)
    for output in reversed(outputs):
        path = root / output
        if path.is_file() and (suffix is None or path.suffix.lower() == suffix):
            return path
    raise FileNotFoundError('No exported output for ' + str(row.get('object_key', outputs)))


def require_same_digest(snapshot, current):
    if not current:
        raise ValueError('unverified device bundle')
    if snapshot != current:
        raise ValueError('version mismatch: export current device bundle')


def select_spine(sets, model, pet=False):
    suffix = model.lower() + '_skeletondata' if pet else model.lower()
    directory = '/spine/outgame/pet/' if pet else '/spine/standing/'
    matches = [s for s in sets if directory in s['source'] and '/includebuildresources/' not in s['source']
               and Path(s['source']).name.lower() == suffix]
    if len(matches) != 1:
        raise ValueError('Spine model missing/ambiguous: ' + model)
    return matches[0]


class Preparer:
    def __init__(self, refresh=False, primary_only=False, incremental=False):
        self.db = sqlite3.connect(SOURCE / 'reports/resource_catalog.sqlite')
        self.db.row_factory = sqlite3.Row
        manifest_path = ROOT / 'public/data/manifest.json'
        self.manifest = read_json(manifest_path) if manifest_path.exists() else dict(images={}, audio={}, actors={}, characters={}, ui={}, fonts={})
        evidence_path = ROOT / 'docs/evidence/asset-manifest.json'
        old = read_json(evidence_path) if evidence_path.exists() else {}
        self.bundles = {} if refresh else old.get('bundles', {})
        self.evidence = dict(target=dict(package='com.bilibili.trickcalcn', version='1.7.0', versionCode=17016),
                             bundles=self.bundles, assets=[], unresolved=[], fonts=[])
        if incremental and old:
            self.evidence = old
            self.evidence['bundles'] = self.bundles
        self.envs = {}
        self.chapter = read_json(CURRENT / 'decoded/chapters/101001.json.gz')
        self.episode_ids = ['101001001', '101001002'] if primary_only else list(self.chapter['episodes'])
        self.evidence['episodeIds'] = self.episode_ids
        self.locale = {}
        self.spines = read_json(SOURCE / 'reports/spine_manifest.json')['sets']

    def rows(self, query, args=()):
        return [dict(row) for row in self.db.execute(query, args)]

    def by_key(self, key):
        return select_resource(self.rows('select * from resources where object_key=?', (key,)), object_key=key)

    def data(self):
        for name in ['ScenarioTextZh_chs', 'ZhChsText']:
            self.locale.update(read_json(CURRENT / f'decoded/tables/{name}.json.gz'))
        write_json(ROOT / 'public/data/locales/zh-CN.json', self.locale)
        write_json(ROOT / 'public/data/chapters/101001.json', self.chapter)
        chapters = read_json(CURRENT / 'decoded/normalized/ChapterInfo.json.gz')
        episodes = read_json(CURRENT / 'decoded/normalized/AllEpisodeInfo.json.gz')
        chapter = chapters['101001']
        catalog = dict(chapters=[dict(uid=101001, title=self.locale.get(chapter['ChapterName'], chapter['ChapterName']),titleKey=chapter['ChapterName'],
                                     order=chapter['ChapterOrder'],
                                     episodes=[dict(uid=e['Uid'], title=self.locale.get(e['EpisodeName'], e['EpisodeName']),titleKey=e['EpisodeName'],summaryKey=e['Summary'],
                                                    order=e['EpisodeOrder'],summary=self.locale.get(e['Summary'], e['Summary']))
                                               for e in sorted(episodes.values(), key=lambda x:x['EpisodeOrder']) if e['ChapterUid'] == 101001])])
        write_json(ROOT / 'public/data/catalog.json', catalog)
        for table in ['DialogueCharacterMove', 'DialogueEffect', 'DialogueEmoticon', 'AllSkinInfo']:
            write_json(ROOT / f'public/data/tables/{table}.json', read_json(CURRENT / f'decoded/normalized/{table}.json.gz'))
        self.save()

    def save(self):
        self.evidence['assets'] = list({row['url']: row for row in self.evidence['assets']}.values())
        self.evidence['unresolved'] = [row for row in self.evidence['unresolved']
            if not (row['resource'].startswith('CG:') and row['resource'][3:] in self.manifest['actors'])]
        write_json(ROOT / 'public/data/manifest.json', self.manifest)
        write_json(ROOT / 'docs/evidence/asset-manifest.json', self.evidence)

    def publish_ui_data(self):
        """Incrementally add source UI components and assets without re-exporting scene media."""
        import UnityPy
        layout = read_json(ROOT / 'docs/evidence/ui-layout.json')
        bundle = SOURCE / 'reports/storyteller_reference/current_bundles/prefab/window/windowdialogue'
        env = UnityPy.load(str(bundle))
        objects = list(env.objects)
        by_id = {str(obj.path_id):obj for obj in objects}
        paths = {node['gameObjectId']:node['path'] for node in layout['nodes']}
        nodes = {node['path']:node for node in layout['nodes']}
        scripts = {str(obj.path_id):obj.read_typetree().get('m_ClassName') for obj in objects if obj.type.name == 'MonoScript'}
        layout['components'] = []
        self.manifest.setdefault('uiSpines', {})
        self.manifest.setdefault('uiSdfs', {})
        skeletons = {spine['skeleton_data']:spine for spine in self.spines}
        for spine in self.spines:
            for alias in spine.get('skeleton_data_aliases', []):
                skeletons[alias] = spine
        prepared_spines = {}
        prepared_sdfs = {}
        for obj in objects:
            if obj.type.name not in ['MonoBehaviour','CanvasGroup','Animator','Animation']:
                continue
            tree = obj.read_typetree()
            path = paths.get(str(tree.get('m_GameObject', {}).get('m_PathID')))
            if not path:
                continue
            script = scripts.get(str(tree.get('m_Script', {}).get('m_PathID')), obj.type.name)
            refs = resolve_tree_refs(obj.assets_file, tree)
            component = dict(path=path, componentId=str(obj.path_id), className=script, data=tree, resolvedReferences=refs)
            layout['components'].append(component)
            if 'skeletonDataAsset' in tree:
                key = ref_key(obj.assets_file, tree['skeletonDataAsset'])
                component['skeletonDataKey'] = key
                if key:
                    def prepare_spine():
                        if key not in skeletons:
                            raise ValueError('SkeletonDataAsset has no exact reference-chain manifest: ' + key)
                        spine = skeletons[key]
                        aid = 'ui_' + hashlib.sha256(key.encode()).hexdigest()[:12]
                        if key not in prepared_spines:
                            if aid not in self.manifest['actors']:
                                self.spine_asset(aid, spine)
                            prepared_spines[key] = self.manifest['actors'][aid]
                        asset = dict(prepared_spines[key], skin=tree.get('initialSkinName'), animation=tree.get('startingAnimation'),
                                     loop=bool(tree.get('startingLoop')), scale=tree.get('referenceScale', 1),
                                     skeletonDataKey=key, componentId=str(obj.path_id),
                                     rectTransform=nodes[path].get('transform'), layoutScaleMode=tree.get('layoutScaleMode'),
                                     referenceSize=tree.get('referenceSize'), referenceScale=tree.get('referenceScale'),
                                     color=tree.get('m_Color'), flipX=bool(tree.get('initialFlipX')), flipY=bool(tree.get('initialFlipY')),
                                     timeScale=tree.get('timeScale'), sourceScale=self.object(self.by_key(key)).read_typetree().get('scale'))
                        self.manifest['uiSpines'][path] = asset
                    self.attempt('uiSpine:' + path, prepare_spine)
                else:
                    component['resourceBinding'] = 'runtime assigned; no serialized SkeletonDataAsset'
            if '_sdfSpriteReference' in tree:
                key = ref_key(obj.assets_file, tree['_sdfSpriteReference'].get('_metadataAsset', {}))
                if key:
                    def prepare_sdf():
                        if key not in prepared_sdfs:
                            metadata_obj = self.object(self.by_key(key))
                            metadata_tree = metadata_obj.read_typetree()
                            metadata = metadata_tree['_metadata']
                            assets = {}
                            for role in ['SourceSprite','SDFSprite']:
                                sprite_key = ref_key(metadata_obj.assets_file, metadata[role])
                                row = self.by_key(sprite_key)
                                sprite = self.object(row).read()
                                url = self.export(row, 'ui/sdf', filename=hashlib.sha256(sprite_key.encode()).hexdigest()[:12] + '_' + role + '.png', suffix='.png')
                                border = sprite.m_Border
                                assets[role] = dict(url=url, objectKey=unity_key(self.object(row)), name=row['name'],
                                                    width=sprite.m_Rect.width, height=sprite.m_Rect.height,
                                                    border=[border.x,border.y,border.z,border.w],
                                                    sourceData=self.object(row).read_typetree())
                                self.manifest['ui'][sprite_key] = assets[role]
                            prepared_sdfs[key] = dict(metadataObjectKey=unity_key(metadata_obj), metadata=metadata_tree,
                                                     resolvedReferences=resolve_tree_refs(metadata_obj.assets_file, metadata_tree),
                                                     sprites=assets, borderOffset=metadata['BorderOffset'])
                        self.manifest['uiSdfs'][path] = dict(prepared_sdfs[key], settings=tree['_sdfRendererSettings'],
                            imageType=tree.get('_imageType'), preserveAspect=tree.get('_preserveAspect'),
                            pixelsPerUnitMultiplier=tree.get('_pixelsPerUnitMultiplier'), componentId=str(obj.path_id),
                            rectTransform=nodes[path].get('transform'))
                    self.attempt('uiSdf:' + path, prepare_sdf)
        layout = stringify_pointer_ids(layout)
        self.manifest['uiSpines'] = stringify_pointer_ids(self.manifest['uiSpines'])
        self.manifest['uiSdfs'] = stringify_pointer_ids(self.manifest['uiSdfs'])
        write_json(ROOT / 'docs/evidence/ui-layout.json', layout)
        write_json(ROOT / 'public/data/ui-layout.json', layout)
        write_json(ROOT / 'public/data/ui-spines.json', dict(spines=self.manifest['uiSpines'], sdfs=self.manifest['uiSdfs']))
        fonts = {font['data']['m_Name']:font for font in self.evidence['fonts']}
        materials = {}
        for key in sorted({style.get('materialKey') for style in layout['texts'] if style.get('materialKey')}):
            def prepare_material():
                row = self.by_key(key)
                obj = self.object(row)
                materials[key] = dict(objectKey=unity_key(obj), bundle=row['source'], data=obj.read_typetree(),
                                      resolvedReferences=resolve_tree_refs(obj.assets_file, obj.read_typetree()))
            self.attempt('textMaterial:' + key, prepare_material)
        write_json(ROOT / 'public/data/fonts.json', stringify_pointer_ids(dict(fonts=fonts, textStyles=layout['texts'], textMaterials=materials)))
        bubble = read_json(CURRENT / 'decoded/tables/DialogueBubble.json.gz')
        write_json(ROOT / 'public/data/tables/DialogueBubble.json', bubble)
        write_json(ROOT / 'public/data/tables/ChapterDialogueBubble.json', {key:dict(Uid=row[0], PosX=row[1], PosY=row[2]) for key,row in bubble.items()})
        voice = '_selective_Prologue_EP01_066_Ner'
        def japanese_voice():
            row = select_resource(self.rows("select * from resources where name=? and type='AudioClip'", (voice,)), language='jpn')
            url = self.export(row, 'audio/jpn', suffix='.wav')
            self.manifest.setdefault('audioLocales', {}).setdefault('jpn', {})[voice] = url
            self.evidence['explicitVoiceAlternatives'] = [dict(resource=voice, language='jpn', url=url,
                defaultReplacement=False, reason='Only available when a user explicitly selects Japanese voice')]
        self.attempt('optionalJpnVoice:' + voice, japanese_voice)
        walking = self.rows("select * from resources where name='SFX_Walking' and type='AudioClip'")
        if len(walking) > 1:
            self.evidence['audioAmbiguities'] = [dict(resource='SFX_Walking', resolved=False,
                reason='Both .wav and .ogg are exact original addressable containers in the same bundle; the available decompiled scene-audio evidence does not establish the requested extension.',
                candidates=[dict(objectKey=row['object_key'], source=row['source'], containers=json.loads(row['containers']),
                    exportedCandidates=json.loads(row['outputs'])) for row in walking])]
        self.save()

    def runtime_ui(self):
        """Export named runtime selections from their exact scenario/story source bundles."""
        names=['Dialogue_TextBox_Blast','Dialogue_TextBox_Cloud','Dialogue_TextBox_CloudBehind','Dialogue_TextBox_CloudBlast',
               'Dialogue_Icon_TextComplete_2','Dialogue_Icon_TextComplete_3']
        candidates=self.rows("select * from resources where type='Sprite' and name like 'Story_NumberFont_%' and source=?",
                             ('source/device/AssetBundles/Android/story/assetbundles',))
        candidates += [select_resource(self.rows("select * from resources where type='Sprite' and name=? and source=?",
                      (name,'source/device/AssetBundles/Android/scenariopage/assetbundles'))) for name in names]
        records=[]
        for row in candidates:
            def prepare():
                key=row['object_key']
                if key not in self.manifest['ui']:
                    url=self.export(row,'ui/runtime',filename=row['name']+'.png',suffix='.png')
                    sprite=self.object(row).read();border=sprite.m_Border
                    info=dict(url=url,objectKey=unity_key(self.object(row)),name=row['name'],width=sprite.m_Rect.width,height=sprite.m_Rect.height,
                              border=[border.x,border.y,border.z,border.w])
                    self.manifest['ui'][key]=info
                self.manifest['ui'][row['name']]=self.manifest['ui'][key]
                records.append(dict(name=row['name'],objectKey=key,bundle=row['source'],resource=self.manifest['ui'][key]))
            self.attempt('runtimeUI:'+row['name'],prepare)
        self.evidence['runtimeUiSprites']=records
        write_json(ROOT/'public/data/runtime-ui.json',dict(sprites=records,
            assignment='Exact source names and bundle identities; target Image components are assigned by the scene at runtime.'))
        self.save()

    def verify_bundle(self, source):
        if source in self.bundles:
            record = self.bundles[source]
            if record.get('deviceSha256'):
                return record
        marker = 'source/device/AssetBundles/Android/'
        if not source.startswith(marker):
            raise ValueError('unsupported non-device resource source: ' + source)
        device_path = DEVICE + source[len(marker):]
        result = subprocess.run([str(ADB), '-s', SERIAL, 'shell', 'sha256sum ' + shlex.quote(device_path)], capture_output=True, text=True, timeout=30)
        output = result.stdout.strip().split()
        if result.returncode or not output or not re.fullmatch('[0-9a-f]{64}', output[0]):
            raise ValueError('device bundle unavailable: ' + device_path + ' ' + result.stderr.strip())
        current_sha = output[0]
        old_path = SOURCE / source
        old_sha = digest(old_path) if old_path.is_file() else None
        record = dict(devicePath=device_path, deviceSha256=current_sha, snapshotSha256=old_sha,
                      snapshotMatches=old_sha == current_sha, verifiedAt='2026-12-04', localSource=source)
        if old_sha != current_sha:
            target = ROOT / 'public/media/_bundles' / (hashlib.sha256(source.encode()).hexdigest()[:20] + '.bundle')
            target.parent.mkdir(parents=True, exist_ok=True)
            if not target.exists() or digest(target) != current_sha:
                subprocess.run([str(ADB), '-s', SERIAL, 'pull', device_path, str(target)], check=True, capture_output=True, timeout=60)
            require_same_digest(digest(target), current_sha)
            record['currentLocalPath'] = str(target.relative_to(ROOT))
        self.bundles[source] = record
        return record

    def environment(self, source):
        import UnityPy
        if source not in self.envs:
            record = self.verify_bundle(source)
            path = ROOT / record['currentLocalPath'] if record.get('currentLocalPath') else SOURCE / source
            self.envs[source] = UnityPy.load(str(path))
        return self.envs[source]

    def object(self, row):
        env = self.environment(row['source'])
        for obj in env.objects:
            if unity_key(obj) == row['object_key']:
                return obj
        # Current bundle identity can change; only its exact addressable container may bridge versions.
        containers = json.loads(row['containers'])
        matches = [ptr.get_obj() for name, ptr in env.container.items() if name in containers]
        if len(matches) == 1:
            return matches[0]
        raise ValueError('current object identity not resolved: ' + row['object_key'])

    def copy(self, source, relative, row=None, extra=None):
        target = ROOT / 'public/media' / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
        url = '/media/' + quote(Path(relative).as_posix())
        record = dict(url=url, sha256=digest(target), bytes=target.stat().st_size)
        if row:
            record.update(objectKey=row['object_key'], name=row['name'], bundle=row['source'])
        if extra:
            record.update(extra)
        self.evidence['assets'].append(record)
        return url

    def export(self, row, category, filename=None, suffix=None):
        bundle = self.verify_bundle(row['source'])
        filename = filename or (re.sub(r'[^A-Za-z0-9_.-]', '_', row['name']) + (suffix or '.png'))
        relative = Path(category) / filename
        if bundle['snapshotMatches']:
            require_same_digest(bundle['snapshotSha256'], bundle['deviceSha256'])
            return self.copy(existing_output(SOURCE, row, suffix), relative, row)
        obj = self.object(row)
        data = obj.read()
        path = ROOT / 'public/media' / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        if row['type'] in ['Sprite', 'Texture2D']:
            if row['type'] == 'Sprite' and not data.m_SpriteAtlas.m_PathID and data.m_AtlasTags:
                data = self.resolve_sprite_atlas(row, data)
            data.image.save(path)
        elif row['type'] == 'TextAsset':
            value = data.m_Script
            path.write_bytes(value.encode('utf-8', 'surrogateescape') if isinstance(value, str) else bytes(value))
        elif row['type'] == 'AudioClip':
            samples = data.samples
            if len(samples) != 1:
                raise ValueError('unexpected audio samples: ' + str(list(samples)))
            path.write_bytes(next(iter(samples.values())))
        elif row['type'] == 'Font':
            path.write_bytes(bytes(data.m_FontData))
        else:
            raise ValueError('unsupported export: ' + row['type'])
        url = '/media/' + quote(relative.as_posix())
        self.evidence['assets'].append(dict(url=url, sha256=digest(path), bytes=path.stat().st_size,
                                           objectKey=unity_key(obj), snapshotObjectKey=row['object_key'], bundle=row['source'], name=row['name']))
        return url

    def resolve_sprite_atlas(self, row, sprite):
        from types import SimpleNamespace
        env = self.environment(row['source'])
        candidates = []
        for tag in sprite.m_AtlasTags:
            rows = self.rows("select * from resources where type='SpriteAtlas' and name=?", (tag,))
            for atlas_row in rows:
                atlas_obj = self.object(atlas_row)
                atlas = atlas_obj.read()
                if not any(key == sprite.m_RenderDataKey for key, value in atlas.m_RenderDataMap):
                    continue
                candidates.append((atlas_obj, atlas))
        candidates = {unity_key(obj):(obj, atlas) for obj, atlas in candidates}
        if len(candidates) != 1:
            raise ValueError('ambiguous/missing exact SpriteAtlas render key: ' + str(list(candidates)))
        atlas_obj, atlas = next(iter(candidates.values()))
        # Each atlas external texture bundle is independently verified against the current device.
        atlas_env = atlas_obj.assets_file.environment
        for external in atlas_obj.assets_file.externals:
            cab = external.path.replace('\\','/').split('/')[-1]
            rows = self.rows('select * from resources where object_key like ?', (cab + ':%',))
            sources = sorted({row['source'] for row in rows})
            if len(sources) != 1:
                raise ValueError('atlas external CAB source unresolved: ' + cab + ' ' + str(sources))
            dependency = self.environment(sources[0])
            atlas_env.files.update(dependency.files)
            atlas_env.cabs.update(dependency.cabs)
        sprite.m_SpriteAtlas = SimpleNamespace(deref_parse_as_object=lambda:atlas)
        return sprite

    def attempt(self, label, operation):
        try:
            return operation()
        except Exception as exc:
            self.evidence['unresolved'].append(dict(resource=label, reason=str(exc)))
            print('UNRESOLVED', label, str(exc), flush=True)
            return None

    def media(self):
        events = [event for uid in self.episode_ids for event in self.chapter['episodes'][uid]['events'].values()]
        for field in ['BG', 'CG', 'BGM', 'SFX', 'Voice']:
            names = sorted({v for event in events for v in (event[field] if isinstance(event[field], list) else [event[field]]) if v and not v.startswith('#')})
            for name in names:
                def prepare():
                    if field in ['BG', 'CG']:
                        if field == 'CG' and name in self.manifest['actors']:
                            # Animated CG is a Spine asset, never the packed page texture.
                            return
                        rows = self.rows("select * from resources where name=? and type='Sprite'", (name,))
                        if not rows:
                            rows = self.rows("select * from resources where name=? and type='Texture2D'", (name,))
                        rows = [r for r in rows if '/rawsprites/' in r['source']]
                        row = select_resource(rows)
                        self.manifest['images'][name] = self.export(row, 'images', suffix='.png')
                    else:
                        rows = self.rows("select * from resources where name=? and type='AudioClip'", (name,))
                        if field == 'Voice' and not any('/kor/' in row['source'] for row in rows):
                            # A missing old catalog row may be a newly shipped current voice.
                            # Probe its exact conventional resource path; never substitute another line.
                            hero = name.rsplit('_', 1)[-1].lower()
                            source = 'source/device/AssetBundles/Android/audio/kor/voice/hero/' + hero + '/' + name.lower()
                            env = self.environment(source)
                            matches = [obj for obj in env.objects if obj.type.name == 'AudioClip' and obj.read().m_Name == name]
                            if len(matches) == 1:
                                rows = [dict(object_key=unity_key(matches[0]), source=source, name=name, type='AudioClip', containers='[]', outputs='[]')]
                        if field == 'SFX' and any('/sfx/scenario/' in row['source'] for row in rows):
                            rows = [row for row in rows if '/sfx/scenario/' in row['source']]
                        row = select_resource(rows, language='kor' if field == 'Voice' else None)
                        self.manifest['audio'][name] = self.export(row, 'audio', suffix='.wav')
                self.attempt(field + ':' + name, prepare)
            self.save()
            print(field, len(names), 'prepared', flush=True)

    def actors(self):
        heroes = read_json(CURRENT / 'decoded/tables/HeroInfo.json.gz')
        npcs = read_json(CURRENT / 'decoded/tables/NPCInfo.json.gz')
        pets = read_json(CURRENT / 'decoded/tables/PetInfo.json.gz')
        ids = sorted({cid for uid in self.episode_ids for row in self.chapter['episodes'][uid]['characters'].values() for cid in row['Characters'] if cid})
        for cid in ids:
            def prepare():
                is_pet = str(cid) in pets
                if is_pet:
                    row = pets[str(cid)]
                    name_key, model, color = 'PetName' + str(cid % 100).zfill(2), row[10], 'FFFFFF'
                elif str(cid) not in heroes and str(cid) not in npcs:
                    raise ValueError('character ID not a HeroInfo/NPCInfo row; inspect CharacterTypes before treating as Spine: ' + str(cid))
                else:
                    row = heroes.get(str(cid)) or npcs[str(cid)]
                    hero = str(cid) in heroes
                    name_key, model, color = (row[14], row[18], row[20]) if hero else (row[2], row[5], row[6])
                    head = row[17] if hero else row[4]
                    rows = self.rows("select * from resources where type='Sprite' and source=?", ('source/device/AssetBundles/Android/rawsprites/dialogue/herohead/' + head.lower(),))
                    if rows:
                        self.manifest['images'][head] = self.export(select_resource(rows), 'images', filename='head_' + head + '.png', suffix='.png')
                if not model:
                    self.manifest['characters'][str(cid)] = dict(assetId='', displayName=self.locale.get(name_key, name_key), color='#' + color)
                    self.evidence.setdefault('nonRenderableCharacters', []).append(dict(id=cid, table='NPCInfo', spineStanding=model,
                        reason='NPC has no standing model; dialogue event has scale zero; portrait exported separately'))
                    return
                aid = model.lower().removesuffix('_standing')
                character = dict(assetId=aid, displayName=self.locale.get(name_key, name_key), color='#' + color)
                self.manifest['characters'][str(cid)] = character
                spine = select_spine(self.spines, model, pet=is_pet)
                self.spine_asset(aid, spine)
            self.attempt('character:' + str(cid), prepare)
            self.save()

    def spine_asset(self, aid, spine):
        skeleton = self.export(self.by_key(spine['skeleton_key']), f'actors/{aid}', filename=aid + '.skel', suffix=None)
        atlas = spine['atlases'][0]
        atlas_url = self.export(self.by_key(atlas['atlas_text_key']), f'actors/{aid}', filename=aid + '.atlas', suffix=None)
        for page in atlas['pages']:
            self.export(self.by_key(page['texture_key']), f'actors/{aid}', filename=page['name'], suffix='.png')
        native = self.skeleton_scale_evidence(spine)
        self.manifest['actors'][aid] = dict(id=aid, skeletonUrl=skeleton, atlasUrl=atlas_url,
                                           unitySkeletonScale=native['scale'])

    def skeleton_scale_evidence(self, spine):
        """Read the selected SkeletonDataAsset, never infer import scale from a model name."""
        row = self.by_key(spine['skeleton_data'])
        obj = self.object(row)
        tree = obj.read_typetree()
        scale = tree.get('scale')
        if isinstance(scale, bool) or not isinstance(scale, (int, float)) or not math.isfinite(scale) or scale <= 0:
            raise ValueError('missing/invalid SkeletonDataAsset.scale: ' + spine['skeleton_data'])
        skeleton_key = ref_key(obj.assets_file, tree.get('skeletonJSON', {}))
        selected_skeleton = self.object(self.by_key(spine['skeleton_key']))
        if skeleton_key != unity_key(selected_skeleton):
            raise ValueError('SkeletonDataAsset skeletonJSON reference differs from selected binary: ' + str(skeleton_key))
        return dict(scale=scale, objectKey=unity_key(obj), source=row['source'],
                    skeletonJSON=skeleton_key, bundle=self.bundles[row['source']])

    def scene_resources(self):
        for aid, resource in [('emoticon', '/spine/outgame/dialogue/emoticon/emoticon_skeletondata'),
                              ('Highlight_Chapter01_1', '/spine/outgame/theme_theater/highlight/highlight_chapter01_1_skeletondata')]:
            def prepare():
                matches = [s for s in self.spines if s['source'].endswith(resource)]
                if len(matches) != 1:
                    raise ValueError('missing/ambiguous scene Spine: ' + resource)
                self.spine_asset(aid, matches[0])
                self.evidence.setdefault('sceneSpines', []).append(dict(id=aid, source=matches[0]['source']))
            self.attempt('sceneSpine:' + aid, prepare)
        # Preserve the actual particle prefab; a runtime must implement its modules before marking the effect supported.
        source = 'source/device/AssetBundles/Android/prefab/fx/ui/fx_ui_dialogue_cartoon_boom_1'
        def particle():
            env = self.environment(source)
            result = dict(source=source, bundleSha256=self.bundles[source]['deviceSha256'], runtimeKind='UnityParticleSystem',
                          runtimeImplemented=False, objects=[])
            for obj in env.objects:
                if obj.type.name in ['MonoScript', 'Shader']:
                    continue
                tree = obj.read_typetree()
                result['objects'].append(dict(objectKey=unity_key(obj), type=obj.type.name, data=tree,
                                              resolvedReferences=resolve_tree_refs(obj.assets_file, tree)))
            write_json(ROOT / 'public/data/effects/Cartoon_Boom_1.json', result)
            self.evidence.setdefault('unsupportedRuntimeResources', []).append(dict(resource='Cartoon_Boom_1',
                kind='UnityParticleSystem', source=source, dataUrl='/data/effects/Cartoon_Boom_1.json'))
        self.attempt('particle:Cartoon_Boom_1', particle)
        self.save()

    def fonts(self):
        for key, name in [('regularUrl','ONE Mobile POP'), ('cjkUrl','KNBobohei-Bold'), ('japaneseUrl','DFP-Pop1-W9')]:
            def prepare():
                rows = self.rows("select * from resources where type='Font' and name=?", (name,))
                rows = [row for row in rows if '/includebuildresources/' not in row['source']]
                row = select_resource(rows)
                self.manifest['fonts'][key] = self.export(row, 'fonts', suffix='.ttf')
            self.attempt('font:' + name, prepare)
        for name in ['systemfont','global/systemfontothers','global/systemfontjp']:
            source = 'source/device/AssetBundles/Android/fonts/' + name
            def inspect():
                env = self.environment(source)
                for obj in env.objects:
                    if obj.type.name != 'MonoBehaviour':
                        continue
                    tree = obj.read_typetree()
                    if 'm_FaceInfo' in tree:
                        refs = resolve_tree_refs(obj.assets_file, tree)
                        record = dict(objectKey=unity_key(obj), bundle=source, data=tree, resolvedReferences=refs, atlasUrls=[])
                        material_key = refs.get('/m_Material')
                        material = next((value for value in env.objects if unity_key(value) == material_key), None)
                        if material:
                            record['materialData'] = material.read_typetree()
                        for path, key in refs.items():
                            if path.startswith('/m_AtlasTextures/') and key:
                                row = self.by_key(key)
                                record['atlasUrls'].append(self.export(row, 'fonts/sdf', filename=tree['m_Name'] + '_' + path.rsplit('/',1)[-1] + '.png', suffix='.png'))
                        self.evidence['fonts'].append(record)
            self.attempt('fontMetrics:' + name, inspect)
        self.save()

    def ui(self):
        import UnityPy
        bundle = SOURCE / 'reports/storyteller_reference/current_bundles/prefab/window/windowdialogue'
        env = UnityPy.load(str(bundle))
        objects = list(env.objects)
        af = objects[0].assets_file
        trees = {str(obj.path_id): dict(type=obj.type.name, data=obj.read_typetree()) for obj in objects
                 if obj.type.name in ['RectTransform','Transform','GameObject','MonoBehaviour','CanvasGroup']}
        transforms = {pid: entry['data'] for pid,entry in trees.items() if entry['type'] in ['RectTransform','Transform']}
        go_transform = {str(t['m_GameObject']['m_PathID']): pid for pid,t in transforms.items()}
        def go_path(gid):
            entry = trees.get(str(gid), {}).get('data', {})
            name = entry.get('m_Name', str(gid))
            transform = transforms.get(go_transform.get(str(gid)), {})
            parent = transforms.get(str(transform.get('m_Father', {}).get('m_PathID', 0)))
            return (go_path(parent['m_GameObject']['m_PathID']) + '/' if parent else '') + name
        layout = dict(sourceBundle=str(bundle), sha256=digest(bundle), sourceVersion='1.7.0',
                      externals=[ext.path for ext in af.externals], nodes=[], unresolved=[])
        ui_rows = {}
        for pid,entry in trees.items():
            tree = entry['data']
            if entry['type'] == 'GameObject':
                gid = pid
                t = transforms.get(go_transform.get(gid))
                layout['nodes'].append(dict(path=go_path(gid), gameObjectId=gid, active=tree.get('m_IsActive'), transform=t,
                                            components=[str(x['component']['m_PathID']) for x in tree.get('m_Component', [])]))
            elif entry['type'] == 'MonoBehaviour':
                path = go_path(tree['m_GameObject']['m_PathID'])
                sprite = ref_key(af, tree.get('m_Sprite', {}))
                if sprite:
                    node = dict(path=path, componentId=pid, spriteKey=sprite, image=tree)
                    layout.setdefault('images', []).append(node)
                    def prepare_sprite():
                        row = self.by_key(sprite)
                        already_prepared = sprite in ui_rows
                        ui_rows[sprite] = row
                        if not already_prepared:
                            url = self.export(row, 'ui', filename=hashlib.sha256(sprite.encode()).hexdigest()[:12] + '_' + row['name'] + '.png', suffix='.png')
                            obj = self.object(row)
                            data = obj.read()
                            rect = data.m_Rect
                            border = data.m_Border
                            info = dict(url=url, width=rect.width, height=rect.height,
                                        border=[border.x,border.y,border.z,border.w], objectKey=unity_key(obj), name=row['name'])
                            self.manifest['ui'][sprite] = info
                            # Name aliases only after exact prefab pointer resolution; conflicts remain explicit.
                            alias = self.manifest['ui'].get(row['name'])
                            if alias and alias['objectKey'] != info['objectKey']:
                                raise ValueError('resolved sprite name alias conflict: ' + row['name'])
                            self.manifest['ui'][row['name']] = info
                        node['spriteName'] = row['name']
                    self.attempt('ui:' + sprite, prepare_sprite)
                if 'm_fontAsset' in tree:
                    layout.setdefault('texts', []).append(dict(path=path, componentId=pid, style=tree,
                                                               fontKey=ref_key(af, tree['m_fontAsset']),
                                                               materialKey=ref_key(af, tree.get('m_sharedMaterial', {}))))
        write_json(ROOT / 'docs/evidence/ui-layout.json', layout)
        self.evidence['uiPrefab'] = dict(sha256=digest(bundle), path=str(bundle), nodes=len(layout['nodes']),
                                        images=len(layout.get('images', [])), texts=len(layout.get('texts', [])))
        self.save()


def unity_key(obj):
    return obj.assets_file.name.replace('\\','/').split('/')[-1] + ':' + str(obj.path_id)


def ref_key(af, pointer):
    if not isinstance(pointer, dict) or not pointer.get('m_PathID'):
        return None
    fid = pointer.get('m_FileID', 0)
    name = af.externals[fid-1].path if fid else af.name
    return name.replace('\\','/').split('/')[-1] + ':' + str(pointer['m_PathID'])


def resolve_tree_refs(af, tree):
    refs = {}
    def visit(value, path=''):
        if isinstance(value, dict):
            if 'm_PathID' in value:
                refs[path] = ref_key(af, value)
            else:
                for key, child in value.items():
                    visit(child, path + '/' + key)
        elif isinstance(value, list):
            for index, child in enumerate(value):
                visit(child, path + '/' + str(index))
    visit(tree)
    return refs


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--data-only', action='store_true')
    parser.add_argument('--refresh-hashes', action='store_true')
    parser.add_argument('--primary-only', action='store_true', help='Only prepare the two primary acceptance episodes')
    parser.add_argument('--ui-only', action='store_true', help='Incrementally publish UI components, UI assets, and font metrics')
    parser.add_argument('--runtime-ui-only', action='store_true', help='Incrementally prepare runtime dialogue frames and title numbers')
    args = parser.parse_args()
    preparer = Preparer(args.refresh_hashes, primary_only=args.primary_only, incremental=args.ui_only or args.runtime_ui_only)
    if args.runtime_ui_only:
        preparer.runtime_ui()
        print(json.dumps(dict(runtimeUiSprites=len(preparer.evidence['runtimeUiSprites']))))
        return
    if args.ui_only:
        preparer.publish_ui_data()
        print(json.dumps(dict(uiSpines=len(preparer.manifest['uiSpines']), uiSdfs=len(preparer.manifest['uiSdfs']))))
        return
    preparer.data()
    if not args.data_only:
        preparer.fonts()
        preparer.actors()
        preparer.scene_resources()
        preparer.ui()
        preparer.media()
        preparer.publish_ui_data()
        preparer.runtime_ui()
    print(json.dumps(dict(assets=len(preparer.evidence['assets']), unresolved=len(preparer.evidence['unresolved']),
                          bundles=len(preparer.bundles))))


if __name__ == '__main__':
    main()
