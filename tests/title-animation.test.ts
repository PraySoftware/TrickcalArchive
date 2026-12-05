import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PrefabAnimation} from '../src/render/prefab-animation.ts';
const data=JSON.parse(readFileSync('public/data/title-animation.json','utf8'));
const animation=new PrefabAnimation(data);
test('all 63 original title channels resolve and sample finitely',()=>{
  for(const clip of data.animations)for(const t of [0,.1,.5,1,2]){
    const samples=animation.sample(clip.name,t);assert.equal(samples.length,63);assert.ok(samples.every(s=>Number.isFinite(s.value)));
  }
});
test('title text fades as a whole at the authored 1.05–1.15s, without typing',()=>{
  const alpha=(t:number)=>animation.sample('Start',t).find(s=>s.path.endsWith('/Text_Title')&&s.property==='m_fontColor.a')!.value;
  assert.ok(alpha(1.05)<.00001);assert.ok(alpha(1.1)>.4&&alpha(1.1)<.6);assert.ok(alpha(1.15)>.999);
});
test('filmstrip scroll and title exit alpha follow independent native channels',()=>{
  const uv=(t:number)=>animation.sample('Start',t).filter(s=>s.property==='m_UVRect.y');
  assert.equal(uv(0).length,3);assert.equal(uv(0)[0].value,-6);assert.ok(Math.abs(uv(2)[0].value)<.00001);
  const end=animation.sample('End',1).find(s=>s.path.endsWith('/Panel')&&s.property==='m_Alpha');assert.ok(end!.value<.00001);
});
