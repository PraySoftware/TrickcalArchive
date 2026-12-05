import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
test('Mind source UI and pointer ownership tests (Pixi modules require TS transform)',()=>{
  const env={...process.env};delete env.NODE_TEST_CONTEXT;
  const result=spawnSync(process.execPath,['--experimental-transform-types','--test','tests/mind-controls.runtime.ts'],{cwd:new URL('..',import.meta.url),encoding:'utf8',env});
  assert.equal(result.status,0,result.stdout+'\n'+result.stderr);
});
