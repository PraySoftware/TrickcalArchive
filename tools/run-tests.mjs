import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('../',import.meta.url));
const suite=process.argv[2]??'unit';
const suites=JSON.parse(fs.readFileSync(path.join(root,'test-suites.json'),'utf8'));
if(!['unit','assets'].includes(suite)){console.error('Usage: node tools/run-tests.mjs [unit|assets]');process.exit(2)}
if(suite==='assets'&&!fs.existsSync(path.join(root,'public/data'))){console.error('Local asset tests require a private resource pack. See docs/RESOURCES.md.');process.exit(2)}
const files=suites[suite];if(!files.length){console.log('No tests in this suite.');process.exit(0)}
const result=spawnSync(process.execPath,['--experimental-strip-types','--test',...files],{cwd:root,stdio:'inherit'});
if(result.error){console.error(result.error.message);process.exit(1)}process.exit(result.status??1);
