export interface ReplayCatalog {
 chapters:{uid:number;title:string;titleKey?:string;order?:number;episodes:{uid:number;title:string;titleKey?:string;summaryKey?:string;order?:number;summary?:string;languages?:{story:string;voice:string}[]}[]}[];
}

/** Resolve prepared metadata; unrelated chapters cannot supply labels or next episodes. */
export function replayChapter(catalog:ReplayCatalog,episodeUid:number){
 const chapter=catalog.chapters.find(c=>c.episodes.some(e=>e.uid===episodeUid));
 if(!chapter)throw Error(`剧情 ${episodeUid} 尚未准备回放资源`);
 return chapter;
}
