import test from 'node:test';
import assert from 'node:assert/strict';
import { PinchBounce, easeInElastic17 } from '../src/actors/bounce.ts';

test('release stores raw local displacement once and subtracts unscaled time for one second',()=>{
  const origin={x:8,y:29},released={x:68,y:9};
  const bounce=new PinchBounce(origin,released,t=>t);
  origin.x=999;released.y=999;
  assert.equal(bounce.remaining,1);
  assert.deepEqual(bounce.tick(.25),{x:30.5,y:21.5});
  assert.deepEqual(bounce.tick(.25),{x:23,y:24});
  assert.deepEqual(bounce.tick(.25),{x:15.5,y:26.5});
  assert.deepEqual(bounce.tick(.25),{x:8,y:29});
  assert.equal(bounce.remaining,0);
  assert.equal(bounce.tick(.25),undefined);
});
test('cancel discards an old release and no later frame can resume it',()=>{
  const bounce=new PinchBounce({x:0,y:0},{x:80,y:-20},t=>t);
  bounce.tick(.2);bounce.cancel();
  assert.equal(bounce.remaining,0);
  assert.equal(bounce.tick(.1),undefined);
});
test('elapsed frame exceeding remaining time writes exact source origin before stopping',()=>{
  const bounce=new PinchBounce({x:8.000091552734375,y:28.99999237060547},{x:50,y:90},()=>12345);
  assert.deepEqual(bounce.tick(2),{x:8.000091552734375,y:28.99999237060547});
  assert.equal(bounce.tick(.01),undefined);
});
test('bone output depends on captured local delta and remaining time, not the preceding rendered pose',()=>{
  const first=new PinchBounce({x:8,y:29},{x:68,y:9},t=>t*t);
  const second=new PinchBounce({x:8,y:29},{x:68,y:9},t=>t*t);
  const p=first.tick(.25)!;
  p.x=100000;p.y=-100000;
  assert.deepEqual(first.tick(.25),second.tick(.5));
});
test('native positive-sign elastic is bounded by source endpoints and crosses origin on first 60Hz sample',()=>{
  assert.equal(easeInElastic17(-1),0);
  assert.equal(easeInElastic17(0),0);
  assert.equal(easeInElastic17(1),1);
  assert.equal(easeInElastic17(2),1);
  const bounce=new PinchBounce({x:8,y:29},{x:68,y:9},easeInElastic17);
  const p=bounce.tick(1/60)!;
  assert.ok(p.x<8 && p.y>29);
  const factor=(p.x-8)/60;
  assert.ok(Math.abs(factor-(-.23275))<.00002);
});
