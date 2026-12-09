export const textLanguages=[{value:'zh-CN',label:'简体中文'},{value:'zh-TW',label:'繁體中文'},{value:'en',label:'English'},{value:'ja',label:'日本語'}] as const;
export const voiceLanguages=[{value:'kor',label:'한국어'},{value:'jpn',label:'日本語'}] as const;
export type TextLanguage=typeof textLanguages[number]['value'];
export type VoiceLanguage=typeof voiceLanguages[number]['value'];
export interface LanguagePreferences{ui:TextLanguage;story:TextLanguage;voice:VoiceLanguage}
export const LANGUAGE_STORAGE_KEY='storyteller.languages.v1';
export class LanguageSettings{
 readonly value:LanguagePreferences={ui:'zh-CN',story:'zh-CN',voice:'kor'};
 private versions={ui:0,story:0};
 constructor(raw?:string|null){try{const stored=JSON.parse(raw??'{}');for(const kind of ['ui','story'] as const)if(textLanguages.some(x=>x.value===stored[kind]))this.value[kind]=stored[kind];if(voiceLanguages.some(x=>x.value===stored.voice))this.value.voice=stored.voice;}catch{/* Invalid local preferences use defaults. */}}
 async selectText(kind:'ui'|'story',locale:TextLanguage,load:(locale:TextLanguage)=>Promise<Record<string,string>>){
  if(!textLanguages.some(x=>x.value===locale))throw Error('Unsupported text language');
  const version=++this.versions[kind];
  try{const texts=await load(locale);if(version!==this.versions[kind])return;this.value[kind]=locale;return texts;}
  catch(error){if(version===this.versions[kind])throw error;}
 }
 setVoice(locale:VoiceLanguage){if(!voiceLanguages.some(x=>x.value===locale))throw Error('Unsupported voice language');this.value.voice=locale;}
 serialize(){return JSON.stringify(this.value);}
}
const copy={
 'zh-CN':{settings:'回放设置',language:'语言',ui:'界面语言',story:'剧情语言',voice:'语音语言',hint:'三项独立保存。单语种语音缺失时按原版自动回退另一语种。',error:'语言资源加载失败，请重试。'},
 'zh-TW':{settings:'回放設定',language:'語言',ui:'介面語言',story:'劇情語言',voice:'語音語言',hint:'三項獨立儲存。單語種語音缺失時按原版自動回退另一語種。',error:'語言資源載入失敗，請重試。'},
 en:{settings:'Playback settings',language:'Language',ui:'Interface language',story:'Story language',voice:'Voice language',hint:'Saved independently. Missing voice clips fall back to the alternate language as in native.',error:'Could not load the language. Please try again.'},
 ja:{settings:'再生設定',language:'言語',ui:'表示言語',story:'ストーリー言語',voice:'ボイス言語',hint:'個別に保存されます。未収録のボイスは原作通り別言語にフォールバックします。',error:'言語データを読み込めませんでした。もう一度お試しください。'},
};
export function languageCopy(locale:TextLanguage){return copy[locale];}
/** User-requested terminology replaces these two native speed-window labels. */
export function uiStrings(locale:TextLanguage,source:Record<string,string>){return {...source,Dialogue_Setting_Popup:copy[locale].settings,Dialogue_Setting01:copy[locale].settings};}
export function languageFontFallback(locale:TextLanguage){return locale==='ja'?['jp','zh-hant','zh-hans']:locale==='zh-TW'?['zh-hant','jp','zh-hans']:['zh-hans','zh-hant','jp'];}
/** Native localization stores line breaks as the two characters \n. */
export function normalizeLocalizedText(text:string){return text.replace(/\\r\\n|\\n|\\r/g,'\n');}
export function normalizeLocale(strings:Record<string,string>){return Object.fromEntries(Object.entries(strings).map(([key,value])=>[key,typeof value==='string'?normalizeLocalizedText(value):value])) as Record<string,string>;}
