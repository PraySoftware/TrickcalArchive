import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=fileURLToPath(new URL('../',import.meta.url));
const suite=process.argv[2]??'unit';
const suites=JSON.parse(fs.readFileSync(path.join(root,'test-suites.json'),'utf8'));
if(!['unit','assets'].includes(suite)){console.error('Usage: node tools/run-tests.mjs [unit|assets]');process.exit(2)}
const externalPack=suite==='assets'&&(process.argv[3]||process.env.TRICKCAL_RESOURCE_ROOT);
const pack=externalPack?path.resolve(externalPack):path.join(root,'public');
if(suite==='assets'&&!fs.existsSync(path.join(pack,'data'))){console.error('Local asset tests require a private resource pack. See docs/RESOURCES.md.');process.exit(2)}
const files=suites[suite];if(!files.length){console.log('No tests in this suite.');process.exit(0)}
// Some asset tests read fixtures alongside the test module; others use cwd.
// Keep both views on the same pack without replacing a developer's public/.
const temporary=externalPack?fs.mkdtempSync(path.join(os.tmpdir(),'storyteller-asset-tests-')):undefined;
try {
  if(temporary){
    fs.cpSync(path.join(root,'tests'),path.join(temporary,'tests'),{recursive:true});
    fs.copyFileSync(path.join(root,'package.json'),path.join(temporary,'package.json'));
    for(const name of ['src','node_modules','tools','docs','public']){
      fs.symlinkSync(name==='public'?pack:path.join(root,name),path.join(temporary,name),process.platform==='win32'?'junction':'dir');
    }
  }
  const result=spawnSync(process.execPath,['--experimental-strip-types','--test',...files],{cwd:temporary??root,stdio:'inherit'});
  if(result.error)throw result.error;
  process.exitCode=result.status??1;
} finally {
  if(temporary)fs.rmSync(temporary,{recursive:true,force:true});
}
