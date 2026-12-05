"""Prepare original implicit emoticon SFX for the loaded chapter, without running game code."""
from prepare_assets import Preparer,ROOT,read_json,write_json,select_resource

def main():
    p=Preparer(incremental=True)
    table=read_json(ROOT/'public/data/tables/DialogueEmoticon.json')
    used={uid for ep in p.chapter['episodes'].values() for event in ep['events'].values() for uid in event['EmoticonUid'] if uid}
    names=sorted({'SFX_Emoticon_'+table[str(uid)]['EmoticonType'].split('_')[0] for uid in used})
    prepared={}
    for name in names:
        rows=p.rows("select * from resources where name=? and type='AudioClip'",(name,))
        row=select_resource(rows)
        url=p.export(row,'audio/emoticon',filename=name+'.wav',suffix='.wav')
        p.manifest['audio'][name]=url
        prepared[name]=dict(url=url,objectKey=row['object_key'],source=row['source'])
    p.save()
    write_json(ROOT/'docs/evidence/emoticon-audio.json',dict(nativePrefix='SFX_Emoticon_',nativeLiteral='0xfc10470, XOR102',selection='EmoticonType.Split(_)[0]',assets=prepared,bundles={row['source']:p.bundles[row['source']] for row in prepared.values()}))
    print('Prepared',len(prepared),'original one-shot emoticon SFX')

if __name__=='__main__':main()
