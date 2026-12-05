import test from 'node:test';import assert from 'node:assert/strict';
import {PopupScaleMotion} from '../src/ui/popup-motion.ts';
test('AppearType5 waits one rendered frame then follows source .3s OutBack to scale one',()=>{
 const m=new PopupScaleMotion();assert.equal(m.scale,.01);m.tick(.2);assert.equal(m.scale,.01);m.tick(.15);assert.ok(Math.abs(m.scale-1.086820525)<1e-9);m.tick(.15);assert.equal(m.scale,1);assert.equal(m.done,true);
});
test('closing cancels pending end-of-frame and old tween writes',()=>{const m=new PopupScaleMotion();m.cancel();m.tick(1);assert.equal(m.done,true);assert.equal(m.scale,.01);});
import {readFileSync} from 'node:fs';
import {PopupAnimator} from '../src/ui/popup-motion.ts';
const file=JSON.parse(readFileSync(new URL('../public/data/ui-popup-animations.json',import.meta.url),'utf8'));
test('Type10 follows the shipped controller default root scale clip and never redirects unmatched child curves to root',()=>{
 const m=new PopupAnimator(file,{nodes:[{path:'PopupDialogueSkip'}]},'PopupDialogueSkip');
 const start=m.sample(0);assert.equal(start.length,3);assert.equal(start.find(s=>s.property==='scale.x')?.value,0);assert.equal(start.find(s=>s.property==='scale.y')?.value,0);
 const end=m.sample(.5);assert.equal(end.find(s=>s.property==='scale.x')?.value,1);assert.equal(end.find(s=>s.property==='scale.y')?.value,1);assert.ok(end.every(s=>s.path==='PopupDialogueSkip'));assert.equal(m.sample(5).find(s=>s.property==='scale.x')?.value,1);
});
import {BranchSelection} from '../src/ui/popup-motion.ts';
test('branch selection locks once, plays selected Select and other Exit, then reports choice after .5 seconds',()=>{
 const m=new BranchSelection(2);assert.equal(m.clip(2),'Dialogue_Branch_Select');assert.equal(m.clip(1),'Dialogue_Branch_Exit');assert.equal(m.tick(.49),false);assert.equal(m.tick(.01),true);assert.equal(m.alpha,0);assert.equal(m.tick(1),false);
});
import {PopupSlideMotion} from '../src/ui/popup-motion.ts';
test('source BOTTOM motion keeps original x, waits one EOF and reaches original y with .5s OutBack',()=>{
 const m=new PopupSlideMotion(2400,600);assert.equal(m.y,2400);m.tick(.1);assert.equal(m.y,2400);m.tick(.25);assert.ok(m.y<600);m.tick(.25);assert.equal(m.y,600);assert.equal(m.done,true);
});
import {popupBottomStartY} from '../src/ui/popup-motion.ts';
test('BOTTOM negates native anchored offset without confusing screen pixels with rect units',()=>{
 assert.equal(popupBottomStartY(600,1200,800),1600);assert.equal(popupBottomStartY(600,1200,1200),1800);
});
