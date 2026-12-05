import test from 'node:test';
import assert from 'node:assert/strict';
import { Spine } from '@esotericsoftware/spine-pixi';
import { Animation, BoneData, SkeletonData, EventTimeline, Event, EventData } from '@esotericsoftware/spine-core';
import { installManualPose, advancePose } from '../src/actors/pose.ts';
import { followPosition, verifiedSkeletonScale } from '../src/actors/deformation.ts';
import { InteractionPlayback } from '../src/actors/playback.ts';
import { ActorLayer } from '../src/actors/ActorLayer.ts';
import { Container, Point } from 'pixi.js';
import { DeferredInteractionEnd } from '../src/actors/end-gate.ts';

function fixture() {
  const data = new SkeletonData();
  data.bones.push(new BoneData(0, 'root', null));
  for (const name of ['Story', 'Next', 'Touch_Idle', 'Touch_End', 'Aux'])
    data.animations.push(new Animation(name, [], .2));
  const spine = new Spine(data, {autoUpdate:false});
  installManualPose(spine);
  return spine;
}
test('render traversal cannot reapply an already simulated pose or erase manual bones', () => {
  const spine = fixture();
  let applies = 0;
  const apply = spine.state.apply.bind(spine.state);
  spine.state.apply = skeleton => { applies++; return apply(skeleton); };
  advancePose(spine, .1);
  spine.skeleton.bones[0].x = 40;
  spine.skeleton.updateWorldTransform();
  for (let n=0;n<5;n++) (spine as any).updateSpineTransform();
  assert.equal(applies, 1);
  assert.equal(spine.skeleton.bones[0].worldX, 40);
});
test('source pinch is bounded around a fixed local origin for an arbitrarily long hold', () => {
  let p = {x:8,y:29};
  for(let n=0;n<600;n++) p = followPosition({gesture:'pinch', gap:{x:400,y:300}, origin:{x:8,y:29}, current:p, worldRotation:0, unitySkeletonScale:.01, dt:1/60});
  assert.ok(Math.hypot(p.x-8-(-.30000001192092896*100), p.y-29-5) <= 50.000001);
  assert.deepEqual(p, followPosition({gesture:'pinch',gap:{x:400,y:300},origin:{x:8,y:29},current:{x:9999,y:-9999},worldRotation:0,unitySkeletonScale:.01,dt:1/60}));
});
test('pat converts raw y-down input, rotates only and uses source .65 radius', () => {
  const p=followPosition({gesture:'pat',gap:{x:0,y:-10000},origin:{x:8,y:29},current:{x:8,y:29},worldRotation:0,unitySkeletonScale:.01,dt:.1});
  assert.ok(Math.abs(p.x-8)<1e-8);
  assert.ok(Math.abs(p.y-89)<1e-5);
});
test('interaction replaces track0, preserves auxiliary tracks and returns latest plot loop', () => {
  const spine=fixture(), state=spine.state;
  const playback=new InteractionPlayback(state);
  playback.setStory('Story', false);
  const aux=state.setAnimation(2,'Aux',true);
  playback.play('Touch_Idle',true);
  assert.equal(state.getCurrent(0)?.animation?.name,'Touch_Idle');
  assert.equal(state.getCurrent(1),null);
  assert.equal(state.getCurrent(2),aux);
  assert.ok(Math.abs(state.getCurrent(0)!.mixDuration-.30000001192092896)<1e-9);
  playback.end('Touch_End');
  playback.setStory('Next',true);
  for(let n=0;n<100;n++) advancePose(spine,.02);
  assert.equal(state.getCurrent(0)?.animation?.name,'Next');
  assert.equal(state.getCurrent(0)?.loop,true);
  playback.play('Touch_Idle',true);
  playback.end('Touch_End');
  playback.cancel();
  playback.setStory('Story',false);
  for(let n=0;n<100;n++) advancePose(spine,.02);
  assert.equal(state.getCurrent(0)?.animation?.name,'Story');
  assert.equal(state.getCurrent(0)?.loop,false);
});
test('rendering a simulated event pose repeatedly never repeats the event', () => {
  const spine=fixture(), timeline=new EventTimeline(1);
  timeline.setFrame(0,new Event(.05,new EventData('voice')));
  spine.skeleton.data.animations.push(new Animation('Event',[timeline],1));
  let events=0;
  spine.state.addListener({event:()=>events++});
  spine.state.setAnimation(0,'Event',false);
  advancePose(spine,.1);
  for(let n=0;n<5;n++) (spine as any).updateSpineTransform();
  assert.equal(events,1);
  advancePose(spine,.1);
  assert.equal(events,1);
});
test('missing or invalid native import scale never becomes a guessed deformation scale',()=>{
  for(const scale of [undefined,0,NaN,Infinity,-.01]) assert.equal(verifiedSkeletonScale(scale),undefined);
  assert.equal(verifiedSkeletonScale(.009999999776482582),.009999999776482582);
});
test('unverified actor units diagnose and retain animation without writing the dragged bone',()=>{
  for(const unitySkeletonScale of [undefined,0,NaN]) {
    const spine=fixture(), layer=new ActorLayer(), view=new Container();
    spine.skeleton.data.bones[0].name='Character_Ball_Move';
    const pose={slot:0,asset:{id:'test',skeletonUrl:'test',atlasUrl:'test',unitySkeletonScale},x:0,y:0,scale:1,flip:false,alpha:1,animation:'Story',gestures:['pinch']};
    const actor:any={pose,key:'test',view,spine,listener:{},playback:new InteractionPlayback(spine.state),endGate:new DeferredInteractionEnd()};
    view.addChild(spine); layer.addChild(view);
    (layer as any).actors.set(0,actor);
    (layer as any).applyPose(actor,pose);
    assert.ok((layer.getDiagnostics() as any[]).some(d=>d.kind==='interaction-bone-units-unverified'));
    assert.equal(view.visible,true);
    (layer as any).machine.press(1,'pinch',['pinch'],{x:0,y:0});
    (layer as any).session={actor,pointer:1,global:new Point(500,500),origin:new Point(),region:'pinch',bone:spine.skeleton.bones[0],gesture:'pinch',offset:new Point(),boneOrigin:new Point()};
    for(let n=0;n<60;n++)layer.tick(1/60);
    assert.equal(spine.skeleton.bones[0].x,0);
    assert.equal(spine.skeleton.bones[0].y,0);
    assert.equal(spine.state.getCurrent(0)?.animation?.name,'Story');
    (layer as any).session=null;
    view.destroy({children:true});
  }
});
test('deferred release applies once, while new gesture/plot/cancel invalidate an old audio callback',()=>{
  const gate=new DeferredInteractionEnd();let count=0, resume=()=>{};
  gate.request(()=>count++,apply=>{resume=apply;return true;});
  assert.equal(gate.pending,true);assert.equal(count,0);
  resume();resume();assert.equal(count,1);assert.equal(gate.pending,false);
  gate.request(()=>count++,apply=>{resume=apply;return true;});
  gate.invalidate();resume();assert.equal(count,1);
  gate.request(()=>count++,()=>false);assert.equal(count,2);
});
test('Smash End2 begins at exact End1 duration with its own once-only phase notification',()=>{
  const spine=fixture(), playback=new InteractionPlayback(spine.state);
  spine.state.data.setMix('Touch_End','Next',.3);
  playback.setStory('Story',true);
  playback.end('Touch_End','Next');
  const end=spine.state.getCurrent(0)!;
  assert.equal(end.next?.delay,.2);
  let started=0;
  spine.state.addListener({start:entry=>{if(playback.takeEnd2(entry)) started++;}});
  for(let n=0;n<9;n++)advancePose(spine,.02);
  assert.equal(started,0);
  for(let n=0;n<30;n++)advancePose(spine,.02);
  assert.equal(started,1);
});
test('return waits the full final End duration even when source mix exceeds the clip length',()=>{
  for(const withEnd2 of [false,true]) {
    const spine=fixture(),playback=new InteractionPlayback(spine.state);
    spine.state.data.setMix('Touch_End','Story',.3);
    spine.state.data.setMix('Next','Story',.3);
    playback.setStory('Story',false);
    playback.end('Touch_End',withEnd2?'Next':undefined);
    const first=spine.state.getCurrent(0)!,last=withEnd2?first.next!:first;
    assert.equal(last.next?.animation?.name,'Story');
    assert.equal(last.next?.delay,last.animation!.duration);
    assert.equal(last.next?.loop,false);
    if(withEnd2)assert.equal(last.loop,true);
    let time=0,returnedAt=-1;
    spine.state.addListener({start:entry=>{if(entry.animation?.name==='Story')returnedAt=time;}});
    const earliest=withEnd2?.4:.2;
    for(let n=0;n<70;n++){time+=.01;advancePose(spine,.01);}
    assert.ok(returnedAt>=earliest-1e-6,`returned at ${returnedAt} before ${earliest}`);
    assert.ok(returnedAt<=earliest+.031);
  }
});
test('pending audio release survives pointer cleanup but UI/blur/new plot silently invalidate it',()=>{
  const previous=(globalThis as any).window;
  const windowStub=new EventTarget();
  (globalThis as any).window=windowStub;
  try {
    for(const cancel of ['blocked','disabled','blur','plot','explicit']) {
      let resume=()=>{}, ends=0;
      const layer=new ActorLayer({onEndRequest:e=>{resume=e.apply;return true;},onInteraction:e=>{if(e.phase==='end')ends++;}});
      const spine=fixture(),view=new Container();
      spine.skeleton.data.bones[0].name='Character_Ball_Move';
      const pose={slot:0,asset:{id:'test',skeletonUrl:'test',atlasUrl:'test',unitySkeletonScale:.01},x:0,y:0,scale:1,flip:false,alpha:1,animation:'Story',loop:true,gestures:['pinch']};
      const actor:any={pose,key:'test',view,spine,listener:{},playback:new InteractionPlayback(spine.state),endGate:new DeferredInteractionEnd()};
      view.addChild(spine);layer.addChild(view);(layer as any).actors.set(0,actor);(layer as any).applyPose(actor,pose);
      const commands=(layer as any).machine.press(1,'pinch',['pinch'],{x:0,y:0});
      (layer as any).session={actor,pointer:1,global:new Point(),origin:new Point(),region:'pinch',bone:spine.skeleton.bones[0],offset:new Point(),boneOrigin:new Point()};
      (layer as any).dispatch(commands);(layer as any).finish(false);
      assert.equal((layer as any).session,null);
      assert.equal(actor.endGate.pending,true);
      assert.equal(spine.state.getCurrent(0)?.animation?.name,'Touch_Idle');
      if(cancel==='blocked')layer.setBlocked(true);
      if(cancel==='disabled')layer.setInteractionsEnabled(false);
      if(cancel==='blur')windowStub.dispatchEvent(new globalThis.Event('blur'));
      if(cancel==='plot')layer.playAnimation(0,'Next',false);
      if(cancel==='explicit')layer.cancelPendingEnd(0);
      resume();resume();
      assert.equal(actor.endGate.pending,false);
      assert.equal(ends,0);
      assert.equal(spine.state.getCurrent(0)?.animation?.name,cancel==='plot'?'Next':'Story');
      layer.destroy({children:true});
    }
  } finally {(globalThis as any).window=previous;}
});
