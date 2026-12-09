/** Pin the exact content-derived ETag used by Wrangler4.98 Pages asset uploads. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import blake3 from 'blake3-wasm';
import {parseArgs} from 'node:util';
const {values}=parseArgs({options:{manifest:{type:'string'},pack:{type:'string'},shards:{type:'string',default:'1'}}});
if(!values.manifest||!values.pack)throw Error('Required --manifest and --pack');
const shards=Number(values.shards);
if(!Number.isInteger(shards)||shards<1||shards>3)throw Error('Unsupported --shards count');
const manifest=JSON.parse(fs.readFileSync(values.manifest,'utf8')),root=path.resolve(values.pack);
const counts=new Map();
for(const [url,entry] of Object.entries(manifest.files)){
 if(!url.startsWith('/trickcal/media/'))throw Error('Unknown resource namespace');
 const file=path.resolve(root,url.slice('/trickcal/'.length));
 if(!file.startsWith(root+path.sep))throw Error('Resource leaves the pack');
 const bytes=fs.readFileSync(file);
 if(bytes.length!==entry.size||crypto.createHash('sha256').update(bytes).digest('hex')!==entry.sha256)throw Error('Resource digest differs from imported object');
 // Exact pinned Wrangler src/pages/hash.ts algorithm; live acceptance also verifies it.
 entry.replica_etag=blake3.hash(bytes.toString('base64')+path.extname(file).substring(1)).toString('hex').slice(0,32);
 if(shards>1){
  const shard=Number.isInteger(entry.replica_shard)&&entry.replica_shard>=1&&entry.replica_shard<=shards?entry.replica_shard:(parseInt(entry.sha256.slice(0,8),16)%shards)+1;
  entry.replica_shard=shard;
  counts.set(shard,(counts.get(shard)??0)+1);
 }else{
  delete entry.replica_shard;
 }
}
fs.writeFileSync(values.manifest+'.tmp',JSON.stringify(manifest));fs.renameSync(values.manifest+'.tmp',values.manifest);
console.log('Pinned Pages content hashes:',Object.keys(manifest.files).length,shards>1?Object.fromEntries(counts):'');
