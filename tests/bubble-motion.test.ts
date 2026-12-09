import test from 'node:test';import assert from 'node:assert/strict';
import {bubbleOffset} from '../src/render/bubble-motion.ts';
test('long native shake repeats at five seconds at 12 vibrato/s without changing text opacity after fade',()=>{
 assert.deepEqual(bubbleOffset(3,1.2,17),bubbleOffset(3,6.2,17));
 const x=bubbleOffset(3,1.2,17);assert.ok(Math.abs(x.x)<=10&&Math.abs(x.y)<=10);assert.equal(x.alpha,1);
 // Verify native DOTween vibrato=12 impulses/sec (60 segments per 5s loop, not 12 over 5s).
 let flips=0,prevDx=0;
 for(let step=1;step<=100;step++){
  const a=bubbleOffset(3,(step-1)*0.01,17),b=bubbleOffset(3,step*0.01,17);
  const dx=Math.sign(b.x-a.x);
  if(dx!==0&&prevDx!==0&&dx!==prevDx)flips++;
  if(dx!==0)prevDx=dx;
 }
 assert.ok(flips>=8&&flips<=16,`expected ~12 shakes/sec (12Hz vibrato), got ${flips} horizontal direction reversals in 1s`);
});
test('short shake2 uses 3 impulses over .3 seconds and fade uses .3 seconds independently',()=>{
 assert.deepEqual(bubbleOffset(4,.3,17),{x:0,y:0,alpha:1});
 const peak1=bubbleOffset(4,.1,17),peak2=bubbleOffset(4,.2,17);
 assert.ok(Math.hypot(peak1.x,peak1.y)>=8,'first 0.1s impulse should reach ~10px strength');
 assert.ok(Math.hypot(peak2.x,peak2.y)>=8,'second 0.2s impulse should reach ~10px strength');
 assert.ok(peak1.x*peak2.x+peak1.y*peak2.y<0,'consecutive impulses should reverse direction (~180±40 deg)');
 assert.equal(bubbleOffset(1,.15,17).alpha,.75);assert.deepEqual(bubbleOffset(0,0,17),{x:0,y:0,alpha:1});
});
