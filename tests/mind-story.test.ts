import test from 'node:test';import assert from 'node:assert/strict';
import {StoryPlayer,inheritedState,inheritPresentation,buildEpisode,type StoryEpisode} from '../src/engine/story.ts';
import {monitorRoute} from '../src/engine/monitor-route.ts';
function player(branch=false){
 const events={10:{Uid:10,EpisodeUid:1,NextEvent:30,HiddenEvent:20,TextType:0,TextIndex:'a',...(branch?{Branchs:[40],BranchTexts:['d']}:{} )},20:{Uid:20,EpisodeUid:1,NextEvent:0,DialogueEventType:1,TextType:0,TextIndex:'b'},30:{Uid:30,EpisodeUid:1,NextEvent:0,TextType:0,TextIndex:'c'},40:{Uid:40,EpisodeUid:1,NextEvent:0,TextType:0,TextIndex:'d'}};
 const p=new StoryPlayer({uid:1,chapterUid:1,title:'',events,characters:{},texts:{a:'surface',b:'inner',c:'next',d:'branch'}} as StoryEpisode);p.start();return p;
}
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
