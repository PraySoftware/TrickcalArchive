import test from 'node:test';import assert from 'node:assert/strict';import {Container,Point} from 'pixi.js';
import {ButtonBindings} from '../src/ui/button-bindings.ts';
const source={BaseScale:{x:1,y:1},PressedScale:{x:.8,y:1.2},ReleaseScale:{x:1.3,y:.8},UseScaled:1,UseReleaseAction:1,UseButtonSound:1};
const event=(pointerId:number):any=>({pointerId,global:new Point(10,10),stopPropagation(){},preventDefault(){},stopImmediatePropagation(){}});
function harness(extended:boolean){const node=new Container(),sounds:any[]=[],actions:any[]=[],ends:number[]=[];let moved=false;const view={getNode:()=>node,getRect:()=>({width:100,height:100})};const bindings=new ButtonBindings(c=>sounds.push(c));bindings.bind(view as any,{nodes:[],images:[],texts:[],components:extended?[{path:'button',className:'ButtonExtend',data:source}]:[]},'button',()=>actions.push(1),()=>!moved,{onEnd:(pointer:number)=>ends.push(pointer)});return{node,bindings,sounds,actions,ends,setMoved:(value:boolean)=>moved=value};}
for(const extended of [true,false])test(`only the owning released pointer activates once, ButtonExtend=${extended}`,()=>{
 const h=harness(extended);h.node.emit('pointerdown',event(1));h.node.emit('pointerdown',event(2));h.node.emit('pointerup',event(2));h.node.emit('pointertap',event(2));assert.equal(h.actions.length,0);h.node.emit('pointerup',event(1));h.node.emit('pointertap',event(1));h.node.emit('pointertap',event(1));assert.equal(h.actions.length,1);h.bindings.destroy();
});
test('a foreign cancel does not reset the owner or suppress its release sound',()=>{
 const h=harness(true);h.node.emit('pointerdown',event(1));h.node.emit('pointercancel',event(2));h.node.emit('pointerup',event(1));h.node.emit('pointertap',event(1));assert.deepEqual(h.sounds.map(c=>c.phase),['down','up']);assert.equal(h.actions.length,1);h.bindings.destroy();
});
test('owner up ends parent drag even while propagation is consumed, and a rejected drag tap stays consumed',()=>{
 const h=harness(false);h.setMoved(true);h.node.emit('pointerdown',event(1));h.node.emit('pointerup',event(1));h.node.emit('pointertap',event(1));assert.deepEqual(h.ends,[1]);h.setMoved(false);h.node.emit('pointertap',event(1));assert.equal(h.actions.length,0);h.bindings.destroy();
});
for(const ending of ['pointerupoutside','pointercancel'])test(`owner ${ending} ends the drag once without allowing a later derived tap`,()=>{
 const h=harness(false);h.node.emit('pointerdown',event(1));h.node.emit(ending,event(1));h.node.emit('pointertap',event(1));assert.deepEqual(h.ends,[1]);assert.equal(h.actions.length,0);h.bindings.destroy();
});
test('source ColorTint follows enter/down/up/exit on TargetGraphic only, including navigation Selected state',()=>{
 const node=new Container(),graphic=new Container(),modulations:any[]=[];const view={getNode:(p:string)=>p==='button'?node:graphic,getRect:()=>({width:100,height:100}),setGraphicModulation:(path:string,color:any)=>{modulations.push({path,color});return true;}};
 const colors={m_NormalColor:{r:1,g:1,b:1,a:1},m_HighlightedColor:{r:.96,g:.96,b:.96,a:1},m_PressedColor:{r:.8,g:.8,b:.8,a:1},m_SelectedColor:{r:.96,g:.96,b:.96,a:1},m_DisabledColor:{r:.8,g:.8,b:.8,a:.5},m_ColorMultiplier:1,m_FadeDuration:.1};
 const layout={nodes:[{path:'button',active:true,transform:{}},{path:'button/icon',active:true,transform:{},components:['9223372036854775807']}],images:[],texts:[],components:[{path:'button',className:'Button',data:{m_Transition:1,m_TargetGraphic:{m_PathID:'9223372036854775807'},m_Colors:colors,m_Navigation:{m_Mode:3},m_Interactable:1}}]};
 const bindings=new ButtonBindings();bindings.bind(view as any,layout,'button',()=>{});node.emit('pointerenter',event(1));bindings.tick(.1);assert.equal(modulations.at(-1)?.color.r,.96);node.emit('pointerdown',event(1));bindings.tick(.1);assert.equal(modulations.at(-1)?.color.r,.8);node.emit('pointerup',event(1));node.emit('pointerleave',event(1));bindings.tick(.1);assert.equal(modulations.at(-1)?.color.r,.96);assert.ok(modulations.every(m=>m.path==='button/icon'));assert.equal(node.alpha,1);bindings.clear();assert.equal(modulations.at(-1)?.color.r,1);
});
test('source selection on a later all-white button deselects the previous tinted button',()=>{
 const a=new Container(),b=new Container(),values:any[]=[];const view={getNode:(path:string)=>path==='a'?a:b,getRect:()=>({width:100,height:100}),setGraphicModulation:(_:string,c:any)=>{values.push(c);return true;}};
 const w={r:1,g:1,b:1,a:1},colors={m_NormalColor:w,m_HighlightedColor:{...w,r:.96},m_SelectedColor:{...w,r:.95},m_PressedColor:{...w,r:.8},m_DisabledColor:{...w,a:.5},m_ColorMultiplier:1,m_FadeDuration:.1};
 const layout={nodes:[{path:'a',active:true,transform:{},components:['graphic']},{path:'b',active:true,transform:{}}],images:[],texts:[],components:[{path:'a',className:'Button',data:{m_Transition:1,m_TargetGraphic:{m_PathID:'graphic'},m_Colors:colors,m_Navigation:{m_Mode:3}}},{path:'b',className:'Button',data:{m_Transition:0,m_Navigation:{m_Mode:3}}}]};
 const bindings=new ButtonBindings();bindings.bind(view as any,layout,'a',()=>{});bindings.bind(view as any,layout,'b',()=>{});a.emit('pointerdown',event(1));a.emit('pointerup',event(1));bindings.tick(.1);assert.equal(values.at(-1).r,.95);b.emit('pointerdown',event(2));bindings.tick(.1);assert.equal(values.at(-1).r,1);bindings.destroy();
});
