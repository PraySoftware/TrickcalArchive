/** Validate private exported prefabs against the actual runtime before preparation. */
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
import {validateParticleDefinition,sampleFilterParticles} from '../src/render/filters.ts';
const root=path.resolve(process.argv[2]??'');
if(!process.argv[2]||!fs.existsSync(path.join(root,'public/data')))throw Error('Expected private exporter output directory');
const files=[];
for(const category of ['effects','filters'])for(const name of fs.readdirSync(path.join(root,'public/data',category)).filter(n=>n.endsWith('.runtime.json'))){
 const relative=`data/${category}/${name}`,bytes=fs.readFileSync(path.join(root,'public',relative));
 const row={path:relative,sha256:crypto.createHash('sha256').update(bytes).digest('hex'),supported:false};
 try{const definition=JSON.parse(bytes);validateParticleDefinition(definition);for(const phase of ['Start','Loop','End'])for(const t of [0,.1,1,5])sampleFilterParticles(definition,t,phase);row.supported=true;}catch(error){row.reason=String(error);}
 files.push(row);
}
fs.writeFileSync(path.join(root,'validation.json'),JSON.stringify({files},null,2));
console.log(JSON.stringify({total:files.length,supported:files.filter(r=>r.supported).length,rejected:files.filter(r=>!r.supported).map(r=>({path:r.path,reason:r.reason}))}));
