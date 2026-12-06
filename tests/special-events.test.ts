import test from 'node:test';
import assert from 'node:assert/strict';
import {SpecialEventDispatcher,specialEventKind,resolveSpecialBGM,type SpecialEventContext,type SpecialEventRow} from '../src/engine/special-events.ts';
const row=(Uid=10,SpecialEvent:unknown=''):SpecialEventRow=>({Uid,EpisodeUid:1,NextEvent:20,SpecialEvent,BGM:'Original'});
const context=(SpecialEvent:unknown='',epoch=1):SpecialEventContext=>({epoch,event:row(10,SpecialEvent),events:{11:row(11)},text:'Source text',audioLanguage:'kor'});
test('native BGMSelect reads Japanese variant from Uid+1, not NextEvent, and leaves other languages unchanged',()=>{
 const e=row(10,'BGMSelect'),events={11:{...row(11),BGM:'Japanese'},20:{...row(20),BGM:'Wrong'}};
 assert.equal(resolveSpecialBGM(e,events,'jpn'),'Japanese');assert.equal(resolveSpecialBGM(e,events,'kor'),'Original');
 assert.equal(resolveSpecialBGM({...e,SpecialEvent:''},events,'jpn'),'Original');
 assert.equal(resolveSpecialBGM(e,{11:{...events[11],EpisodeUid:2}},'jpn'),'Original');
 assert.equal(resolveSpecialBGM(e,{11:{...events[11],BGM:''}},'jpn'),'Original');
});
test('exact native operation names remain distinct and unknowns are not aliases',()=>{
 assert.equal(specialEventKind('QTEEvent'),'qte');assert.equal(specialEventKind('BGMSelect'),'bgm-language');
 assert.equal(specialEventKind('TutorialNameCheck'),'tutorial-name');assert.equal(specialEventKind('1stAnnivCheckTotalLogin'),'anniversary');
 assert.equal(specialEventKind('580'),'numeric-script');assert.equal(specialEventKind('qteevent'),'unknown');
 assert.equal(specialEventKind('1stAnnivInvented'),'unknown');assert.equal(specialEventKind(''),'none');
});
test('missing QTE, anniversary, numeric and unknown handlers block instead of silently completing',async()=>{
 const dispatcher=new SpecialEventDispatcher();
 for(const token of ['QTEEvent','1stAnnivCheckLogin','580','unknown']){
  assert.equal(await dispatcher.enter(context(token)),null);assert.equal(dispatcher.isEndEffect,false);assert.equal(dispatcher.state.status,'blocked');
 }
 assert.deepEqual(await dispatcher.enter(context('BGMSelect')),{kind:'ready',bgm:'Original'});assert.equal(dispatcher.isEndEffect,true);
});
test('QTE completion is external and revision-gated, with its cancellation signal invalidated on clear',async()=>{
 let resolve!:()=>void;let signal!:AbortSignal;
 const dispatcher=new SpecialEventDispatcher({quickTimeEvent:(_context,s)=>{signal=s;return new Promise<void>(r=>resolve=r);}});
 const task=dispatcher.enter(context('QTEEvent'));assert.equal(dispatcher.isEndEffect,false);dispatcher.clear();assert.equal(signal.aborted,true);
 resolve();assert.equal(await task,null);assert.equal(dispatcher.state.status,'idle');
});
test('TutorialNameCheck advances only after an actual nonempty profile name exists',async()=>{
 let name:string|null=null,requests=0;
 const dispatcher=new SpecialEventDispatcher({profile:{getName:()=>name,requestName:async()=>{requests++;name='Recorded Name';}}});
 assert.deepEqual(await dispatcher.enter(context('TutorialNameCheck')),{kind:'ready',advanceNext:true});assert.equal(requests,1);
 await dispatcher.enter(context('TutorialNameCheck'));assert.equal(requests,1);
 const absent=new SpecialEventDispatcher({profile:{getName:()=>null,requestName:async()=>{}}});
 assert.equal(await absent.enter(context('TutorialNameCheck')),null);assert.equal(absent.isEndEffect,false);
});
test('anniversary uses recorded native eligibility/text/cutscene outputs and never manufactures account counters',async()=>{
 const requested:string[]=[],cuts:string[]=[];
 const dispatcher=new SpecialEventDispatcher({anniversary:{resolve:async c=>{requested.push(String(c.event.SpecialEvent));return {visible:c.event.SpecialEvent!=='1stAnnivSkipIfNoPet',text:'Recorded account text',cutScene:true};},showCutScene:async(c,r)=>{cuts.push(r.text);}}});
 assert.deepEqual(await dispatcher.enter(context('1stAnnivCheckTotalLogin')),{kind:'ready',text:'Recorded account text'});
 assert.deepEqual(await dispatcher.enter(context('1stAnnivSkipIfNoPet')),{kind:'ready',skipLine:true});
 assert.deepEqual(requested,['1stAnnivCheckTotalLogin','1stAnnivSkipIfNoPet']);assert.deepEqual(cuts,['Recorded account text']);
});
test('numeric tokens are passed intact only to an explicit native-script port and are never automatic event jumps',async()=>{
 let seen:unknown;
 const dispatcher=new SpecialEventDispatcher({nativeNumericScript:async c=>{seen=c.event.SpecialEvent;return {kind:'ready',text:c.text};}});
 assert.deepEqual(await dispatcher.enter(context('580')),{kind:'ready',text:'Source text'});assert.equal(seen,'580');
});
