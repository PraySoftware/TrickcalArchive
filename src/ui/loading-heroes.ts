import type {TextLanguage} from '../engine/languages.ts';
import type {Skeleton} from '@esotericsoftware/spine-core';

export interface LoadingHero {
 uid:number;actor:{skeletonUrl:string;atlasUrl:string};skin:string;
 locales:Record<TextLanguage,{name:string;title:string;quote:string}>;
 loadingAnimation:string;completeAnimation:string;position:[number,number];
}
/** The ordinary loading pool uses each native IsDefault outfit's SpineStandingSkinName. */
export function applyLoadingSkin(skeleton:Skeleton,hero:LoadingHero):void{
 if(!hero.skin||!skeleton.data.findSkin(hero.skin))throw Error('Loading hero skin unavailable: '+hero.uid+' / '+hero.skin);
 skeleton.setSkinByName(hero.skin);skeleton.setSlotsToSetupPose();
}
/** Native ordinary SetData(0): one uniform integer draw; consecutive repeats are valid. */
export function selectLoadingHero(heroes:readonly LoadingHero[],uid=0,random= Math.random):LoadingHero{
 if(!heroes.length)throw Error('Loading hero pool is empty');
 const hero=uid?heroes.find(h=>h.uid===uid):heroes[Math.floor(random()*heroes.length)];
 if(!hero)throw Error('Loading hero unavailable: '+uid);
 return hero;
}
/** LoadingHero.SetSpineAni first checks FindAnimation, then uses Animations[0].Name. */
export function loadingAnimationName(requested:string,animations:readonly {name:string}[]):string{
 const name=animations.find(a=>a.name===requested)?.name??animations[0]?.name;
 if(!name)throw Error('Loading skeleton has no animations');
 return name;
}
