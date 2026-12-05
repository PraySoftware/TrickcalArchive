"""Prepare exact chapter-speaker history portraits through the native HeroHead route."""
import json
from prepare_assets import Preparer, ROOT, CURRENT, read_json, write_json, unity_key, digest


def exact_hero_head(rows, icon):
    address = 'assets/02.resources/addressableresources/rawsprites/dialogue/herohead/' + icon.lower() + '.png'
    matches = [r for r in rows if address in [s.lower() for s in json.loads(r['containers'])]]
    identities = {r['object_key']: r for r in matches}
    if len(identities) != 1:
        raise ValueError(('missing' if not identities else 'ambiguous') + ' exact history portrait address: ' + address)
    return next(iter(identities.values()))


def main():
    p = Preparer(incremental=True)
    chapter = read_json(ROOT / 'public/data/chapters/101001.json')
    heroes = read_json(CURRENT / 'decoded/tables/HeroInfo.json.gz')
    npcs = read_json(CURRENT / 'decoded/tables/NPCInfo.json.gz')
    skins = read_json(CURRENT / 'decoded/normalized/AllSkinInfo.json.gz')
    locale = read_json(ROOT / 'public/data/locales/zh-CN.json')
    sender_ids = sorted({event['Sender'] for episode in chapter['episodes'].values() for event in episode['events'].values() if event['Sender'] > 0})
    registry = dict(units={}, skins={})
    assets, unresolved, sources, sprites = [], [], set(), {}

    def export(icon):
        if icon in sprites:
            return sprites[icon]
        row = exact_hero_head(p.rows("select * from resources where type='Sprite' and name=?", (icon,)), icon)
        if row['source'] not in sources:
            p.bundles.pop(row['source'], None)
            p.verify_bundle(row['source'])
            sources.add(row['source'])
        url = p.export(row, 'ui/history', filename=icon + '.png', suffix='.png')
        obj = p.object(row)
        sprite = obj.read()
        border = sprite.m_Border
        key = unity_key(obj)
        info = dict(url=url, objectKey=key, name=icon, width=sprite.m_Rect.width, height=sprite.m_Rect.height,
                    border=[border.x, border.y, border.z, border.w], pivot=dict(x=sprite.m_Pivot.x, y=sprite.m_Pivot.y))
        sprites[icon] = dict(key=key, info=info, oldKey=row['object_key'])
        assets.append(dict(iconName=icon, spriteKey=key, url=url, source=row['source'], sourceSha256=p.bundles[row['source']]['deviceSha256'],
                           containers=json.loads(row['containers']), pngSha256=digest(ROOT / 'public' / url.lstrip('/'))))
        return sprites[icon]

    for uid in sender_ids:
        key = str(uid)
        table, index = ('HeroInfo', 16) if key in heroes else ('NPCInfo', 4)
        row = heroes.get(key) if table == 'HeroInfo' else npcs.get(key)
        if row is None:
            unresolved.append(dict(sender=uid, reason='No UnitInfo row: separate Monster/Pet routing required; no substitute portrait.'))
            continue
        icon = row[index]
        name_index = 14 if table == 'HeroInfo' else 2
        name_key = row[name_index]
        defaults = [s for s in skins.values() if s['UnitUid'] == uid and s['IsDefault']]
        if len(defaults) > 1:
            raise ValueError('Ambiguous default SkinInfo for sender ' + key)
        default_skin = defaults[0] if defaults else None
        selected_icon = (default_skin.get('SkinIcon') if default_skin else None) or icon
        try:
            exported = export(selected_icon)
            registry['units'][key] = dict(defaultSprite=exported['key'], iconName=icon, defaultIconName=selected_icon, sourceTable=table,
                iconFieldIndex=index, displayName=locale.get(name_key, name_key), nameKey=name_key, nameFieldIndex=name_index,
                color='#' + str(row[20 if table == 'HeroInfo' else 6]).lstrip('#'), colorFieldIndex=20 if table == 'HeroInfo' else 6,
                defaultSkinUid=default_skin['Uid'] if default_skin else None)
            if default_skin:
                registry['skins'][str(default_skin['Uid'])] = dict(sprite=exported['key'], skinKey=default_skin['SkinKey'], unitUid=uid, iconName=selected_icon)
        except ValueError as error:
            unresolved.append(dict(sender=uid, iconName=selected_icon, message=str(error)))
    result = dict(schemaVersion=1, chapterUid=101001, registry=registry, assets=assets, unresolved=unresolved,
        sourceTables={n:dict(path=str(CURRENT / 'decoded/tables' / (n + '.json.gz')), sha256=digest(CURRENT / 'decoded/tables' / (n + '.json.gz'))) for n in ['HeroInfo', 'NPCInfo']},
        scope='All actual positive Sender IDs in this chapter. No account equipment/preferences read. Only original dialogue/default skins are prepared.',
        native=dict(route='DialogueClientExtensions.GetSenderIcon@0x6f01d74 -> SkinClientExtensions.GetSkinnedIcon(...,true) -> ResourceMgr.LoadRawSprite("Dialogue/HeroHead",icon,"")',
            default='UnitInfo.Icon (HeroInfo[16]/NPCInfo[4]); default SkinInfo.SkinIcon overrides when available. Empty SkinIcon falls back to UnitInfo.Icon.',
            skinSelection='Option31 ShowUserSkin true + equipped SkinInfo with IsDefault false wins. Else event character row SkinKeys matching Sender -> FindDialogueSkinInfoOrDefault; missing slot -> default SkinInfo. Actual chapter SkinKeys are all empty.',
            equippedGateEvidence='SkinInfoData.get_IsDefault@0xe802194 reads+0x7c, the exact field tested by GetSenderIcon. ActiveOriginal is+0x110 and is not this gate.',
            skinFieldEvidence='GetSenderIcon reads characterData+0x90. get_SkinKeys@0xe944ac8 returns+0x90, get_Skins@0xe944a98 returns+0x78. SkinKeys is SkinInfo.SkinKey string, not UID; Skins is a separate Spine skin string and is not used by this portrait selection.',
            isSame='PopupDialogueLog.SetData@0x70c4548: previous kept normal event Sender equal AND original SenderName string equal. Compare source keys, not translated display names.',
            reference='DialogueLogContainer.ctor@0x71d4094 stores event reference and IsSame. GetCharacterData@0x6f021d8 resolves EpisodeUid+Uid; no Spine/interaction pose or portrait snapshot.',
            iconVisibility='!isSame && Sender>0; SenderName override such as Question does not itself hide icon.',
            nameVisibility='!isSame && GetSenderName(event) is nonempty; Sender<=0 does not force-hide a custom/player name.',
            silhouette='Matching Sender slot CharacterTypes in [2,3,5,7] -> black RGB with alpha1, otherwise white. Not HighLights/DialogueMaterial.',
            background='CharIcon/HeroIconBg keeps source CommonCircle_1, tinted GetSenderColor together with CharName background.',
            sizing='Preserve source Icon RectTransform320x320; UICustomExtensions.SetSprite ends with Object.hideFlags=4, not Image.SetNativeSize.',
            alternateRoutes='No UnitInfo: matching CharacterType monster loads RawSprite("Monster",MonsterInfo.Icon); pet loads Sprite atlas PetIcons using PetInfo.Icon. No matching model returns null. No positive monster/pet Sender occurs in this chapter.'))
    manifest = read_json(ROOT / 'public/data/manifest.json')
    manifest['historyPortraits'] = registry
    for sprite in sprites.values():
        manifest['ui'][sprite['key']] = sprite['info']
        manifest['ui'][sprite['oldKey']] = sprite['info']
    write_json(ROOT / 'public/data/manifest.json', manifest)
    write_json(ROOT / 'public/data/history-portraits.json', result)
    write_json(ROOT / 'docs/evidence/history-portraits.json', result)
    evidence = read_json(ROOT / 'docs/evidence/asset-manifest.json')
    evidence['historyPortraits'] = dict(registry=registry, assets=assets, unresolved=unresolved)
    evidence['bundles'].update({s:p.bundles[s] for s in sources})
    write_json(ROOT / 'docs/evidence/asset-manifest.json', evidence)
    print('PREPARED', len(registry['units']), 'speakers', len(registry['skins']), 'skins', len(assets), 'original Sprites', 'UNRESOLVED', unresolved)


if __name__ == '__main__':
    main()
