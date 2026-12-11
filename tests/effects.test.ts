import test from 'node:test';
import assert from 'node:assert/strict';
import {Container} from 'pixi.js';
import {readFileSync} from 'node:fs';
import {EffectLayer, resolveEmoticonCues, sampleCartoonBoom, type CartoonBoomDefinition, type EmoticonPlayback, type EffectLayerOptions} from '../src/render/effects.ts';
import {sampleFilterParticles,type FilterDefinition} from '../src/render/filters.ts';
import {asObject,evalCurveJson} from '../src/render/unity-particle/math.ts';

const manifest={actors:{emoticon:{id:'emoticon',skeletonUrl:'/real.skel',atlasUrl:'/real.atlas'}}};
const table={'95':{Uid:95,EmoticonType:'Sigh_R',EmoticonX:950,EmoticonY:150,EmoticonScale:0,EmoticonRotation:30,EmoticonFlip:true,EmoticonTime:0,EmoticonDelay:.25}};
function playback(duration=1){const view=new Container(),updates:number[]=[];let disposed=0;return {
  view,updates,get disposed(){return disposed;},duration,update(dt:number){updates.push(dt);},dispose(){disposed++;view.destroy({children:true});}
};}
const flush=async()=>{await Promise.resolve();await Promise.resolve();};

test('native emoticon positions and delays add event offsets to table defaults without closing slot gaps',()=>{
  const result=resolveEmoticonCues({EmoticonUid:[0,95,95,95],EmoticonPosX:[0,40,-6000],EmoticonPosY:[0,-65,0],EmoticonScale:[0,.5,0],EmoticonDelay:[0,2,0]},table);
  assert.equal(result.cues.length,2);assert.deepEqual(result.cues.map(c=>c.slot),[1,2]);
  assert.deepEqual([result.cues[0].x,result.cues[0].y,result.cues[0].scaleX,result.cues[0].scaleY,result.cues[0].delay],[990,-85,-.5,.5,2.25]);
  assert.equal(result.cues[0].rotation,-Math.PI/6);assert.equal(result.cues[1].x,-5050);assert.equal(result.cues[1].delay,.25);
  assert.deepEqual(result.diagnostics,[]);
});

test('emoticons keep their final nonloop pose until event replacement rather than disappearing at clip duration',async()=>{
  const fake=playback();const layer=new EffectLayer({manifest,emoticonTable:table,createEmoticon:async()=>fake});
  layer.enter({Uid:90,EpisodeUid:101001001,EmoticonUid:[95],EmoticonDelay:[2]},1);await flush();
  assert.equal(fake.view.visible,false);layer.tick(1);assert.deepEqual(fake.updates,[]);
  layer.tick(1.5);assert.equal(fake.view.visible,true);assert.equal(fake.updates.at(-1),.25);
  layer.tick(5);assert.equal(layer.children.length,1);assert.equal(fake.disposed,0);layer.clear();assert.equal(fake.disposed,1);layer.destroy();assert.equal(fake.disposed,1);
});

test('late-loaded effects catch up to timeline time rather than restart',async()=>{
  let finish!:(view:EmoticonPlayback)=>void;const fake=playback(3);
  const layer=new EffectLayer({manifest,emoticonTable:table,createEmoticon:()=>new Promise(resolve=>finish=resolve)});
  layer.enter({Uid:90,EmoticonUid:[95],EmoticonDelay:[1]},1);layer.tick(1.5);finish(fake);await flush();
  assert.deepEqual(fake.updates,[.25]);assert.equal(fake.view.visible,true);layer.destroy();
});

test('reported e1220 Notice uses row250/250 plus event50/-150, placing it beside the head',()=>{
 const result=resolveEmoticonCues({EmoticonUid:[68],EmoticonPosX:[50],EmoticonPosY:[-150]}, {'68':{Uid:68,EmoticonType:'Notice_R_3',EmoticonX:250,EmoticonY:250}});
 assert.deepEqual([result.cues[0].x,result.cues[0].y,result.cues[0].scaleX,result.cues[0].scaleY],[300,-100,1,1]);
});

test('source table scale must be positive as a fallback, while explicit negative scale retains its sign',()=>{
 const t={'1':{Uid:1,EmoticonType:'Idea',EmoticonScale:-2}};
 assert.equal(resolveEmoticonCues({EmoticonUid:[1]},t).cues[0].scaleY,1);
 assert.equal(resolveEmoticonCues({EmoticonUid:[1],EmoticonScale:[-3]},t).cues[0].scaleY,-3);
});

