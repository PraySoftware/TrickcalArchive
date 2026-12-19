import test from 'node:test';
import assert from 'node:assert/strict';

// A missing implementation produces an assertion failure during the initial red run.
const module = await import('../src/render/camera.ts').catch(() => null);
const initial = {x:0,y:0,scaleX:1,scaleY:1,rotation:0};
function timeline(state = initial) {
  assert.ok(module?.CameraTimeline, 'CameraTimeline must be implemented');
  return new module.CameraTimeline(state);
}
function close(actual:number, expected:number) {
  assert.ok(Math.abs(actual-expected)<1e-8, `${actual} != ${expected}`);
}

test('slow high zoom respects defaults, authored time, delay and instant cut',()=>{
  const t=timeline();
  t.enter({CameraType:[10],CameraX:[-2],CameraY:[.5],CameraDelay:[1]});
  assert.equal(t.timing.seconds,4);
  t.tick(1);assert.deepEqual(t.state,initial);
  t.tick(1.5);close(t.state.scaleX,1.75);
  t.tick(1.5);close(t.state.scaleY,2);close(t.state.x,1528);close(t.state.y,-121);
  t.enter({CameraType:[10],CameraTime:[5]});assert.equal(t.timing.seconds,5);
  t.reset();t.enter({CameraType:[10],CameraTime:[-1]});close(t.state.scaleX,2);
});

test('spin is linear, repeats after completion and supports reverse loops',()=>{
  const t=timeline();
  for (const seconds of [0,-1,4]) {
    const duration=seconds>0 ? seconds : .8;
    t.enter({CameraType:[11],CameraTime:[seconds]});
    t.tick(duration/4);close(t.state.rotation,Math.PI/2);
    t.tick(duration*.75);assert.deepEqual(t.state,initial);
  }
  t.enter({CameraType:[11],CameraTime:[1],CameraLoop:[true]});
  t.tick(1.75);close(t.state.rotation,Math.PI/2);
});

test('horizontal shake is relative and returns after 20 legs even on large seeks',()=>{
  const old={...initial,x:50,y:4,rotation:.2}, t=timeline(old);
  for(const [when,x] of [[0,50],[.1,20],[.15,65],[.2,80],[.3,20],[1.9,20],[2,50]]){
    t.reset(old);t.enter({CameraType:[13],CameraTime:[2],CameraX:[3],CameraY:[30]});
    t.tick(when);close(t.state.x,x);close(t.state.y,4);close(t.state.rotation,.2);
  }
  t.reset();t.enter({CameraType:[11,13],CameraTime:[1,-1],CameraX:[0,-2]});
  t.tick(.25);close(t.state.x,20);close(t.state.rotation,Math.PI/2);
  t.tick(.75);assert.deepEqual(t.state,initial);assert.deepEqual(t.getDiagnostics(),[]);
});

test('eye zoom reaches native coordinates after the explicit duration',()=>{
  const t=timeline();t.enter({CameraType:[9],CameraX:[1.5],CameraY:[1],CameraTime:[.6]});
  assert.equal(t.isRunning(),true);t.tick(.6);
  assert.deepEqual(t.state,{...initial,x:-1719,y:-363,scaleX:3,scaleY:3});
  assert.equal(t.isRunning(),false);
});

test('default preset durations and instant delayed commands differ',()=>{
  const t=timeline();t.enter({CameraType:[9],CameraY:[1]});t.tick(1);
  assert.equal(t.isRunning(),true);t.tick(1);assert.equal(t.isRunning(),false);
  t.enter({CameraType:[14],CameraX:[2],CameraTime:[-1],CameraDelay:[.5]});
  t.tick(.49);assert.equal(t.state.scaleX,3);t.tick(.01);
  assert.deepEqual(t.state,{...initial,x:-764});assert.equal(t.isRunning(),false);
});

test('five source slots precompute cumulative targets and obey their delays',()=>{
  const t=timeline();t.enter({CameraType:[3,1,4,2,9],CameraX:[1,0,.5,0,0],CameraY:[0,1,0,.5,0],
    CameraTime:[-1,-1,-1,-1,-1],CameraDelay:[0,.1,.2,.3,.4]});
  assert.equal(t.state.x,382);t.tick(.1);assert.equal(t.state.y,121);
  t.tick(.1);assert.equal(t.state.x,191);t.tick(.1);close(t.state.y,60.5);
  t.tick(.1);assert.deepEqual(t.state,{...initial,x:573,y:181.5,scaleX:3,scaleY:3});
});

test('delayed cue starts from the sampled earlier cue without frame partition dependence',()=>{
  const event={Uid:42,CameraType:[3,9],CameraX:[1,0],CameraY:[0,1],CameraTime:[2,1],CameraDelay:[0,1]};
  const a=timeline(),b=timeline();a.enter(event);b.enter(event);a.tick(1.4);
  for(let i=0;i<14;i++)b.tick(.1);
  for(const key of Object.keys(initial) as (keyof typeof initial)[])close(a.state[key],b.state[key]);
  a.tick(.6);assert.deepEqual(a.state,{...initial,x:0,y:-363,scaleX:3,scaleY:3});
});

