"""Incrementally prepare one native chapter, preserving all existing player assets/catalogue."""
import argparse
from prepare_assets import Preparer, ROOT, CURRENT, read_json, write_json, unity_key, digest
from prepare_history_portraits import exact_hero_head


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--chapter', type=int, required=True)
    args = ap.parse_args()
    p = Preparer(incremental=True)
    p.chapter = read_json(CURRENT / f'decoded/chapters/{args.chapter}.json.gz')
    p.episode_ids = list(p.chapter['episodes'])
    p.locale = read_json(ROOT / 'public/data/locales/zh-CN.json')
    keys = {e['TextIndex'] for ep in p.chapter['episodes'].values() for e in ep['events'].values() if e.get('TextIndex')}
    missing = sorted(keys - p.locale.keys())
    if missing:
        raise ValueError(f'Chapter {args.chapter} lacks {len(missing)} Chinese text keys; not prepared as a complete replay')
    old_unresolved = len(p.evidence['unresolved'])
    p.actors()
    p.media()
    unresolved = p.evidence['unresolved'][old_unresolved:]
    if unresolved:
        raise ValueError('Required chapter media missing: ' + str(unresolved))

    heroes = read_json(CURRENT / 'decoded/tables/HeroInfo.json.gz')
    npcs = read_json(CURRENT / 'decoded/tables/NPCInfo.json.gz')
    skins = read_json(CURRENT / 'decoded/normalized/AllSkinInfo.json.gz')
    portraits = p.manifest.setdefault('historyPortraits', {'units': {}, 'skins': {}})
    sender_ids = sorted({int(e.get('Sender') or 0) for ep in p.chapter['episodes'].values() for e in ep['events'].values()} - {0})
    portrait_assets = []
    for uid in sender_ids:
        if str(uid) in portraits['units']:
            continue
        hero = str(uid) in heroes
        row = heroes.get(str(uid)) or npcs.get(str(uid))
        if not row:
            raise ValueError('Unresolved speaker portrait route: ' + str(uid))
        default = [s for s in skins.values() if s['UnitUid'] == uid and s['IsDefault']]
        if len(default) > 1:
            raise ValueError('Ambiguous default skin: ' + str(uid))
        default = default[0] if default else None
        icon = (default.get('SkinIcon') if default else None) or row[16 if hero else 4]
        source = exact_hero_head(p.rows("select * from resources where type='Sprite' and name=?", (icon,)), icon)
        url = p.export(source, 'ui/history', filename=icon + '.png', suffix='.png')
        obj = p.object(source)
        sprite = obj.read()
        key = unity_key(obj)
        b = sprite.m_Border
        p.manifest['ui'][key] = {'url': url, 'width': sprite.m_Rect.width, 'height': sprite.m_Rect.height,
                                 'border': [b.x, b.y, b.z, b.w], 'name': icon, 'objectKey': key}
        name_key = row[14 if hero else 2]
        portraits['units'][str(uid)] = {'defaultSprite': key, 'iconName': row[16 if hero else 4], 'nameKey': name_key,
            'displayName': p.locale.get(name_key, name_key), 'color': '#' + row[20 if hero else 6].lstrip('#'),
            'defaultSkinUid': default['Uid'] if default else None, 'sourceTable': 'HeroInfo' if hero else 'NPCInfo'}
        if default:
            portraits['skins'][str(default['Uid'])] = {'sprite': key, 'skinKey': default['SkinKey'], 'unitUid': uid, 'iconName': icon}
        portrait_assets.append({'uid': uid, 'spriteKey': key, 'url': url, 'source': source['source']})
    p.save()

    ci = read_json(CURRENT / 'decoded/normalized/ChapterInfo.json.gz')[str(args.chapter)]
    episodes = read_json(CURRENT / 'decoded/normalized/AllEpisodeInfo.json.gz')
    title = lambda key: p.locale.get(key, key)
    chapter = {'uid': args.chapter, 'title': title(ci['ChapterName']), 'titleKey': ci['ChapterName'], 'order': ci['ChapterOrder'],
        'episodes': [{'uid': e['Uid'], 'title': title(e['EpisodeName']), 'titleKey': e['EpisodeName'], 'order': e['EpisodeOrder'],
                      'summaryKey': e['Summary'], 'summary': title(e['Summary'])}
                     for e in sorted(episodes.values(), key=lambda e:e['EpisodeOrder']) if str(e['Uid']) in p.chapter['episodes']]}
    write_json(ROOT / f'public/data/chapters/{args.chapter}.json', p.chapter)
    catalog = read_json(ROOT / 'public/data/catalog.json')
    catalog['chapters'] = [c for c in catalog['chapters'] if c['uid'] != args.chapter] + [chapter]
    write_json(ROOT / 'public/data/catalog.json', catalog)
    result = {'chapter': chapter, 'events': sum(len(e['events']) for e in p.chapter['episodes'].values()),
              'textKeys': len(keys), 'missingTextKeys': missing, 'unresolvedMedia': unresolved, 'portraits': portrait_assets,
              'source': str(CURRENT / f'decoded/chapters/{args.chapter}.json.gz'),
              'sourceSha256': digest(CURRENT / f'decoded/chapters/{args.chapter}.json.gz')}
    write_json(ROOT / f'docs/evidence/prepared-chapter-{args.chapter}.json', result)
    print('PREPARED', args.chapter, len(p.episode_ids), 'episode(s)', result['events'], 'events')


if __name__ == '__main__':
    main()
