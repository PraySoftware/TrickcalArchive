import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {sourceTransitionCue,sampleTransitionCue} from '../src/render/transition-cue.ts';
const layouts=JSON.parse(readFileSync('public/data/transitions.json','utf8')).layouts;
for(const key of ['storyproduction_storynext','storyproduction_storyend']){
 test(key+' follows the original zero-blend Entry -> looping Idle controller',()=>{
  const layout=layouts[key],cue=sourceTransitionCue(layout.animatorController,layout.animations)!;
  assert.ok(cue);assert.equal(layout.animations[cue.entryIndex].name+'Idle',layout.animations[cue.idleIndex].name);
  assert.ok(cue.switchTime>0&&cue.switchTime<layout.animations[cue.entryIndex].duration);
  assert.equal(sampleTransitionCue(cue,cue.switchTime-.001).clipIndex,cue.entryIndex);
  assert.deepEqual(sampleTransitionCue(cue,cue.switchTime),{clipIndex:cue.idleIndex,time:0,loop:0});
  const sample=sampleTransitionCue(cue,cue.switchTime+cue.idleDuration*3+.25);
  assert.equal(sample.clipIndex,cue.idleIndex);assert.equal(sample.loop,3);assert.ok(Math.abs(sample.time-.25)<1e-9);
 });
}
test('a controller with nonzero transition blending is not guessed as a simple cue',()=>{
 const l=layouts.storyproduction_storynext,c=structuredClone(l.animatorController);
 c.m_Controller.m_StateMachineArray[0].data.m_StateConstantArray[0].data.m_TransitionConstantArray[0].data.m_TransitionDuration=.25;
 assert.equal(sourceTransitionCue(c,l.animations),undefined);
});
