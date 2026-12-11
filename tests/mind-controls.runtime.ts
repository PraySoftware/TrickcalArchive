import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Container,type FederatedPointerEvent} from 'pixi.js';
import {PrefabView,type UILayout,type UIManifest} from '../src/ui/prefab.ts';
import {MindControls,MIND_PATHS,mindControlVisibility,resolveMindSpines} from '../src/ui/mind-controls.ts';
import type {AnimationSample} from '../src/render/prefab-animation.ts';

const layout=JSON.parse(readFileSync(new URL('../public/data/ui-layout.json',import.meta.url),'utf8')) as UILayout;
test('Mind control visibility uses source availability and explicit manga placement only',()=>{
  assert.deepEqual(mindControlVisibility({canEnter:true,isMind:false}),{entry:true,manga:false,revert:false});
  assert.deepEqual(mindControlVisibility({canEnter:true,isMind:false,manga:true}),{entry:false,manga:true,revert:false});
  assert.deepEqual(mindControlVisibility({canEnter:false,isMind:true}),{entry:false,manga:false,revert:true});
  for(const key of ['hidden','suppressed'] as const)assert.deepEqual(mindControlVisibility({canEnter:true,isMind:true,[key]:true}),{entry:false,manga:false,revert:false});
});
test('source action paths are the original Button components, not their decorative parents',()=>{
  for(const path of Object.values(MIND_PATHS).filter(p=>p.includes('/BehindBtn'))){
    assert.ok(layout.components!.some(c=>c.path===path&&c.className==='Button'));
    assert.ok(layout.components!.some(c=>c.path===path&&c.className==='ButtonExtend'));
  }
});
test('original allocator path resolves explicit asset and source Down_2/Normal/loop without mutation',()=>{
  const manifest:UIManifest={ui:{}},asset={id:'verified',skeletonUrl:'/real.skel',atlasUrl:'/real.atlas',scale:1};
  const resolved=resolveMindSpines(layout,manifest,{'Spine/Standing/Youngchun/Youngchun_Standing':asset});
  const spine=resolved.manifest.uiSpines![MIND_PATHS.entry+'/Spine'];
  assert.equal(spine.id,'verified');assert.equal(spine.animation,'Down_2');assert.equal(spine.skin,'Normal');assert.equal(spine.loop,true);assert.equal(spine.scale,1);
  assert.equal(manifest.uiSpines,undefined);
  assert.equal(resolveMindSpines(layout,manifest).diagnostics.some(d=>d.kind==='mind-spine-runtime-assignment-unresolved'),true);
});

class MemoryView extends Container {
  readonly nodes=new Map<string,Container>();
  readonly protectedScales=new Set<string>();
  protectTransform(path:string,axes:{scale?:boolean}|null){
    if(axes?.scale)this.protectedScales.add(path);else this.protectedScales.delete(path);
  }
  ticks=0;strings=0;
  samples:readonly AnimationSample[]=[];
  constructor(rootPath:string){super();for(const source of layout.nodes.filter(n=>n.path===rootPath||n.path.startsWith(rootPath+'/'))){const node=new Container();this.nodes.set(source.path,node);this.addChild(node);}}
  getNode(path:string){return this.nodes.get(path);}
  getRect(){return {width:330,height:330};}
  setActive(path:string,active:boolean){const node=this.nodes.get(path);if(node)node.visible=active;}
  setGraphicModulation(){return true;}
  applySourceStrings(){this.strings++;}
  resize(){}
  tick(){this.ticks++;}
  applyAnimation(samples:readonly AnimationSample[]){this.samples=samples;for(const [path,node] of this.nodes)if(!this.protectedScales.has(path))node.scale.set(1);}
  getDiagnostics(){return [];}
}
test('three source Prefab views bind owner pointer actions once, consume input, and resize safely',async t=>{
  const views:MemoryView[]=[];
  t.mock.method(PrefabView,'create',async(_l:UILayout,_m:UIManifest,root:string)=>{const v=new MemoryView(root);views.push(v);return v as unknown as PrefabView;});
  const actions:string[]=[],controls=new MindControls({layout,manifest:{ui:{}},width:2560,height:1440,onAction:a=>actions.push(a)});
  await controls.load();controls.setState({canEnter:true,isMind:false});assert.equal(views.length,3);
  assert.ok(views[0].protectedScales.has(MIND_PATHS.entryRoot));
  const entry=controls.getNode(MIND_PATHS.entry)!;assert.equal(entry.eventMode,'static');assert.equal(entry.interactiveChildren,false);
  let consumed=0;
  const event=(id:number)=>({pointerId:id,stopPropagation(){consumed++;},preventDefault(){},global:{x:0,y:0}} as unknown as FederatedPointerEvent);
  entry.emit('pointerdown',event(1));entry.emit('pointerup',event(2));entry.emit('pointertap',event(2));assert.deepEqual(actions,[]);
  entry.emit('pointerup',event(1));entry.emit('pointertap',event(1));entry.emit('pointertap',event(1));assert.deepEqual(actions,['mind']);assert.ok(consumed>0);
  controls.setState({canEnter:false,isMind:true});const revert=controls.getNode(MIND_PATHS.revert)!;
  revert.emit('pointerdown',event(3));revert.emit('pointerup',event(3));revert.emit('pointertap',event(3));assert.deepEqual(actions,['mind','mindRevert']);
  controls.tick(.01);controls.resize(1920,1080);controls.destroy({children:true});assert.ok(views.every(v=>v.destroyed));
});
test('destroy during asynchronous prefab load discards the resolved view',async t=>{
  let resolve!:(v:PrefabView)=>void;
  t.mock.method(PrefabView,'create',()=>new Promise<PrefabView>(r=>{resolve=r;}));
  const controls=new MindControls({layout,manifest:{ui:{}},width:2560,height:1440,onAction:()=>{throw Error('stale action');}});
  const loading=controls.load();controls.destroy({children:true});const late=new MemoryView(MIND_PATHS.entryRoot);resolve(late as unknown as PrefabView);await loading;
  assert.equal(late.destroyed,true);assert.equal(controls.children.length,0);
});
test('source legacy Icon motion preserves live button scale and restarts only on re-enable',async t=>{
  const views:MemoryView[]=[];
  t.mock.method(PrefabView,'create',async(_l:UILayout,_m:UIManifest,root:string)=>{const v=new MemoryView(root);views.push(v);return v as unknown as PrefabView;});
  const clip=JSON.parse(readFileSync(new URL('../public/data/mind-button-animation.json',import.meta.url),'utf8'));
  const controls=new MindControls({layout,manifest:{ui:{}},width:2560,height:1440,onAction:()=>{},revertAnimation:clip});
  await controls.load();controls.setState({canEnter:false,isMind:true});
  const target=controls.getNode(MIND_PATHS.revert)!;target.scale.set(.9,1.2);controls.tick(.1);
  const first=structuredClone(views[2].samples);assert.ok(first.length>0);assert.equal(target.scale.x,.9);assert.equal(target.scale.y,1.2);
  controls.tick(.1);assert.notDeepEqual(views[2].samples,first);assert.equal(target.scale.x,.9);
  controls.setState({canEnter:false,isMind:false});controls.tick(.1);controls.setState({canEnter:false,isMind:true});controls.tick(.1);
  assert.deepEqual(views[2].samples,first);controls.destroy({children:true});
});
