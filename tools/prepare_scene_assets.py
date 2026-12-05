import os
"""Copy original game particle sprites from the existing read-only reference export."""
from pathlib import Path
import hashlib
import json
import shutil

ROOT = Path(__file__).resolve().parents[1]
REFERENCE = (Path(os.environ.get('TRICKCAL_STORY_ROOT', '../TrickcalStoryteller')).resolve() / 'public')

def main():
    popup = json.loads((REFERENCE/'data/filters/PopupCommonEffect.runtime.json').read_text(encoding='utf8'))
    names = {'FX_IN_Roseleaf_Green':'leaf.png', 'FX_IN_SimpleFlash_Yellow':'flash.png',
             'FX_IN_Flare_Line_01':'flare.png'}
    records = [(v['name'], v['url'], names[v['name']]) for v in popup['sprites'].values() if v['name'] in names]
    records.append(('FX_IN_Glow', '/media/filters/FX_IN_Glow_3880845339072772296.png', 'glow.png'))
    evidence = []
    for name, url, filename in records:
        source = REFERENCE/url.lstrip('/')
        target = ROOT/'public/assets/ambient'/filename
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
        evidence.append({'name': name, 'url':'/assets/ambient/'+filename,
                         'source':str(source), 'sha256':hashlib.sha256(source.read_bytes()).hexdigest()})
    (ROOT/'docs/scene-effects-assets.json').write_text(json.dumps({
        'textures': evidence,
        'motion':'Original game textures; new per-scene ambient arrangements for this player, not original Unity trajectories.'
    }, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
    print('Prepared', len(records), 'original particle textures')

if __name__ == '__main__':
    main()
