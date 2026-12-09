import {assetURL,rebaseAssetData} from './asset-mount.ts';
import {Assets} from 'pixi.js';
import {storePreparedAudio,hasPreparedAudio} from './prepared-media.ts';
/** Pixi owns decoded textures, skeletons, atlases and JSON. Audio stays separate. */
export class BrowserResources {
 private atlasText=new Map<string,Promise<string>>();
 readonly files=new Set<string>();
 async forget(url:string):Promise<void>{url=assetURL(url);this.files.delete(url);this.atlasText.delete(url);await Assets.unload(url);}
 async json<T>(url:string):Promise<T>{url=assetURL(url);const data=rebaseAssetData(await Assets.load<T>(url));this.files.add(url);return data;}
 async read(url:string):Promise<unknown>{url=assetURL(url);
  if(!/\.atlas$/i.test(url))return this.json(url);
  let result=this.atlasText.get(url);
  if(!result){result=fetch(url,{signal:AbortSignal.timeout(45000)}).then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.text();});this.atlasText.set(url,result);void result.catch(()=>this.atlasText.delete(url));}
  return result;
 }
 async load(url:string){
  url=assetURL(url);
  if(this.files.has(url))return;
  if(/\.(?:wav|mp3|ogg|m4a)$/i.test(url)){
   if(!hasPreparedAudio(url)){
    const response=await fetch(url,{signal:AbortSignal.timeout(45000)});if(!response.ok)throw Error('HTTP '+response.status);
    const bytes=await response.arrayBuffer();
    const type=response.headers.get('content-type')||undefined;
    storePreparedAudio(url,new Blob([bytes],type?{type}:undefined),bytes);
   }
  }else if(/\.(?:mp4|webm)$/i.test(url)){
   if(!hasPreparedAudio(url)){const response=await fetch(url,{signal:AbortSignal.timeout(45000)});if(!response.ok)throw Error('HTTP '+response.status);storePreparedAudio(url,await response.blob());}
  }else if(/\.(?:ttf|otf|woff2?)$/i.test(url)){
   // FontFace is registered with its source family by boot, after all bytes arrive.
   const response=await fetch(url,{signal:AbortSignal.timeout(45000)});if(!response.ok)throw Error('HTTP '+response.status);await response.arrayBuffer();
  }else await Assets.load(url);
  this.files.add(url);
 }
}
