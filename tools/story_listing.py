"""Listing policy based on native episode/chapter metadata, not display-name guesses."""


def classify_story(category, chapter, episode, locales):
    category_uid = int(category['uid'])
    native_name = category['name']
    common = {'nativeCategoryTitle': native_name}
    if category_uid not in (104, 105):
        return {**common, 'kind': 'standard-story', 'listed': True, 'categoryTitle': native_name}
    key = episode.get('titleKey') or ''
    titles = {lang: text[key] for lang, text in locales.items() if key and isinstance(text.get(key), str) and text[key].strip()}
    if category_uid == 105 and not titles:
        return {**common, 'kind': 'interaction-short', 'listed': False, 'categoryTitle': '宴会厅／互动短对话', 'reason': 'no_authored_episode_title'}
    result = {**common, 'kind': 'affinity-story', 'listed': False, 'categoryTitle': '亲密度剧情'}
    if not episode.get('metadataPresent') or not episode.get('active'):
        return {**result, 'reason': 'native_episode_not_configured_or_active'}
    if not chapter.get('metadataPresent') or not chapter.get('active') or not chapter.get('heroUid') or chapter.get('storyUid') != category_uid:
        return {**result, 'reason': 'native_character_chapter_not_configured_or_active'}
    if not titles:
        return {**result, 'reason': 'authored_episode_title_not_localized'}
    hero = chapter['heroUid']
    conditions = list(zip(episode.get('unlockTypes') or [], episode.get('unlockValues') or []))
    # Native EpisodeUnlockType: GetCharacter=3, CharacterAffinity=4.
    levels = [int(value) for kind, value in conditions if kind == 4 and isinstance(value, (int, float)) and value > 0]
    ownership = any(kind == 3 and value == hero for kind, value in conditions)
    if not levels and not ownership:
        return {**result, 'reason': 'native_character_or_affinity_unlock_not_linked'}
    return {**result, 'listed': True, 'officialTitleKey': key, 'title': titles.get('zh-CN') or next(iter(titles.values())),
            'titles': titles, 'heroUid': hero, 'affinityLevel': min(levels) if levels else None}
