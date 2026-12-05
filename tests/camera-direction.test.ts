import test from 'node:test';
import assert from 'node:assert/strict';
import {cameraTarget} from '../src/render/model.ts';
test('directional camera moves are relative to current position and scale',()=>{
  const old={x:10,y:20,scaleX:2,scaleY:3,rotation:.2};
  assert.deepEqual(cameraTarget(old,3,0,0),{...old,x:774});
  assert.deepEqual(cameraTarget(old,4,2,0),{...old,x:-1518});
  assert.deepEqual(cameraTarget(old,1,0,0),{...old,y:383});
  assert.deepEqual(cameraTarget(old,2,0,.5),{...old,y:-161.5});
});
