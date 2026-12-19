import test from 'node:test';
import assert from 'node:assert/strict';
import {createMediaHandler} from '../src/media.mjs';
const sha='a'.repeat(64), id='b'.repeat(32), path='/trickcal/media/pool/'+sha+'.wav';
const entry={id,sha256:sha,size:6,type:'audio/wav'};
const manifest={release:'unit-v1',files:{[path]:entry}};
function fixture(options={}){
 const calls=[],stored=new Map(),pending=[];let allowed=options.allowed??true;
 const cache={async match(req){const r=stored.get(req.url);if(!r)return;const range=req.headers.get('Range');if(range){const m=/bytes=(\d+)-(\d+)/.exec(range);const bytes=new Uint8Array(await r.clone().arrayBuffer()).slice(+m[1],+m[2]+1);return new Response(bytes,{status:206,headers:{...Object.fromEntries(r.headers),'content-length':String(bytes.length),'content-range':`bytes ${m[1]}-${m[2]}/6`}})}return r.clone()},async put(req,r){const bytes=await r.arrayBuffer();stored.set(req.url,new Response(bytes,{status:r.status,headers:r.headers}))}};
 const env={ENABLE_STATIC_REPLICA:options.replica?'true':'false',FILE_API_KEY:'test-key',CF_ACCESS_CLIENT_ID:'test-id',CF_ACCESS_CLIENT_SECRET:'test-secret',IP_LIMIT:{async limit(){if(options.rateFail)throw Error('fail');return {success:options.rate!==false}}},ORIGIN_BUDGET:{getByName(){return {async reserve(){if(options.budgetFail)throw Error('fail');return allowed}}}}};
 const originFetch=async req=>{calls.push(req);if(new URL(req.url).hostname==='story-assets.praysoftware.moe'){if(options.replicaError)return new Response('Unavailable',{status:503});return new Response(options.replicaBody??'abcdef',{headers:{...(options.replicaNoLength?{}:{'content-length':'6'}),'etag':'\"'+(options.replicaWrong?'d':'c').repeat(32)+'\"'}})}if(options.fail)throw Error('upstream');if(options.error)return new Response('private access diagnostics',{status:403,headers:{'set-cookie':'SECRET'}});let body='abcdef',status=200,headers={'content-length':'6','etag':'"'+sha+'"','set-cookie':'SECRET','cf-access-jwt-assertion':'SECRET'};const range=req.headers.get('Range');if(range){const m=/bytes=(\d+)-(\d+)/.exec(range);body=body.slice(+m[1],+m[2]+1);status=206;headers['content-range']=`bytes ${m[1]}-${m[2]}/6`;headers['content-length']=String(body.length)}if(options.badSize)headers['content-length']='999';if(options.badTag)headers.etag='"wrong"';return new Response(body,{status,headers})};
 const chosen=options.replica?{...manifest,files:{[path]:{...entry,replica_etag:'c'.repeat(32)}}}:manifest;const handler=createMediaHandler(chosen,{originFetch,cache});
 return {calls,stored,env,setAllowed(value){allowed=value},async request(url=path,init={}){const res=await handler(new Request('https://archive.praysoftware.moe'+url,init),env,{waitUntil(p){pending.push(p)}});await Promise.all(pending.splice(0));return res}};
}
test('only exact published paths can contact origin',async()=>{for(const p of ['/v1/files/'+id,path+'/extra','/trickcal/media/missing.wav','/trickcal/media/%2fsecret',path+'?url=https://evil.test','/trickcal/media/%252e%252e/private']){const f=fixture();assert.equal((await f.request(p)).status,404);assert.equal(f.calls.length,0)}});
test('write methods are rejected without source access',async()=>{const f=fixture();assert.equal((await f.request(path,{method:'POST',body:'bad'})).status,405);assert.equal(f.calls.length,0)});
test('limiter and cross-site protection apply before cache and source',async()=>{for(const o of [{rate:false},{rateFail:true}]){const f=fixture(o);assert.ok([429,503].includes((await f.request()).status));assert.equal(f.calls.length,0)}const f=fixture();assert.equal((await f.request(path,{headers:{'Sec-Fetch-Site':'cross-site'}})).status,403);assert.equal(f.calls.length,0)});
test('inline MIME and controlled headers replace all upstream auth details',async()=>{const f=fixture();const r=await f.request();assert.equal(r.status,200);assert.equal(await r.text(),'abcdef');assert.equal(r.headers.get('Content-Type'),'audio/wav');assert.equal(r.headers.get('Content-Disposition'),null);assert.equal(r.headers.get('set-cookie'),null);assert.equal(r.headers.get('cf-access-jwt-assertion'),null);assert.equal(r.headers.get('Cross-Origin-Resource-Policy'),'same-origin');assert.equal(f.calls[0].url,'https://file.praysoftware.moe/v1/files/'+id);assert.equal(f.calls[0].headers.get('authorization'),'Bearer test-key')});
test('cache is shared by content and cache-only mode rejects cold requests',async()=>{const f=fixture();await f.request();f.setAllowed(false);assert.equal((await f.request()).status,200);assert.equal(f.calls.length,1);const cold=fixture({allowed:false});assert.equal((await cold.request()).status,429);assert.equal(cold.calls.length,0)});
test('failed budget rejects source access',async()=>{const f=fixture({budgetFail:true});assert.equal((await f.request()).status,503);assert.equal(f.calls.length,0)});
test('HEAD serves published metadata without origin body',async()=>{const f=fixture();const r=await f.request(path,{method:'HEAD'});assert.equal(r.status,200);assert.equal(r.headers.get('Content-Length'),'6');assert.equal(await r.text(),'');assert.equal(f.calls.length,0)});
test('conditional matching supports weak tags and prioritizes If-None-Match',async()=>{const f=fixture();assert.equal((await f.request(path,{headers:{'If-None-Match':'W/"'+sha+'"'}})).status,304);assert.equal(f.calls.length,0);const r=await f.request(path,{headers:{'If-None-Match':'"different"','If-Modified-Since':'Wed, 01 Jan 2100 00:00:00 GMT'}});assert.equal(r.status,200)});
test('single and suffix ranges preserve exact bytes and never poison full cache',async()=>{for(const [range,body] of [['bytes=1-3','bcd'],['bytes=-2','ef'],['bytes=4-','ef']]){const f=fixture();const r=await f.request(path,{headers:{Range:range}});assert.equal(r.status,206);assert.equal(await r.text(),body);assert.equal(f.stored.size,0);assert.equal(await (await f.request()).text(),'abcdef')}});
test('range can be served from full cached content',async()=>{const f=fixture();await f.request();f.setAllowed(false);const r=await f.request(path,{headers:{Range:'bytes=1-2'}});assert.equal(r.status,206);assert.equal(await r.text(),'bc');assert.equal(f.calls.length,1)});
test('invalid and unsatisfiable ranges stop before source',async()=>{for(const range of ['bytes=6-','bytes=2-1','bytes=-0','bytes=1-2,4-5','nonsense']){const f=fixture();const r=await f.request(path,{headers:{Range:range}});assert.equal(r.status,416);assert.equal(r.headers.get('Content-Range'),'bytes */6');assert.equal(f.calls.length,0)}});
test('If-Range mismatch falls back to full response',async()=>{const f=fixture();const r=await f.request(path,{headers:{Range:'bytes=1-2','If-Range':'"old"'}});assert.equal(r.status,200);assert.equal(await r.text(),'abcdef');assert.equal(f.calls[0].headers.get('Range'),null)});
test('origin errors and corrupted metadata are sanitized and never cached',async()=>{for(const options of [{fail:true},{error:true},{badSize:true},{badTag:true}]){const f=fixture(options);const r=await f.request();assert.equal(r.status,502);assert.ok(!(await r.text()).includes('private access'));assert.equal(f.stored.size,0)}});
test('client auth, cookies and arbitrary headers never reach origin',async()=>{const f=fixture();await f.request(path,{headers:{Authorization:'Bearer attacker',Cookie:'stolen',Host:'evil.test','X-Other':'bad'}});const h=f.calls[0].headers;assert.equal(h.get('cookie'),null);assert.equal(h.get('host'),null);assert.equal(h.get('x-other'),null);assert.equal(h.get('cf-access-client-id'),'test-id')});

