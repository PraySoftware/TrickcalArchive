import test from 'node:test';
import assert from 'node:assert/strict';
import {StoryPlayer,type StoryEpisode} from '../src/engine/story.ts';

type Presentation={kind:'title'|'narration'|'normal'|'anime'|'clear';phase:'intro'|'body'|'outro';time:number;clip?:'Start'|'End'};
const sample=(p:StoryPlayer)=>(p.snapshot() as unknown as {presentation?:Presentation}).presentation;
const retiring=(p:StoryPlayer)=>(p.snapshot() as unknown as {retiringPresentation?:Presentation&{eventUid:number;epoch:number;duration:number}}).retiringPresentation;
function player(type:number,text='标题整段文字与纸卡正文'){
  const episode:StoryEpisode={uid:1,chapterUid:1,title:'',characters:{},texts:{a:text,b:'下一句'},events:{
    '10':{Uid:10,EpisodeUid:1,NextEvent:30,TextType:type,TextIndex:'a'},
    '20':{Uid:20,EpisodeUid:1,NextEvent:0,TextType:9,TextIndex:'b'},
    '30':{Uid:30,EpisodeUid:1,NextEvent:0,TextType:9,TextIndex:'b'},
  }};
  const p=new StoryPlayer(episode);p.start();return p;
}
const uid=(p:StoryPlayer)=>p.snapshot().event?.Uid;
const ready=(p:StoryPlayer)=>p.completeVisual(p.snapshot().epoch);

