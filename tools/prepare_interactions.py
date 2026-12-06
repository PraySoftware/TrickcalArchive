"""Prepare exact skin reaction rows and version-checked interaction audio.

No device input or writes. The exporter reuses prepare_assets' SHA-256 guard.
Run: python tools/prepare_interactions.py
"""
from pathlib import Path
import json
import sys
import subprocess
import wave
sys.path.insert(0,str(Path(__file__).resolve().parent))
from prepare_assets import Preparer, ROOT, SOURCE, CURRENT, ADB, SERIAL, DEVICE, read_json, write_json, digest
from prepare_runtime_effects import RecoveredPreparer

FIELDS=['Uid','SkinUid','HeroUid','ReactionLv','Reaction','AffinityLv','Voice','StateType','VoiceUid','HeroSwapSlotOrder']
REACTIONS={'pinch':0,'pat':1,'tickle':2,'smash':3}
STATES={'start':0,'during':1,'end1':2,'end2':3}
SFX={'pinch':{'start':'SFX_Common_PullCheek','end':'SFX_Common_PullCheekEnd'},'pat':{'start':'SFX_Common_Rubbing','end':'SFX_Common_RubbingEnd'},'tickle':{'start':'SFX_Tickle'},'smash':{'end':'SFX_DutchRub_Default','max':'SFX_DutchRub_Max'}}
STANDINGS={'ner':'Ner_Standing','erpin':'Erpin_Standing','marie':'Marie_Standing','youngchun':'Youngchun_Standing','ashur':'Ashur_Standing','mayo':'Mayo_Standing'}


def decode_reaction(row):
    if len(row)!=len(FIELDS):raise ValueError('Unknown reaction field count: '+str(len(row)))
    return dict(zip(FIELDS,row))


def select_reactions(groups,skin_uid,hero_uid):
    return [decode_reaction(row) for row in groups.get(str(skin_uid),[]) if row[1]==skin_uid and row[2]==hero_uid]


def select_audio(rows,path):
    prefix='assets/02.resources/addressableresources/'
    valid={}
    for row in rows:
        containers=json.loads(row['containers']) if isinstance(row['containers'],str) else row['containers']
        if any(str(Path(value).with_suffix('')).replace('\\','/').lower()==prefix+path.lower() for value in containers):valid[row['object_key']]=row
    if len(valid)!=1:raise ValueError(('missing' if not valid else 'ambiguous')+' exact audio path: '+path)
    return next(iter(valid.values()))


