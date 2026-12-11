import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MindButtonElastic,sampleMindRevert,type MindRevertAnimation} from '../src/ui/mind-button-motion.ts';
test('source one-time elastic waits EOF then samples positive-sin curve with .7 remaining input',()=>{
  const motion=new MindButtonElastic({x:1,y:1},{X:1,Y:1,IsUnScaledTime:1,state:1,Frequency:1.2});motion.setEnabled(true);
  assert.deepEqual(motion.tick(.2),{x:1,y:1});const sample=motion.tick(.2)!;
  const t=Math.fround(Math.fround(1-Math.fround(.2))*Math.fround(.7));
  const factor=Math.fround(Math.pow(2,10*t-10)*Math.sin((10*t-10.75)*2.827433388230814));
  assert.equal(sample.x,Math.fround(1+factor));assert.equal(sample.y,Math.fround(1-factor));
  motion.tick(1);assert.deepEqual(motion.tick(.1),undefined);
});
test('hide cancels source coroutine and showing restarts from cached base scale',()=>{
  const motion=new MindButtonElastic({x:1,y:1},{X:1,Y:1,state:1});motion.setEnabled(true);motion.tick(.01);motion.tick(.1);
  motion.setEnabled(false);assert.equal(motion.tick(.1),undefined);motion.setEnabled(true);assert.deepEqual(motion.tick(.1),{x:1,y:1});
});
test('legacy source clip keys and 2.5 second loop retain authored Icon quaternion and Y',()=>{
  const clip=JSON.parse(readFileSync(new URL('../public/data/mind-button-animation.json',import.meta.url),'utf8')) as MindRevertAnimation;
  assert.equal(clip.objectKey,'CAB-2df5c8b1371e1b245f4ab1e945050ebb:-2519582970819892275');
  assert.equal(clip.duration,2.5);assert.equal(clip.wrapMode,2);
  const sample=sampleMindRevert(clip,0);assert.equal(sample.find(s=>s.property==='m_AnchoredPosition.y')?.value,-149);
  assert.equal(sample.find(s=>s.property==='quaternion.w')?.value,1);
  assert.deepEqual(sampleMindRevert(clip,.75),sampleMindRevert(clip,3.25));
  const authored=clip.rotationCurves[0].curve.m_Curve[30];
  const exact=sampleMindRevert(clip,authored.time);
  assert.ok(Math.abs(exact.find(s=>s.property==='quaternion.z')!.value-authored.value.z)<1e-7);
});
