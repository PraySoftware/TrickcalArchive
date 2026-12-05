let mount='/';
export function setAssetBase(value:string){
 const path=value.startsWith('/')&&!value.startsWith('//')?value:'/';
 mount=path.replace(/\/+$/,'')+'/';
}
export function assetURL(value:string):string{
 if(mount==='/'||value.startsWith(mount)||!/^\/(?:data|media|assets)\//.test(value))return value;
 return mount+value.slice(1);
}
/** Keep Pixi's cached JSON and its consumers on the same mounted URLs. */
export function rebaseAssetData<T>(value:T):T{
 if(typeof value==='string')return assetURL(value) as T;
 if(Array.isArray(value))return value.map(rebaseAssetData) as T;
 if(value&&typeof value==='object')for(const [key,v] of Object.entries(value)) (value as Record<string,unknown>)[key]=rebaseAssetData(v);
 return value;
}

export function isResourceURL(value:string){return /^\/(?:data|media)\//.test(value)||(mount!=='/'&&value.startsWith(mount)&&/^(?:data|media)\//.test(value.slice(mount.length)));}
