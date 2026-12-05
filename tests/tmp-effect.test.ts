import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {characterEffectProgress,sampleEffectGradient,type5OffsetY} from '../src/render/tmp-effect.ts';
const layout=JSON.parse(readFileSync('public/data/ui-layout.json','utf8'));
const settings=layout.components.find((c:any)=>c.path.endsWith('/TitleGroup/Text_Title')&&c.className==='TextMeshProEffect').data;
test('native character ratio staggers the two title glyphs without changing duration',()=>{
  assert.equal(characterEffectProgress(0,0,2,.51),0);
  assert.equal(characterEffectProgress(0,1,2,.51),0);
  assert.ok(characterEffectProgress(.5,0,2,.51)>characterEffectProgress(.5,1,2,.51));
  assert.equal(characterEffectProgress(1,0,2,.51),1);assert.equal(characterEffectProgress(1,1,2,.51),1);
});
test('source title gradient starts transparent and reaches its exact alpha key',()=>{
  assert.equal(sampleEffectGradient(settings.Gradient,0)[3],0);
  assert.equal(sampleEffectGradient(settings.Gradient,37265/65535)[3],1);
  assert.equal(sampleEffectGradient(settings.Gradient,1)[3],1);
});
test('native Type5 uses cosf and retains its displaced terminal vertices',()=>{
  assert.ok(Math.abs(type5OffsetY(80,.5,0)-12)<.000001);
  assert.ok(Math.abs(type5OffsetY(80,.5,.5)+12)<.000001);
  assert.ok(Math.abs(type5OffsetY(80,.5,1)-12)<.000001);
});
