import test from 'node:test';
import assert from 'node:assert/strict';
import {Container} from 'pixi.js';
import {readFileSync,statSync} from 'node:fs';
import {FilterLayer,bloomSettings,parseFilterColor,sampleFilterParticles,type FilterPlayback,type FilterDefinition} from '../src/render/filters.ts';

const definition=(name:string)=>JSON.parse(readFileSync(new URL('../public/data/filters/'+name+'.runtime.json',import.meta.url),'utf8')) as FilterDefinition;
const spotlight=definition('Spotlight_1'),focus=definition('Cartoon_Focus_Filter_2');
function fake(){const view=new Container(),updates:number[]=[];let disposed=0,ended=0;const sizes:number[][]=[];return {view,updates,sizes,get disposed(){return disposed;},get ended(){return ended;},update:(dt:number)=>updates.push(dt),resize:(w:number,h:number)=>sizes.push([w,h]),end:()=>{ended++;return .5;},dispose:()=>{disposed++;view.destroy();}};}

test('Unity color resources use RGBA hex with the original alpha byte',()=>{
  assert.deepEqual(parseFilterColor('#00000033'),{color:0,alpha:51/255});
  assert.deepEqual(parseFilterColor('#FFFFFF'),{color:0xffffff,alpha:1});
  assert.deepEqual(parseFilterColor('#00000066'),{color:0,alpha:102/255});
  assert.equal(parseFilterColor('not-color'),undefined);
});

test('same resource keeps its timeline across epoch changes and only updates offset',async()=>{
  const playback=fake();let calls=0;const layer=new FilterLayer({manifest:{},width:2560,height:1440,createResource:async()=>{calls++;return playback;}});
  layer.enter({Uid:70,FilterType:[3],Filter:['Cartoon_Focus_Filter_2'],FilterDelay:[1.5]},1);await layer.ready;
  layer.tick(1);assert.deepEqual(playback.updates,[]);layer.tick(1);assert.equal(playback.updates.at(-1),.5);
  layer.enter({Uid:80,FilterType:[3],Filter:['Cartoon_Focus_Filter_2'],FilterPosX:[12],FilterPosY:[15]},2);layer.tick(.2);
  assert.equal(calls,1);assert.equal(playback.view.x,12);assert.equal(playback.view.y,-15);assert.ok(Math.abs(playback.updates.at(-1)!-.2)<1e-10);layer.destroy();
});

test('zero/null stops the old prefab through End and releases it after the tail',async()=>{
  const playback=fake();const layer=new FilterLayer({manifest:{},width:100,height:80,createResource:async()=>playback});
  layer.enter({FilterType:[3],Filter:['Spotlight_1']},1);await layer.ready;
  layer.enter({FilterType:[0],Filter:[null]},2);assert.equal(playback.ended,1);assert.equal(playback.disposed,0);
  layer.tick(.5);assert.equal(playback.disposed,1);assert.equal(layer.children.length,0);layer.destroy();
});

test('reset rebuilds a same-name resource and invalidates stale async work',async()=>{
  let resolve!:(value:FilterPlayback)=>void;const a=fake(),b=fake();let calls=0;
  const layer=new FilterLayer({manifest:{},width:100,height:80,createResource:()=>++calls===1?new Promise(r=>resolve=r):Promise.resolve(b)});
  const event={FilterType:[3],Filter:['Spotlight_1']};layer.enter(event,1);layer.enter(event,2,true);await layer.ready;resolve(a);await Promise.resolve();
  assert.equal(a.disposed,1);assert.equal(calls,2);assert.equal(layer.children[0],b.view);layer.destroy();
});

test('three ordered color slots honor delays and follow viewport resizing',async()=>{
  const all=[fake(),fake(),fake()];let index=0;
  const layer=new FilterLayer({manifest:{},width:100,height:80,createColor:()=>all[index++]});
  layer.enter({FilterType:[1,1,1],Filter:['#00000033','#FFFFFF','#00000066'],FilterDelay:[0,1,2]},1);await layer.ready;
  assert.deepEqual(layer.children.map(c=>c.zIndex),[0,1,2]);assert.deepEqual(all.map(p=>p.view.visible),[true,false,false]);
  layer.tick(1);assert.deepEqual(all.map(p=>p.view.visible),[true,true,false]);layer.resize(200,90);assert.deepEqual(all[2].sizes.at(-1),[200,90]);layer.destroy();
});

test('original spotlight has two persistent source light planes after Start',()=>{
  const particles=sampleFilterParticles(spotlight,1);
  const planes=particles.filter(p=>p.emitterPath.includes('Spotlight_Loop'));assert.equal(planes.length,2);
  assert.equal(planes[0].width,1350);assert.equal(planes[0].height,1800);
  assert.ok(planes.some(p=>p.blend==='normal'));assert.ok(planes.some(p=>p.blend==='add'));
  for(const p of particles){
    const source=spotlight.emitters.find(e=>e.path===p.emitterPath);
    const sprite=source?.sprites.find(s=>s.url===p.textureUrl);
    assert.ok(sprite,`Missing original sprite for ${p.emitterPath}`);
    if(planes.includes(p)){
      assert.equal(sprite.name,'FX_IN_Spotlight');
      assert.ok(Math.abs(p.anchorY-.15)<1e-6);
      assert.ok(p.y+(1-p.anchorY)*p.height>0,'The light must reach below the center of the stage');
    }
    assert.match(sprite.url,/^\/media\//);
    assert.ok(statSync(new URL('../public'+sprite.url,import.meta.url)).isFile());
  }
});

test('focus starts after its source Start phase and is deterministic across arbitrary seeks',()=>{
  assert.deepEqual(sampleFilterParticles(focus,0),[]);
  const a=sampleFilterParticles(focus,.3);assert.ok(a.length>0);
  sampleFilterParticles(focus,4);assert.deepEqual(sampleFilterParticles(focus,.3),a);
  assert.ok(a.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.width>=0&&p.height>=0));
  assert.ok(a.every(p=>p.mesh&&p.mesh.positions.length===8&&p.mesh.uvs.join(',')==='0,0,0,1,1,1,1,0'),'stretched billboard projects a rotated-UV quad');
});

test('unknown filter commands are visible diagnostics and clear cancels pending loads',async()=>{
  const playback=fake();let resolve!:(value:FilterPlayback)=>void;
  const layer=new FilterLayer({manifest:{},width:10,height:10,createResource:()=>new Promise(r=>resolve=r)});
  layer.enter({FilterType:[3,2],Filter:['Spotlight_1','unknown']},1);layer.clear();resolve(playback);await Promise.resolve();
  assert.equal(playback.disposed,1);assert.equal(layer.children.length,0);assert.ok(layer.getDiagnostics().some(d=>d.code==='unsupported-filter-type'));layer.destroy();
});

test('bloom parameters reflect the selected event and leave native data untouched',()=>{
  const row={BloomActive:true,BloomIntensity:2.5,BloomScatter:.7,BloomThreshold:1.2};
  assert.deepEqual(bloomSettings(row),{intensity:2.5,scatter:.7,threshold:1.2});
  assert.equal(bloomSettings({...row,BloomActive:false}),null);
  assert.deepEqual(bloomSettings({...row,BloomIntensity:-1,BloomScatter:9,BloomThreshold:NaN}),
    {intensity:0,scatter:1,threshold:0});
  assert.equal(row.BloomThreshold,1.2);
});
