"""Correct listing metadata in an already verified private pack; no media is changed.

The original admitted replay list is retained under audit/. Resource admission
is preserved separately from the narrower, titled-story directory policy.
"""
from pathlib import Path
import argparse,json,gzip,datetime
from story_listing import classify_story


def read(p):
    return json.loads(gzip.decompress(p.read_bytes()) if str(p).endswith('.gz') else p.read_bytes())


def write(p,value):
    p.parent.mkdir(parents=True,exist_ok=True);tmp=p.with_name(p.name+'.tmp');tmp.write_text(json.dumps(value,ensure_ascii=False,separators=(',',':')),'utf8');tmp.replace(p)


def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--research-root',type=Path,required=True);ap.add_argument('--pack',type=Path,required=True);ap.add_argument('--write',action='store_true');args=ap.parse_args()
    root,pack=args.research_root.resolve(),args.pack.resolve();source=read(root/'reports/story_catalog/story-catalog.json')
    meta={str(e['uid']):(cat,ch,e) for cat in source['categories'] for ch in cat['chapters'] for e in ch['episodes']}
    locales={lang:read(pack/f'data/locales/{lang}.json') for lang in ['zh-CN','zh-TW','en','ja']}
    backup=pack/'audit/admitted-replays.json';original=read(backup if backup.exists() else pack/'data/test-catalog.json')
    main_rows=[];short_rows=[];other_exclusions=[];decisions={uid:classify_story(*row,locales) for uid,row in meta.items()}
    for entry in original['episodes']:
        decision=decisions[str(entry['uid'])];row={**entry,**{k:v for k,v in decision.items() if k not in ['listed','reason']}}
        if decision['listed']:main_rows.append(row)
        elif decision['kind']=='interaction-short':short_rows.append(row)
        else:other_exclusions.append({'uid':row['uid'],'reason':decision['reason']})
    stamp=datetime.datetime.now(datetime.timezone.utc).isoformat();catalog={**original,'generatedAt':stamp,'episodes':main_rows}
    resource_report=read(pack/'audit/verification.json');reasons={str(r['uid']):r['reason'] for r in resource_report.get('rejected',[])}
    formal=[];ready_ids={e['uid'] for e in main_rows}
    for uid,(cat,ch,ep) in meta.items():
        decision=decisions[uid]
        if decision['kind']!='affinity-story' or not decision['listed']:continue
        formal.append({'uid':int(uid),'chapterUid':ep['chapterUid'],'heroUid':decision['heroUid'],'heroName':ch.get('heroName'),
                       'chapterTitle':ch['name'],'title':decision['title'],'titles':decision['titles'],'titleKey':decision['officialTitleKey'],
                       'affinityLevel':decision['affinityLevel'],'playable':int(uid) in ready_ids,
                       'blockedBy':None if int(uid) in ready_ids else reasons.get(uid,'尚未通过当前资源准备检查')})
    summary={'generatedAt':stamp,'resourceAdmitted':len(original['episodes']),'directoryEpisodes':len(main_rows),'interactionReplaysSeparated':len(short_rows),
             'otherDirectoryExclusions':other_exclusions,'officialAffinityStories':len(formal),'officialAffinityCharacters':len({e['heroUid'] for e in formal}),
             'officialAffinityPlayable':sum(e['playable'] for e in formal),'policy':'native-titled-affinity-v1'}
    catalog['audit']={**catalog.get('audit',{}),'accepted':len(main_rows),'resourceAccepted':len(original['episodes']),'excludedFromStoryDirectory':len(short_rows)+len(other_exclusions)}
    if args.write:
        if not backup.exists():write(backup,original)
        write(pack/'data/short-dialogues.json',{'version':1,'generatedAt':stamp,'directoryListed':False,'episodes':short_rows})
        write(pack/'data/affinity-story-index.json',{'version':1,'generatedAt':stamp,'episodes':formal,'summary':summary})
        write(pack/'audit/story-listing.json',summary)
        write(pack/'data/test-catalog.json',catalog)
        resource_report['resourceAccepted']=len(original['episodes'])
        resource_report['accepted']=len(main_rows)
        resource_report['excludedFromStoryDirectory']=len(short_rows)+len(other_exclusions)
        resource_report['storyDirectory']={'accepted':len(main_rows),'excluded':len(short_rows)+len(other_exclusions),'policy':summary['policy']}
        write(pack/'audit/verification.json',resource_report)
        lines=['# 有正式篇名的亲密度剧情','',f"依据原始章节/角色关联、EpisodeName 本地化键及解锁条件确认：{len(formal)} 篇、{summary['officialAffinityCharacters']} 名角色。原版界面标签为“使徒剧情”。",'',f"当前通过播放器准入的为 {summary['officialAffinityPlayable']} 篇；其他篇保留标题及阻塞原因，不把互动短对话凑入总数。",'', '| 角色 | 正式篇名 | 篇章 UID | 解锁 | 当前状态 |','|---|---|---|---|---|']
        for ep in sorted(formal,key=lambda e:(e['heroUid'],e['uid'])):
            unlock='获得角色' if ep['affinityLevel'] is None else f"亲密度 {ep['affinityLevel']} 级"
            state='可回放' if ep['playable'] else ep['blockedBy']
            lines.append(f"| {ep['heroName']} | {ep['title']} | {ep['uid']} | {unlock} | {state} |")
        (pack/'audit/正式亲密度剧情清单.md').write_text('\n'.join(lines)+'\n','utf8')
    print(json.dumps(summary,ensure_ascii=False))


if __name__=='__main__':main()
