"""Build a private, resumable test-site pack. Never writes game content to Git.

Inputs are the version-matched research exports and an existing prepared UI pack.
The resulting candidates are NOT published until verify-test-site.mjs admits them.
"""
from story_listing import classify_story
from recovered_sources import RecoveredSources
from prepare_script_reactions import build_script_reaction_speakers, script_reaction_path, select_script_reaction_asset
from prepare_movie import identify_movie
from prepare_audio_identity import native_dialogue_voice_path, narrow_audio_rows, select_audio_identity, load_audio_bundle_metadata
from pathlib import Path
from urllib.parse import unquote
from functools import lru_cache
import argparse, collections, copy, datetime, gzip, hashlib, io, json, math, os, re, shutil, sqlite3, sys, wave, struct


def read(path):
    with (gzip.open(path, 'rt', encoding='utf-8') if str(path).endswith('.gz') else open(path, encoding='utf-8-sig')) as f:
        return json.load(f)


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + '.tmp')
    temp.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':'), allow_nan=False), encoding='utf-8')
    os.replace(temp, path)


def native_skin_default(character_type, skin_row=None):
    """DialogueHeroModel.IsBattleStanding covers types 1/3/4/5; monsters use Skin_None."""
    battle = character_type in [1, 3, 4, 5]
    if skin_row:
        value = skin_row.get('SpineBattleSkinName' if battle else 'SpineStandingSkinName')
        if value:
            return value
    if character_type in [4, 5]:
        return 'Skin_None'
    return 'Normal' if character_type in [0, 2] else 'Shadow_Off'


def audio_logical_path(rows, kind, name):
    """Choose the native container prefix from the resolved bundle, not the event field name."""
    sources = [row['source'].lower() for row in rows]
    if kind == 'BGM' or (kind == 'SFX' and any('/audio/bgm/' in source for source in sources)):
        return 'Audio/BGM/' + name
    if kind == 'SFX' and any('/sfx/scenario/' in source for source in sources):
        return 'Audio/SFX/Scenario/' + name
    return 'Audio/SFX/' + name


def urls(value):
    if isinstance(value, str):
        return {value} if value.startswith(('/data/', '/media/')) else set()
    if isinstance(value, (list, dict)):
        return set().union(*(urls(v) for v in (value.values() if isinstance(value, dict) else value)))
    return set()


def flatten_blending(table):
    """Normalize SpineAnimationBlending rows from raw or already-normalized exports."""
    rows = []
    values = table.values() if isinstance(table, dict) else table
    for value in values:
        if isinstance(value, dict):
            rows.append(value)
        elif isinstance(value, list):
            for row in value:
                if isinstance(row, dict):
                    rows.append(row)
                elif isinstance(row, (list, tuple)) and len(row) >= 5:
                    rows.append({'Uid': row[0], 'SkinUid': row[1], 'Ani': row[2], 'TrackIndex': row[3], 'GroupUid': row[4]})
    return rows