test('directional moves use current scale and zero input means one step',()=>{
  const old={x:10,y:20,scaleX:2,scaleY:3,rotation:.2};const t=timeline(old);
  t.enter({CameraType:[3,1],CameraTime:[-1,-1]});
  assert.deepEqual(t.state,{...old,x:774,y:383});
});

test('move relative, world position, world scale and rotation preserve unrelated fields',()=>{
  const t=timeline({x:10,y:20,scaleX:2,scaleY:3,rotation:.2});
  t.enter({CameraType:[16],CameraX:[2],CameraY:[1],CameraTime:[-1]});
  assert.deepEqual(t.state,{x:1538,y:-343,scaleX:2,scaleY:3,rotation:.2});
  t.enter({CameraType:[19],CameraX:[4],CameraY:[6],CameraTime:[-1]});
  assert.deepEqual(t.state,{x:3076,y:-686,scaleX:4,scaleY:6,rotation:.2});
  t.enter({CameraType:[18,15],CameraX:[50,9],CameraY:[60,0],CameraTime:[-1,-1]});
  assert.deepEqual(t.state,{x:50,y:60,scaleX:4,scaleY:6,rotation:.2+Math.PI/2});
});

test('low zoom tests raw zero coordinates while other zoom presets test converted coordinates',()=>{
  const old={x:100,y:200,scaleX:2,scaleY:2,rotation:0};
  const low=timeline(old),eye=timeline(old);
  low.enter({CameraType:[5],CameraX:[1e-7],CameraTime:[-1]});
  eye.enter({CameraType:[9],CameraX:[1e-7],CameraTime:[-1]});
  close(low.state.x,75);close(low.state.y,150);
  close(eye.state.x,-.0001146);close(eye.state.y,0);
});

test('all verified zoom presets have their native target scale and default duration',()=>{
  for(const [type,scale,duration] of [[5,1.5,1],[6,2,1],[7,2.25,1],[8,2.75,1.5],[9,3,2],[21,3.5,1]]) {
    const t=timeline();t.enter({CameraType:[type],CameraX:[1],CameraY:[2],CameraValue:[3.5]});
    t.tick(duration-.01);assert.equal(t.isRunning(),true);t.tick(.01);
    assert.deepEqual(t.state,{...initial,x:-382*scale,y:-242*scale,scaleX:scale,scaleY:scale});
    assert.equal(t.isRunning(),false);
  }
});

test('absolute Move uses positive X source units and rotate uses the shortest native path',()=>{
  const t=timeline({x:10,y:20,scaleX:2,scaleY:3,rotation:0});
  t.enter({CameraType:[17],CameraX:[2],CameraY:[2],CameraTime:[-1]});
  assert.deepEqual(t.state,{x:1528,y:-726,scaleX:2,scaleY:3,rotation:0});
  t.enter({CameraType:[15],CameraX:[35],CameraTime:[1]});t.tick(.5);
  close(t.state.rotation,-7.5*Math.PI/180);t.tick(.5);close(t.state.rotation,350*Math.PI/180);
  t.enter({CameraType:[14],CameraTime:[-1]});assert.deepEqual(t.state,initial);
});

test('bounce has relative scale legs, explicit eases and returns to the captured state',()=>{
  const old={x:100,y:200,scaleX:2,scaleY:2,rotation:.2};const t=timeline(old);
  t.enter({CameraType:[20],CameraX:[1],CameraY:[1],CameraTime:[1]});
  t.tick(.5);assert.deepEqual(t.state,{...old,x:-229.2,y:-72.6,scaleX:2.6,scaleY:2.6});
  t.tick(.25);close(t.state.scaleX,2.45);close(t.state.x,-146.9);
  t.tick(.25);assert.deepEqual(t.state,old);assert.equal(t.isRunning(),false);
});

test('bounce focus uses its cumulative planned position and its second scale leg captures live scale',()=>{
  const t=timeline();t.enter({CameraType:[3,20],CameraX:[1,0],CameraTime:[2,1],CameraDelay:[0,1]});
  t.tick(1.5);close(t.state.x,229.2);t.tick(.5);close(t.state.x,382);
  t.reset();t.enter({CameraType:[20,19],CameraTime:[2,1],CameraX:[0,3],CameraY:[0,3]});
  t.tick(2);close(t.state.scaleX,2.4);close(t.state.scaleY,2.4);
});

test('loop type two restarts and other native camera loop values yoyo',()=>{
  const a=timeline(),b=timeline();
  a.enter({CameraType:[3],CameraTime:[1],CameraLoop:[true],CameraLoopType:[2]});
  b.enter({CameraType:[3],CameraTime:[1],CameraLoop:[true],CameraLoopType:[0]});
  a.tick(1.25);b.tick(1.25);
  close(a.state.x,382*(1-.75*.75));close(b.state.x,382*(1-.25*.25));
  assert.equal(a.isRunning(),true);assert.equal(b.isRunning(),true);
});

