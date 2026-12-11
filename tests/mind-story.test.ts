import test from 'node:test';import assert from 'node:assert/strict';
import {StoryPlayer,inheritedState,inheritPresentation,buildEpisode,type StoryEpisode} from '../src/engine/story.ts';
import {monitorRoute} from '../src/engine/monitor-route.ts';
import {monitorActorTime} from '../src/engine/monitor-actor.ts';

test('held Spine phase follows the selected arrival, resets at a rig change and uses delayed movement clips',()=>{
 const event=(id:number)=>({Uid:id,EpisodeUid:1,TextType:0,TextIndex:'',NextEvent:0});
 const frames={1:{Characters:[2],Motions:['Idle_1']},2:{Characters:[10],Motions:['Idle_1'],Moves:['signal']},
   3:{Characters:[10],Motions:['Wave']}};
 const route=[1,2,3].map(id=>({event:event(id),seconds:2}));
 const commands={signal:[{Key:'signal',MoveType:18,MoveValue:['Wave'],EaseType:0,Delay:.75,Duration:0}]};
 const elapsed=(target:string)=>monitorActorTime(route,frames,0,['Idle_1','Wave'],target,f=>f.Characters[0]===10,commands);
 assert.equal(elapsed('Wave'),3.25);
 assert.equal(elapsed('Idle_1'),0);
});
function player(branch=false){
 const events={10:{Uid:10,EpisodeUid:1,NextEvent:30,HiddenEvent:20,TextType:0,TextIndex:'a',...(branch?{Branchs:[40],BranchTexts:['d']}:{} )},20:{Uid:20,EpisodeUid:1,NextEvent:0,DialogueEventType:1,TextType:0,TextIndex:'b'},30:{Uid:30,EpisodeUid:1,NextEvent:0,TextType:0,TextIndex:'c'},40:{Uid:40,EpisodeUid:1,NextEvent:0,TextType:0,TextIndex:'d'}};
 const p=new StoryPlayer({uid:1,chapterUid:1,title:'',events,characters:{},texts:{a:'surface',b:'inner',c:'next',d:'branch'}} as StoryEpisode);p.start();return p;
}
test('seeking a shared thought preserves its actual owner after a live editor patch',()=>{
 const p=player(),rows={...p.episode.events};
 rows[50]={...rows[10],Uid:50,HiddenEvent:20,NextEvent:60};
 rows[60]={...rows[30],Uid:60};
 p.replaceRows({events:rows,characters:{}});
 p.seek(20,50);assert.equal(p.mind.snapshot().owner?.Uid,50);
 p.completeText();p.advance();assert.equal(p.snapshot().event?.Uid,60);
});
test('Mind button enters the authored hidden event and revert restores its owner without duplicate log rows',()=>{
 const p=player();p.setAuto(true);assert.equal(p.enterMind(),true);assert.equal(p.snapshot().event?.Uid,20);assert.equal(p.snapshot().auto,false);
 assert.equal(p.revertMind(),true);assert.equal(p.snapshot().event?.Uid,10);assert.deepEqual(p.snapshot().history.map(h=>h.uid),[10,20]);
 p.enterMind();p.completeText();p.advance();assert.equal(p.snapshot().event?.Uid,30);assert.deepEqual(p.snapshot().history.map(h=>h.uid),[10,20]);
});
test('normal manual advance skips optional inner thought, while Auto and source ForceAuto3 enter it',()=>{
 const manual=player();manual.completeText();manual.advance();assert.equal(manual.snapshot().event?.Uid,30);
 const auto=player();auto.setAuto(true);auto.completeText();auto.advance();assert.equal(auto.snapshot().event?.Uid,20);assert.equal(auto.snapshot().auto,true);
 const force=player();force.episode.events['10'].ForceAuto=3;force.completeText();force.advance();assert.equal(force.snapshot().event?.Uid,20);
});
test('hidden seek finds source owner and branch completion presents the owner choices',()=>{
 const p=player(true);p.seek(20);assert.equal(p.revertMind(),true);assert.equal(p.snapshot().event?.Uid,10);
 p.enterMind();p.completeText();p.advance();assert.equal(p.snapshot().phase,'choice');assert.equal(p.snapshot().event?.Uid,10);p.choose(0);assert.equal(p.snapshot().event?.Uid,40);
});
test('hidden event inheritance includes its source owner background rather than resetting to black',()=>{
 const p=player();p.episode.events['10'].BG=['owner_background',null];
 assert.equal(inheritedState(p.episode,20).BG?.[0],'owner_background');
});
test('monitor routes validate mind continuation against the actual incoming owner',()=>{
 const row=(Uid:number,NextEvent:number)=>({Uid,NextEvent,EpisodeUid:1,TextType:0,TextIndex:''});
 const events={10:{...row(10,0),Branchs:[20,30]},20:{...row(20,40),HiddenEvent:25},30:{...row(30,50),HiddenEvent:25},
   25:{...row(25,0),DialogueEventType:1,BG:['inner'],BGM:'song'},40:row(40,0),50:row(50,0)};
 const ep=buildEpisode({ChapterUid:1,episodes:{1:{events,characters:{}}}},1,{});
 const seek=(...ids:number[])=>monitorRoute(ep,ids.at(-1)!,ids.map(id=>({id,seconds:1})),'jpn');
 for(const [owner,target] of [[20,40],[30,50]]){
   const route=seek(10,owner,25,target)!;
   assert.deepEqual(route.prior.map(p=>p.event.Uid),[10,owner,25]);
   assert.deepEqual([route.authored.BG?.[0],route.musicBase],['inner',1]);
 }
 assert.equal(seek(10,20,25,50),undefined);
 assert.equal(seek(10,30,25,40),undefined);
 Object.assign(events[20],{Branchs:[40,50]});
 assert.equal(seek(10,20,25,40),undefined);
 const popup=seek(10,20,25,20)!;
 assert.deepEqual(popup.prior.map(p=>p.event.Uid),[10,20,25]);
 assert.deepEqual(seek(10,20,25,20,40)!.prior.map(p=>p.event.Uid),[10,20,25,20]);
});
test('Previous skips the readable Hidden row and returns to the surface owner',()=>{
 const p=player();p.enterMind();p.completeText();p.advance();assert.equal(p.snapshot().event?.Uid,30);
 p.rewind();assert.equal(p.snapshot().event?.Uid,10);
});

