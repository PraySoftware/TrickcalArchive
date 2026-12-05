import test from 'node:test';
import assert from 'node:assert/strict';
import {canvasViewport,actorDrawOrder,actorBaseColor,nativeTextFontSize,nativeCGPlane,sourceLayerOrder} from '../src/render/scene-layout.ts';
import {readFileSync} from 'node:fs';

test('source WindowDialogue draws default CG after Hero and background CG before Hero',()=>{
 const layout=JSON.parse(readFileSync(new URL('../public/data/ui-layout.json',import.meta.url),'utf8'));
 const order=sourceLayerOrder(layout);
 assert.ok(order.indexOf('BackgroundCG')<order.indexOf('Hero'));
 assert.ok(order.indexOf('CG')>order.indexOf('Hero'));
 for(const type of [1,2,3,4,8])assert.equal(nativeCGPlane(type),'foreground');
 for(const type of [5,6,7])assert.equal(nativeCGPlane(type),'background');
});

test('native Expand canvas extends the wide axis without cropping the reference height',()=>{
 assert.deepEqual(canvasViewport(1704,818),{scale:818/1440,width:1704/(818/1440),height:1440});
 assert.deepEqual(canvasViewport(1704,1136),{scale:1704/2560,width:2560,height:1136/(1704/2560)});
});
test('native text size applies .7 and 1.3 to the source font size and leaves the normal size intact',()=>{
 assert.equal(nativeTextFontSize(52,1),52);
 assert.ok(Math.abs(nativeTextFontSize(52,0)-36.4)<1e-5);
 assert.ok(Math.abs(nativeTextFontSize(52,2)-67.6)<1e-5);
 assert.equal(nativeTextFontSize(52,3),52);
});
test('automatic highlight dims nonspeakers and explicit highlight overrides speaker identity',()=>{
 assert.deepEqual(actorBaseColor(0,0,10016,10006),[.5,.5,.5,1]);
 assert.deepEqual(actorBaseColor(0,0,10006,10006),[1,1,1,1]);
 assert.deepEqual(actorBaseColor(0,1,10016,10006),[1,1,1,1]);
 assert.deepEqual(actorBaseColor(0,2,10006,10006),[.5,.5,.5,1]);
 for(const type of [2,3,5,7])assert.deepEqual(actorBaseColor(type,1,1,1),[0,0,0,1]);
});
test('e1170 depth zero puts Ner in front of Erpin depth minus one, independent of previous frames',()=>{
 assert.deepEqual(actorDrawOrder([
  {slot:1,id:10016,depth:-1,highlight:0,moving:false},
  {slot:3,id:10006,depth:0,highlight:0,moving:false},
 ],10006),[1,3]);
});
test('native equal-depth priority is speaker then move then highlight then smaller slot',()=>{
 const actors=[
  {slot:0,id:1,depth:-1,highlight:0,moving:false},
  {slot:1,id:2,depth:-1,highlight:2,moving:false},
  {slot:2,id:3,depth:-1,highlight:1,moving:false},
  {slot:3,id:4,depth:-1,highlight:0,moving:true},
  {slot:4,id:5,depth:-1,highlight:0,moving:false},
 ];
 assert.deepEqual(actorDrawOrder(actors,5),[1,0,2,3,4]);
});
