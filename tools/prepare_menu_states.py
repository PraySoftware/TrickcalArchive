"""Export exact OFF-state menu art referenced by the original runtime."""
from prepare_assets import Preparer, ROOT, read_json, write_json, unity_key

p = Preparer(incremental=True)
sprites = {}
for name, path_id in [('Dialogue_Button_Default2',1245076889660871372),('Dialogue_Icon_Interaction2',5523387158243117319),('Dialogue_Icon_Skin2',-4071888679342311398)]:
    key = 'CAB-4a9e84cf94f7e52d170cf3d5e37140fa:' + str(path_id)
    row = p.by_key(key)
    if row['name'] != name:
        raise ValueError('Menu state identity mismatch')
    data = p.object(row).read()
    url = p.export(row, 'ui/menu', filename=name + '.png', suffix='.png')
    b = data.m_Border
    info = dict(url=url, width=data.m_Rect.width, height=data.m_Rect.height, border=[b.x,b.y,b.z,b.w], objectKey=unity_key(p.object(row)), name=name)
    sprites[name] = info
    sprites[key] = info
manifest = read_json(ROOT / 'public/data/manifest.json')
manifest['ui'].update(sprites)
write_json(ROOT / 'public/data/manifest.json', manifest)
write_json(ROOT / 'public/data/runtime-menu.json', dict(ui=sprites))
write_json(ROOT / 'docs/evidence/runtime-menu.json', dict(ui=sprites,bundles=p.bundles))
print('Exported three verified menu state sprites')
