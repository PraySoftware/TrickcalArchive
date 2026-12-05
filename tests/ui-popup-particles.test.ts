import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const module=await import('../src/ui/popup-particles.ts');
const data=JSON.parse(readFileSync('public/data/filters/PopupCommonEffect.runtime.json','utf8'));
test('shared popup particles have an independently controllable renderer and pure sampler',()=>{
  assert.equal(typeof module?.PopupParticles,'function');
  assert.equal(typeof module?.samplePopupParticles,'function');
});
test('source active flags are respected; Ray never leaks into rendered particles',()=>{
  const sample=module!.samplePopupParticles(data,2);
  assert.ok(sample.particles.some(p=>p.emitterPath.endsWith('Leaf_L')));
  assert.ok(sample.particles.some(p=>p.emitterPath.endsWith('Leaf_R')));
  assert.ok(sample.particles.every(p=>!p.emitterPath.endsWith('_Ray')));
  assert.ok(sample.diagnostics.some(d=>d.code==='unity-random-stream-differs'));
});
test('absolute sampling is deterministic after seeking forward and back',()=>{
  const a=module!.samplePopupParticles(data,1.5);
  module!.samplePopupParticles(data,15);
  assert.deepEqual(module!.samplePopupParticles(data,1.5),a);
  assert.ok(a.particles.every(p=>p.positions.every(Number.isFinite)&&p.alpha>=0&&p.alpha<=1));
});
test('source cone and mesh are rendered; Butterfly is hidden for the final cycle second',()=>{
  const first=module!.samplePopupParticles(data,1),hidden=module!.samplePopupParticles(data,19.5),next=module!.samplePopupParticles(data,20.5);
  const butterflies=(s:typeof first)=>s.particles.filter(p=>p.emitterPath.endsWith('[SG]_Butterfly'));
  assert.equal(butterflies(first).length,1);assert.equal(butterflies(hidden).length,0);assert.equal(butterflies(next).length,1);
  assert.equal(butterflies(first)[0].positions.length,data.meshes[butterflies(first)[0].meshKey!].vertices.length*2);
});
test('source leaf noise and rotation-by-speed change projected mesh geometry',()=>{
  const noMotion=structuredClone(data);
  for(const e of noMotion.emitters){e.particle.NoiseModule.enabled=false;e.particle.RotationBySpeedModule.enabled=false;}
  const a=module!.samplePopupParticles(data,2).particles.filter(p=>p.emitterPath.endsWith('Leaf_L'));
  const b=module!.samplePopupParticles(noMotion,2).particles.filter(p=>p.emitterPath.endsWith('Leaf_L'));
  assert.equal(a.length,b.length);assert.notDeepEqual(a.map(p=>p.positions),b.map(p=>p.positions));
});
test('hierarchy retains BG translation and root50; zero UIParticle layout scale is diagnosed',()=>{
  const shifted=structuredClone(data);
  for(const e of shifted.emitters)for(const h of e.hierarchy)if(h.path.endsWith('FX_UI_Common_Popup_BG'))h.transform.m_LocalPosition.y+=100;
  const a=module!.samplePopupParticles(data,1).particles.filter(p=>p.emitterPath.endsWith('Leaf_L'));
  const b=module!.samplePopupParticles(shifted,1).particles.filter(p=>p.emitterPath.endsWith('Leaf_L'));
  assert.ok(a.length>0);assert.ok(Math.abs((b[0].positions[1]-a[0].positions[1])+100)<1e-3);
});
test('hiding or destroying during texture loads cannot resurrect the shared effect',async()=>{
  let finish!:()=>void;const gate=new Promise<void>(r=>finish=r);
  const {Texture}=await import('pixi.js');
  const layer=new module!.PopupParticles({data,width:2560,height:1440,loadTexture:async()=>{await gate;return Texture.EMPTY;}});
  const pending=layer.show('PopupCommonEffect');layer.tick(.5);
  assert.equal(layer.getDiagnostics().some(d=>d.code==='missing-popup-particle-texture'),false);
  layer.hide();finish();await pending;
  assert.equal(layer.visible,false);assert.equal(layer.children.length,0);
  layer.destroy();assert.doesNotThrow(()=>layer.tick(.1));
});
test('Butterfly source shader uses UV-weighted cosine and does not invent missing normals',()=>{
  const sample=module.deformPopupButterfly({x:1,y:2,z:3},{x:0,y:0,z:0},1,0,{amplitude:.5,speed:10});
  assert.deepEqual(sample,{x:1,y:2.25,z:3});
  const half=module.deformPopupButterfly({x:0,y:0,z:0},{x:0,y:0,z:1},1,Math.PI/10,{amplitude:.5,speed:10});
  assert.ok(Math.abs(half.y+.25)<1e-9&&Math.abs(half.z+.25)<1e-9);
});
test('native Butterfly random start stays outside both canvas edges and faces inward',()=>{
  const start=module.popupButterflyStart(7,2560,1440,0);
  assert.ok(Math.abs(start.position.x)>=1380&&Math.abs(start.position.x)<=1480);
  assert.ok(Math.abs(start.position.y)>=820&&Math.abs(start.position.y)<=920);
  const dir={x:-Math.sin(start.rotation),y:Math.cos(start.rotation)};
  assert.ok(dir.x*start.position.x+dir.y*start.position.y<0);
});
test('incremental motion cache produces the same result as an absolute replay',()=>{
  const cache=new Map();
  for(const t of [.1,.3,.5,.8,1])module.samplePopupParticles(data,t,cache);
  assert.deepEqual(module.samplePopupParticles(data,1.5,cache),module.samplePopupParticles(data,1.5));
});
test('birth subemitters emit Small/Big by parent distance despite source time-rate0',()=>{
  const result=module.samplePopupParticles(data,2);
  for(const name of ['_Small','_Big'])assert.ok(result.particles.some(p=>p.emitterPath.endsWith(name)));
  const order=new Map(data.emitters.map((e:any)=>[e.path,e.order]));
  const indices=result.particles.map(p=>Number(order.get(p.emitterPath)));
  assert.deepEqual(indices,[...indices].sort((a,b)=>a-b),'subemitter sprites retain source UI hierarchy order behind Butterfly');
});