test('published CDN replica serves full reads without source budget or credentials',async()=>{const f=fixture({replica:true,allowed:false});const r=await f.request();assert.equal(r.status,200);assert.equal(await r.text(),'abcdef');assert.equal(f.calls.length,1);assert.equal(f.calls[0].url,'https://story-assets.praysoftware.moe/unit-v1/media/pool/'+sha+'.wav');for(const key of ['authorization','cf-access-client-id','cf-access-client-secret','cookie'])assert.equal(f.calls[0].headers.get(key),null);assert.equal(r.headers.get('etag'),'"'+sha+'"')});
test('failed replica cannot bypass bounded PSS fallback',async()=>{const f=fixture({replica:true,replicaError:true,allowed:false});assert.equal((await f.request()).status,429);assert.equal(f.calls.length,1);const available=fixture({replica:true,replicaError:true});assert.equal((await available.request()).status,200);assert.equal(available.calls.length,2)});
test('cold range remains a bounded native PSS range request',async()=>{const f=fixture({replica:true});const r=await f.request(path,{headers:{Range:'bytes=1-2'}});assert.equal(r.status,206);assert.equal(await r.text(),'bc');assert.equal(new URL(f.calls[0].url).hostname,'file.praysoftware.moe')});

test('same-size replica with a different content-derived ETag is rejected',async()=>{const f=fixture({replica:true,replicaWrong:true,allowed:false});assert.equal((await f.request()).status,429);assert.equal(f.calls.length,1);assert.equal(f.stored.size,0)});

