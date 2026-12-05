"""Export version-verified dialogue popup prefabs without mutating the main manifest."""
from pathlib import Path
import hashlib
import sys
from prepare_assets import Preparer, ROOT, read_json, write_json, ref_key, unity_key


def prepare():
    p = Preparer(incremental=True)
    transition_mode = '--transitions' in sys.argv
    target = ROOT / ('public/data/transitions.json' if transition_mode else 'public/data/popups.json')
    output = read_json(target) if target.exists() else dict(ui={}, layouts={}, bundles=p.bundles, unresolved=[])
    output['bundles'].update(p.bundles)
    names = [arg for arg in sys.argv[1:] if not arg.startswith('--')]
    for name in names or ['popupdialoguelog', 'popupdialoguesetting', 'popupdialogueskip', 'popupdialogueend', 'popupdialoguenext', 'dialoguebranchslotnormal', 'dialoguelogslot']:
        folder = 'slots' if not name.startswith('popup') else 'popup'
        source = 'source/device/AssetBundles/Android/prefab/' + ('prefabdialogueresources/transition' if transition_mode else folder) + '/' + name
        env = p.environment(source)
        objects = list(env.objects)
        scripts = {str(o.path_id): o.read_typetree().get('m_ClassName') for o in objects if o.type.name == 'MonoScript'}
        trees = {str(o.path_id): dict(type=o.type.name, data=o.read_typetree(), obj=o) for o in objects if o.type.name in ['RectTransform', 'Transform', 'GameObject', 'MonoBehaviour', 'CanvasGroup', 'Animator']}
        transforms = {pid: e['data'] for pid, e in trees.items() if e['type'] in ['RectTransform', 'Transform']}
        go_transform = {str(t['m_GameObject']['m_PathID']): pid for pid, t in transforms.items()}

        def path(gid):
            tree = trees[str(gid)]['data']
            t = transforms.get(go_transform.get(str(gid)), {})
            parent = transforms.get(str(t.get('m_Father', {}).get('m_PathID', 0)))
            return (path(parent['m_GameObject']['m_PathID']) + '/' if parent else '') + tree['m_Name']

        layout = dict(nodes=[], images=[], texts=[], components=[], source=source)
        for pid, entry in trees.items():
            tree, obj = entry['data'], entry['obj']
            if entry['type'] == 'GameObject':
                layout['nodes'].append(dict(path=path(pid), gameObjectId=pid, active=bool(tree.get('m_IsActive')), transform=transforms.get(go_transform.get(pid), {}), components=[str(x['component']['m_PathID']) for x in tree.get('m_Component', [])]))
            elif entry['type'] == 'Animator':
                key = ref_key(obj.assets_file, tree['m_Controller'])
                if key:
                    controller = p.object(p.by_key(key))
                    if transition_mode:
                        layout['animatorController'] = controller.read_typetree()
                    for pointer in controller.read_typetree().get('m_AnimationClips', []):
                        clip_key = ref_key(controller.assets_file, pointer)
                        clip_obj = p.object(p.by_key(clip_key))
                        clip = clip_obj.read_typetree()
                        pptr_keys = []
                        for pointer in clip.get('m_ClipBindingConstant', {}).get('pptrCurveMapping', []):
                            sprite_key = ref_key(clip_obj.assets_file, pointer)
                            pptr_keys.append(sprite_key)
                            if sprite_key and sprite_key not in output['ui']:
                                row = p.by_key(sprite_key)
                                data = p.object(row).read()
                                url = p.export(row, 'ui/popups', filename=hashlib.sha256(sprite_key.encode()).hexdigest()[:12] + '.png', suffix='.png')
                                border = data.m_Border
                                output['ui'][sprite_key] = dict(url=url, width=data.m_Rect.width, height=data.m_Rect.height, border=[border.x,border.y,border.z,border.w], objectKey=unity_key(p.object(row)), name=row['name'])
                        muscle = clip.get('m_MuscleClip', {})
                        layout.setdefault('animations', []).append(dict(rootPath=path(tree['m_GameObject']['m_PathID']), name=clip['m_Name'], objectKey=clip_key,
                            sampleRate=clip.get('m_SampleRate'), duration=muscle.get('m_StopTime', 1)-muscle.get('m_StartTime', 0),
                            data=muscle.get('m_Clip', {}).get('data'), bindings=clip.get('m_ClipBindingConstant'), pptrKeys=pptr_keys, events=clip.get('m_Events')))
            elif entry['type'] == 'MonoBehaviour':
                node_path = path(tree['m_GameObject']['m_PathID'])
                layout['components'].append(dict(path=node_path, componentId=pid, className=scripts.get(str(tree.get('m_Script', {}).get('m_PathID'))), data=tree))
                key = ref_key(obj.assets_file, tree.get('m_Sprite', {}))
                if key:
                    try:
                        row = p.by_key(key)
                        data = p.object(row).read()
                        url = p.export(row, 'ui/popups', filename=hashlib.sha256(key.encode()).hexdigest()[:12] + '.png', suffix='.png')
                        b = data.m_Border
                        output['ui'][key] = dict(url=url, width=data.m_Rect.width, height=data.m_Rect.height, border=[b.x,b.y,b.z,b.w], objectKey=unity_key(p.object(row)), name=row['name'])
                        layout['images'].append(dict(path=node_path, componentId=pid, image=tree, spriteKey=key, spriteName=row['name']))
                    except Exception as exc:
                        output['unresolved'].append(dict(prefab=name, path=node_path, resource=key, error=str(exc)))
                if 'm_fontAsset' in tree:
                    layout['texts'].append(dict(path=node_path, componentId=pid, style=tree, fontKey=ref_key(obj.assets_file, tree['m_fontAsset']), materialKey=ref_key(obj.assets_file, tree.get('m_sharedMaterial', {}))))
        output['layouts'][name] = layout
        print(name, len(layout['nodes']), 'nodes', flush=True)
    output['bundles'].update(p.bundles)
    write_json(target, output)
    write_json(ROOT / ('docs/evidence/transition-manifest.json' if transition_mode else 'docs/evidence/popup-manifest.json'), dict(bundles=output['bundles'], unresolved=output['unresolved'], prefabs={k:dict(nodes=len(v['nodes']), images=len(v['images'])) for k,v in output['layouts'].items()}))
    print('Exported', len(output['layouts']), 'prefabs;', len(output['ui']), 'sprites;', len(output['unresolved']), 'unresolved')


if __name__ == '__main__':
    prepare()
