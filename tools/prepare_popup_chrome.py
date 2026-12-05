"""Extract the exact current APK popup dim; reads device APK hash only, no UI input."""
import hashlib
import subprocess
import zipfile
import struct
from prepare_assets import Preparer, ROOT, CURRENT, ADB, SERIAL, read_json, write_json, unity_key, ref_key, digest


def main():
    apk = CURRENT / 'base-1.7.0.apk'
    paths = subprocess.check_output([str(ADB), '-s', SERIAL, 'shell', 'pm', 'path', 'com.bilibili.trickcalcn'], text=True).splitlines()
    device_apk = next(line.removeprefix('package:') for line in paths if line.endswith('/base.apk'))
    remote_hash = subprocess.check_output([str(ADB), '-s', SERIAL, 'shell', 'sha256sum', device_apk], text=True).split()[0]
    if remote_hash != digest(apk):
        raise ValueError('Current installed APK differs from the acquired 1.7.0 APK; refusing old dim metadata')
    with zipfile.ZipFile(apk) as archive:
        raw = archive.read('assets/bin/Data/level0')
        script_entries = sorted([n for n in archive.namelist() if n.startswith('assets/bin/Data/globalgamemanagers.assets.split')], key=lambda n: int(n.rsplit('split', 1)[1]))
        script_raw = b''.join(archive.read(n) for n in script_entries)
    p = Preparer(incremental=True)
    source = 'source/device/AssetBundles/Android/prefab/window/windowdialogue'
    p.bundles.pop(source, None)
    p.verify_bundle(source)
    sample_env = p.environment(source)
    scripts = {unity_key(o): o.read_typetree().get('m_ClassName') for o in sample_env.objects if o.type.name == 'MonoScript'}
    types = {}
    for obj in sample_env.objects:
        if obj.type.name == 'MonoBehaviour':
            tree = obj.read_typetree()
            name = scripts.get(ref_key(obj.assets_file, tree.get('m_Script', {})))
            if name in ['Image', 'Button']:
                types[name] = obj.serialized_type.node
    import UnityPy
    env = UnityPy.load(raw)
    script_env = UnityPy.load(script_raw)
    apk_scripts = {o.path_id: o.read_typetree() for o in script_env.objects if o.type.name == 'MonoScript'}
    objects = {o.path_id: o for o in env.objects}
    gos = {o.path_id: o.read_typetree() for o in env.objects if o.type.name == 'GameObject'}
    transforms = {o.path_id: o.read_typetree() for o in env.objects if o.type.name in ['RectTransform', 'Transform']}
    go_transform = {v['m_GameObject']['m_PathID']: k for k, v in transforms.items()}

    def path(gid):
        t = transforms.get(go_transform.get(gid), {})
        parent = transforms.get(t.get('m_Father', {}).get('m_PathID'))
        return (path(parent['m_GameObject']['m_PathID']) + '/' if parent else '') + gos[gid]['m_Name']

    target = 'DontDestroy/Common Popup Canvas/PopupRoot/Dim'
    matching = [gid for gid in gos if path(gid) == target]
    if len(matching) != 1:
        raise ValueError('Missing/ambiguous original PopupRoot/Dim')
    gid = matching[0]
    components = []
    for pointer in gos[gid]['m_Component']:
        obj = objects[pointer['component']['m_PathID']]
        if obj.type.name == 'MonoBehaviour':
            decoded = []
            for name, nodes in types.items():
                try:
                    decoded.append(dict(className=name, componentId=str(obj.path_id), data=obj.read_typetree(nodes=nodes)))
                except (ValueError, EOFError):
                    pass
            if len(decoded) != 1:
                raise ValueError('Dim MonoBehaviour did not match one exact complete current type layout')
            components.extend(decoded)
        else:
            components.append(dict(className=obj.type.name, componentId=str(obj.path_id), data=obj.read_typetree()))
    image = next(c['data'] for c in components if c['className'] == 'Image')
    if image['m_Sprite']['m_PathID'] or image['m_Material']['m_PathID']:
        raise ValueError('Dim now requires a real Sprite/material extraction')
    close_gid = next(g for g in gos if path(g) == 'DontDestroy/Common Popup Canvas/PopupRoot/InvisibleButton')
    close_components = []
    for pointer in gos[close_gid]['m_Component']:
        obj = objects[pointer['component']['m_PathID']]
        if obj.type.name == 'MonoBehaviour':
            header = obj.read_typetree(check_read=False)
            kind = apk_scripts[header['m_Script']['m_PathID']]['m_ClassName']
            if kind not in types:
                raise ValueError('Unprepared original InvisibleButton component: ' + kind)
            close_components.append(dict(className=kind, componentId=str(obj.path_id), data=obj.read_typetree(nodes=types[kind])))
        else:
            close_components.append(dict(className=obj.type.name, componentId=str(obj.path_id), data=obj.read_typetree()))
    canvas_gid = next(g for g in gos if path(g) == 'DontDestroy/Common Popup Canvas')
    canvas_components = []
    for pointer in gos[canvas_gid]['m_Component']:
        obj = objects[pointer['component']['m_PathID']]
        if obj.type.name == 'MonoBehaviour':
            header = obj.read_typetree(check_read=False)
            kind = apk_scripts[header['m_Script']['m_PathID']]['m_ClassName']
            tree = dict(header)
            if kind == 'CanvasScaler':
                body = obj.get_raw_data()
                if len(body) != 80:
                    raise ValueError('CanvasScaler serialized schema changed')
                mode, ppu, scale, rw, rh, match_mode, match, physical, dpi, default_dpi, dynamic, preset = struct.unpack_from('<iff f f i f i f f f i', body, 32)
                tree.update(m_UiScaleMode=mode, m_ReferencePixelsPerUnit=ppu, m_ScaleFactor=scale, m_ReferenceResolution=dict(x=rw, y=rh),
                            m_ScreenMatchMode=match_mode, m_MatchWidthOrHeight=match, m_PhysicalUnit=physical,
                            m_FallbackScreenDPI=dpi, m_DefaultSpriteDPI=default_dpi, m_DynamicPixelsPerUnit=dynamic, m_PresetInfoIsWorld=preset)
            canvas_components.append(dict(className=kind, componentId=str(obj.path_id), data=tree))
        else:
            canvas_components.append(dict(className=obj.type.name, componentId=str(obj.path_id), data=obj.read_typetree()))
    canvas = next(c['data'] for c in canvas_components if c['className'] == 'Canvas')
    camera = objects[canvas['m_Camera']['m_PathID']].read_typetree()
    camera_gid = camera['m_GameObject']['m_PathID']
    record = dict(path=target, gameObjectId=str(gid), components=components, color=image['m_Color'],
                  backgroundClick=dict(path=path(close_gid), gameObjectId=str(close_gid), components=close_components,
                      binding='PopupMgr.Init binds InvisibleButton.onClick to <Init>b__912_0@0x71201f8, which invokes OnClickEscape@0x711d6f4.',
                      policy='Select highest active popup excluding CloseType1. CloseType2 consumes without closing. CloseType0 calls virtual OnPrevBtnClick; if false calls virtual Close(false). Base OnPrevBtnClick returns false.',
                      closeType0=['PopupDialogueLog', 'PopupDialogueSetting', 'PopupDialogueSkip'], closeType2=['PopupDialogueEnd', 'PopupDialogueNext'],
                      sounds='No ButtonExtend component on InvisibleButton, so no default pointer Down/Up sounds from it; a successful close plays PopupBase close sound.'),
                  canvas=dict(path=path(canvas_gid), components=canvas_components, camera=camera, cameraTransform=transforms[go_transform[camera_gid]],
                              popupRootTransform=transforms[go_transform[next(g for g in gos if path(g) == 'DontDestroy/Common Popup Canvas/PopupRoot')]],
                              notes=['Source canvas RenderMode1 is ScreenSpaceCamera, camera orthographic size5, origin centered at camera x/y0; serialized canvas rect size/scale zero is engine-driven, not the runtime dimensions.',
                                     'CanvasScaler ScaleWithScreenSize, reference2560x1440, ScreenMatchMode Expand. Native popup Type4 uses rect.height in logical canvas units plus Screen.height in pixels, without dividing Screen.height by Canvas.scaleFactor.',
                                     'Type4 initial assignment is anchoredPosition, not absolute world position; subsequent DOLocalMove targets the saved local position. Native runtime camera/scaler overrides have not been sampled here.']),
                  source=dict(apk=str(apk), apkSha256=remote_hash, entry='assets/bin/Data/level0', entrySha256=hashlib.sha256(raw).hexdigest(),
                              imageTypeTreeSource=source, imageTypeTreeBundleSha256=p.bundles[source]['deviceSha256']),
                  native=dict(init='PopupMgr.Init@0x711c3f4 finds Common Popup Canvas/PopupRoot then Dim',
                              update='PopupMgr.UpdateDimAndIndicator@0x711c744 chooses highest active UseDim popup; immediately activates one shared Dim and moves its sibling directly before that popup. When absent immediately deactivates Dim.',
                              appearance='No Animator/CanvasGroup on Dim; manager branch contains SetActive and SetSiblingIndex, no fade tween or blur material.',
                              material='Null Sprite and null Material: Unity Image renders its default white quad tinted exact source color. No replacement bitmap is needed.',
                              tint='black alpha100/255, raw float .3921568691730499; separate NetworkIndicator Dim is alpha128/255 and must not be confused.'))
    write_json(ROOT / 'public/data/ui-popup-chrome.json', record)
    write_json(ROOT / 'docs/evidence/ui-popup-chrome.json', record)
    print('PREPARED exact current popup Dim', record['color'], len(components), 'components')


if __name__ == '__main__':
    main()
