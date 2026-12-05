import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraTarget, characterTransform, parseText, wrapGlyphs } from '../src/render/model.ts';

test('eye zoom uses the native presets and logical target units',()=>{
  const result=cameraTarget({x:0,y:0,scaleX:1,scaleY:1,rotation:0},9,1.5,1);
  assert.equal(result.x,-1719);assert.equal(result.y,-363);assert.equal(result.scaleX,3);
});
test('zero zoom target preserves the previous center',()=>{
  const result=cameraTarget({x:-100,y:-200,scaleX:2,scaleY:2,rotation:.2},9,0,0);
  assert.deepEqual(result,{x:-150,y:-300,scaleX:3,scaleY:3,rotation:.2});
});
test('character positions replace defaults rather than add to them',()=>{
  assert.deepEqual(characterTransform(2,10016,{x:0,y:-400,scale:.75,flip:true}),{x:0,y:-400,scaleX:-1.125,scaleY:1.125});
  assert.equal(characterTransform(1,10006,{}).x,-382);
  assert.equal(characterTransform(2,20002,{}).y,-10);
});
test('rich text preserves nested color and relative size without displaying tags',()=>{
  const spans=parseText('甲<color=#ff0000>红<size=150%>大</size></color>乙');
  assert.equal(spans.map(x=>x.text).join(''),'甲红大乙');
  assert.equal(spans[2].color,0xff0000);assert.equal(spans[2].scale,1.5);assert.equal(spans[3].color,0x323232);
});
test('line layout keeps graphemes intact and respects authored newlines',()=>{
  const lines=wrapGlyphs(parseText('甲🌳乙\n丙'),2,()=>1);
  assert.deepEqual(lines.map(l=>l.map(g=>g.text).join('')),['甲🌳','乙','丙']);
});
