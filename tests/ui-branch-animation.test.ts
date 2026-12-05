import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {BranchAnimator} from '../src/ui/branch-animation.ts';
const file=JSON.parse(readFileSync(new URL('../public/data/ui-branch-controller.json',import.meta.url),'utf8'));
const layout=JSON.parse(readFileSync(new URL('../public/data/popups.json',import.meta.url),'utf8')).layouts.dialoguebranchslotnormal;
test('branch source default Start reaches looping Idle at exact entry duration',()=>{
 const m=new BranchAnimator(file,layout),duration=layout.animations[0].duration;
 assert.equal(m.stateAt(0).clip.name,'Dialogue_Branch_Entry');assert.equal(m.stateAt(duration-.001).clip.name,'Dialogue_Branch_Entry');assert.equal(m.stateAt(duration).clip.name,'Dialogue_Branch_Idle');assert.ok(Math.abs(m.stateAt(duration+layout.animations[1].duration+.2).time-.2)<1e-9);
});
test('AnyState source Select/Finish use fixed .25 seconds and selection starts from current pose',()=>{
 const selected=new BranchAnimator(file,layout),finished=new BranchAnimator(file,layout),at=2;
 const before=selected.sample(at);selected.trigger(true,at);finished.trigger(false,at);
 assert.deepEqual(selected.sample(at),before);assert.equal(selected.transitionDuration,.25);assert.equal(selected.destinationClip,'Dialogue_Branch_Select');assert.equal(finished.destinationClip,'Dialogue_Branch_Exit');
 const end=selected.sample(at+.25);assert.ok(end.every(s=>Number.isFinite(s.value)));assert.ok(end.some(s=>s.property==='scale.x'));
});
