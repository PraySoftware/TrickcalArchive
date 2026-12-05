/** Pin the exact content-derived ETag used by Wrangler4.98 Pages asset uploads. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import blake3 from 'blake3-wasm';
import {parseArgs} from 'node:util';
const {values}=parseArgs({options:{manifest:{type:'string'},pack:{type:'string'}}});
if(!values.manifest||!values.pack)throw Error('Required --manifest and --pack');
const manifest=JSON.parse(fs.readFileSync(values.manifest,'utf8')),root=path.resolve(values.pack);
for(const [url,entry] of Object.entries(manifest.files)){
 if(!url.startsWith('/trickcal/media/'))throw Error('Unknown resource namespace');
 const file=path.resolve(root,url.slice('/trickcal/'.length));
 if(!file.startsWith(root+path.sep))throw Error('Resource leaves the pack');
 const bytes=fs.readFileSync(file);
 if(bytes.length!==entry.size||crypto.createHash('sha256').update(bytes).digest('hex')!==entry.sha256)throw Error('Resource digest differs from imported object');
 // Exact pinned Wrangler src/pages/hash.ts algorithm; live acceptance also verifies it.
 entry.replica_etag=blake3.hash(bytes.toString('base64')+path.extname(file).substring(1)).toString('hex').slice(0,32);
}
fs.writeFileSync(values.manifest+'.tmp',JSON.stringify(manifest));fs.renameSync(values.manifest+'.tmp',values.manifest);
console.log('Pinned Pages content hashes:',Object.keys(manifest.files).length);
