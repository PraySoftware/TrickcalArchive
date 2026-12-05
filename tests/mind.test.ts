import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MindController,appendMindHistory,isHiddenEvent,skipsHidden,type MindEvent} from '../src/engine/mind.ts';

const events:Record<string,MindEvent>={
  10:{Uid:10,EpisodeUid:1,NextEvent:30,HiddenEvent:20,DialogueEventType:0},
  20:{Uid:20,EpisodeUid:1,NextEvent:999,DialogueEventType:1},
  30:{Uid:30,EpisodeUid:1,NextEvent:0,DialogueEventType:0},
};
test('Mind enters the source HiddenEvent without editing either row',()=>{
  const mind=new MindController(events);mind.setCurrent(events[10]);
  const before=JSON.stringify(events),plan=mind.enter();
  assert.equal(plan?.event,events[20]);assert.equal(plan?.stopAuto,true);assert.equal(plan?.completeLayers,true);
  assert.equal(mind.snapshot().current,events[10],'plans do not commit playback');
  mind.setCurrent(plan!.event);assert.equal(mind.snapshot().owner,events[10]);assert.equal(mind.snapshot().isMind,true);
  assert.equal(JSON.stringify(events),before);
});
test('revert replays surface owner; normal next from hidden uses owner NextEvent',()=>{
  const mind=new MindController(events);mind.setCurrent(events[10]);mind.setCurrent(events[20]);
  assert.equal(mind.revert()?.event,events[10]);assert.equal(mind.revert()?.stopAuto,true);
  assert.equal(mind.next()?.event,events[30]);assert.equal(mind.next()?.kind,'next');
});
test('direct hidden seek finds owner by HiddenEvent rather than UID arithmetic',()=>{
  const mind=new MindController(events);mind.setCurrent(events[20],{reset:true});
  assert.equal(mind.revert()?.event,events[10]);assert.equal(mind.next()?.event,events[30]);
  mind.setCurrent(events[30],{reset:true});assert.equal(mind.revert(),undefined);assert.equal(mind.enter(),undefined);
});
test('auto and ForceAuto 3/4 include hidden; ordinary manual next skips it',()=>{
  for(const force of [0,1,2,3,4,5,6]){
    const current={...events[10],ForceAuto:force},mind=new MindController({...events,10:current});mind.setCurrent(current);
    assert.equal(mind.next({auto:true})?.event,events[20]);
    assert.equal(mind.next()?.event,force===3||force===4?events[20]:events[30]);
    assert.equal(skipsHidden(force),force!==3&&force!==4);
  }
});
test('animation blocking leaves Mind plans unavailable; no invented dangling target',()=>{
  const mind=new MindController(events);mind.setCurrent(events[10]);
  assert.equal(mind.enter({animationBlocked:true}),undefined);assert.equal(mind.next({animationBlocked:true}),undefined);
  mind.setCurrent(events[20]);assert.equal(mind.revert({animationBlocked:true}),undefined);
  const dangling=new MindController({...events,10:{...events[10],HiddenEvent:100}});dangling.setCurrent({...events[10],HiddenEvent:100});
  assert.equal(dangling.enter(),undefined);assert.equal(dangling.getDiagnostics()[0]?.kind,'mind-target-missing');
});
test('hidden return to branch owner restores owner for branch presentation',()=>{
  const owner={...events[10],Branchs:[0,30,0]},mind=new MindController<MindEvent>({...events,10:owner});
  mind.setCurrent(owner);mind.setCurrent(events[20]);const plan=mind.next();
  assert.equal(plan?.kind,'branch');assert.equal(plan?.event,owner);
  mind.setCurrent(plan!.event);assert.equal(mind.snapshot().previous,events[20]);
});
test('end after hidden is the source owner end, not hidden NextEvent',()=>{
  const owner={...events[10],NextEvent:0},mind=new MindController({...events,10:owner});mind.setCurrent(owner);mind.setCurrent(events[20]);
  assert.equal(mind.next()?.kind,'end');assert.equal(mind.next()?.event,null);
});
test('shown history inserts hidden after owner, retains on revert, and deduplicates',()=>{
  let list=[events[10],events[30]];list=appendMindHistory(list,events[20]);
  assert.deepEqual(list.map(e=>e.Uid),[10,20,30]);assert.deepEqual(appendMindHistory(list,events[10]),list);
  assert.deepEqual(appendMindHistory(list,events[20]),list);assert.equal(isHiddenEvent(events[20]),true);
});
test('new normal continuation prunes later history but retains owner hidden pair',()=>{
  const continuation={...events[30],Uid:40},owner={...events[10],NextEvent:40};
  const list=appendMindHistory([owner,events[20],events[30]],continuation);
  assert.deepEqual(list.map(e=>e.Uid),[10,20,40]);
});
test('all real chapter Mind owners enter, revert and continue through their authored edges',()=>{
  const chapter=JSON.parse(readFileSync(new URL('../public/data/chapters/101001.json',import.meta.url),'utf8'));
  let count=0;
  for(const episode of Object.values(chapter.episodes) as {events:Record<string,MindEvent>}[]){
    const mind=new MindController(episode.events);
    for(const owner of Object.values(episode.events).filter(e=>(e.HiddenEvent??0)>0)){
      mind.setCurrent(owner,{reset:true});const plan=mind.enter();assert.ok(plan?.event);assert.equal(plan.event.Uid,owner.HiddenEvent);
      assert.equal(isHiddenEvent(plan.event),true);mind.setCurrent(plan.event);assert.equal(mind.revert()?.event,owner);
      const next=mind.next();assert.equal(next?.event?.Uid??0,owner.Branchs?.some(uid=>uid>0)?owner.Uid:owner.NextEvent);count++;
    }
  }
  assert.ok(count>20);
});
