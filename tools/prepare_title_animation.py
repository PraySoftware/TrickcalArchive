"""Export exact local Unity title clips; never accesses a device or product source.

Run: python tools/prepare_title_animation.py [--source-root ../TrickcalRevive]
Only writes docs/evidence/title-animation.json and public/data/title-animation.json.
"""
from pathlib import Path
import argparse
import os
import hashlib
import json
import sys
import zlib


ROOT = Path(__file__).resolve().parents[1]
ROOT_PATH = 'WindowDialogue/TitleText/TitleText'
BUNDLE = 'source/device/AssetBundles/Android/animation/windowdialogue_title'


def safe(value):
    if isinstance(value, dict):
        return {key: str(child) if key in ('m_PathID', 'path_id') else safe(child)
                for key, child in value.items()}
    if isinstance(value, list):
        return [safe(child) for child in value]
    return value


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source-root', type=Path, default=Path(os.environ.get('TRICKCAL_RESEARCH_ROOT', ROOT.parent / 'TrickcalRevive')))
    args = parser.parse_args()
    source = args.source_root.resolve()
    sys.path.insert(0, str(source / 'reports/story_research/python'))
    import UnityPy

    layout = json.loads((ROOT / 'public/data/ui-layout.json').read_text(encoding='utf-8'))
    animator = next(c for c in layout['components']
                    if c.get('path') == ROOT_PATH and c.get('className') == 'Animator')
    controller_key = animator['resolvedReferences']['/m_Controller']
    bundle_path = source / BUNDLE
    env = UnityPy.load(str(bundle_path))
    controllers = [o for o in env.objects if o.type.name == 'AnimatorController']
    if len(controllers) != 1:
        raise ValueError('Missing or ambiguous title AnimatorController')
    controller = controllers[0]
    actual_key = str(controller.assets_file.name) + ':' + str(controller.path_id)
    if actual_key.lower() != controller_key.lower():
        raise ValueError(f'Current prefab controller mismatch: {controller_key} != {actual_key}')
    controller_data = controller.read_typetree()
    objects = {o.path_id: o for o in env.objects}
    clips = []
    for pointer in controller_data['m_AnimationClips']:
        if pointer['m_FileID'] != 0:
            raise ValueError('Unexpected external title clip')
        obj = objects[pointer['m_PathID']]
        original = obj.read_typetree()
        muscle = original['m_MuscleClip']
        data = muscle['m_Clip']['data']
        streamed = data['m_StreamedClip']
        channels = (streamed['curveCount'] + streamed.get('discreteCurveCount', 0)
                    + data['m_DenseClip']['m_CurveCount']
                    + len(data['m_ConstantClip']['data']))
        bindings = original['m_ClipBindingConstant']
        pptr_keys = []
        for ref in bindings.get('pptrCurveMapping', []):
            if ref['m_PathID'] == 0:
                pptr_keys.append(None)
            elif ref['m_FileID'] == 0:
                pptr_keys.append(str(obj.assets_file.name) + ':' + str(ref['m_PathID']))
            else:
                external = obj.assets_file.externals[ref['m_FileID'] - 1].path
                pptr_keys.append(external.replace('\\', '/').split('/')[-1] + ':' + str(ref['m_PathID']))
        clips.append(dict(rootPath=ROOT_PATH, name=original['m_Name'],
                          objectKey=str(obj.assets_file.name) + ':' + str(obj.path_id),
                          sampleRate=original['m_SampleRate'],
                          duration=muscle['m_StopTime'] - muscle['m_StartTime'],
                          data=data, bindings=bindings, pptrKeys=pptr_keys,
                          events=original['m_Events'], channelCount=channels,
                          sourceClip=original))
    for name in ('Start', 'End'):
        clip = next(c for c in clips if c['name'] == name)
        if clip['channelCount'] != 63:
            raise ValueError(f'{name} channel count changed: {clip["channelCount"]}')
        if any(b['isPPtrCurve'] for b in clip['bindings']['genericBindings']):
            raise ValueError(f'{name} unexpectedly contains a sprite/PPtr curve; revise the evidence note')

    paths = {}
    for node in layout['nodes']:
        path = node['path']
        if path == ROOT_PATH or path.startswith(ROOT_PATH + '/'):
            relative = path[len(ROOT_PATH) + 1:] if path != ROOT_PATH else ''
            paths[str(zlib.crc32(relative.encode()) & 0xffffffff)] = path
    property_names = ['m_Alpha', 'm_IsActive', 'm_Enabled', 'IsFinished',
                      'm_fontColor.a', 'm_Color.r', 'm_Color.g', 'm_Color.b',
                      'm_Color.a', 'm_FillAmount', 'm_AnchoredPosition.x',
                      'm_AnchoredPosition.y', 'm_AnchoredPosition.z',
                      'm_SizeDelta.x', 'm_SizeDelta.y', 'm_maxVisibleCharacters',
                      'm_UVRect.x', 'm_UVRect.y', 'm_UVRect.width', 'm_UVRect.height']
    properties = {str(zlib.crc32(name.encode()) & 0xffffffff): name for name in property_names}
    result = dict(rootPath=ROOT_PATH, animations=clips,
                  source=dict(bundle=BUNDLE, bundleSha256=hashlib.sha256(bundle_path.read_bytes()).hexdigest(),
                              controllerObjectKey=actual_key, controllerPathId=str(controller.path_id),
                              controllerName=controller_data['m_Name'],
                              prefabBundle=layout.get('sourceBundle'), prefabSha256=layout.get('sha256'),
                              prefabSourceVersion=layout.get('sourceVersion'),
                              identityVerification='Exact controller object key matches the current prefab Animator external reference; no device access.'),
                  animator=animator, controller=controller_data,
                  bindingPaths=paths, bindingProperties=properties,
                  notes=['Raw compressed clip data, binding order, and all 63 scalar channels are preserved; no fitted or sampled replacement.',
                         'sourceClip retains the complete Unity AnimationClip typetree.',
                         'No m_Sprite/PPtr animated binding exists in Start or End; Image appearance includes fill and color channels.',
                         'Original local bundle hash is recorded; exact current prefab controller identity is checked, without claiming a fresh device hash.'])
    encoded = json.dumps(safe(result), ensure_ascii=False, separators=(',', ':'), allow_nan=False)
    for relative in ('docs/evidence/title-animation.json', 'public/data/title-animation.json'):
        destination = ROOT / relative
        if destination.exists():
            if destination.read_text(encoding='utf-8') == encoded:
                continue
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_text(encoded, encoding='utf-8')
    print('Exported title clips:', ', '.join(f'{c["name"]}={c["duration"]:.9g}s/{c["channelCount"]} channels' for c in clips))


if __name__ == '__main__':
    main()
