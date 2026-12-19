import {assetURL,isResourceURL} from './asset-mount.ts';
import type {GameManifest} from '../types.ts';
import type {InteractionData} from './interactions.ts';
import {resolveScriptReaction} from './script-reactions.ts';
import {dialogueVoiceKey} from './dialogue-voice.ts';
import {textLanguages,voiceLanguages,type VoiceLanguage} from './languages.ts';

const mediaPath=(s:string)=>isResourceURL(s)||/^\/(?:[^/]+\.(?:png|skel|atlas|json|wav|mp3|ogg))$/.test(s);
export function resourceURLs(value:unknown):string[]{
 const urls=new Set<string>();
 const visit=(v:unknown)=>{if(typeof v==='string'){if(mediaPath(v))urls.add(v);}else if(Array.isArray(v))v.forEach(visit);else if(v&&typeof v==='object')Object.values(v).forEach(visit);};visit(value);return [...urls];
}
interface InventoryInput {episode:{events:Record<string,any>;characters:Record<string,any>};manifest:GameManifest;voice:VoiceLanguage;common:unknown[];interactions:InteractionData;emoticonTable?:Record<string,{EmoticonType:string}>}
export function collectReplayResources(input:InventoryInput):string[]{
 return [...new Set([...textLanguages.map(({value})=>'/data/locales/'+value+'.json'),...voiceLanguages.flatMap(({value})=>collectEpisodeResources({...input,voice:value}))])].map(assetURL).sort();
}
/** All events/branches/hidden lines in this episode, plus the UI and interaction paths. */
export function collectEpisodeResources({episode,manifest:m,voice,common,interactions:i,emoticonTable}:InventoryInput):string[]{
 const urls=new Set(resourceURLs([common,m.ui,m.uiRawImages,m.uiSpines,m.uiSdfs,m.fonts,m.interactionEffects]));
 const add=(value:unknown)=>resourceURLs(value).forEach(url=>urls.add(url));
 const heroes=new Set<number>(),voiceKeys=new Set<string>(),keys=new Set<string>();
 const strings=(value:unknown)=>{if(typeof value==='string')keys.add(value);else if(Array.isArray(value))value.forEach(strings);else if(value&&typeof value==='object')Object.values(value).forEach(strings);};
 for(const frame of Object.values(episode.characters))for(const uid of frame.Characters??[])if(Number(uid))heroes.add(Number(uid));
 add(m.actorVariants?Object.values(m.actorVariants).map(id=>m.actors[id]):undefined);
 add(m.sharedCG?Object.values(m.sharedCG).map(binding=>m.actors[binding.assetId]):undefined);
 for(const event of Object.values(episode.events)){
  const dialogue=dialogueVoiceKey(event,m.scriptReactionSpeakers);if(dialogue)voiceKeys.add(dialogue);strings({...event,Voice:undefined});
  if(Number(event.CGType)===8&&typeof event.CG==='string')add(m.movies?.[event.CG]);
  for(const name of event.Filter??[])if(m.filterResources?.[name])add(m.filterResources[name]);else if(['Spotlight_1','Cartoon_Focus_Filter_1','Cartoon_Focus_Filter_2'].includes(name))add('/data/filters/'+name+'.runtime.json');
  if((event.EffectUid??[]).some((x:unknown)=>Number(x)>0)){add('/data/effects/Cartoon_Boom_1.runtime.json');add(m.effectResources);}
  if(m.scriptReactionSpeakers){const reaction=resolveScriptReaction(event,m.scriptReactionSpeakers);if(reaction)voiceKeys.add(reaction.key);}
  if((event.Emoticon??event.EmoticonUid??[]).some((x:unknown)=>Number(x)>0))add(m.actors.emoticon);
  for(const uid of event.EmoticonUid??[]){const animation=emoticonTable?.[String(uid)]?.EmoticonType;if(animation)keys.add('SFX_Emoticon_'+animation.split('_')[0]);}
  if(Number(event.Transition)>=19&&Number(event.Transition)<=22)add(m.actors[Number(event.Transition)<=20?'eyeblink_1':'eyeblink_2']);
 }
 for(const uid of heroes){
  const actor=m.characters[String(uid)]?.assetId;if(actor)add(m.actors[actor]);
  const character=i.characters[String(uid)];
  for(const skin of character?.skinUids??[character?.defaultSkinUid])for(const row of i.groups[String(skin)]?.rows??[])if(row.audioKey)voiceKeys.add(row.audioKey);
 }
 strings(common);strings(i.sfx);strings(i.smash?.grades);
 for(const key of Object.keys(m.audio).filter(k=>/Common_(?:Button|Popup)/i.test(k)))keys.add(key);
 for(const key of keys){add(m.images[key]);add(m.actors[key]);add(m.audio[key]);if(i.assets[key]&&!voiceKeys.has(key))add(i.assets[key]);}
 for(const key of voiceKeys){
  const kor=i.assets[key]?.url??m.audio[key];
  const jpn=m.audioLocales?.jpn?.[key]??i.audioLocales?.jpn?.[key];
  add(voice==='kor'?kor??jpn:jpn??kor);
 }
 // All source UI helper skeletons can be instantiated by a later text/mind state.
 add(m.actors.emoticon);add(m.actors.youngchun);
 return [...new Set([...urls].map(assetURL))].sort();
}
export function atlasPages(url:string,text:string):string[]{
 const pages:string[]=[];let newSection=true;
 for(const raw of text.split(/\r?\n/)){
  const line=raw.trim();if(!line){newSection=true;continue;}
  if(newSection&&!line.includes(':')){const resolved=new URL(line,new URL(url,'https://assets.local'));pages.push(resolved.pathname);}
  newSection=false;
 }
 return [...new Set(pages)];
}
export interface ResourceProgress {phase:'inventory'|'resources';completed:number;total:number;current:string[];progress:number}
export class ResourceLoadError extends Error {readonly url:string;constructor(url:string,cause:unknown){super(`${url}: ${cause instanceof Error?cause.message:String(cause)}`,{cause});this.name='ResourceLoadError';this.url=url;}}
const check=(signal?:AbortSignal)=>{if(signal?.aborted)throw new DOMException('Preparation cancelled','AbortError');};
export class ResourcePreparation {
 private read:(url:string)=>Promise<unknown>;
 private cached:(url:string)=>boolean;
 private concurrency:number;
 constructor(read:(url:string)=>Promise<unknown>,cached:(url:string)=>boolean=()=>false,concurrency=16){this.read=read;this.cached=cached;this.concurrency=Math.max(1,concurrency);}
 async run(urls:string[],load:(url:string)=>Promise<void>,update:(state:ResourceProgress)=>void,signal?:AbortSignal):Promise<string[]>{
  const files=new Set(urls),read=new Set<string>(),active=new Set<string>();let completed=0,failed=false;
  const report=(phase:ResourceProgress['phase'])=>{check(signal);if(!failed)update({phase,completed,total:files.size,current:[...active],progress:phase==='inventory'?0:files.size?.1+.9*completed/files.size:1});};
  const task=async(url:string,fn:()=>Promise<void>,phase:ResourceProgress['phase'],downloading=true)=>{
   check(signal);if(downloading){active.add(url);report(phase);}
   try{await fn();check(signal);}catch(error){failed=true;if(signal?.aborted)check(signal);throw new ResourceLoadError(url,error);}finally{active.delete(url);}
  };
  report('inventory');
  const invQueue:string[]=[];
  const enqueueInventory=(url:string)=>{
   if(!read.has(url)&&/\.(?:json|atlas)(?:\?|$)/i.test(url)){read.add(url);invQueue.push(url);}
  };
  for(const url of files)enqueueInventory(url);
  if(invQueue.length){
   let invRunning=0;
   await new Promise<void>((resolve,reject)=>{
    const pump=()=>{
     if(failed)return;
     while(invRunning<this.concurrency&&invQueue.length>0&&!failed){
      const url=invQueue.shift()!;
      invRunning++;
      void task(url,async()=>{
       const data=await this.read(url);
       const children=/\.atlas(?:\?|$)/i.test(url)?atlasPages(url,String(data)):resourceURLs(data);
       for(const child of children){files.add(child);enqueueInventory(child);}
      },'inventory',!this.cached(url)).then(()=>{
       invRunning--;
       if(!failed){if(invQueue.length>0)pump();else if(invRunning===0)resolve();}
      },err=>{
       invRunning--;
       reject(err);
      });
     }
     if(invRunning===0&&invQueue.length===0&&!failed)resolve();
    };
    pump();
   });
  }
  const queue=[...files];let cursor=0;report('resources');
  await Promise.all(Array.from({length:Math.min(this.concurrency,queue.length)},async()=>{
   while(cursor<queue.length&&!failed){const url=queue[cursor++];if(!this.cached(url))await task(url,()=>load(url),'resources');completed++;report('resources');}
  }));
  if(!queue.length)report('resources');return queue;
 }
}
