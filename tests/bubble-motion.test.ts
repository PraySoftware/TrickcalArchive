import test from 'node:test';import assert from 'node:assert/strict';
import {bubbleOffset} from '../src/render/bubble-motion.ts';
test('long native shake repeats at five seconds without changing text opacity after fade',()=>{
 assert.deepEqual(bubbleOffset(3,1.2,17),bubbleOffset(3,6.2,17));
 const x=bubbleOffset(3,1.2,17);assert.ok(Math.abs(x.x)<=10&&Math.abs(x.y)<=10);assert.equal(x.alpha,1);
});
test('short shake2 ends at .3 seconds and fade uses .3 seconds independently',()=>{
 assert.deepEqual(bubbleOffset(4,.3,17),{x:0,y:0,alpha:1});
 assert.equal(bubbleOffset(1,.15,17).alpha,.75);assert.deepEqual(bubbleOffset(0,0,17),{x:0,y:0,alpha:1});
});