test('positive EmoticonTime delays a one-second InBack scale-out instead of limiting the clip lifetime',async()=>{
 const fake=playback(.2),layer=new EffectLayer({manifest,emoticonTable:{'1':{Uid:1,EmoticonType:'Idea',EmoticonTime:2}},createEmoticon:async()=>fake});
 layer.enter({Uid:1,EmoticonUid:[1]},1);await layer.ready;
 layer.tick(2);assert.equal(fake.view.scale.x,1);assert.equal(fake.disposed,0);
 layer.tick(.5);assert.ok(fake.view.scale.x>1);assert.equal(fake.disposed,0);
 layer.tick(.5);assert.equal(fake.disposed,1);layer.destroy();
});

test('emoticon sound starts once after its combined delay, using the native animation-prefix key',async()=>{
 const sounds:string[]=[],fake=playback(.1),layer=new EffectLayer({manifest,emoticonTable:table,createEmoticon:async()=>fake,onSound:key=>sounds.push(key)});
 layer.enter({Uid:1,EmoticonUid:[95],EmoticonDelay:[1]},1);await layer.ready;
 layer.tick(1.2);assert.deepEqual(sounds,[]);layer.tick(.1);assert.deepEqual(sounds,['SFX_Emoticon_Sigh']);
 layer.tick(5);layer.tick(5);assert.deepEqual(sounds,['SFX_Emoticon_Sigh']);layer.destroy();
});

test('clear cancels a pending factory result and cannot resurrect an old effect',async()=>{
  let finish!:(view:EmoticonPlayback)=>void;const fake=playback();
  const layer=new EffectLayer({manifest,emoticonTable:table,createEmoticon:()=>new Promise(resolve=>finish=resolve)});
  layer.enter({Uid:90,EmoticonUid:[95]},1);layer.clear();finish(fake);await flush();
  assert.equal(layer.children.length,0);assert.equal(fake.disposed,1);layer.destroy();
});

test('a replacement epoch disposes both visible and stale pending effects',async()=>{
  const a=playback(),b=playback();let finish!:(view:EmoticonPlayback)=>void;let calls=0;
  const layer=new EffectLayer({manifest,emoticonTable:table,createEmoticon:()=>++calls===1?new Promise(resolve=>finish=resolve):Promise.resolve(b)});
  layer.enter({Uid:90,EmoticonUid:[95]},1);layer.enter({Uid:110,EmoticonUid:[95]},2);await flush();finish(a);await flush();
  assert.equal(a.disposed,1);assert.equal(layer.children.length,1);assert.equal(layer.children[0],b.view);layer.destroy();assert.equal(b.disposed,1);
});

test('same event and epoch are idempotent but a different episode is a new identity',async()=>{
  let calls=0;const layer=new EffectLayer({manifest,emoticonTable:table,createEmoticon:async()=>{calls++;return playback();}});
  const event={Uid:90,EpisodeUid:101001001,EmoticonUid:[95]};layer.enter(event,1);layer.enter(event,1);await flush();assert.equal(calls,1);
  layer.enter({...event,EpisodeUid:101001002},1);await flush();assert.equal(calls,2);layer.destroy();
});

test('missing rows and unknown effect resources produce explicit diagnostics',()=>{
  const layer=new EffectLayer({manifest,emoticonTable:table,effectTable:{'999':{Uid:999,EffectType:'UnknownEffect'}}});
  layer.enter({Uid:30,EmoticonUid:[404],EffectUid:[999]},1);
  const diagnostics=layer.getDiagnostics();assert.ok(diagnostics.some(d=>d.code==='missing-emoticon-row'));
  assert.ok(diagnostics.some(d=>d.code==='unsupported-effect'&&d.uid===999));assert.equal(layer.children.length,0);layer.destroy();
});

const boom=JSON.parse(readFileSync(new URL('../public/data/effects/Cartoon_Boom_1.runtime.json',import.meta.url),'utf8')) as CartoonBoomDefinition|FilterDefinition;

function sampleBoom(seconds:number,seed=boom.seed){
  return 'emitters' in boom?sampleFilterParticles({...boom,seed},seconds):sampleCartoonBoom(boom,seconds,seed);
}

