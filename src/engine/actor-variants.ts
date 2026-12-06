import type {ActorAsset} from '../actors/ActorLayer.ts';

export interface ActorVariantManifest {
 actors:Record<string,ActorAsset>;
 characters:Record<string,{assetId:string}>;
 /** Exact CharacterType/unit/SkinKey source route, separate from the internal Spine skin. */
 actorVariants?:Record<string,string>;
}
export function actorVariantKey(type:number,uid:number,skinKey='Normal'):string {
 if(!Number.isInteger(type)||type<0||type>7)throw Error('Character type is not a native actor type: '+type);
 if(!Number.isSafeInteger(uid)||uid<=0)throw Error('Character identity is invalid: '+uid);
 return JSON.stringify([type,uid,skinKey||'Normal']);
}
export function resolveFrameActor(manifest:ActorVariantManifest,frame:Record<string,unknown>,slot:number):ActorAsset|undefined {
 const at=(v:unknown)=>Array.isArray(v)?v[slot]:undefined;
 const uid=Number(at(frame.Characters)||0);if(!uid)return;
 const type=Number(at(frame.CharacterTypes)||0),skin=at(frame.SkinKeys);
 const key=actorVariantKey(type,uid,typeof skin==='string'?skin:'Normal');
 const assetId=manifest.actorVariants?manifest.actorVariants[key]:manifest.characters[String(uid)]?.assetId;
 if(manifest.actorVariants&&!Object.hasOwn(manifest.actorVariants,key))throw Error('Missing actor variant: '+key);
 if(!assetId)return;
 const asset=manifest.actors[assetId];if(!asset)throw Error('Actor variant asset is not in manifest: '+assetId);
 return asset;
}
/** Native DialogueHero.SetSpineSetting: explicit skin -> native default -> default. */
export function nativeStorySkin(requested:string|undefined,nativeDefault:string,names:readonly string[]):string {
 for(const candidate of [requested,nativeDefault,'default'])if(candidate&&names.includes(candidate))return candidate;
 throw Error('No original native skin candidate is present: '+requested+'/'+nativeDefault);
}
