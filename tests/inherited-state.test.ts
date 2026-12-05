import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildEpisode,eventPath,inheritedState} from '../src/engine/story.ts';
const chapter=JSON.parse(readFileSync('public/data/chapters/101001.json','utf8'));
const episode=buildEpisode(chapter,101001001,{});
test('a direct jump reconstructs a null BG through the preceding graph path',()=>{
 const effective=inheritedState(episode,550);
 assert.equal(effective.BG?.[0],'Fairy_kingdom_fire');
 assert.equal(effective.BGM,'BGM_Theme_Tension_Low');
 assert.equal(eventPath(episode,30).some(e=>e.Uid===20),false);
});
test('branch paths are included and a missing target cannot loop forever',()=>{
 const ep=buildEpisode({ChapterUid:1,episodes:{1:{events:{1:{Uid:1,EpisodeUid:1,NextEvent:1,TextType:0,TextIndex:'',Branchs:[3]},3:{Uid:3,EpisodeUid:1,NextEvent:0,TextType:0,TextIndex:''}},characters:{}}}},1,{});
 assert.deepEqual(eventPath(ep,3).map(e=>e.Uid),[1,3]);
 assert.deepEqual(eventPath(ep,4),[]);
});
