import test from 'node:test';
import assert from 'node:assert/strict';
import {StoryPlayer,buildEpisode} from '../src/engine/story.ts';
import {textMotionTiming} from '../src/engine/text-motion.ts';
const make=(TextType=9,TextIndex='a',extra={})=>new StoryPlayer(buildEpisode({ChapterUid:1,episodes:{1:{events:{1:{Uid:1,EpisodeUid:1,NextEvent:2,TextType,TextIndex,...extra},2:{Uid:2,EpisodeUid:1,NextEvent:0,TextType:9,TextIndex:'b'}},characters:{}}}},1,{a:'甲乙丙丁戊己庚辛壬癸',b:'后文'}));
test('native text delay is .03 seconds with an event speed divisor',()=>{
 const p=make(9,'a',{TextSpeed:2});p.start();p.tick(textMotionTiming.normalIntro);p.tick(.061);assert.equal(p.snapshot().visibleCharacters,4);
});
test('configured automatic change delay is independent of character speed',()=>{
 const p=make();p.start();p.setAuto(true);p.setAutoDelay(.5);p.completeText();p.completeVisual(p.snapshot().epoch);p.tick(.49);assert.equal(p.snapshot().event?.Uid,1);p.tick(.02);assert.equal(p.snapshot().event?.Uid,2);
});
test('an empty transition waits until its visual completion before advancing',()=>{
 const p=make(0,'',{Transition:1});p.start();p.tick(1);assert.equal(p.snapshot().event?.Uid,1);p.completeVisual(p.snapshot().epoch);p.tick(.1);assert.equal(p.snapshot().event?.Uid,2);
});