def main():
    preparer=RecoveredPreparer(ROOT,SOURCE,SOURCE/'reports/main_story_recovery/s1/recovery.json')
    paths={name:CURRENT/'decoded/tables'/f'{name}.json.gz' for name in ['HeroAffinityReaction','AllSkinInfo','SkinInfo','HeroInfo','NPCInfo']}
    reactions=read_json(paths['HeroAffinityReaction']);all_skins=read_json(CURRENT/'decoded/normalized/AllSkinInfo.json.gz');skin_rows=read_json(paths['SkinInfo'])
    units={'HeroInfo':read_json(paths['HeroInfo']),'NPCInfo':read_json(paths['NPCInfo'])}
    schema=read_json(CURRENT/'messagepack_schema.json')['SkinInfoData']
    fieldnames=[x['name'] for x in schema]
    skins={key:dict(zip(fieldnames,row)) for key,row in skin_rows.items()}
    group_keys={key for key in reactions if key in all_skins or key in skins}
    # Explicit known fake-unit groups are retained for exact SkinUid selection only.
    group_keys.update(key for key in ['210021','210041','210051'] if key in reactions)
    data=dict(schemaVersion=1,language='kor',reactionTypes=REACTIONS,stateTypes=STATES,sfx=SFX,groups={},characters={},assets={},diagnostics=[],sourceTables={k:dict(path=str(v),sha256=digest(v)) for k,v in paths.items()},
        selection=dict(requiredKeys=['SkinUid','HeroUid','Reaction','StateType','ReactionLv','AffinityLv'],
            note='Rows are not random weights. Runtime must reproduce GetCurrentSkinReactionData selection; this data never substitutes a fake skin group by matching voice names.',
            voicePathEvidence='SkinClientExtensions.GetUnitInfo().ResourceName: HeroInfo serialized index 32 (getter +0xe8), NPCInfo index 8 (getter +0x38); empty falls back to skeletonDataAsset.name.Replace("_Standing",""). Actual addressable slash paths are independently verified; protected native separator constant is not decoded.'))
    for key in sorted(group_keys,key=int):
        if key not in reactions:
            data['diagnostics'].append(dict(code='missing-exact-reaction-group',skinUid=int(key)));continue
        skin=all_skins.get(key,skins.get(key));rows=[decode_reaction(row) for row in reactions[key]]
        if any(row['SkinUid']!=int(key) for row in rows):raise ValueError('Reaction dictionary key differs from row SkinUid')
        unit_table='HeroInfo' if skin['UnitType']==1 else 'NPCInfo'
        unit=units[unit_table].get(str(skin['UnitUid']))
        resource_index=32 if unit_table=='HeroInfo' else 8
        resource_name=unit[resource_index] if unit and len(unit)>resource_index else None
        voice_path=resource_name or skin['SpineStanding'].replace('_Standing','')
        for row in rows:row['logicalVoicePath']='Audio/Voice/Hero/'+voice_path+'/'+row['Voice'] if row['Voice'] else None
        data['groups'][key]=dict(skinInfo=skin,skinTable='AllSkinInfo' if key in all_skins else 'SkinInfo',rows=rows,automaticCharacterAssignment=key in all_skins,
            voicePath=voice_path,voicePathSource=dict(nativeConfirmed=True,interface='IStandingUnitInfoData.get_ResourceName',interfaceMethodSlot=4,evidencePath=str(SOURCE/'reports/storyteller_reference/camera_analysis/audio_resource_interfaces.json'),table=unit_table,unitUid=skin['UnitUid'],serializedIndex=resource_index,field='ResourceName',value=resource_name,
                getter='0xe7fd67c' if unit_table=='HeroInfo' else '0xe871db8',formatter='0xdfeb170' if unit_table=='HeroInfo' else '0xe0b5230',
                fallbackUsed=not bool(resource_name),fallbackAssetName=skin['SpineStanding'] if not resource_name else None))
    by_unit={}
    for key,skin in all_skins.items():
        by_unit.setdefault(skin['UnitUid'],[]).append((key,skin))
    for unit_uid,matching in sorted(by_unit.items()):
        defaults=[key for key,skin in matching if skin['IsDefault']]
        if len(defaults)!=1:
            data['diagnostics'].append(dict(code='interaction-default-skin-ambiguous',unitUid=unit_uid,defaults=defaults));continue
        data['characters'][str(unit_uid)]=dict(defaultSkinUid=int(defaults[0]),skinUids=[int(key) for key,_ in matching])
    names={r['Voice'] for group in data['groups'].values() for r in group['rows'] if r['Voice']}
    names.update(name for states in SFX.values() for name in states.values())
    logical_by_name={}
    for group in data['groups'].values():
        for row in group['rows']:
            if row['Voice']:logical_by_name.setdefault(row['Voice'],set()).add(row['logicalVoicePath'])
    for index,name in enumerate(sorted(names)):
        try:
            rows=preparer.rows("select * from resources where type='AudioClip' and name=?",(name,))
            candidates=[]
            if name.startswith('SFX_'):
                prefix='assets/02.resources/addressableresources/audio/sfx/'
                matches=[(row,container) for row in rows for container in json.loads(row['containers']) if container.startswith(prefix)]
                if len({(row['object_key'],container) for row,container in matches})!=1:raise ValueError('missing/ambiguous exact default-language AudioClip container: '+name)
                row,container=matches[0];logical=container.removeprefix('assets/02.resources/addressableresources/').rsplit('.',1)[0]
                candidates=[(row,logical)]
            else:
                for logical in sorted(logical_by_name.get(name,set())):
                    if not logical:continue
                    localized='Audio/KOR/'+logical.removeprefix('Audio/')
                    try:candidates.append((select_audio(rows,localized),logical))
                    except ValueError:pass
            if len(candidates)!=1:raise ValueError('missing/ambiguous logical voice path: '+name)
            row,logical=candidates[0];container='assets/02.resources/addressableresources/'+logical
            url=preparer.export(row,'audio/interactions/kor',filename=name+'.wav',suffix='.wav')
            exported=preparer.evidence['assets'][-1]
            bundle=preparer.verify_bundle(row['source'])
            data['assets'][name]=dict(url=url,logicalPath=logical,container=container,bundle=row['source'],objectKey=exported['objectKey'],sha256=exported['sha256'],bytes=exported['bytes'],bundleSha256=bundle['deviceSha256'])
            with wave.open(str(ROOT/'public'/url.lstrip('/')),'rb') as audio:
                data['assets'][name]['wave']=dict(channels=audio.getnchannels(),sampleRate=audio.getframerate(),sampleWidth=audio.getsampwidth(),frames=audio.getnframes(),duration=audio.getnframes()/audio.getframerate())
            print('AUDIO',index+1,len(names),name,flush=True)
        except Exception as error:
            data['diagnostics'].append(dict(code='interaction-audio-unresolved',name=name,message=str(error)));print('UNRESOLVED',name,str(error),flush=True)
    for group in data['groups'].values():
        for row in group['rows']:row['audioKey']=row['Voice'] if row['Voice'] in data['assets'] else None
    # Missing rows are checked against sibling directories resolved from actual clips
    # in the same exact skin group, without synthesizing a substitute clip name.
    directories=set()
    for group in data['groups'].values():
        if any(row['Voice'] and not row['audioKey'] for row in group['rows']):
            directories.update(str(Path(data['assets'][row['Voice']]['bundle']).parent).replace('\\','/') for row in group['rows'] if row['audioKey'])
    data['missingAudioDirectoryEvidence']={}
    for source in sorted(directories):
        device_path=DEVICE+source.removeprefix('source/device/AssetBundles/Android/')
        try:
            result=subprocess.run([str(ADB),'-s',SERIAL,'shell','ls','-1',device_path],capture_output=True,text=True,timeout=30)
            data['missingAudioDirectoryEvidence'][source]=dict(devicePath=device_path,exitCode=result.returncode,files=result.stdout.splitlines(),stderr=result.stderr.strip())
        except FileNotFoundError:
            data['missingAudioDirectoryEvidence'][source]=dict(devicePath=device_path,exitCode=None,files=[],stderr='adb unavailable')
    used={asset['bundle'] for asset in data['assets'].values()}
    data['bundles']={source:preparer.verify_bundle(source) for source in sorted(used)}
    previous_path=ROOT/'public/data/interactions.json'
    if previous_path.exists():
        previous=read_json(previous_path)
        if 'smash' in previous:data['smash']=previous['smash']
    write_json(previous_path,data)
    print('DONE',len(data['groups']),'groups',sum(len(x['rows']) for x in data['groups'].values()),'rows',len(data['assets']),'audio',len(data['diagnostics']),'diagnostics',flush=True)

if __name__=='__main__':main()
