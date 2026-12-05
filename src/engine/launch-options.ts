import {textLanguages,voiceLanguages,type LanguagePreferences} from './languages.ts';
const dataPath=(raw:string|null,fallback:string)=>raw&&/^\/data\/[a-zA-Z0-9_./-]+\.json$/.test(raw)&&!raw.split('/').includes('..')?raw:fallback;
/** Explicit host input only. Browser language belongs to the embedding page. */
export function launchOptions(params:URLSearchParams){
 const languages:Partial<LanguagePreferences>={};
 for(const key of ['ui','story'] as const){const value=params.get(key);if(textLanguages.some(v=>v.value===value))languages[key]=value as LanguagePreferences[typeof key];}
 const voice=params.get('voice');if(voiceLanguages.some(v=>v.value===voice))languages.voice=voice as LanguagePreferences['voice'];
 return {languages,catalog:dataPath(params.get('catalog'),'/data/catalog.json'),manifest:dataPath(params.get('manifest'),'/data/manifest.json')};
}
