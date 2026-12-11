"""Restore a missing wardrobe entry from a matching prepared export and existing release media."""
import argparse
import json
import os
from pathlib import Path
from urllib.parse import unquote

from prepare_assets import digest, read_json


def restore(prepared, research, pack, cache, output, skin_uid):
    decoded = research / 'reports/story_research/device_current/decoded'
    tables = {name: decoded / subdir / (name + '.json.gz') for name, subdir in
              [('AllSkinInfo', 'normalized'), ('SkinItem', 'tables'), ('HeroAffinityReaction', 'tables')]}
    receipt = read_json(prepared / 'docs/evidence/costumes.json')
    if receipt['sourceTables'] != {name: digest(file) for name, file in tables.items()}:
        raise ValueError('Prepared wardrobe and requested native tables differ')
    skins = read_json(tables['AllSkinInfo'])
    skin = skins[str(skin_uid)]
    if not (skin['Active'] and skin['IsEquippable']):
        raise ValueError(f'Skin {skin_uid} is inactive or unequippable')
    unit = skin['UnitUid']
    rel = Path(f'data/costumes/{unit}.json')
    previous = read_json(prepared / 'public' / rel)
    catalog = read_json(pack / rel)
    if previous['unitUid'] != unit or catalog['unitUid'] != unit or skin_uid not in receipt['units'][str(unit)]['outfits']:
        raise ValueError('Catalog unit or recorded skin identity differs')
    outfit, = [item for item in previous['outfits'] if item['uid'] == skin_uid]
    if (outfit['skinKey'], outfit['spineSkin'], outfit['isDefault']) != (skin['SkinKey'], skin['SpineStandingSkinName'], skin['IsDefault']):
        raise ValueError('Prepared standing skin differs from native record')
    # This recovery path only handles existing media. Effect definitions have additional dependencies.
    if outfit['effects']:
        raise ValueError('Use prepare_costumes.py for outfits with effect definitions')
    assets = {a['url']: a for a in receipt['assets']}
    checked = set()

    def verify_media(url):
        relpath = Path(unquote(url.removeprefix('/')))
        if not url.startswith('/media/') or '..' in relpath.parts or relpath.is_absolute():
            raise ValueError('Invalid costume media path: ' + url)
        prepared_sha = assets[url]['sha256']
        if digest(prepared / 'public' / relpath) != prepared_sha:
            raise ValueError('Prepared asset differs from receipt: ' + url)
        expected = prepared_sha
        if relpath.suffix == '.wav' and not (pack / relpath).is_file():
            relpath = relpath.with_suffix('.mp3')
            expected = digest(cache / (prepared_sha + '.mp3'))
        if digest(pack / relpath) != expected:
            raise ValueError('Release asset differs from verified source: ' + str(relpath))
        checked.add(relpath)
        return '/' + relpath.as_posix()

    verify_media(outfit['actor']['skeletonUrl'])
    atlas = outfit['actor']['atlasUrl']
    verify_media(atlas)
    lines = (prepared / 'public' / unquote(atlas.lstrip('/'))).read_text('utf-8-sig').splitlines()
    new_page = True
    for line in lines:
        if new_page and line.strip():
            verify_media(atlas.rsplit('/', 1)[0] + '/' + line.strip())
        new_page = not line.strip()
    portrait = previous['ui'][outfit['portrait']]
    verify_media(portrait['url'])
    for voices in outfit['audio'].values():
        for key, url in voices.items():
            voices[key] = verify_media(url)

    matching = [o for o in catalog['outfits'] if o['uid'] == skin_uid]
    if matching and (matching != [outfit] or catalog['ui'].get(outfit['portrait']) != portrait):
        raise ValueError('Release already contains different data for this outfit')
    if not matching:
        catalog['outfits'].append(outfit)
        catalog['outfits'].sort(key=lambda o: (skins[str(o['uid'])]['SortingOrder'], o['uid']))
    catalog['ui'][outfit['portrait']] = portrait
    target = output / rel
    target.parent.mkdir(parents=True, exist_ok=True)
    temp = target.with_suffix('.tmp')
    temp.write_text(json.dumps(catalog, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    os.replace(temp, target)
    print(f'{target}: restored {skin_uid}, verified {len(checked)} existing media files')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    for name in ['prepared', 'research', 'pack', 'mp3-cache', 'output']:
        ap.add_argument('--' + name, type=Path, required=True)
    ap.add_argument('--skin', type=int, required=True)
    args = ap.parse_args()
    restore(args.prepared, args.research, args.pack, args.mp3_cache, args.output, args.skin)
