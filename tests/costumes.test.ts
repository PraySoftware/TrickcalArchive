import test from 'node:test';
import assert from 'node:assert/strict';
import {CostumeSettings,sourceSpineSkin,usableCostumeCatalogs,type CostumeCatalog} from '../src/engine/costumes.ts';

const catalog=(unitUid:number)=>({unitUid,names:{'zh-CN':'人物'},ui:{},outfits:[{uid:unitUid*100+1,skinKey:'Normal',isDefault:true},{uid:unitUid*100+2,skinKey:'Skin1',isDefault:false}]} as CostumeCatalog);
test('empty CG placeholders never become costume characters',()=>{
 const usable=usableCostumeCatalogs([{outfits:[]},{outfits:[{uid:1}]}]);
 assert.deepEqual(usable.map(c=>c.outfits.length),[1]);
});
test('costume settings loads only unique currently present characters and caches catalog promises',async()=>{
 const calls:number[]=[],s=new CostumeSettings(async id=>{calls.push(id);return catalog(id);});
 const current=await s.current([10006,0,10016,10006]);assert.deepEqual(current.map(x=>x.unitUid),[10006,10016]);
 await s.current([10016,10006]);assert.deepEqual(calls,[10006,10016]);
});
test('following story restores exact authored skin rules including nonstanding defaults',()=>{
 assert.equal(sourceSpineSkin({Skins:['Named'],SkinKeys:['Skin1']},0),'Named');
 assert.equal(sourceSpineSkin({Skins:[''],SkinKeys:['Skin1']},0),'Skin1');
 assert.equal(sourceSpineSkin({},0),'Normal');assert.equal(sourceSpineSkin({CharacterTypes:[6]},0),undefined);
});
test('outfit is committed only after preparation; follow story restores the source selection',async()=>{
 const s=new CostumeSettings(async id=>catalog(id));await s.current([10006]);let finish!:()=>void;
 const pending=s.choose(10006,1000602,()=>[10006],()=>new Promise<void>(resolve=>finish=resolve));
 assert.equal(s.selected(10006),undefined);finish();assert.equal(await pending,true);assert.equal(s.selected(10006)?.uid,1000602);
 s.enabled=false;assert.equal(s.selected(10006),undefined);s.enabled=true;
 await s.choose(10006,0,()=>[10006],async()=>{});assert.equal(s.selected(10006),undefined);
});
test('closing settings, changing scene or selecting again invalidates late costume completions',async()=>{
 const s=new CostumeSettings(async id=>catalog(id));await s.current([10006]);let finish!:()=>void;
 const start=()=>s.choose(10006,1000602,()=>[10006],()=>new Promise<void>(r=>finish=r));
 let p=start();s.cancel();finish();assert.equal(await p,false);assert.equal(s.selected(10006),undefined);
 p=start();await s.choose(10006,1000601,()=>[10006],async()=>{});finish();assert.equal(await p,false);assert.equal(s.selected(10006)?.uid,1000601);
 let ids=[10006];p=s.choose(10006,1000602,()=>ids,()=>new Promise<void>(r=>finish=r));ids=[];finish();assert.equal(await p,false);assert.equal(s.selected(10006)?.uid,1000601);
});
test('foreign outfits and nonpresent characters never trigger resource preparation',async()=>{
 const s=new CostumeSettings(async id=>catalog(id));await s.current([10006]);let prepared=0;
 await assert.rejects(s.choose(10006,1001602,()=>[10006],async()=>{prepared++;}),/unavailable/);
 await assert.rejects(s.choose(10006,1000602,()=>[10016],async()=>{prepared++;}),/present/);assert.equal(prepared,0);
});
