const TYPES=new Set(['image/png','image/webp','audio/wav','audio/mpeg','video/mp4','font/ttf','application/octet-stream','text/plain; charset=utf-8']);
const REPLICA_ORIGINS=Object.freeze({1:'https://story-assets.praysoftware.moe',2:'https://trickcal-story-assets-2.pages.dev',3:'https://trickcal-story-assets-3.pages.dev',4:'https://trickcal-story-assets-4.pages.dev'});
const ETAG=/^[a-f0-9]{64}$/;
const error=(status,message,extra={})=>new Response(message,{status,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...extra}});
const tagsMatch=(header,etag,weak=true)=>header?.split(',').some(value=>value.trim()==='*'||(weak?value.trim().replace(/^W\//,''):value.trim())===etag);
function byteRange(header,size){
 const m=/^bytes=(\d*)-(\d*)$/.exec(header);
 if(!m||(!m[1]&&!m[2]))return null;
 let start,end;
 if(!m[1]){const suffix=Number(m[2]);if(!Number.isSafeInteger(suffix)||suffix<=0)return null;start=Math.max(0,size-suffix);end=size-1;}
 else{start=Number(m[1]);end=m[2]?Number(m[2]):size-1;if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>=size||end<start)return null;end=Math.min(end,size-1);}
 return {start,end,length:end-start+1,header:`bytes=${start}-${end}`,contentRange:`bytes ${start}-${end}/${size}`};
}
function responseHeaders(path,entry,range){
 return new Headers({'content-type':entry.type,'content-length':String(range?.length??entry.size),'etag':'"'+entry.sha256+'"','accept-ranges':'bytes','cloudflare-cdn-cache-control':'no-store','cdn-cache-control':'no-store','cache-control':/\/pool\/[a-f0-9]{64}\./.test(path)?'private, max-age=31536000, immutable':'private, max-age=3600','cross-origin-resource-policy':'same-origin','referrer-policy':'no-referrer','x-content-type-options':'nosniff',...(range?{'content-range':range.contentRange}:{})});
}
function lengthCheckedBody(body,length,ctx){
 if(typeof FixedLengthStream!=='undefined'){
  const fixed=new FixedLengthStream(length);
  ctx.waitUntil(body.pipeTo(fixed.writable).catch(()=>{}));
  return fixed.readable;
 }
 // Node verification fallback; the production runtime uses FixedLengthStream.
 let seen=0;
 return body.pipeThrough(new TransformStream({transform(chunk,controller){seen+=chunk.byteLength;if(seen>length)throw Error('Replica length overflow');controller.enqueue(chunk);},flush(){if(seen!==length)throw Error('Replica length mismatch');}}));
}
export function createMediaHandler(manifest,dependencies={}){
 const originFetch=dependencies.originFetch??fetch;
 return async(request,env,ctx)=>{
  try{
   let limited;try{limited=await env.IP_LIMIT.limit({key:request.headers.get('CF-Connecting-IP')??'unknown'})}catch{return error(503,'Rate limiter unavailable')}
   if(!limited.success)return error(429,'Too many requests',{'retry-after':'60'});
   if(request.headers.get('Sec-Fetch-Site')==='cross-site')return error(403,'Cross-site media use denied');
   const url=new URL(request.url);let path;
   try{path=decodeURIComponent(url.pathname)}catch{return error(404,'Media not found')}
   if(url.search||!path.startsWith('/trickcal/media/')||/%2f|%5c/i.test(url.pathname)||path.includes('\\')||path.slice(1).split('/').some(p=>p===''||p==='.'||p==='..')||!Object.hasOwn(manifest.files,path))return error(404,'Media not found');
   if(!['GET','HEAD'].includes(request.method))return error(405,'Read only',{'allow':'GET, HEAD'});
   const entry=manifest.files[path];
   if(!/^[a-f0-9]{32}$/.test(entry.id)||!ETAG.test(entry.sha256)||!Number.isSafeInteger(entry.size)||entry.size<=0||!TYPES.has(entry.type))return error(503,'Invalid published metadata');
   const etag='"'+entry.sha256+'"';
   const headers=responseHeaders(path,entry);
   if(request.headers.has('If-Match')&&!tagsMatch(request.headers.get('If-Match'),etag,false))return error(412,'Precondition failed');
   if(tagsMatch(request.headers.get('If-None-Match'),etag)){
    headers.delete('content-length');return new Response(null,{status:304,headers});
   }
   let range;
   if(request.headers.has('Range')&&(!request.headers.has('If-Range')||request.headers.get('If-Range')===etag)){
    range=byteRange(request.headers.get('Range'),entry.size);
    if(!range)return error(416,'Range not satisfiable',{'content-range':`bytes */${entry.size}`});
   }
   const outgoingHeaders=responseHeaders(path,entry,range);let replicaOutcome='not-used';
   const status=range?206:200;
   if(request.method==='HEAD')return new Response(null,{status,headers:outgoingHeaders});
   let cache=dependencies.cache;
   if(!cache){try{cache=await caches.open('trickcal-published-media-v1')}catch{/* cache failure still needs budget */}}
   const cacheKey=new Request(`https://archive.praysoftware.moe/__story_media_cache/${encodeURIComponent(manifest.release)}/${entry.sha256}`);
   try{
    const cached=await cache?.match(new Request(cacheKey,{headers:range?{Range:range.header}:{}}));
    if(cached&&cached.status===status&&cached.headers.get('content-length')===String(range?.length??entry.size)&&cached.headers.get('etag')===etag){outgoingHeaders.set('x-story-delivery','cache');return new Response(cached.body,{status,headers:outgoingHeaders});}
   }catch{/* cache failure cannot bypass budget */}
   // Static publication replica is a separate Pages project. No origin credentials go there.
   // Pages does not natively provide 206, so cold ranges keep the bounded PSS path.
   const replicaOrigin=REPLICA_ORIGINS[entry.replica_shard??1];
   if(env.ENABLE_STATIC_REPLICA==='true'&&!range&&replicaOrigin&&/^[a-f0-9]{32}$/.test(entry.replica_etag??'')){
    try{
     const replicaPath='/'+encodeURIComponent(manifest.release)+path.slice('/trickcal'.length).split('/').map(encodeURIComponent).join('/');
     const replica=await originFetch(new Request(replicaOrigin+replicaPath,{headers:{'accept-encoding':'identity'},redirect:'manual',signal:AbortSignal.any([request.signal,AbortSignal.timeout(45000)])}));
     if(replica.status===200&&replica.headers.get('etag')==='\"'+entry.replica_etag+'\"'&&(!replica.headers.has('content-length')||replica.headers.get('content-length')===String(entry.size))&&!replica.headers.has('content-encoding')){
      outgoingHeaders.set('x-story-delivery','static');
      const reply=new Response(lengthCheckedBody(replica.body,entry.size,ctx),{headers:outgoingHeaders});
      if(cache&&entry.size<=8*1024*1024){const stored=reply.clone();stored.headers.set('cache-control','public, max-age=86400');stored.headers.delete('cloudflare-cdn-cache-control');stored.headers.delete('cdn-cache-control');ctx.waitUntil(cache.put(cacheKey,stored).catch(()=>{}));}
      return reply;
     }
     replicaOutcome=replica.status!==200?'status-'+replica.status:replica.headers.has('content-encoding')?'encoding':replica.headers.get('etag')!=='\"'+entry.replica_etag+'\"'?'identity':'length';
     void replica.body?.cancel().catch(()=>{});
    }catch{replicaOutcome='network';/* The PSS fallback below must still reserve its budget. */}
   }
   if(!env.FILE_API_KEY||!env.CF_ACCESS_CLIENT_ID||!env.CF_ACCESS_CLIENT_SECRET)return error(503,'Media origin unavailable');
   let reserved;try{reserved=await env.ORIGIN_BUDGET.getByName('published-media').reserve(range?.length??entry.size)}catch{return error(503,'Origin budget unavailable')}
   if(!reserved)return error(429,'Daily media origin budget exhausted',{'retry-after':'60'});
   const originHeaders=new Headers({'authorization':'Bearer '+env.FILE_API_KEY,'cf-access-client-id':env.CF_ACCESS_CLIENT_ID,'cf-access-client-secret':env.CF_ACCESS_CLIENT_SECRET,'accept-encoding':'identity'});
   if(range)originHeaders.set('Range',range.header);
   let res;
   try{res=await originFetch(new Request('https://file.praysoftware.moe/v1/files/'+entry.id,{headers:originHeaders,redirect:'manual',cache:'no-store',signal:AbortSignal.any([request.signal,AbortSignal.timeout(45000)])}))}catch{return error(502,'Media origin unavailable')}
   if(res.status!==status||res.headers.get('content-length')!==String(range?.length??entry.size)||res.headers.get('etag')!==etag||(range&&res.headers.get('content-range')!==range.contentRange)||res.headers.has('content-encoding')){
    void res.body?.cancel().catch(()=>{});return error(502,'Invalid media origin response');
   }
   outgoingHeaders.set('x-story-delivery','storage');outgoingHeaders.set('x-story-replica',replicaOutcome);
   const reply=new Response(res.body,{status,headers:outgoingHeaders});
   if(cache&&!range&&entry.size<=8*1024*1024){
    const stored=reply.clone();stored.headers.set('cache-control','public, max-age=86400');stored.headers.delete('cloudflare-cdn-cache-control');stored.headers.delete('cdn-cache-control');
    ctx.waitUntil(cache.put(cacheKey,stored).catch(()=>{}));
   }
   return reply;
  }catch{return error(503,'Media unavailable')}
 };
}
