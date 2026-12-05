import test from "node:test";
import assert from "node:assert/strict";
import { ButtonEffects } from "../src/ui/button-effects.ts";
const source={UseScaled:1,UseReleaseAction:1,UseButtonSound:1,BaseScale:{x:1,y:1},PressedScale:{x:.8,y:1.2},ReleaseScale:{x:1.3,y:.8},ClickSoundName:"",PressDownSoundName:"",PressUpSoundName:""};
const timing={steps:10,pressWait:.01,releaseWait:.005};
function harness(extra:Partial<typeof source>={}){const target={scale:{x:1,y:1}},sounds:any[]=[];const effects=new ButtonEffects({onSound:cue=>sounds.push(cue)});effects.register("button",{target,source:{...source,...extra},timing});return{target,sounds,effects};}
test("OnDown only sets state; LateUpdate starts from Base and immediately subtracts one tenth",()=>{
 const {target,effects}=harness();target.scale.x=.4;effects.press("button",1);assert.equal(target.scale.x,.4);
 effects.tick(.016);assert.ok(Math.abs(target.scale.x-.98)<1e-12);assert.ok(Math.abs(target.scale.y-1.02)<1e-12);
});
test("native coroutine resumes at most once per frame and forces Pressed after ten waits",()=>{
 const {target,effects}=harness();effects.press("button",1);effects.tick(.016);effects.tick(1);
 assert.ok(Math.abs(target.scale.x-.96)<1e-12);
 for(let i=0;i<9;i++)effects.tick(.02);assert.deepEqual(target.scale,{x:.8,y:1.2});
});
test("release keeps current scale and uses fixed Pressed-to-Release steps before returning Base",()=>{
 const {target,effects}=harness();effects.press("button",1);effects.tick(.016);effects.release("button",1,{activate:false});
 effects.tick(.016);assert.ok(Math.abs(target.scale.x-1.03)<1e-12);
 for(let i=0;i<9;i++)effects.tick(.016);assert.ok(Math.abs(target.scale.x-1.48)<1e-12);
 effects.tick(.016);assert.ok(Math.abs(target.scale.x-1.27)<1e-12);
 for(let i=0;i<10;i++)effects.tick(.016);assert.deepEqual(target.scale,{x:1,y:1});
});
test("UseReleaseAction false resets Base on the next LateUpdate without yielding",()=>{
 const {target,effects}=harness({UseReleaseAction:0});effects.press("button",1);effects.tick(.016);effects.release("button",1,{activate:true});effects.tick(.016);
 assert.deepEqual(target.scale,{x:1,y:1});
});
test("empty ClickSoundName uses only default down/up cues, while custom click skips both",()=>{
 const a=harness();a.effects.press("button",1);a.effects.release("button",1,{activate:true});
 assert.deepEqual(a.sounds.map(s=>s.key),["SFX_Common_ButtonDown","SFX_Common_ButtonUp"]);
 const b=harness({ClickSoundName:"customClick",PressDownSoundName:"customDown",PressUpSoundName:"customUp"});b.effects.press("button",1);b.effects.release("button",1,{activate:true});b.effects.click("button",1);
 assert.deepEqual(b.sounds.map(s=>s.key),["customClick"]);
});
test("pointer ownership and duplicate release cannot replay sounds",()=>{
 const {effects,sounds}=harness();effects.press("button",1);effects.press("button",2);effects.release("button",2,{activate:true});assert.equal(sounds.length,1);
 effects.release("button",1,{activate:true});effects.release("button",1,{activate:true});assert.equal(sounds.length,2);
});
test("UseScaled and UseButtonSound independently gate their effects",()=>{
 const a=harness({UseScaled:0});a.effects.press("button",1);a.effects.tick(1);assert.deepEqual(a.target.scale,{x:1,y:1});assert.equal(a.sounds.length,1);
 const b=harness({UseButtonSound:0});b.effects.press("button",1);b.effects.tick(.016);assert.equal(b.sounds.length,0);assert.ok(b.target.scale.x<1);
});
test("missing timing is explicit, and reset/clear discard all old coroutine state",()=>{
 const target={scale:{x:1,y:1}},effects=new ButtonEffects();effects.register("a",{target,source});effects.press("a",1);effects.tick(1);assert.deepEqual(target.scale,{x:1,y:1});assert.ok(effects.getDiagnostics().some(d=>d.kind==="button-motion-timing-unresolved"));
 const a=harness();a.effects.press("button",1);a.effects.tick(.016);a.effects.cancel("button");a.effects.tick(1);assert.deepEqual(a.target.scale,{x:1,y:1});a.effects.clear();a.effects.press("button",2);assert.equal(a.sounds.length,1);
});
test("a sound callback may destroy its controller without resurrecting a coroutine",()=>{
 const target={scale:{x:1,y:1}};const effects=new ButtonEffects({onSound:()=>effects.destroy()});effects.register("a",{target,source,timing});effects.press("a",1);effects.tick(1);assert.deepEqual(target.scale,{x:1,y:1});
});

test("source state gates skip a click completed before LateUpdate and a new press during Release",()=>{
 const a=harness();a.effects.press("button",1);a.effects.release("button",1,{activate:true});a.effects.tick(.016);assert.deepEqual(a.target.scale,{x:1,y:1});
 const b=harness();b.effects.press("button",1);b.effects.tick(.016);b.effects.release("button",1,{activate:false});b.effects.tick(.016);b.effects.press("button",2);b.effects.tick(.016);assert.ok(Math.abs(b.target.scale.x-1.08)<1e-12);
});
test("native Reset preserves held state, while ForcedReset leaves the coroutine running",()=>{
 const a=harness();a.effects.press("button",1);a.effects.tick(.016);a.effects.resetScale("button");assert.deepEqual(a.target.scale,{x:1,y:1});a.effects.tick(.016);assert.ok(Math.abs(a.target.scale.x-.98)<1e-12);
 a.effects.forceResetScale("button");a.effects.tick(.016);assert.ok(Math.abs(a.target.scale.x-.98)<1e-12);
 a.effects.cancel("button");a.effects.tick(1);assert.deepEqual(a.target.scale,{x:1,y:1});
});
test("custom OnClick does not check UseButtonSound",()=>{
 const a=harness({UseButtonSound:0,ClickSoundName:"custom"});a.effects.press("button",1);a.effects.release("button",1,{activate:true});assert.deepEqual(a.sounds.map(s=>s.key),["custom"]);
});
test('Start writes serialized BaseScale before caching instead of capturing current transform',()=>{
 const target={scale:{x:3,y:4}},effects=new ButtonEffects();effects.register('a',{target,source:{...source,BaseScale:{x:1.2,y:.7}},timing});assert.deepEqual(target.scale,{x:1.2,y:.7});target.scale.x=5;effects.resetScale('a');assert.deepEqual(target.scale,{x:1.2,y:.7});
});
