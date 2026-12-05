"""Export verified 1.7 locale text and Japanese voices; no device writes."""
from prepare_assets import Preparer, ROOT, SOURCE, CURRENT, read_json, write_json, digest, select_resource

def main():
    p=Preparer(incremental=True)
    evidence={'text':{},'missingVoices':[]}
    for locale,files in {'en':['ScenarioTextEn','EnText'],'ja':['ScenarioTextJp','JpText'],'zh-TW':['ScenarioTextZh_cht','ZhChtText']}.items():
        texts={};sources=[]
        for name in files:
            path=SOURCE/f'reports/global_research/decoded/tables/{name}.json.gz'
            texts.update(read_json(path));sources.append({'path':str(path),'sha256':digest(path)})
        write_json(ROOT/f'public/data/locales/{locale}.json',texts)
        evidence['text'][locale]={'sources':sources,'entries':len(texts)}
    catalog=read_json(ROOT/'public/data/catalog.json')
    chapters=read_json(CURRENT/'decoded/normalized/ChapterInfo.json.gz')
    episodes=read_json(CURRENT/'decoded/normalized/AllEpisodeInfo.json.gz')
    for chapter in catalog['chapters']:
        chapter['titleKey']=chapters[str(chapter['uid'])]['ChapterName']
        for ep in chapter['episodes']:
            source=episodes[str(ep['uid'])];ep['titleKey']=source['EpisodeName'];ep['summaryKey']=source['Summary']
    write_json(ROOT/'public/data/catalog.json',catalog)
    names={e['Voice'] for ep in p.chapter['episodes'].values() for e in ep['events'].values() if e.get('Voice')}
    interactions=read_json(ROOT/'public/data/interactions.json')
    aliases={r['Voice']:r['audioKey'] for g in interactions['groups'].values() for r in g['rows'] if r.get('Voice') and r.get('audioKey')}
    names.update(aliases)
    localized=p.manifest.setdefault('audioLocales',{}).setdefault('jpn',{})
    for i,name in enumerate(sorted(names)):
        rows=p.rows('select * from resources where type="AudioClip" and name=?',(name,))
        rows=[r for r in rows if '/jpn/' in r['source'].lower()]
        if not rows:evidence['missingVoices'].append(name);continue
        row=select_resource(rows,language='jpn')
        url=p.export(row,'audio/jpn',suffix='.wav')
        localized[name]=url
        if name in aliases:localized[aliases[name]]=url
        if i%50==0:print(i,len(names),name,flush=True)
    p.save();evidence['japaneseVoiceKeys']=len(localized)
    write_json(ROOT/'docs/evidence/languages.json',evidence)
    print('DONE',len(localized),'voice keys',len(evidence['missingVoices']),'missing',flush=True)

if __name__=='__main__':main()