test('source particle texture animation evaluates authored Hermite tangents rather than linear frames',()=>{
  const particle='emitters' in boom?boom.emitters[0].particle:boom.particle;
  const curve=asObject(particle.UVModule).frameOverTime;
  assert.ok(Math.abs(evalCurveJson(curve,.5)-.75*.9998999834060669)<1e-10);
  const frame=sampleBoom(.35);
  assert.equal(frame.length,1);
  const sprite=frame[0];
  if('frame' in sprite)assert.equal(sprite.frame,6);
  else assert.deepEqual(sprite.textureFrame,{x:0,y:2/3,width:1/3,height:1/3});
  assert.equal(sprite.color,0xffffff);assert.equal(sprite.alpha,1);
});

test('source burst, lifetime, size curve and fade come from enabled particle modules',()=>{
  const initial=sampleBoom(0),late=sampleBoom(.525);
  assert.equal(initial.length,1);assert.equal(late.length,1);
  const size=(p:(typeof initial)[number])=>'size' in p?p.size:p.width;
  assert.equal(size(initial[0]),8*.91546630859375*100);
  assert.ok(Math.abs(late[0].alpha-.5)<.0001);
  assert.ok(size(late[0])>size(initial[0]));assert.deepEqual(sampleBoom(.7),[]);
  assert.deepEqual(sampleBoom(-.1),[]);
});

test('particle evaluation is deterministic across seek order and explicit seed',()=>{
  const a=sampleBoom(.4,123);sampleBoom(.1,999);
  assert.deepEqual(sampleBoom(.4,123),a);
});

test('Cartoon Boom is a supported timed resource with original row transform and event overrides',async()=>{
  const fake=playback(.7);let requested='';const layer=new EffectLayer({manifest,emoticonTable:table,
    effectTable:{'481':{Uid:481,EffectType:'Cartoon_Boom_1',EffectX:0,EffectY:200,EffectScale:1,EffectTime:3}},
    createParticle:async(resource)=>{requested=resource;return fake;}});
  layer.enter({Uid:30,EffectUid:[481],EffectPosX:[50],EffectDelay:[.5]},1);await layer.ready;
  assert.equal(requested,'Cartoon_Boom_1');assert.equal(fake.view.x,50);assert.equal(fake.view.y,-200);
  layer.tick(.6);assert.ok(Math.abs(fake.updates.at(-1)!-.1)<1e-8);
  assert.ok(!layer.getDiagnostics().some(d=>d.code==='unsupported-unity-particle'));layer.destroy();assert.equal(fake.disposed,1);
});

test('destroy invalidates pending results and invalid deltas never move the timeline',async()=>{
  let finish!:(view:EmoticonPlayback)=>void;const fake=playback(10);
  const options:EffectLayerOptions={manifest,emoticonTable:table,createEmoticon:()=>new Promise(resolve=>finish=resolve)};
  const layer=new EffectLayer(options);layer.enter({Uid:90,EmoticonUid:[95],EmoticonDelay:[1]},1);
  layer.tick(-1);layer.tick(Infinity);layer.destroy();finish(fake);await flush();assert.equal(fake.disposed,1);
});

test('native depth routes particles into three independent planes in slot order even after late loads',async()=>{
  const planes=[new Container(),new Container(),new Container()] as const;
  const pending=new Map<number,(p:EmoticonPlayback)=>void>();
  const layer=new EffectLayer({manifest,emoticonTable:table,particlePlanes:planes,
    effectTable:{'1':{Uid:1,EffectType:'Flash_1'}},createParticle:(_,cue)=>new Promise(resolve=>pending.set(cue.slot,resolve))});
  layer.enter({Uid:1,EffectUid:[1,1,1],EffectDepth:[0,1,2]},1);
  const first=[playback(1),playback(1),playback(1)];
  for(const i of [2,1,0])pending.get(i)!(first[i]);
  await layer.ready;
  for(const i of [0,1,2])assert.equal(first[i].view.parent,planes[i]);
  layer.enter({Uid:2,EffectUid:[1,1,1],EffectDepth:[1,1,99]},2);
  const second=[playback(1),playback(1)];
  for(const i of [1,0])pending.get(i)!(second[i]);
  await layer.ready;
  assert.deepEqual(planes[1].children.map(v=>second.findIndex(p=>p.view===v)),[0,1]);
  assert.ok(layer.getDiagnostics().some(d=>d.code==='unsupported-effect-depth'&&d.slot===2));
  layer.destroy();for(const plane of planes){assert.equal(plane.children.length,0);plane.destroy();}
});
