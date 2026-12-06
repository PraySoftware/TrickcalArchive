import type { ActorAsset } from './actors/ActorLayer.ts';
import type { UIManifest } from './ui/prefab.ts';
import type { HistoryPortraits } from './engine/history-portraits.ts';
export interface GameManifest extends UIManifest {
  historyPortraits?:HistoryPortraits;
  images:Record<string,string>;
  audio:Record<string,string>;
  audioLocales?:Record<string,Record<string,string>>;
  actors:Record<string,ActorAsset>;
  actorVariants?:Record<string,string>;
  actorSkinDefaults?:Record<string,string>;
  actorSkinUids?:Record<string,number>;
  animationBlending?:Record<string,import('./actors/native-blending.ts').NativeBlendRow[]>;
  sharedCG?:Record<string,{assetId:string;senderResources:Record<string,string>}>;
  scriptReactionSpeakers?:import('./engine/script-reactions.ts').ScriptReactionSpeakers;
  effectResources?:Record<string,string>;
  filterResources?:Record<string,string>;
  movies?:Record<string,{url:string}>;
  characters:Record<string,{assetId:string;displayName:string;color?:string;scale?:number}>;
  fonts:{regularUrl:string;cjkUrl:string;japaneseUrl:string};
}
export interface MoveStep {
  Key:string;MoveType:number;MoveValue:string[];EaseType:number;Duration:number;Delay:number;
  IsRelative:boolean;LoopType:number;LoopCount:number;Event:string;
}
export const nums=(v:unknown):number[]=>Array.isArray(v)?v.map(Number):[];
export const strings=(v:unknown):(string|null)[]=>Array.isArray(v)?v.map(x=>typeof x==='string'?x:null):[];
export const bools=(v:unknown):boolean[]=>Array.isArray(v)?v.map(Boolean):[];
