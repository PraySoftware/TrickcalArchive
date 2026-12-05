import type {LanguagePreferences,TextLanguage,VoiceLanguage} from '../engine/languages.ts';
export interface SiteEpisode{kind?:'standard-story'|'affinity-story'|'interaction-short';officialTitleKey?:string;nativeCategoryTitle?:string;heroUid?:number;affinityLevel?:number|null;uid:number;chapterUid:number;title:string;titles?:Partial<Record<TextLanguage,string>>;chapterTitle:string;category:number;categoryTitle:string;order:number;languages:{story:TextLanguage;voice:VoiceLanguage}[];catalog:string;manifest:string}
export interface SiteCatalog{version:1;generatedAt:string;episodes:SiteEpisode[];audit?:{candidates:number;accepted:number;rejected:number}}
export function browserPreferences(values:readonly string[]):LanguagePreferences{
 for(const raw of values){const v=raw.toLowerCase();if(v.startsWith('ja'))return {ui:'ja',story:'ja',voice:'jpn'};if(v.startsWith('zh')){const lang=/hant|(?:^|-)tw(?:-|$)|(?:^|-)hk(?:-|$)|(?:^|-)mo(?:-|$)/.test(v)?'zh-TW':'zh-CN';return {ui:lang,story:lang,voice:'kor'};}if(v.startsWith('en'))return {ui:'en',story:'en',voice:'kor'};if(v.startsWith('ko'))return {ui:'en',story:'en',voice:'kor'};}
 return {ui:'en',story:'en',voice:'kor'};
}
export function selectPlayback(entry:SiteEpisode,prefs:LanguagePreferences):LanguagePreferences{
 for(const story of [...new Set([prefs.story,'zh-CN','zh-TW','en','ja'] as TextLanguage[])]){const rows=entry.languages.filter(r=>r.story===story);const row=rows.find(r=>r.voice===prefs.voice)??rows[0];if(row)return {ui:prefs.ui,...row};}
 throw Error('No checked language combination');
}
export function playerURL(base:string,entry:SiteEpisode,prefs:LanguagePreferences){
 const p=new URLSearchParams({episode:String(entry.uid),...prefs,catalog:entry.catalog,manifest:entry.manifest});return base.replace(/\/?$/,'/')+'player.html?'+p;
}

/** Legacy category 105 was previously mislabeled: it contains untitled interaction lines. */
export function storyDirectoryEpisodes(rows:readonly SiteEpisode[]):SiteEpisode[]{
 return rows.filter(e=>e.kind!=='interaction-short'&&(Number(e.category)!==105||(e.kind==='affinity-story'&&Boolean(e.officialTitleKey)))).map(e=>e.kind==='affinity-story'||Number(e.category)===104?{...e,nativeCategoryTitle:e.nativeCategoryTitle??e.categoryTitle,categoryTitle:'亲密度剧情'}:e);
}
