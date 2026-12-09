import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const helper=new URL('../../../tools/stamp-pages-replica.mjs',import.meta.url);
function fixture(t){const temp=fs.realpathSync(os.tmpdir()),root=fs.mkdtempSync(path.join(temp,'story-replica-stamp-'));t.after(()=>{const target=fs.realpathSync(root);if(path.dirname(target)!==temp||!path.basename(target).startsWith('story-replica-stamp-'))throw Error('Unsafe test cleanup');fs.rmSync(target,{recursive:true,force:true});});const pack=path.join(root,'pack');fs.mkdirSync(path.join(pack,'media'),{recursive:true});const file=path.join(pack,'media','a.png');fs.writeFileSync(file,'abcdef');const manifest=path.join(root,'manifest.json');fs.writeFileSync(manifest,JSON.stringify({release:'unit',files:{'/trickcal/media/a.png':{size:6,sha256:crypto.createHash('sha256').update('abcdef').digest('hex')}}}));return {file,manifest,pack,run:()=>spawnSync(process.execPath,[fileURLToPath(helper),'--manifest',manifest,'--pack',pack],{encoding:'utf8'})}}
test('stamp pins content-derived Pages identity after SHA verification',t=>{const f=fixture(t);assert.equal(f.run().status,0);const entry=JSON.parse(fs.readFileSync(f.manifest,'utf8')).files['/trickcal/media/a.png'];assert.match(entry.replica_etag,/^[a-f0-9]{32}$/)});
test('same-size changed bytes never update the approved private manifest',t=>{const f=fixture(t),before=fs.readFileSync(f.manifest,'utf8');fs.writeFileSync(f.file,'WRONG!');assert.notEqual(f.run().status,0);assert.equal(fs.readFileSync(f.manifest,'utf8'),before)});
test('stamp with --shards 2 assigns deterministic replica_shard',t=>{const f=fixture(t);const r=spawnSync(process.execPath,[fileURLToPath(helper),'--manifest',f.manifest,'--pack',f.pack,'--shards','2'],{encoding:'utf8'});assert.equal(r.status,0);const entry=JSON.parse(fs.readFileSync(f.manifest,'utf8')).files['/trickcal/media/a.png'];assert.ok([1,2].includes(entry.replica_shard))});
