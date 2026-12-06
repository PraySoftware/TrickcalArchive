"""Exact captured native dialogue-voice and Unity AudioClip identity selection."""
from functools import lru_cache
import hashlib
import json
from pathlib import Path, PurePosixPath
import sys

PREFIX = 'assets/02.resources/addressableresources/'


def native_dialogue_voice_path(event, heroes, npcs, language='kor'):
    sender, voice = event.get('Sender'), event.get('Voice')
    if not isinstance(sender, int) or sender < 1 or not isinstance(voice, str) or not voice.strip():
        return None
    if str(sender) in heroes:
        hero = heroes[str(sender)]
        if len(hero) <= 32:
            raise ValueError('HeroInfo ResourceName column unavailable: ' + str(sender))
        path = 'Audio/Voice/Hero/' + (hero[32] or '') + '/' + voice
    elif str(sender) in npcs:
        path = 'Audio/Voice/NPC/' + voice
    else:
        return None
    if language not in ('jpn', 'kor', 'original'):
        raise ValueError('Unknown native audio language: ' + str(language))
    return path if language == 'original' else path.replace('Audio/', 'Audio/' + language.upper() + '/')


def narrow_audio_rows(rows, roots, kind):
    """Restrict audio candidates to the event's resolved source roots.

    A story reference resolves to source roots first; a same-named clip in another
    bundle is not a native candidate. SFX keeps the scenario bundle when the
    resolution contains both scenario and general roots.
    """
    wanted = {str(root).lower() for root in roots}
    rows = [row for row in rows if row['source'].removeprefix('source/device/AssetBundles/Android/').lower() in wanted]
    if kind == 'SFX' and any('/sfx/scenario/' in row['source'] for row in rows):
        rows = [row for row in rows if '/sfx/scenario/' in row['source']]
    return rows


def select_audio_identity(rows, logical_path, bundle_metadata=None):
    """Select the native AudioClip from an already version-checked resource inventory.

    Unity LoadAsset receives Path.GetFileName(logical_path), not the full path.
    The full path first identifies the correct bundle. On collisions, original
    m_Container/PPtr/type metadata is required; source-list order never decides.
    """
    def containers(row):
        value = row['containers']
        return json.loads(value) if isinstance(value, str) else value

    requested = logical_path.replace('\\', '/').lower()
    target = PREFIX + requested
    rows = [dict(row) for row in rows if dict(row).get('type', 'AudioClip') == 'AudioClip']
    exact = {row['object_key']: row for row in rows if any(
        container.replace('\\', '/').lower() == target or
        str(PurePosixPath(container.replace('\\', '/')).with_suffix('')).lower() == target
        for container in containers(row))}
    if not exact:
        raise ValueError('Missing exact audio path: ' + logical_path)
    sources = {row['source'] for row in exact.values()}
    if len(sources) != 1:
        raise ValueError('Ambiguous native audio bundle: ' + logical_path)
    source = next(iter(sources))
    if len(exact) == 1 and bundle_metadata is None:
        return next(iter(exact.values()))
    if not bundle_metadata:
        raise ValueError('Original bundle m_Container/type/flags required for audio collision: ' + logical_path)
    if bundle_metadata.get('_source', source) != source:
        raise ValueError('Audio bundle metadata source mismatch')
    entries = sorted(bundle_metadata['m_Container'], key=lambda entry: entry[0].encode('utf-8'))
    flags = int(bundle_metadata['m_PathFlags'])
    name = PurePosixPath(requested).name
    # NormalizeAssetKey @0x9a1afc: full path, extensionless filename, then filename.
    selected = [entry for entry in entries if entry[0] == name]
    if not selected and flags & 1:
        selected = [entry for entry in entries if PurePosixPath(entry[0]).stem == name]
    if not selected and flags & 2:
        selected = [entry for entry in entries if PurePosixPath(entry[0]).name == name]
    available = {}
    for row in rows:
        if row['source'] != source:
            continue
        try:
            pid = int(row['object_key'].rsplit(':', 1)[1])
        except (ValueError, IndexError):
            continue
        available.setdefault(pid, []).append(row)
    for container, info in selected:
        pointer = info['asset']
        if pointer['m_FileID'] != 0:
            raise ValueError('External native AudioClip pointer requires serialized-file resolution: ' + container)
        pid = int(pointer['m_PathID'])
        native_type = bundle_metadata.get('_types', {}).get(str(pid))
        if native_type is None:
            raise ValueError('Native asset type unavailable: ' + container)
        if native_type != 'AudioClip':
            continue
        candidates = [row for row in available.get(pid, []) if container in containers(row)]
        if len(candidates) != 1:
            raise ValueError('Missing/ambiguous native-selected AudioClip export: ' + container)
        # First type-compatible node; Unity FirstMatchingType @0x9ab5cc breaks here.
        return candidates[0]
    raise ValueError('Native filename lookup has no AudioClip with captured flags: ' + logical_path)


@lru_cache(maxsize=128)
def load_audio_bundle_metadata(research_root, source):
    """Read exact local bundle metadata once; no device, network or bundle changes."""
    root = Path(research_root).resolve()
    path = (root / source).resolve()
    if root not in path.parents or not path.is_file():
        raise ValueError('Missing exact audio bundle: ' + source)
    dependency = str(root / 'reports/story_research/python')
    if dependency not in sys.path:
        sys.path.insert(0, dependency)
    import UnityPy
    environment = UnityPy.load(str(path))
    readers = [obj for obj in environment.objects if obj.type.name == 'AssetBundle']
    if len(readers) != 1:
        raise ValueError('Ambiguous/missing native AssetBundle metadata: ' + source)
    reader = readers[0]
    metadata = reader.read_typetree()
    metadata['_types'] = {str(pid): obj.type.name for pid, obj in reader.assets_file.objects.items()}
    metadata['_source'] = source
    metadata['_sha256'] = hashlib.sha256(path.read_bytes()).hexdigest()
    return metadata