test('title supplies full text and the original Start clip immediately',()=>{
  const p=player(5);assert.equal(p.snapshot().phase,'waiting');
  assert.equal(p.snapshot().visibleCharacters,p.snapshot().totalCharacters);
  assert.deepEqual(sample(p),{kind:'title',phase:'intro',time:0,clip:'Start'});
});
test('title automatically plays two seconds Start then 0.433333337 seconds End',()=>{
  const p=player(5);ready(p);p.tick(1);p.tick(1);
  assert.equal(uid(p),10);assert.deepEqual(sample(p),{kind:'title',phase:'outro',time:0,clip:'End'});
  p.tick(.43);assert.equal(uid(p),10);p.tick(.004);assert.equal(uid(p),30);
  assert.equal(sample(p)?.kind,'normal');assert.equal(p.snapshot().history.length,1);
});
test('early title input waits through its native 0.583333313 second protection',()=>{
  const p=player(5);ready(p);p.tick(.2);p.advance();p.tick(.38);
  assert.equal(sample(p)?.phase,'intro');assert.equal(uid(p),10);
  p.tick(.0033333134651184);assert.equal(sample(p)?.phase,'outro');
  assert.ok(Math.abs(sample(p)!.time)<1e-7);
  p.tick(.43);assert.equal(uid(p),10);p.tick(.004);assert.equal(uid(p),30);
});
test('title click after protection starts End and another click completes it',()=>{
  const p=player(5);p.tick(.7);p.advance();
  assert.equal(sample(p)?.clip,'End');assert.equal(uid(p),10);
  p.advance();assert.equal(uid(p),10);ready(p);p.tick(.001);assert.equal(uid(p),30);
});
test('title completion waits for other visual layers and explicit AutoDelay',()=>{
  const p=player(5);p.episode.events['10'].AutoDelay=.25;
  p.tick(1);p.tick(1);p.tick(.5);assert.equal(uid(p),10);
  ready(p);p.tick(.2);assert.equal(uid(p),10);p.tick(.06);assert.equal(uid(p),30);
});
test('narration fades for one second before revealing its first character',()=>{
  const p=player(12);assert.equal(p.snapshot().visibleCharacters,0);
  p.tick(.7);assert.equal(p.snapshot().visibleCharacters,0);assert.equal(sample(p)?.phase,'intro');
  p.tick(.4);assert.equal(sample(p)?.phase,'body');
  assert.ok(Math.abs(sample(p)!.time-.1)<1e-7);assert.equal(p.snapshot().visibleCharacters,3);
});
test('narration exits for 0.2 seconds concurrently with the next event',()=>{
  const p=player(12);p.tick(.3);p.advance();
  assert.equal(uid(p),10);assert.equal(sample(p)?.phase,'body');
  assert.equal(p.snapshot().visibleCharacters,p.snapshot().totalCharacters);
  const epoch=p.snapshot().epoch;p.advance();assert.equal(uid(p),30);assert.equal(sample(p)?.kind,'normal');
  assert.deepEqual(retiring(p),{kind:'narration',phase:'outro',time:0,eventUid:10,epoch,duration:.2});
  p.tick(.1);assert.equal(retiring(p)?.time,.1);p.tick(.1);assert.equal(retiring(p),undefined);
});
test('narration body first input completes typing and next input starts exit',()=>{
  const p=player(12);p.tick(1);p.tick(.03);assert.equal(p.snapshot().phase,'typing');
  p.advance();assert.equal(sample(p)?.phase,'body');assert.equal(p.snapshot().phase,'waiting');
  p.advance();assert.equal(uid(p),30);assert.equal(retiring(p)?.phase,'outro');
});
test('narration auto delay starts only after text and other visuals finish',()=>{
  const p=player(12);p.setAuto(true);p.setAutoDelay(.5);p.completeText();p.tick(1);
  assert.equal(uid(p),10);assert.equal(sample(p)?.phase,'body');
  ready(p);p.tick(.3);assert.equal(sample(p)?.phase,'body');
  p.tick(.21);assert.equal(uid(p),30);assert.equal(retiring(p)?.phase,'outro');
});
test('pause freezes protected title input and narration exit, including keyboard advance',()=>{
  for(const kind of [5,12]){
    const p=player(kind);ready(p);
    if(kind===5){p.tick(.2);p.advance();}else{p.completeText();p.advance();p.tick(.05);}
    p.setPaused(true);const before=sample(p),oldExit=retiring(p),eventUid=uid(p);p.tick(.9);p.advance();assert.deepEqual(sample(p),before);assert.deepEqual(retiring(p),oldExit);assert.equal(uid(p),eventUid);
    p.setPaused(false);p.tick(.9);assert.equal(uid(p),30);assert.equal(retiring(p),undefined);
  }
});
test('seek resets presentation time and invalidates old completion signals',()=>{
  const p=player(12);p.tick(.8);const old=p.snapshot().epoch;p.seek(10);
  assert.equal(sample(p)?.time,0);p.completeVisual(old);p.setAuto(true);p.completeText();p.tick(1);p.tick(1);assert.equal(uid(p),10);
  p.seek(30);assert.equal(sample(p)?.kind,'normal');
});
test('the underlying dialogue remains visible while the native branch selection is open',()=>{
  const p=player(12);p.episode.events['10'].Branchs=[0,30];p.episode.events['10'].BranchTexts=['','b'];
  p.completeText();p.advance();assert.equal(p.snapshot().phase,'choice');assert.equal(retiring(p),undefined);
  assert.equal(sample(p)?.kind,'narration');p.tick(.2);assert.equal(retiring(p),undefined);
  p.choose(1);assert.equal(uid(p),30);assert.equal(retiring(p)?.kind,'narration');assert.equal(sample(p)?.kind,'normal');
});
test('title holds its completed End while a longer event voice is active',()=>{
  const p=player(5);ready(p);p.setVoiceDuration(4,p.snapshot().epoch);
  p.tick(1);p.tick(1);p.tick(1);assert.equal(uid(p),10);assert.equal(sample(p)?.clip,'End');
  p.tick(1);assert.equal(uid(p),30);
});
test('presentation snapshots are copies and a seek discards the old retiring card',()=>{
  const p=player(12);p.completeText();p.advance();
  const copy=retiring(p)!;copy.time=99;assert.equal(retiring(p)?.time,0);
  p.seek(20);assert.equal(retiring(p),undefined);
});
test('terminal narration retirement can finish even after the episode ends',()=>{
  const p=player(12);p.episode.events['10'].NextEvent=0;p.completeText();p.advance();
  assert.equal(p.snapshot().phase,'ended');assert.equal(retiring(p)?.phase,'outro');
  p.tick(.2);assert.equal(retiring(p),undefined);
});
