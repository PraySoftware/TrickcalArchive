"""Exact scripted Reaction audio routing. Independent of manual affinity reactions.

Source contract: CN 1.7 SoundClientExtensions.PlayDialogueReActionSound.MoveNext
0x67d7fd4; SoundMgr.MakePath 0x73d6058. Pure helpers read no device or network.
"""
import json
from pathlib import PurePosixPath


def build_script_reaction_speakers(heroes, npcs):
    names = {}
    for uid, row in heroes.items():
        if len(row) <= 32:
            raise ValueError('HeroInfo ResourceName column unavailable: ' + str(uid))
        names[str(uid)] = row[32] or ''
    return {'heroes': names, 'npcs': sorted(map(int, npcs))}


def script_reaction_path(event, speakers):
    sender, name = event.get('Sender'), event.get('Reaction')
    if not isinstance(sender, int) or sender < 1 or not isinstance(name, str) or not name.strip():
        return None
    if str(sender) in speakers['heroes']:
        return 'Audio/Voice/Hero/' + speakers['heroes'][str(sender)] + '/' + name
    if sender in speakers['npcs']:
        return 'Audio/Voice/NPC/' + name
    return None


def select_script_reaction_asset(rows, logical_path, language):
    if language not in ('kor', 'jpn', 'original'):
        raise ValueError('Unsupported native audio language: ' + str(language))
    localized = logical_path if language == 'original' else logical_path.replace('Audio/', 'Audio/' + language.upper() + '/')
    target = 'assets/02.resources/addressableresources/' + localized.lower()
    matches = {}
    for row in rows:
        containers = json.loads(row['containers']) if isinstance(row['containers'], str) else row['containers']
        if any(str(PurePosixPath(container.replace('\\', '/')).with_suffix('')).lower() == target for container in containers):
            matches[row['object_key']] = row
    if len(matches) != 1:
        raise ValueError(('missing' if not matches else 'ambiguous') + ' exact scripted Reaction audio: ' + localized)
    return next(iter(matches.values()))
