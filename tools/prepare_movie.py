"""Identify native Dialogue movie files without device access or resource aliases."""
from pathlib import Path
import hashlib


def identify_movie(research_root, key):
    if not isinstance(key, str) or not key or any(value in key for value in ('/', '\\', ':', '..', '\0')):
        raise ValueError('Invalid native movie key: ' + str(key))
    root = Path(research_root).resolve()
    # DialogueMovieController.GetLocalMoviePath 0x6a36d50, literal0xfbb3568.
    relative = Path('source/device/AssetBundles/Android/Movies/Dialogue') / (key + '.mp4')
    path = (root / relative).resolve()
    if root not in path.parents or not path.is_file():
        exported = sorted((root / 'assets/video').rglob(f'{key}__*.mp4')) if (root / 'assets/video').is_dir() else []
        if len(exported) == 1 and exported[0].is_file():
            path = exported[0].resolve()
            relative = path.relative_to(root)
        else:
            raise ValueError('Missing exact native Dialogue movie: ' + key)
    content = path.read_bytes()
    if len(content) < 12 or content[4:8] != b'ftyp':
        raise ValueError('Invalid MP4 container: ' + key)
    return {'path': path, 'source': relative.as_posix(), 'sha256': hashlib.sha256(content).hexdigest(), 'bytes': len(content)}
