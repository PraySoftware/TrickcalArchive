import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Container,Texture,settings} from 'pixi.js';
import {InteractionEffects,interactionEffectDuration,normalizeInteractionEffect} from '../src/render/interaction-effects.ts';
import {samplePopupParticles} from '../src/ui/popup-particles.ts';
// These are constructor/lifecycle tests; real shader compilation is browser-verified.
settings.ADAPTER.createCanvas=()=>({getContext:()=>null}) as any;

const source=(level=1)=>JSON.parse(readFileSync(`public/data/interactions/FX_StandingUI_DutchRub_${level}.runtime.json`,'utf8'));
const id='FX_StandingUI_DutchRub_1';
function fixture(loadDefinition:()=>Promise<any>=async()=>source()) {
 const actor=new Container();let current:Container|undefined=actor;
 const position={x:8,y:-29};
 const effects=new InteractionEffects({getActorView:()=>current,getBonePosition:()=>position,definitions:{[id]:'/fx.json'},loadDefinition,loadTexture:async()=>Texture.EMPTY});
 return {actor,effects,position,replace:()=>{current=new Container();return current;}};
}
test('all four source levels emit their exact original star burst and keep root50 once',()=>{
 for(const level of [1,2,3,4]) {
  const raw=source(level),data=normalizeInteractionEffect(raw),particles=samplePopupParticles(data,.02).particles;
  assert.equal(particles.length,[1,2,4,6][level-1]);
  assert.ok(particles.every(p=>p.emitterPath.endsWith('[Atlas_ab]_Star')&&p.textureUrl===raw.emitters.at(-1).material.textureUrl));
  const twice=structuredClone(data);for(const e of twice.emitters)for(const h of e.hierarchy)if(h.path.endsWith('/Root_Scale'))h.transform.m_LocalScale={x:1,y:1,z:1};
  const unscaled=samplePopupParticles(twice,.02).particles;
  assert.ok(Math.abs(particles[0].positions[0]/unscaled[0].positions[0]-50)<1e-6);
  assert.ok(interactionEffectDuration(raw)>.49&&interactionEffectDuration(raw)<.61);
 }
});
test('a noninteractive effect captures the bone once and inherits actor flip/zoom',async()=>{
 const h=fixture();h.actor.scale.set(-1.6,1.6);await h.effects.play({slot:0,effectId:id,bone:'Character_Pat'});
 const view=h.actor.children[0];assert.ok(view);assert.equal(view.eventMode,'none');assert.equal(view.interactiveChildren,false);
 assert.equal(view.x,8);assert.equal(view.y,-29);assert.equal(view.scale.x,1);
 h.position.x=200;h.effects.tick(.05);assert.equal(view.x,8);assert.ok((view as Container).children.length>0);
 h.effects.tick(1);assert.equal(h.actor.children.length,0);h.effects.destroy();
});
test('clear invalidates a pending definition and never resurrects old FX',async()=>{
 let resolve!:(v:any)=>void;const h=fixture(()=>new Promise(r=>resolve=r));const pending=h.effects.play({slot:0,effectId:id,bone:'Character_Pat'});
 h.effects.clear();resolve(source());await pending;assert.equal(h.actor.children.length,0);h.effects.destroy();
});
test('replacement of the actor during texture loading discards its old FX',async()=>{
 let resolve!:(v:Texture)=>void;const h=fixture();(h.effects as any).options.loadTexture=()=>new Promise(r=>resolve=r);
 const pending=h.effects.play({slot:0,effectId:id,bone:'Character_Pat'});for(let n=0;n<5&&!resolve;n++)await Promise.resolve();
 const next=h.replace();resolve(Texture.EMPTY);await pending;assert.equal(h.actor.children.length,0);assert.equal(next.children.length,0);h.effects.destroy();
});
test('destroy during loading and subsequent play/tick are inert',async()=>{
 let resolve!:(v:any)=>void;const h=fixture(()=>new Promise(r=>resolve=r));const pending=h.effects.play({slot:0,effectId:id,bone:'Character_Pat'});
 h.effects.destroy();resolve(source());await pending;await h.effects.play({slot:0,effectId:id,bone:'Character_Pat'});h.effects.tick(.1);assert.equal(h.actor.children.length,0);
});
test('missing original effect/bone and failed loads are explicit without a placeholder',async()=>{
 const h=fixture(async()=>{throw Error('missing source')});await h.effects.play({slot:0,effectId:'unknown',bone:'Character_Pat'});await h.effects.play({slot:0,effectId:id,bone:'Character_Pat'});
 assert.ok(h.effects.getDiagnostics().some(d=>d.kind==='interaction-effect-unresolved'));assert.ok(h.effects.getDiagnostics().some(d=>d.kind==='interaction-effect-load-failed'));assert.equal(h.actor.children.length,0);h.effects.destroy();
});
test('source Custom1.w brightness multiplies RGB once and leaves texture alpha independent',async()=>{
 const h=fixture();await h.effects.play({slot:0,effectId:id,bone:'Character_Pat'});
 const mesh=(h.actor.children[0] as Container).children[0] as any;
 assert.ok(Math.abs(mesh.shader.uniforms.uBrightness-1.2000000476837158)<1e-9);
 assert.match(mesh.shader.program.fragmentSrc,/color\.rgb\s*\*\s*uBrightness/);
 assert.match(mesh.shader.program.fragmentSrc,/color\.a/);h.effects.destroy();
});
test('rapid smash bursts on the same actor coexist until natural expiry or clear',async()=>{
 const h=fixture();await h.effects.play({slot:0,effectId:id,bone:'Character_Pat'});await h.effects.play({slot:0,effectId:id,bone:'Character_Pat'});
 assert.equal(h.actor.children.length,2);h.effects.clear();assert.equal(h.actor.children.length,0);h.effects.destroy();
});
test('destroying the parent actor before effect cleanup is harmless',async()=>{
 const h=fixture();await h.effects.play({slot:0,effectId:id,bone:'Character_Pat'});h.actor.destroy({children:true});
 assert.doesNotThrow(()=>h.effects.tick(.1));assert.doesNotThrow(()=>h.effects.destroy());
});
test('an actor removed before play is diagnosed before asking for its bone',async()=>{
 const effects=new InteractionEffects({definitions:{[id]:'/source'},getActorView:()=>undefined,getBonePosition:()=>{throw Error('actor is gone');}});
 await assert.doesNotReject(effects.play({slot:0,effectId:id,bone:'Character_Pat'}));assert.equal(effects.getDiagnostics()[0]?.kind,'interaction-effect-unresolved');effects.destroy();
});
