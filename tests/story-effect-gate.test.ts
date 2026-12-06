import test from 'node:test';import assert from 'node:assert/strict';
import {StoryPlayer,buildEpisode} from '../src/engine/story.ts';
const fixture=()=>new StoryPlayer(buildEpisode({ChapterUid:1,episodes:{'1':{events:{'10':{Uid:10,EpisodeUid:1,NextEvent:20,TextType:9,TextIndex:'a',AutoDelay:0,ForceAuto:5},'20':{Uid:20,EpisodeUid:1,NextEvent:0,TextType:9,TextIndex:'b'}},characters:{}}}},1,{a:'a',b:'b'},'test'));
test('native asynchronous effect gate can hold an otherwise visually complete event',()=>{
 const p=fixture();p.start();p.completeText();p.completeVisual(p.snapshot().epoch);p.setEffectsComplete(false,p.snapshot().epoch);p.tick(1);assert.equal(p.snapshot().event?.Uid,10);
 p.setEffectsComplete(true,p.snapshot().epoch);p.tick(1);assert.equal(p.snapshot().event?.Uid,20);
});
test('old effect callbacks cannot release the current event after seek',()=>{
 const p=fixture();p.start();const old=p.snapshot().epoch;p.seek(10);p.completeText();p.completeVisual(p.snapshot().epoch);p.setEffectsComplete(false,p.snapshot().epoch);p.setEffectsComplete(true,old);p.tick(1);assert.equal(p.snapshot().event?.Uid,10);
});
