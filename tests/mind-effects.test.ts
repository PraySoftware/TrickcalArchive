import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Texture,settings,BLEND_MODES} from 'pixi.js';
import {MindEffects,mindShaderCoordinates,mindFragmentColor,sampleMindEffects,type MindEffectsDefinition} from '../src/render/mind-effects.ts';
settings.ADAPTER.createCanvas=()=>({getContext:()=>null}) as any;

const data=JSON.parse(readFileSync(new URL('../public/data/mind-effects.runtime.json',import.meta.url),'utf8')) as MindEffectsDefinition;

test('current Mind uses four enabled permanent mesh particles, without activating source Start objects',()=>{
  const a=sampleMindEffects(data,0),b=sampleMindEffects(data,600);
  assert.equal(a.length,4);assert.deepEqual(b,a);
  assert.ok(a.every(x=>x.emitterPath.includes('_Loop_')));
  assert.deepEqual(a.map(x=>x.custom[0]),[0,90,180,270]);
  assert.ok(a.every(x=>x.color[3]===0.3490196168422699));
});

test('current mesh size/pivot and parent144 retain the four source quadrants',()=>{
  const samples=sampleMindEffects(data,1);
  for(const sample of samples){
    const xs=sample.positions.filter((_,i)=>i%2===0),ys=sample.positions.filter((_,i)=>i%2===1);
    assert.ok(Math.abs(Math.max(...xs)-Math.min(...xs)-11.199999809265137*144)<1e-8);
    assert.ok(Math.abs(Math.max(...ys)-Math.min(...ys)-7.199999809265137*144)<1e-8);
    assert.ok(sample.positions.every(Number.isFinite));
  }
  assert.ok(Math.max(...samples[0].positions.filter((_,i)=>i%2===0))<.01);
  assert.ok(Math.max(...samples[0].positions.filter((_,i)=>i%2===1))<.01);
  assert.deepEqual(samples[0].uvs,data.meshes['unity default resources:10210'].uv0.flat());
});

test('fragment rotates UV clockwise, takes distortion speeds from Custom1.zw, and preserves source material values',()=>{
  const material=data.emitters[4].material;
  const result=mindShaderCoordinates([.2,.7],[90,0,-.02,.02],3,material,.25);
  const angle=Math.PI/180,x=.2-.5,y=.7-.5;
  assert.ok(Math.abs(result.main[0]-(Math.cos(angle)*x+Math.sin(angle)*y+.5+.25))<1e-9);
  assert.ok(Math.abs(result.main[1]-(-Math.sin(angle)*x+Math.cos(angle)*y+.5+3*.20000000298023224+.25))<1e-9);
  assert.deepEqual(result.distortion,[.2*.5-3*.02,.7*.5+3*.02]);
  assert.ok(Math.abs(result.mask[0]-.7)<1e-9);assert.ok(Math.abs(result.mask[1]-.8)<1e-9);
});

test('fragment RGB is noise RGB times source particle color; alpha is mask alpha times particle alpha',()=>{
  const rgba=mindFragmentColor([.2,.4,.6,0],.8,[.9,.36,1,.3490196168422699],.5);
  assert.deepEqual(rgba,[.2*.9,.4*.36,.6,.8*.3490196168422699*.5]);
  // _Color.a=0 and mainTexture.a=0 are intentionally not used by the original shader.
  assert.ok(rgba[3]>0);
});

test('sampling rejects negative/nonfinite clocks and source contract changes instead of silently guessing',()=>{
  assert.deepEqual(sampleMindEffects(data,-1),[]);assert.deepEqual(sampleMindEffects(data,NaN),[]);
  const changed=structuredClone(data);changed.emitters.find(e=>e.activeInHierarchy)!.particle.InitialModule.startSpeed.scalar=5;
  assert.throws(()=>sampleMindEffects(changed,0),/source particle contract/i);
});

test('show builds exactly four source meshes, repeated show is idempotent, and hidden global shader time continues',async()=>{
  let loads=0;const layer=new MindEffects({data,width:2560,height:1440,loadTexture:async()=>{loads++;return Texture.EMPTY;}});
  layer.tick(2);await layer.show();assert.equal(layer.children.length,4);assert.equal(loads,3);
  const mesh=layer.children[0] as any;assert.equal(mesh.blendMode,BLEND_MODES.NORMAL_NPM);assert.equal(mesh.shader.uniforms.uTime,2);
  assert.deepEqual([...mesh.shader.uniforms.uParticle],data.emitters[4].particle.InitialModule.startColor.maxColor?sampleMindEffects(data,0)[0].color.map(Math.fround):[]);
  await layer.show();assert.equal(layer.children[0],mesh);assert.equal(loads,3);
  layer.hide();layer.tick(3);await layer.show();assert.equal(mesh.shader.uniforms.uTime,5);assert.equal(loads,3);
  layer.resize(1920,1080);assert.equal(layer.x,960);assert.equal(layer.y,540);assert.equal(layer.scale.x,1);assert.equal(layer.eventMode,'none');
  layer.destroy();assert.equal(layer.destroyed,true);assert.equal(mesh.destroyed,true);assert.equal(Texture.EMPTY.destroyed,false);
});

test('hide/destroy during asynchronous loading never resurrect old meshes; failed originals are diagnosed',async()=>{
  const pending:{resolve:(texture:Texture)=>void}[]=[];
  const layer=new MindEffects({data,width:100,height:100,loadTexture:()=>new Promise(resolve=>pending.push({resolve}))});
  const a=layer.show();layer.hide();for(const entry of pending)entry.resolve(Texture.EMPTY);await a;assert.equal(layer.children.length,0);assert.equal(layer.visible,false);
  pending.length=0;const b=layer.show();layer.destroy();for(const entry of pending)entry.resolve(Texture.EMPTY);await b;assert.equal(layer.children.length,0);
  const failed=new MindEffects({data,width:100,height:100,loadTexture:async()=>{throw Error('missing original');}});
  await failed.show();assert.equal(failed.visible,false);assert.equal(failed.children.length,0);assert.ok(failed.getDiagnostics().some(d=>d.code==='mind-effects-load-failed'));failed.destroy();
});
