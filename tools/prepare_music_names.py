import os
"""Resolve official record titles through the game's explicit collection -> BGM link."""
from pathlib import Path
import gzip
import hashlib
import json

ROOT = Path(__file__).resolve().parents[1]
CN = (Path(os.environ.get('TRICKCAL_RESEARCH_ROOT', '../TrickcalRevive')).resolve() / 'reports/story_research/device_current/decoded/tables')
GLOBAL = (Path(os.environ.get('TRICKCAL_RESEARCH_ROOT', '../TrickcalRevive')).resolve() / 'reports/global_research/decoded/tables')

def read(path):
    with gzip.open(path, 'rt', encoding='utf8') as stream:
        return json.load(stream)

def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2)+'\n', encoding='utf8')

def resolve_records(collection, locales):
    records = {}
    for uid, row in collection.items():
        if row[1] != 7:
            continue
        base = row[0]
        if len(row) != 10 or not isinstance(base, list) or str(base[0]) != str(uid):
            raise ValueError('Unrecognized record shape: '+str(uid))
        key, description_key, sound, composer_key = base[2], base[3], row[6], row[8]
        if not key.startswith('Collect_Record') or not sound.startswith('BGM_'):
            raise ValueError('Unrecognized record identity: '+str(uid))
        title = locales['zh-CN'].get(key)
        if not title:
            raise ValueError('Missing official title: '+key)
        record = {'recordUid':int(uid), 'nameKey':key, 'soundKey':sound,
                  'name':title, 'description':locales['zh-CN'].get(description_key, ''),
                  'composer':locales['zh-CN'].get(composer_key, ''),
                  'gameNames':{language: text[key] for language, text in locales.items() if text.get(key)},
                  'rawRow':row}
        normalized = sound.casefold()
        if normalized in records:
            raise ValueError('Ambiguous record mapping: '+sound)
        records[normalized] = record
    return records

def enrich_library():
    files = {'collection':CN/'MyHomeCollection.json.gz', 'zh-CN':CN/'ZhChsText.json.gz',
             'zh-TW':GLOBAL/'ZhChtText.json.gz', 'en':GLOBAL/'EnText.json.gz', 'ja':GLOBAL/'JpText.json.gz'}
    locales = {key:read(path) for key,path in files.items() if key != 'collection' and path.exists()}
    records = resolve_records(read(files['collection']), locales)
    library_path = ROOT/'public/data/library.json'
    library = json.loads(library_path.read_text(encoding='utf8'))
    matched = []
    for track in library['tracks']:
        for key in ['nameKey','recordUid','description','composer','gameNames']:
            track.pop(key, None)
        record = records.get(track['id'].casefold())
        if record:
            track.update({key:record[key] for key in ['name','nameKey','recordUid','description','composer','gameNames']})
            track['labelBasis'] = 'official_game_record'
            matched.append(track['id'])
        else:
            track['name'] = track['id'].removeprefix('BGM_').replace('_',' ')
            track['labelBasis'] = 'source_filename'
    library['counts']['officialNames'] = len(matched)
    library['classification'] = 'Current device audio/bgm resources, excluding voice/SFX/FX paths. Official names use exact MyHomeCollection sound keys joined to localized name keys; other labels derive only from filenames.'
    write(library_path, library)
    evidence = {
        'sources':{key:{'path':str(path),'sha256':hashlib.sha256(path.read_bytes()).hexdigest()} for key,path in files.items() if path.exists()},
        'join':'MyHomeCollection[uid][0][2] -> localized title; [6] -> exact case-insensitive AudioClip id. No substring or theme inference.',
        'officialRecordRows':len(records), 'matchedTracks':len(matched),
        'unmatchedRecords':[record for key,record in records.items() if key not in {track['id'].casefold() for track in library['tracks']}],
        'records':list(records.values()),
        'unboundTitleKeys':{key:value for key,value in locales['zh-CN'].items() if key.startswith('Collect_Record') and key not in {record['nameKey'] for record in records.values()}},
        'otherUnboundCandidates':{'Minigame_BGM_SugarFree_Name':locales['zh-CN'].get('Minigame_BGM_SugarFree_Name')},
    }
    write(ROOT/'docs/evidence/music-names.json', evidence)
    lines = ['# 游戏内音乐显示名', '',
             f'当前设备的家园唱片表有{len(records)}条明确音频引用，其中{len(matched)}条匹配现有曲库。简体中文名称直接取自同版游戏文本表。', '',
             '其他语言文本来自已有国际服导出，只按同一文本键保留备用，未新增语言切换界面。', '',
             '| 音频资源 | 游戏显示名 |', '| --- | --- |']
    for track in library['tracks']:
        if track['labelBasis'] == 'official_game_record':
            lines.append(f"| `{track['id']}` | {track['name']} |")
    lines += ['', '唯一未匹配唱片为 `BGM_Title`：当前设备音乐目录没有该音频，未用 `BGM_TitlePage` 或 `BGM_TitleGL` 冒充。', '',
              '`Collect_Record48/49` 的「捍卫梦境」「空间奥德赛」仅存在文本，没有当前唱片行引用；「糖果自由」有独立音乐名称文本键，但尚未核实其UI绑定。均未凭名称猜测匹配。', '',
              '完整原始行、文本键、作曲者、简介和输入文件SHA-256见 `music-names.json`。本轮只改曲名元数据，没有替换或重新下载音频。']
    (ROOT/'docs/music-names.md').write_text('\n'.join(lines)+'\n', encoding='utf8')
    print(f'Official names: {len(matched)}/{len(library["tracks"])} tracks; {len(records)} explicit record rows')

if __name__ == '__main__':
    enrich_library()