test('live arrival keeps background and music from the actual incoming route',()=>{
 const events={
  1:{Uid:1,EpisodeUid:1,NextEvent:0,TextType:0,TextIndex:'',Branchs:[2,3]},
  2:{Uid:2,EpisodeUid:1,NextEvent:4,TextType:0,TextIndex:'',BG:['left'],BGM:'leftBgm'},
  3:{Uid:3,EpisodeUid:1,NextEvent:4,TextType:0,TextIndex:'',BG:['right'],BGM:'rightBgm'},
  4:{Uid:4,EpisodeUid:1,NextEvent:0,TextType:0,TextIndex:'',BG:[null],BGM:''},
 };
 const ep=buildEpisode({ChapterUid:1,episodes:{1:{events,characters:{}}}},1,{});
 const seek=inheritedState(ep,4), walked=inheritPresentation(events[4],inheritedState(ep,3));
 assert.deepEqual([seek.BG?.[0],seek.BGM],['left','leftBgm']);
 assert.deepEqual([walked.BG?.[0],walked.BGM],['right','rightBgm']);
 const route=monitorRoute(ep,4,[{id:1,seconds:9},{id:3,seconds:2.75},{id:4,seconds:1}],'jpn')!;
 assert.deepEqual([route.authored.BG?.[0],route.authored.BGM,route.musicBase],['right','rightBgm',2.75]);
 assert.deepEqual(route.prior.map(({event,seconds})=>[event.Uid,seconds]),[[1,9],[3,2.75]]);
 assert.equal(monitorRoute(ep,4,[{id:1,seconds:1},{id:4,seconds:1}],'jpn'),undefined);
 events[1]=Object.assign(events[1],{BGM:'rightBgm'});
 assert.equal(monitorRoute(ep,4,[{id:1,seconds:9},{id:3,seconds:2.75},{id:4,seconds:1}],'jpn')!.musicBase,11.75);
});
