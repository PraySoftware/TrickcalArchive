import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {crc32,decodeCurves,evaluateCurve} from '../src/render/unity-curves.ts';
const source=JSON.parse(readFileSync('public/data/transitions.json','utf8'));
test('Unity path hashes resolve Image and packed cubic alpha follows the authored fade',()=>{
 assert.equal(crc32('Image'),83635035);
 const clip=source.layouts.storyproduction_fadeinblack.animations[0];
 const curves=decodeCurves(clip.data);
 assert.equal(evaluateCurve(curves[0],0),1);
 assert.equal(evaluateCurve(curves[0],.5),.5);
 assert.equal(evaluateCurve(curves[0],1),0);
 assert.equal(evaluateCurve(curves[1],.5),0);
});
test('fade-out uses the exported opposite curve, with a stable end after clip duration',()=>{
 const clip=source.layouts.storyproduction_fadeoutwhite.animations[0];
 const curves=decodeCurves(clip.data);
 assert.equal(evaluateCurve(curves[0],0),0);
 assert.equal(evaluateCurve(curves[0],1),1);
 assert.equal(evaluateCurve(curves[0],8),1);
 assert.equal(evaluateCurve(curves[1],.5),1);
});
test('the source story-next clip includes a discrete Sprite channel beyond its float count',()=>{
 const clip=source.layouts.storyproduction_storynext.animations[0];
 const curves=decodeCurves(clip.data);assert.equal(curves.length,3);
 assert.equal(evaluateCurve(curves[2],.1),0);assert.equal(evaluateCurve(curves[2],.25),1);
});
