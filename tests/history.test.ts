import test from 'node:test';
import assert from 'node:assert/strict';
import {StoryPlayer,buildEpisode} from '../src/engine/story.ts';
test('rewinding dialogue preserves earlier history for repeated previous actions',()=>{
 const ep=buildEpisode({ChapterUid:1,episodes:{1:{events:Object.fromEntries([1,2,3].map(Uid=>[Uid,{Uid,EpisodeUid:1,NextEvent:Uid<3?Uid+1:0,TextType:9,TextIndex:String(Uid)}])),characters:{}}}},1,{'1':'一','2':'二','3':'三'});
 const p=new StoryPlayer(ep);p.start();p.completeText();p.advance();p.completeText();p.advance();
 p.rewind();assert.equal(p.snapshot().event?.Uid,2);assert.deepEqual(p.snapshot().history.map(h=>h.uid),[1]);
 p.rewind();assert.equal(p.snapshot().event?.Uid,1);assert.equal(p.snapshot().history.length,0);
});