test('loop applies to the entire five-slot sequence including its delayed cues',()=>{
  const restart=timeline(),yoyo=timeline();
  const event={CameraType:[3,18],CameraX:[1,100],CameraY:[0,200],CameraTime:[1,.5],
    CameraDelay:[0,1],CameraLoop:[true,true]};
  restart.enter({...event,CameraLoopType:[0,2]});
  yoyo.enter({...event,CameraLoopType:[2,0]});
  restart.tick(1.75);yoyo.tick(1.75);
  close(restart.state.x,382*(1-.75**2));close(restart.state.y,0);
  close(yoyo.state.x,170.5);close(yoyo.state.y,150);
  assert.equal(restart.isRunning(),true);assert.equal(yoyo.isRunning(),true);
});

test('instant callbacks write only changed property groups instead of snapping an ongoing scale',()=>{
  const t=timeline();t.enter({CameraType:[9,18],CameraY:[1,60],CameraX:[0,50],
    CameraTime:[2,-1],CameraDelay:[0,1]});
  t.tick(1);close(t.state.scaleX,2.5);close(t.state.scaleY,2.5);
  assert.equal(t.state.x,50);assert.equal(t.state.y,60);
});

test('shake and bounce use their special defaults even for negative CameraTime',()=>{
  const shake=timeline(),bounce=timeline();
  shake.enter({CameraType:[12],CameraTime:[-1]});bounce.enter({CameraType:[20],CameraTime:[-1]});
  shake.tick(.4);bounce.tick(.4);
  assert.equal(shake.isRunning(),true);assert.equal(bounce.isRunning(),false);
  shake.tick(.1);assert.equal(shake.isRunning(),false);
  assert.deepEqual(bounce.state,initial);
});

test('a finished later slot stops overriding an earlier tween that is still active',()=>{
  const event={CameraType:[3,18],CameraX:[1,100],CameraY:[0,200],
    CameraTime:[2,.5],CameraDelay:[0,.5]};
  const a=timeline(),b=timeline();a.enter(event);b.enter(event);a.tick(1.5);
  for(let i=0;i<15;i++)b.tick(.1);
  close(a.state.x,382*(1-.25**2));close(a.state.y,0);
  close(a.state.x,b.state.x);close(a.state.y,b.state.y);
});

test('shake is deterministic across tick partitions and reset replay, with an explicit limitation',()=>{
  const event={Uid:550,EpisodeUid:101001001,CameraType:[12],CameraX:[2],CameraY:[1],CameraTime:[1]};
  const a=timeline(),b=timeline();a.enter(event);b.enter(event);a.tick(.37);b.tick(.2);b.tick(.17);
  assert.deepEqual(a.state,b.state);assert.notEqual(a.state.x,0);
  assert.ok(a.getDiagnostics().some((s:string)=>/Unity/.test(s)&&/seed|随机/.test(s)));
  const sample=a.state;a.reset();a.enter(event);a.tick(.37);assert.deepEqual(a.state,sample);
  a.tick(.63);assert.deepEqual(a.state,initial);assert.equal(a.isRunning(),false);
});

test('enter cancels old callbacks, none preserves current state, and snapshots cannot mutate it',()=>{
  const t=timeline();t.enter({CameraType:[9],CameraY:[1],CameraDelay:[2]});
  t.enter({CameraType:[0]});t.tick(10);assert.deepEqual(t.state,initial);
  const snapshot=t.state;snapshot.x=999;assert.equal(t.state.x,0);
  t.reset({x:3,y:4,scaleX:2,scaleY:2,rotation:.1});assert.equal(t.isRunning(),false);
  assert.equal(t.state.x,3);
});

test('unverified camera types and malformed inputs stay finite and produce diagnostics',()=>{
  const t=timeline();t.enter({CameraType:[22,999,3,0,0,9],CameraTime:[0,0,1],CameraX:[0,0,NaN]});
  t.tick(NaN);t.tick(-1);t.tick(2);
  assert.ok(t.getDiagnostics().some((s:string)=>s.includes('22')));
  assert.ok(t.getDiagnostics().some((s:string)=>s.includes('999')));
  assert.ok(t.getDiagnostics().some((s:string)=>/5|五/.test(s)));
  assert.ok(Object.values(t.state).every(Number.isFinite));
});

test('singular scales and overflowing authored values cannot leak NaN or Infinity',()=>{
  const t=timeline({...initial,scaleX:0});
  t.enter({CameraType:[9],CameraTime:[-1]});assert.ok(Object.values(t.state).every(Number.isFinite));
  assert.ok(t.getDiagnostics().some((s:string)=>s.includes('零缩放')));
  for(const type of [9,12,20]) {
    t.reset();t.enter({CameraType:[type],CameraX:[1e308],CameraTime:[1]});t.tick(.25);
    assert.ok(Object.values(t.state).every(Number.isFinite));
    assert.ok(t.getDiagnostics().length>0);
  }
});
