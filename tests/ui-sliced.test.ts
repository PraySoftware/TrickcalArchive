import test from 'node:test';
import assert from 'node:assert/strict';
import {slicedGeometry,preferredSpriteSize} from '../src/ui/sliced-geometry.ts';

test('UGUI sliced/tiled preferred size is the minimum border size, while number images retain native dimensions',()=>{
 const header={width:240,height:240,border:[20,20,20,20]};
 assert.deepEqual(preferredSpriteSize(header,1),{width:40,height:40});
 assert.deepEqual(preferredSpriteSize(header,2),{width:40,height:40});
 assert.deepEqual(preferredSpriteSize({width:78,height:84},0),{width:78,height:84});
});

test('RightPush border PPU changes geometry without pushing source UVs outside the sprite',()=>{
  const {positions,uvs}=slicedGeometry(3560,2306.6667,440,440,[220,220,220,220],.2);
  assert.equal(positions[2],1100);assert.equal(positions[4],2460);
  assert.equal(uvs[2],.5);assert.equal(uvs[4],.5);
  assert.ok([...uvs].every(v=>v>=0&&v<=1));
});
test('Unity adjusts overlapping borders independently on each axis',()=>{
  const {positions}=slicedGeometry(100,300,100,100,[40,40,40,40],.5);
  assert.equal(positions[2],50);assert.equal(positions[4],50);
  assert.equal(positions[9],80);assert.equal(positions[17],220);
});