test('trusted Pages identity can declare the expected length when CDN streams without that header',async()=>{const f=fixture({replica:true,replicaNoLength:true,allowed:false});const r=await f.request();assert.equal(r.status,200);assert.equal(r.headers.get('content-length'),'6');assert.equal(await r.text(),'abcdef');assert.equal(f.calls.length,1)});

test('replica stream truncation or overflow errors its body and cannot populate cache',async()=>{for(const replicaBody of ['abc','abcdefg']){const f=fixture({replica:true,replicaNoLength:true,replicaBody});const r=await f.request();await assert.rejects(r.arrayBuffer());assert.equal(f.stored.size,0)}});

test('external CDN cannot cache a response ahead of request protection',async()=>{for(const replica of [false,true]){const f=fixture({replica});for(const init of [{},{method:'HEAD'},{headers:{Range:'bytes=0-1'}}]){const r=await f.request(path,init);assert.equal(r.headers.get('cloudflare-cdn-cache-control'),'no-store');assert.equal(r.headers.get('cdn-cache-control'),'no-store');assert.match(r.headers.get('cache-control'),/^private,/);}for(const stored of f.stored.values()){assert.equal(stored.headers.get('cloudflare-cdn-cache-control'),null);assert.equal(stored.headers.get('cdn-cache-control'),null);assert.equal(stored.headers.get('cache-control'),'public, max-age=86400');}}});

test('audio/mpeg and allowlisted shard 2 replica route cleanly without untrusted hosts',async()=>{
 const mp3Path='/trickcal/media/pool/'+sha+'.mp3';
 const mp3Entry={id,sha256:sha,size:6,type:'audio/mpeg',replica_etag:'c'.repeat(32),replica_shard:2};
 const calls=[];
 const handler=createMediaHandler({release:'unit-v2',files:{[mp3Path]:mp3Entry}},{
  originFetch:async req=>{calls.push(req.url);return new Response('abcdef',{headers:{'content-length':'6','etag':'"'+'c'.repeat(32)+'"'}})},
  cache:{async match(){},async put(){}},
 });
 const env={ENABLE_STATIC_REPLICA:'true',FILE_API_KEY:'k',CF_ACCESS_CLIENT_ID:'i',CF_ACCESS_CLIENT_SECRET:'s',IP_LIMIT:{async limit(){return {success:true}}},ORIGIN_BUDGET:{getByName(){return {async reserve(){return false}}}}};
 const res=await handler(new Request('https://archive.praysoftware.moe'+mp3Path),env,{waitUntil(){}});
 assert.equal(res.status,200);
 assert.equal(res.headers.get('Content-Type'),'audio/mpeg');
 assert.equal(calls[0],'https://trickcal-story-assets-2.pages.dev/unit-v2/media/pool/'+sha+'.mp3');
});

test('video/mp4 and allowlisted shard 4 replica route cleanly without untrusted hosts',async()=>{
 const mp4Path='/trickcal/media/pool/'+sha+'.mp4';
 const mp4Entry={id,sha256:sha,size:6,type:'video/mp4',replica_etag:'c'.repeat(32),replica_shard:4};
 const calls=[];
 const handler=createMediaHandler({release:'unit-v4',files:{[mp4Path]:mp4Entry}},{
  originFetch:async req=>{calls.push(req.url);return new Response('abcdef',{headers:{'content-length':'6','etag':'"'+'c'.repeat(32)+'"'}})},
  cache:{async match(){},async put(){}},
 });
 const env={ENABLE_STATIC_REPLICA:'true',FILE_API_KEY:'k',CF_ACCESS_CLIENT_ID:'i',CF_ACCESS_CLIENT_SECRET:'s',IP_LIMIT:{async limit(){return {success:true}}},ORIGIN_BUDGET:{getByName(){return {async reserve(){return false}}}}};
 const res=await handler(new Request('https://archive.praysoftware.moe'+mp4Path),env,{waitUntil(){}});
 assert.equal(res.status,200);
 assert.equal(res.headers.get('Content-Type'),'video/mp4');
 assert.equal(calls[0],'https://trickcal-story-assets-4.pages.dev/unit-v4/media/pool/'+sha+'.mp4');
});