class Builder:
    def __init__(self, args):
        self.root, self.prepared, self.out = map(lambda p: Path(p).resolve(), [args.research_root, args.prepared_root, args.output])
        repo = Path(__file__).resolve().parents[1]
        if self.out == repo or repo in self.out.parents or self.out == self.prepared or self.prepared in self.out.parents:
            raise ValueError('Output must be outside the source repository and input pack')
        self.cn = self.root / 'reports/story_research/device_current/decoded'
        self.checks = read(self.root / 'reports/complete_story_materials/episode-checks.json.gz')
        self.refs = read(self.root / 'reports/complete_story_materials/episode-resources.json.gz')
        self.resolutions = {(r['kind'], r['key']): r['roots'] for r in read(self.root / 'reports/complete_story_materials/reference-resolution.json')}
        self.spines = {s['source'].removeprefix('source/device/AssetBundles/Android/').lower(): s for s in read(self.root / 'reports/spine_manifest.json')['sets']}
        self.catalog = read(self.root / 'reports/story_catalog/story-catalog.json')
        self.meta = {str(e['uid']): (c, ch, e) for c in self.catalog['categories'] for ch in c['chapters'] for e in ch['episodes']}
        self.base = read(self.prepared / 'data/manifest.json')
        self.locales = {v: read(self.prepared / f'data/locales/{v}.json') for v in ['zh-CN', 'zh-TW', 'en', 'ja']}
        self.heroes, self.npcs = [read(self.cn / f'tables/{n}.json.gz') for n in ['HeroInfo', 'NPCInfo']]
        self.pets = read(self.cn / 'tables/PetInfo.json.gz')
        self.skins = read(self.cn / 'normalized/AllSkinInfo.json.gz')
        self.blending = flatten_blending(read(self.cn / 'tables/SpineAnimationBlending.json.gz'))
        recovery = getattr(args, 'source_recovery', None)
        self.recovered = RecoveredSources(self.root, recovery) if recovery else None
        self.supplement = read(Path(recovery).parent/'source-supplement.json') if recovery and (Path(recovery).parent/'source-supplement.json').exists() else {}
        self.reaction_speakers = build_script_reaction_speakers(self.heroes, self.npcs)
        self.reaction_rows = collections.defaultdict(list)
        self.audio_identities = {}
        self.audio_cache = {}
        self.runtime_root = Path(args.runtime_resources).resolve() if getattr(args, 'runtime_resources', None) else None
        self.allow_unvoiced = bool(getattr(args, 'allow_unvoiced', False))
        self.assets, self.requirements, self.rejected, self.entries = {}, {}, [], []
        self.missing_reactions = []
        self.voice_fallbacks = []
        self.missing_voices = []
        self.missing_audio = []
        self.missing_skin_portraits = []
        self.native = {}
        self.rows = collections.defaultdict(list)
        self.heads = collections.defaultdict(list)
        db = sqlite3.connect('file:' + (self.root / 'reports/resource_catalog.sqlite').as_posix() + '?mode=ro', uri=True)
        db.row_factory = sqlite3.Row
        needed_keys = {s['skeleton_data'] for s in self.spines.values()}
        needed_names = {key.lower() for refs in self.refs.values() for kind, key in refs if kind in ['BG', 'CG', 'BGM', 'SFX', 'Voice_kor', 'Voice_jpn']}
        print('Indexing exported resource identities...', flush=True)
        for row in db.execute("select object_key,source,type,name,outputs,containers from resources where type in ('AudioClip','Sprite','Texture2D','MonoBehaviour')"):
            r = dict(row)
            if r['type'] == 'AudioClip':
                self.reaction_rows[r['name'].lower()].append(r)
            if r['type'] == 'Sprite' and '/rawsprites/dialogue/herohead/' in r['source']:
                self.heads[r['name'].lower()].append(r)
            if r['object_key'] in needed_keys:
                self.native[r['object_key']] = r
            if r['name'] and r['name'].lower() in needed_names and r['type'] != 'MonoBehaviour':
                self.rows[r['name'].lower()].append(r)
        db.close()

    @lru_cache(None)
    def pool(self, path):
        path = Path(path)
        if not path.is_file() or not path.stat().st_size:
            raise ValueError('Missing/empty exported file: ' + str(path))
        if path.suffix.lower() == '.wav':
            with wave.open(str(path), 'rb') as audio:
                if audio.getnframes() <= 0 or audio.getframerate() <= 0:
                    raise ValueError('Empty audio: ' + str(path))
        content = path.read_bytes()
        return self.pool_bytes(content, path.suffix.lower())

    def pool_bytes(self, content, suffix):
        name = hashlib.sha256(content).hexdigest() + suffix
        target = self.out / 'media/pool' / name
        if not target.exists():
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(content)
        return '/media/pool/' + name

    def output(self, row, suffix):
        for name in reversed(json.loads(row['outputs'])):
            p = self.root / name
            if p.is_file() and p.suffix.lower() == suffix:
                return p
        raise ValueError('Export unavailable: ' + row['object_key'])

    @lru_cache(None)
    def media(self, kind, name):
        supplemental = self.supplement.get('resources', {}).get('audio', {}).get(name)
        if supplemental and kind in ['BGM','SFX']:
            path = self.root/Path(self.supplement.get('preparedRoot', Path('reports/main_story_recovery/s1/prepared')))/supplemental['url'].lstrip('/')
            if hashlib.sha256(path.read_bytes()).hexdigest() != supplemental['sha256']:
                raise ValueError('Supplemental audio identity differs: '+name)
            return self.pool(path)
        roots = self.resolutions.get((kind, name), [])
        rows = [r for r in self.rows[name.lower()] if r['source'].removeprefix('source/device/AssetBundles/Android/').lower() in roots]
        if kind in ['BG', 'CG']:
            sprites = [r for r in rows if r['type'] == 'Sprite']
            rows = sprites or [r for r in rows if r['type'] == 'Texture2D']
        else:
            rows = [r for r in rows if r['type'] == 'AudioClip']
            rows = narrow_audio_rows(rows, roots, kind)
            return self.native_audio(audio_logical_path(rows, kind, name), rows)
        matches = set()
        for row in rows:
            matches.add(self.pool(self.output(row, '.png' if kind in ['BG', 'CG'] else '.wav')))
        if len(matches) != 1:
            raise ValueError(f'{kind}:{name}: missing or differing exported identities ({len(matches)})')
        return matches.pop()

    def native_audio(self, logical, rows=None):
        if rows is None:
            rows=self.reaction_rows[logical.rsplit('/',1)[-1].lower()]
        cache_key=(logical, tuple(sorted(row['object_key'] for row in rows)))
        if cache_key in self.audio_cache:
            return self.audio_cache[cache_key]
        try:
            row=select_audio_identity(rows,logical)
        except ValueError as exc:
            if 'm_Container/type/flags required' not in str(exc):raise
            sources={r['source'] for r in rows if r['source'].removeprefix('source/device/AssetBundles/Android/').lower()==logical.lower()}
            if len(sources)!=1:raise ValueError('Missing exact collision bundle: '+logical) from exc
            metadata=load_audio_bundle_metadata(str(self.root),next(iter(sources)))
            row=select_audio_identity(rows,logical,metadata)
        self.audio_identities[logical]={'objectKey':row['object_key'],'source':row['source']}
        url=self.pool(self.output(row,'.wav'))
        self.audio_cache[cache_key]=url
        return url

    def script_reaction(self, event, manifest, voices):
        """Native CN 1.7.0 PlayDialogueReActionSound (0x67d7fd4) + SoundMgr.LoadClipFallback (0x73d5324).

        No cross-character directory lookup. Exports every language that exists at the exact
        Sender path; if all native fallback paths (KOR, JPN, unprefixed Audio/) are absent,
        records an audit entry and skips silently (native PlayVoiceFixedSource returns 0.0f).
        """
        key = script_reaction_path(event, self.reaction_speakers)
        if not key:return
        resolved_any = False
        for lang in ('kor', 'jpn'):
            localized = key.replace('Audio/', 'Audio/' + lang.upper() + '/')
            try:
                url = self.native_audio(localized)
            except ValueError as exc:
                if not str(exc).startswith('Missing exact audio path: '):
                    raise
                continue
            (manifest['audio'] if lang == 'kor' else manifest['audioLocales'].setdefault(lang, {}))[key] = url
            resolved_any = True
        if not resolved_any:
            try:
                manifest['audio'][key] = self.native_audio(key)
            except ValueError as exc:
                if not str(exc).startswith('Missing exact audio path: '):
                    raise
                self.missing_reactions.append({'episode': int(event.get('EpisodeUid') or 0), 'uid': int(event.get('Uid') or 0), 'key': key})

    def dialogue_voice(self, event, manifest, voices):
        """Native CN 1.7.0 SoundMgr.GetAudioClip (0x73d4a7c) + LoadClipFallback (0x73d5324).

        Exports exact KOR/JPN clips into their respective locale maps; if one language is
        missing while the other exists (e.g. Side2 EP06-10 JPN-only), records the fallback
        without mislabeling the alternate language clip, letting runtime AudioDirector fall back.
        """
        key = native_dialogue_voice_path(event, self.heroes, self.npcs, 'original')
        if not key:return
        found = set()
        for lang in ('kor', 'jpn'):
            localized = native_dialogue_voice_path(event, self.heroes, self.npcs, lang)
            try:
                url = self.native_audio(localized)
            except ValueError as exc:
                if not str(exc).startswith('Missing exact audio path: '):
                    raise
                continue
            (manifest['audio'] if lang == 'kor' else manifest['audioLocales'].setdefault(lang, {}))[key] = url
            found.add(lang)
        if not found:
            try:
                manifest['audio'][key] = self.native_audio(key)
                found.add('original')
            except ValueError as exc:
                if self.allow_unvoiced and str(exc).startswith('Missing exact audio path: '):
                    self.missing_voices.append({'episode': int(event.get('EpisodeUid') or 0), 'uid': int(event.get('Uid') or 0), 'key': key})
                    return
                raise
        for lang in voices:
            if lang not in found:
                self.voice_fallbacks.append({'episode': int(event.get('EpisodeUid') or 0), 'uid': int(event.get('Uid') or 0), 'requested': lang, 'available': sorted(found), 'key': key})

    def import_actor(self, asset, source):
        atlas = source/asset['atlasUrl'].lstrip('/')
        text = atlas.read_text('utf-8-sig');section=True;lines=[]
        for raw in text.splitlines():
            line=raw.strip()
            if section and line and ':' not in line:
                raw=Path(self.pool(atlas.parent/line)).name
            lines.append(raw);section=not bool(line)
        actor={**asset,'skeletonUrl':self.pool(source/asset['skeletonUrl'].lstrip('/')),'atlasUrl':self.pool_bytes('\n'.join(lines).encode('utf8'),'.atlas')}
        self.assets[actor['id']]=actor
        return actor

    def recovered_actor(self, root, kind, key):
        """Extract a Spine asset from SHA-verified RecoveredSources bundles when absent from spine_manifest."""
        if not self.recovered:
            raise ValueError('Incomplete/unsupported Spine reference chain: ' + root)
        bundle_paths = self.recovered.paths(kind, key)
        if not bundle_paths:
            raise ValueError('Incomplete/unsupported Spine reference chain: ' + root)
        dep = str(self.root / 'reports/story_research/python')
        if dep not in sys.path:
            sys.path.insert(0, dep)
        import UnityPy
        env = UnityPy.load(*[str(p) for p in bundle_paths])
        skel_bytes = atlas_text = scale = None
        textures = {}
        for obj in env.objects:
            t = obj.type.name
            if t == 'TextAsset':
                d = obj.read()
                name = str(getattr(d, 'm_Name', '') or '')
                raw = d.m_Script.encode('utf-8', 'surrogateescape') if isinstance(d.m_Script, str) else bytes(d.m_Script)
                if name.lower().endswith('.skel'):
                    skel_bytes = raw
                elif name.lower().endswith('.atlas'):
                    atlas_text = raw.decode('utf-8-sig')
            elif t == 'Texture2D':
                d = obj.read()
                name = str(getattr(d, 'm_Name', '') or '')
                buf = io.BytesIO()
                d.image.save(buf, format='PNG')
                textures[name.lower()] = buf.getvalue()
            elif t == 'MonoBehaviour':
                try:
                    tt = obj.read_typetree()
                except Exception:
                    continue
                if isinstance(tt, dict) and 'scale' in tt and 'skeletonJSON' in tt:
                    scale = tt.get('scale')
        if not skel_bytes or not atlas_text or isinstance(scale, bool) or not isinstance(scale, (float, int)) or not math.isfinite(scale) or scale <= 0:
            raise ValueError('Incomplete recovered Spine bundle chain: ' + root)
        lines = []
        section = True
        for raw in atlas_text.splitlines():
            line = raw.strip()
            if section and line and ':' not in line:
                stem = Path(line).stem.lower()
                if stem not in textures:
                    raise ValueError('Missing recovered Spine atlas page: ' + root + '/' + line)
                page_url = self.pool_bytes(textures[stem], '.png')
                raw = Path(page_url).name
            lines.append(raw)
            section = not bool(line)
        asset = {
            'id': hashlib.sha256(root.encode()).hexdigest()[:20],
            'skeletonUrl': self.pool_bytes(skel_bytes, '.skel'),
            'atlasUrl': self.pool_bytes('\n'.join(lines).encode('utf-8'), '.atlas'),
            'unitySkeletonScale': float(scale),
        }
        self.assets[asset['id']] = asset
        return asset

    @lru_cache(None)
    def actor(self, root, kind=None, key=None):
        s = self.spines.get(root)
        if not s or s.get('missing') or s.get('unresolved') or len(s['atlases']) != 1:
            if kind and key:
                return self.recovered_actor(root, kind, key)
            raise ValueError('Incomplete/unsupported Spine reference chain: ' + root)
        native = self.native.get(s['skeleton_data'])
        if not native:
            raise ValueError('No SkeletonDataAsset: ' + root)
        exported = read(self.output(native, '.json'))
        tree = exported['objects'][s['skeleton_data']]['data'] if 'objects' in exported else exported
        scale = tree.get('scale')
        if isinstance(scale, bool) or not isinstance(scale, (float, int)) or not math.isfinite(scale) or scale <= 0:
            raise ValueError('Invalid native import scale: ' + root)
        atlas = s['atlases'][0]
        atlas_path = self.root / atlas['output']
        text = atlas_path.read_text('utf-8-sig')
        for page in atlas['pages']:
            page_url = self.pool(self.root / page['output'])
            lines = text.splitlines()
            if lines.count(page['name']) != 1:
                raise ValueError('Atlas page identity differs: ' + root)
            text = '\n'.join(Path(page_url).name if line == page['name'] else line for line in lines)
        asset = {'id': hashlib.sha256(root.encode()).hexdigest()[:20], 'skeletonUrl': self.pool(self.root / s['skeleton_output']),
                 'atlasUrl': self.pool_bytes(text.encode('utf-8'), '.atlas'), 'unitySkeletonScale': scale}
        self.assets[asset['id']] = asset
        return asset

    def common(self):
        # Copy only data consumed by the current player plus recursively referenced files.
        contract = read(Path(__file__).resolve().parents[1] / 'resource-contract.json')
        queue = ['/data/' + n for n in contract['requiredData'] if n not in ['manifest.json', 'catalog.json']]
        queue += ['/data/filters/' + p.name for p in (self.prepared / 'data/filters').glob('*.runtime.json')]
        queue += ['/data/effects/' + p.name for p in (self.prepared / 'data/effects').glob('*.runtime.json')]
        # Keep prepared UI actors and helpers, but not the old chapter's character/media payload.
        helpers = {k: v for k, v in self.base['actors'].items() if k.startswith('ui_') or k in ['emoticon', 'youngchun', 'eyeblink_1', 'eyeblink_2']}
        common = {k: v for k, v in self.base.items() if k not in ['images', 'audio', 'audioLocales', 'actors', 'characters', 'historyPortraits', 'uiPopupEffects']}
        common.update(images={'Black_black_black': self.base['images']['Black_black_black']}, characters={}, actors=helpers, audio={k: v for k, v in self.base['audio'].items() if 'Common_' in k}, audioLocales={'jpn': {}})
        # Existing native interactions are an optional user action; retain their verified resources.
        queue += list(urls(common))
        done = set()
        while queue:
            url = queue.pop()
            if url in done:
                continue
            done.add(url)
            rel = unquote(url).lstrip('/')
            source, target = self.prepared / rel, self.out / rel
            if not source.is_file():
                raise ValueError('Prepared UI dependency missing: ' + url)
            target.parent.mkdir(parents=True, exist_ok=True)
            if rel == 'data/interactions.json':
                interactions = read(source)
                voices = self.base.get('audioLocales', {}).get('jpn', {})
                keys = {r.get('audioKey') for g in interactions['groups'].values() for r in g['rows']}
                localized = interactions.setdefault('audioLocales', {}).setdefault('jpn', {})
                localized.update({key: voices[key] for key in sorted(keys - {None}) if key in voices})
                # Merge all heroes' default-outfit pinch/pat/tickle/smash reactions and KOR/JPN voices
                # from prepared costumes/*.json so every hero in every story has interaction voices.
                costumes_dir = self.prepared / 'data/costumes'
                if costumes_dir.is_dir():
                    for cf in sorted(costumes_dir.glob('*.json')):
                        cat_data = read(cf)
                        outfits = cat_data.get('outfits') or []
                        if not outfits:
                            continue
                        unit_uid = int(cat_data.get('unitUid') or 0)
                        if not unit_uid:
                            continue
                        default_o = next((o for o in outfits if o.get('isDefault')), outfits[0])
                        skin_uid = int(default_o.get('uid') or 0)
                        rows = default_o.get('reactions') or []
                        if not skin_uid or not rows:
                            continue
                        char_key = str(unit_uid)
                        if char_key not in interactions['characters']:
                            interactions['characters'][char_key] = {'defaultSkinUid': skin_uid, 'skinUids': [skin_uid]}
                        else:
                            if skin_uid not in interactions['characters'][char_key].get('skinUids', []):
                                interactions['characters'][char_key].setdefault('skinUids', []).append(skin_uid)
                        group_key = str(skin_uid)
                        if group_key not in interactions['groups']:
                            hero_uid = rows[0].get('HeroUid')
                            if hero_uid and hero_uid != unit_uid and all(r.get('SkinUid') == skin_uid and r.get('HeroUid') == hero_uid for r in rows):
                                interactions['groups'][group_key] = {'rows': rows, 'costumeAlias': {'unitUid': unit_uid, 'heroUid': hero_uid}}
                            else:
                                interactions['groups'][group_key] = {'rows': rows}
                        for k, u in (default_o.get('audio', {}).get('kor') or {}).items():
                            interactions['assets'].setdefault(k, {'url': u})
                        for k, u in (default_o.get('audio', {}).get('jpn') or {}).items():
                            localized.setdefault(k, u)
                write(target, interactions)
                queue.extend(urls(interactions))
                continue
            if not target.exists() or source.stat().st_size != target.stat().st_size or source.stat().st_mtime_ns > target.stat().st_mtime_ns:
                shutil.copy2(source, target)
            if source.suffix == '.json':
                queue.extend(urls(read(source)))
            elif source.suffix == '.atlas':
                section = True
                for raw in source.read_text('utf-8-sig').splitlines():
                    line = raw.strip()
                    if line and section and ':' not in line:
                        queue.append(str(Path(url).parent / line).replace('\\', '/'))
                    section = not bool(line)
        self.common_manifest = common
        common['effectResources']={};common['filterResources']={}
        if self.runtime_root:
            for record in read(self.runtime_root/'validation.json')['files']:
                if not record['supported']:continue
                source=self.runtime_root/'public'/record['path']
                if hashlib.sha256(source.read_bytes()).hexdigest()!=record['sha256']:
                    raise ValueError('Runtime definition changed after validation: '+record['path'])
                queue=['/'+record['path']];copied=set()
                while queue:
                    url=queue.pop()
                    if url in copied:continue
                    copied.add(url);rel=unquote(url).lstrip('/');source=self.runtime_root/'public'/rel;target=self.out/rel
                    if not source.is_file():raise ValueError('Runtime definition dependency unavailable: '+url)
                    target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(source,target)
                    if source.suffix=='.json':queue.extend(urls(read(source)))
                category=Path(record['path']).parent.name
                name=Path(record['path']).name.removesuffix('.runtime.json')
                common['effectResources' if category=='effects' else 'filterResources'][name]='/'+record['path']
        # Export full native DialogueBubble positions (401 rows; covers BubbleUid > 18 such as 28/33).
        bubble_src = self.cn / 'tables/DialogueBubble.json.gz'
        if bubble_src.is_file():
            raw_bubbles = read(bubble_src)
            bubble_map = {str(k): [float(v[1]), float(v[2])] for k, v in raw_bubbles.items() if isinstance(v, list) and len(v) >= 3}
            write(self.out / 'data/tables/DialogueBubble.json', bubble_map)
        # Boot presence checks use these; launched episodes use their own manifests/catalogs.
        write(self.out / 'data/manifest.json', common)
        write(self.out / 'data/catalog.json', {'chapters': []})
        print('Prepared common dependency closure:', len(done), 'files', flush=True)

    @lru_cache(maxsize=8)
    def chapter(self, name):
        return read(self.root / name)

    def episode(self, eid, check):
        ep = copy.deepcopy(self.chapter(check['chapter_file'])['episodes'][eid])
        manifest = copy.deepcopy(self.common_manifest)
        requirements = []
        for e in ep['events'].values():
            if e.get('SpecialEvent') and e['SpecialEvent'] not in ['BGMSelect','TutorialNameCheck']:
                raise ValueError('SpecialEvent requires recorded native execution context: ' + str(e['SpecialEvent']))
            # The engine ends on a missing terminal NextEvent; all other dangling links reject.
            for target in [e.get('NextEvent'), e.get('HiddenEvent'), *(e.get('Branchs') or [])]:
                if target and int(target) > 0 and str(target) not in ep['events'] and not (target == e.get('NextEvent') and int(e['Uid']) == max(map(int, ep['events'])) and int(target) > int(e['Uid'])):
                    raise ValueError('Dangling event target: ' + str(target))
        voices = self.recovered.complete_voices(eid) if self.recovered else None
        voices = voices if voices is not None else check['local_chosen_voices']
        manifest['scriptReactionSpeakers'] = self.reaction_speakers
        manifest['actorVariants'] = {}
        manifest['actorSkinDefaults'] = {}
        manifest['actorSkinUids'] = {}
        manifest['animationBlending'] = {}
        manifest['sharedCG'] = {}
        manifest['movies'] = {}
        actor_by_variant = {}
        for e in ep['events'].values():
            self.script_reaction(e, manifest, voices)
            self.dialogue_voice(e, manifest, voices)
        supplemental_cg=self.supplement.get('resources',{}).get('sharedCG',{})
        for kind, key in self.refs[eid]:
            if kind.startswith('Voice_'):
                continue
            # The Mayor chapter's numbered dialoguecut files are cubemaps.
            # Its 2D CGs are named animations in a single theater skeleton.
            if kind == 'CG' and re.fullmatch(r'CG_GlobalEvent02_[0-9]{2}', key):
                asset = self.actor('spine/outgame/theme_theater/dialoguecut/cg_globalevent02_skeletondata')
                manifest['actors'][asset['id']] = asset
                manifest['sharedCG'][key] = {'assetId': asset['id'], 'senderResources': self.reaction_speakers['heroes']}
                # These three cuts use the unsuffixed animation in the source skeleton.
                loop = key if key[-2:] in ('02', '04', '09') else key + '_Idle'
                requirements.append({'asset': asset['id'], 'animation': loop})
                continue
            if key in supplemental_cg and kind in ['CG','CG_Spine']:
                rec=supplemental_cg[key];asset=self.import_actor(rec['actor'],self.root/rec['preparedRoot'])
                manifest['actors'][asset['id']]=asset
                manifest['sharedCG'][key]={'assetId':asset['id'],'senderResources':self.reaction_speakers['heroes']}
                requirements.append({'asset':asset['id'],'animation':rec['binding']['idleAnimation']})
                continue
            if kind in ['BG', 'CG']:
                if kind == 'BG' and (re.fullmatch(r'#?[a-fA-F0-9]{6}([a-fA-F0-9]{2})?', key) or key.lower() in ('white', 'black')):
                    continue
                manifest['images'][key] = self.media(kind, key)
            elif kind in ['BGM', 'SFX', 'Voice_kor', 'Voice_jpn']:
                dest = manifest['audioLocales']['jpn'] if kind == 'Voice_jpn' else manifest['audio']
                try:
                    dest[key] = self.media(kind, key)
                except ValueError as exc:
                    if self.allow_unvoiced and kind in ['BGM', 'SFX']:
                        self.missing_audio.append({'episode': int(eid), 'kind': kind, 'key': key, 'reason': str(exc)})
                        continue
                    raise
            elif kind in ['Character', 'CG_Spine']:
                # Type 0 pet placeholders have no standing skeleton. Validate
                # every occurrence below, and keep the visible type 6/7 actors.
                if kind == 'Character' and key.startswith('0:') and key.endswith(':UNRESOLVED') and key.split(':')[1] in self.pets:
                    continue
                # The fantasy costume intro leaves an unbound monster at
                # zero scale throughout. Visible instances still fail below.
                if kind == 'Character' and key == '4:152201:Normal:UNRESOLVED':
                    continue
                roots = self.resolutions.get((kind, key), [])
                resolved = [self.actor(root, kind, key) for root in roots]
                signatures = {(a['skeletonUrl'], a['atlasUrl'], a['unitySkeletonScale']) for a in resolved}
                if len(signatures) != 1:
                    raise ValueError('Ambiguous/missing actor route: ' + key)
                asset = resolved[0]
                if kind == 'CG_Spine':
                    if any(e.get('CG') == key and e.get('CGType') not in [3, 7] for e in ep['events'].values()):
                        manifest['actors'][asset['id']] = asset
                        manifest['sharedCG'][key]={'assetId':asset['id'],'senderResources':self.reaction_speakers['heroes']}
                        requirements.append({'asset':asset['id'],'animation':key+'_Idle'})
                    else:
                        manifest['actors'][key] = asset
                        requirements += [{'asset': asset['id'], 'animation': str(e.get('CGAnimation') or 'Idle')} for e in ep['events'].values() if e.get('CG') == key]
                else:
                    typ, uid, skin, _ = key.split(':', 3)
                    if int(typ) not in range(8):
                        raise ValueError('Character type requires separate native renderer: ' + typ)
                    variant=json.dumps([int(typ),int(uid),skin or 'Normal'],separators=(',',':'))
                    if variant in actor_by_variant and actor_by_variant[variant]!=asset['id']:
                        raise ValueError('Ambiguous actor variant: '+variant)
                    actor_by_variant[variant] = asset['id']
                    manifest['actorVariants'][variant]=asset['id']
                    skinrow=next((s for s in self.skins.values() if s['UnitUid']==int(uid) and s['SkinKey']==skin),None)
                    if skinrow:
                        manifest['actorSkinUids'][variant]=skinrow['Uid']
                        manifest['animationBlending'][str(skinrow['Uid'])]=[r for r in self.blending if r['SkinUid']==skinrow['Uid']]
                    manifest['actorSkinDefaults'][variant]=native_skin_default(int(typ), skinrow)
                    row = self.heroes.get(uid) or self.npcs.get(uid)
                    hero = uid in self.heroes
                    name = self.locales['zh-CN'].get(row[14 if hero else 2], uid) if row else uid
                    color = '#' + str(row[20 if hero else 6]).lstrip('#') if row else '#FFFFFF'
                    manifest['characters'][uid] = {'assetId': asset['id'], 'displayName': name, 'color': color}
                    manifest['actors'][asset['id']] = asset
            elif kind == 'Effect' and key.split(':', 1)[1] != 'Cartoon_Boom_1' and key.split(':', 1)[1] not in manifest.get('effectResources',{}):
                if self.allow_unvoiced and key.split(':', 1)[1] == 'UNRESOLVED':
                    continue
                raise ValueError('Effect has no converted runtime: ' + key)
            elif kind == 'Filter' and key not in ['Spotlight_1', 'Cartoon_Focus_Filter_1', 'Cartoon_Focus_Filter_2'] and key not in manifest.get('filterResources',{}):
                raise ValueError('Filter has no converted runtime: ' + key)
            elif kind == 'Movie':
                movie=identify_movie(self.root,key)
                manifest['movies'][key]={'url':self.pool(movie['path'])}
        for f in ep['characters'].values():
            for slot, uid in enumerate(f['Characters']):
                if not uid:
                    continue
                typ=(f.get('CharacterTypes') or [0]*7)[slot]
                source_skin=(f.get('SkinKeys') or [None]*7)[slot] or 'Normal'
                aid = actor_by_variant.get(json.dumps([typ,int(uid),source_skin],separators=(',',':')))
                if not aid:
                    if ((typ == 0 and str(uid) in self.pets) or (typ == 4 and uid == 152201)) and f['Scale'][slot] == 0:
                        manifest['actorVariants'][json.dumps([typ,int(uid),source_skin],separators=(',',':'))] = ''
                        continue
                    row = self.npcs.get(str(uid))
                    if row and not row[5] and float((f.get('Scale') or [0]*7)[slot]) == 0:
                        manifest['characters'][str(uid)] = {'assetId': '', 'displayName': self.locales['zh-CN'].get(row[2], row[2]), 'color': '#' + str(row[6]).lstrip('#')}
                        manifest['actorVariants'][json.dumps([typ,int(uid),source_skin],separators=(',',':'))]=''
                        continue
                    raise ValueError('No actor route: ' + str(uid))
                animation = (f.get('Motions') or [None]*7)[slot] or 'Idle_1'
                variant=json.dumps([typ,int(uid),source_skin],separators=(',',':'))
                default=native_skin_default(typ)
                skin = (f.get('Skins') or [None]*7)[slot] or manifest['actorSkinDefaults'].get(variant) or default
                requirements.append({'asset': aid, 'animation': animation, 'frameMotion':True,'characterType':typ, 'skin': skin, 'skinFallbacks':[default,'default']})
        self.portraits(ep, manifest)
        effective_voices = voices or (['kor', 'jpn'] if self.allow_unvoiced and manifest.get('audioLocales', {}).get('jpn') else (['kor'] if self.allow_unvoiced else []))
        category, ch, meta = self.meta[eid]
        entry = {'uid': int(eid), 'chapterUid': check['chapter'], 'title': meta['name'],
                 'titles': {k: v.get(meta.get('titleKey', ''), meta['name']) for k, v in self.locales.items()},
                 'chapterTitle': ch['name'], 'category': str(category['uid']), 'categoryTitle': category['name'],
                 'order': (ch.get('order') or 0)*1000 + (meta.get('order') or 0),
                 'languages': [{'story': lang, 'voice': voice} for lang, missing in check['missing_text'].items() if missing == 0 for voice in effective_voices],
                 'catalog': f'/data/entries/{eid}/catalog.json', 'manifest': f'/data/entries/{eid}/manifest.json'}
        listing = classify_story(category, ch, meta, self.locales)
        if not listing['listed']:
            raise ValueError('Episode is outside the story directory: ' + listing['reason'])
        entry.update({k:v for k,v in listing.items() if k not in ['listed','reason']})
        if not entry['languages']:
            raise ValueError('No complete language pair')
        player_catalog = {'chapters': [{'uid': check['chapter'], 'title': ch['name'], 'titleKey': ch.get('titleKey'), 'episodes': [
            {'uid': int(eid), 'title': meta['name'], 'titleKey': meta.get('titleKey'), 'order': meta.get('order', 0), 'languages': entry['languages']}]}]}
        write(self.out / entry['manifest'].lstrip('/'), manifest)
        write(self.out / entry['catalog'].lstrip('/'), player_catalog)
        self.chapter_episodes[check['chapter']][eid] = ep
        self.requirements[eid] = list({json.dumps(r, sort_keys=True): r for r in requirements}.values())
        return entry

    def portraits(self, ep, manifest):
        registry = {'units': {}, 'skins': {}}
        for uid in {int(e.get('Sender') or 0) for e in ep['events'].values()} - {0}:
            key = str(uid)
            row = self.heroes.get(key) or self.npcs.get(key)
            if not row:
                raise ValueError('Unsupported speaker portrait table: ' + key)
            hero = key in self.heroes
            defaults = [v for v in self.skins.values() if v['UnitUid'] == uid and v['IsDefault']]
            if len(defaults) > 1:
                raise ValueError('Ambiguous default portrait skin: ' + key)
            default = defaults[0] if defaults else None
            native_icon = row[16 if hero else 4]
            icon = (default.get('SkinIcon') if default else None) or native_icon
            if not icon:
                continue
            requested = {v for f in ep['characters'].values() for i, cid in enumerate(f['Characters']) if cid == uid for v in [(f.get('SkinKeys') or [None]*7)[i]] if v}
            selected_skins = [v for v in self.skins.values() if v['UnitUid'] == uid and (v['IsDefault'] or v['SkinKey'] in requested)]
            def export(name):
                address = 'assets/02.resources/addressableresources/rawsprites/dialogue/herohead/' + name.lower() + '.png'
                rows = {r['object_key']: r for r in self.heads[name.lower()] if address in [v.lower() for v in json.loads(r['containers'])]}
                if len(rows) != 1:
                    raise ValueError('Missing/ambiguous native history portrait: ' + name)
                r = next(iter(rows.values()))
                url = self.pool(self.output(r, '.png'))
                png = (self.out / url.lstrip('/')).read_bytes()
                if png[:8] != b'\x89PNG\r\n\x1a\n':
                    raise ValueError('Portrait export is not PNG: ' + name)
                width, height = struct.unpack('>II', png[16:24])
                manifest['ui'][r['object_key']] = {'url': url, 'name': name, 'objectKey': r['object_key'], 'width': width, 'height': height, 'border': [0, 0, 0, 0]}
                return r['object_key']
            sprite = export(icon)
            name_key = row[14 if hero else 2]
            registry['units'][key] = {'defaultSprite': sprite, 'defaultSkinUid': default['Uid'] if default else None, 'nameKey': name_key,
                'displayName': self.locales['zh-CN'].get(name_key, name_key), 'color': '#' + str(row[20 if hero else 6]).lstrip('#')}
            for skin in selected_skins:
                skin_icon = skin.get('SkinIcon') or native_icon
                try:
                    skin_sprite = export(skin_icon)
                except ValueError as exc:
                    if not skin.get('IsDefault') and str(exc).startswith('Missing/ambiguous native history portrait: '):
                        # Non-default story skin portrait absent from local dump; history-portraits.ts falls back to unit default.
                        self.missing_skin_portraits.append({'unitUid': uid, 'skinUid': skin['Uid'], 'skinKey': skin['SkinKey'], 'icon': skin_icon})
                        continue
                    raise
                registry['skins'][str(skin['Uid'])] = {'unitUid': uid, 'skinKey': skin['SkinKey'], 'sprite': skin_sprite}
        manifest['historyPortraits'] = registry

    def listing(self, eid):
        category, chapter, episode = self.meta[eid]
        return classify_story(category, chapter, episode, self.locales)

    def run(self, limit, retry_rejected=False):
        write(self.out / 'data/test-catalog.json', {'version': 1, 'generatedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'episodes': [], 'status': 'preparing'})
        self.common()
        self.chapter_episodes = collections.defaultdict(dict)
        self.excluded = []
        if self.allow_unvoiced:
            candidates = [(eid, c) for eid, c in self.checks.items() if c['missing_text'].get('zh-CN', 1) == 0 or c['passes_exports']['anyText_anyVoice'] or (self.recovered and self.recovered.complete_voices(eid) is not None)]
        else:
            candidates = [(eid, c) for eid, c in self.checks.items() if c['passes_exports']['anyText_anyVoice'] or self.recovered and self.recovered.complete_voices(eid) is not None]
        if retry_rejected:
            prior = read(self.out / 'audit/candidates.json')
            old_audit = read(self.out / 'audit/preparation.json')
            self.entries = [e for e in prior['episodes'] if self.listing(str(e['uid']))['listed']]
            self.assets = old_audit['assets']
            self.requirements = old_audit['requirements']
            self.missing_reactions = list(old_audit.get('missingReactions', []))
            self.voice_fallbacks = list(old_audit.get('voiceFallbacks', []))
            self.missing_skin_portraits = list(old_audit.get('missingSkinPortraits', []))
            for entry in self.entries:
                ch = entry['chapterUid']
                if ch not in self.chapter_episodes:
                    self.chapter_episodes[ch] = read(self.out / f'data/chapters/{ch}.json')['episodes']
            prepared_ids = {str(e['uid']) for e in self.entries}
            candidates = [(eid, c) for eid, c in candidates if eid not in prepared_ids]
        if limit:
            candidates = candidates[:limit]
        for i, (eid, c) in enumerate(candidates):
            listing = self.listing(eid)
            if not listing['listed']:
                self.excluded.append({'uid':int(eid), **listing})
                continue
            try:
                self.entries.append(self.episode(eid, c))
            except (ValueError, FileNotFoundError, KeyError, wave.Error) as exc:
                self.rejected.append({'uid': int(eid), 'reason': str(exc)})
            if (i+1) % 100 == 0:
                print(f'Processed {i+1}/{len(candidates)}; prepared {len(self.entries)}', flush=True)
        for uid, episodes in self.chapter_episodes.items():
            write(self.out / f'data/chapters/{uid}.json', {'ChapterUid': uid, 'episodes': episodes})
        # Costume collections are optional, but a catalog with real outfits must
        # bring its referenced media instead of being replaced by an empty stub.
        cast = {str(uid) for ep in self.chapter_episodes.values() for e in ep.values() for f in e['characters'].values() for uid in f['Characters'] if uid}
        for uid in cast:
            source = self.prepared / f'data/costumes/{uid}.json'
            target = self.out / f'data/costumes/{uid}.json'
            if source.is_file():
                catalog = read(source)
                if catalog.get('outfits'):
                    target.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(source, target)
                    queue = list(urls(catalog))
                    seen = set()
                    while queue:
                        url = queue.pop()
                        if url in seen: continue
                        seen.add(url)
                        rel = unquote(url).lstrip('/')
                        src, dst = self.prepared / rel, self.out / rel
                        if not src.is_file():
                            if retry_rejected and dst.is_file():
                                src = dst
                            else:
                                raise ValueError('Prepared costume dependency missing: ' + url)
                        if src != dst:
                            dst.parent.mkdir(parents=True, exist_ok=True)
                            shutil.copy2(src, dst)
                        if src.suffix == '.json': queue.extend(urls(read(src)))
                        elif src.suffix == '.atlas':
                            section = True
                            for raw in src.read_text('utf-8-sig').splitlines():
                                line = raw.strip()
                                if line and section and ':' not in line:
                                    queue.append(str(Path(url).parent / line).replace('\\', '/'))
                                section = not bool(line)
                    continue
            # A minimal empty catalog prevents lazy settings from issuing a spurious 404.
            write(target, {'unitUid': int(uid), 'names': {k: uid for k in self.locales}, 'outfits': [], 'ui': {}})
        report = {'version': 1, 'generatedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'episodes': self.entries,
                  'audit': {'candidates': len(candidates) + (len(prepared_ids) if retry_rejected else 0), 'prepared': len(self.entries), 'rejected': len(self.rejected), 'excluded': len(self.excluded)}}
        write(self.out / 'audit/candidates.json', report)
        write(self.out / 'audit/preparation.json', {'rejected': self.rejected, 'excluded': self.excluded, 'requirements': self.requirements, 'assets': self.assets, 'missingReactions': self.missing_reactions, 'voiceFallbacks': self.voice_fallbacks, 'missingVoices': self.missing_voices, 'missingAudio': self.missing_audio, 'missingSkinPortraits': self.missing_skin_portraits})
        write(self.out / 'audit/audio-identities.json',self.audio_identities)
        # Do not replace the public catalog: only the verifier can admit candidates.
        print('PREPARED', report['audit'], '->', self.out, flush=True)


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--research-root', required=True)
    ap.add_argument('--prepared-root', required=True, help='Existing prepared pack root containing data/ and media/')
    ap.add_argument('--output', required=True)
    ap.add_argument('--limit', type=int, default=0)
    ap.add_argument('--source-recovery', type=Path, help='Verified source recovery report; re-evaluate previously excluded episodes')
    ap.add_argument('--runtime-resources', type=Path, help='Private particle exporter output, checked by validate-runtime-effects.mjs')
    ap.add_argument('--retry-rejected', action='store_true', help='Retain prior prepared entries and retry rejections; inputs must be the SAME snapshot')
    ap.add_argument('--allow-unvoiced', action='store_true', help='Include zh-CN episodes even when voices or optional BGM/SFX clips are absent locally')
    args = ap.parse_args()
    Builder(args).run(args.limit, args.retry_rejected)
