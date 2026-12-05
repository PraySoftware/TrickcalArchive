import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const records=execFileSync('git',['ls-files','--stage','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean).map(line=>{const tab=line.indexOf('\t'),[mode,sha,stage]=line.slice(0,tab).split(' ');return{name:line.slice(tab+1),mode,sha,stage}});
if(!records.length){console.error('No indexed files: stage the intended release before auditing.');process.exit(2)}
const failures=[];const shas=[...new Set(records.map(r=>r.sha))];
const sizes=execFileSync('git',['cat-file','--batch-check'],{cwd:root,input:shas.join('\n')+'\n',encoding:'utf8'}).trim().split('\n').map(line=>line.trim().split(' '));
if(sizes.some(([,type,size])=>type!=='blob'||Number(size)>2*1024*1024)||sizes.reduce((sum,v)=>sum+Number(v[2]),0)>32*1024*1024){console.error('Publication contains unexpected objects or oversized source blobs.');process.exit(1)}
const batch=execFileSync('git',['cat-file','--batch'],{cwd:root,input:shas.join('\n')+'\n',maxBuffer:40*1024*1024});const blobs=new Map();let offset=0;
for(const sha of shas){const end=batch.indexOf(10,offset),header=batch.subarray(offset,end).toString('utf8').split(' '),length=Number(header[2]);if(header[0]!==sha||header[1]!=='blob'||!Number.isSafeInteger(length))throw Error('Invalid Git blob response');blobs.set(sha,batch.subarray(end+1,end+1+length));offset=end+length+2}
const byName=new Map(records.map(r=>[r.name,r]));const whitelist=byName.get('ui-assets.json');if(!whitelist)throw Error('Staged ui-assets.json is required');const allowed=new Map(JSON.parse(blobs.get(whitelist.sha).toString('utf8')).allowedImages.map(item=>[item.path,item]));
const blocked=/^(?:public\/(?:data|media|assets)\/|docs\/evidence\/|(?:node_modules|dist|output|\.cache|\.playwright-cli)\/)/;
const media=/\.(?:skel|atlas|bundle|apk|wav|ogg|mp3|flac|opus|mp4|webm|mov|ttf|otf|woff2?|zip|7z|gz|dll|so|exe|pem|key)$/i;
const images=/\.(?:png|jpe?g|webp|gif|svg|ico)$/i;
const jsonFiles=new Set(['package.json','package-lock.json','tsconfig.json','resource-contract.json','ui-assets.json','test-suites.json','.prettierrc.json']);
for(const record of records){const {name,mode,stage}=record;
 if(stage!=='0'||!['100644','100755'].includes(mode)){failures.push(`${name}: unresolved or non-regular indexed file`);continue}
 if(blocked.test(name)||media.test(name)||/^(?:\.env(?:\..*)?)$/.test(name)&&name!=='.env.example'){failures.push(`${name}: private resource or local environment file`);continue}
 const bytes=blobs.get(record.sha);
 if(images.test(name)){const item=allowed.get(name),sum=crypto.createHash('sha256').update(bytes).digest('hex');if(!item||item.sha256!==sum)failures.push(`${name}: indexed image does not match the indexed UI allowlist`);continue}
 if(bytes.includes(0)){failures.push(`${name}: unexpected indexed binary payload`);continue}
 if(name.endsWith('.json')&&!jsonFiles.has(name)){failures.push(`${name}: JSON is not on the reviewed source/configuration list`);continue}
 const text=bytes.toString('utf8');
 if(/(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/.test(text))failures.push(`${name}: possible indexed credential`);
 if(/data:[^\s'";]+;base64,[A-Za-z0-9+/=]{1024,}/.test(text))failures.push(`${name}: embedded binary payload`);
 if(name.endsWith('.json')&&/(?:"compressedBlob"|"m_ParsedForm"|"rawRow")\s*:/.test(text))failures.push(`${name}: extracted game payload`);
}
if(failures.length){console.error(failures.join('\n'));process.exit(1)}console.log(`PASS: ${records.length} actual indexed blobs; ${allowed.size} approved UI images; no game-resource files.`);
