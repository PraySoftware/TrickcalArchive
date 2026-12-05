import test from 'node:test';
import assert from 'node:assert/strict';
import {startupEvent,episodeLocation} from '../src/engine/startup-location.ts';
import {StoryPlayer,buildEpisode} from '../src/engine/story.ts';

const events={'10':{},'100':{}};

test('an event from the previous episode is ignored at startup',()=>{
  assert.equal(startupEvent(new URLSearchParams('event=1170'),events),undefined);
});

test('malformed optional event values start at the episode beginning',()=>{
  for(const value of ['', ' ', 'oops', 'NaN', 'Infinity', '1.5', '-10', '0', '9007199254740993']){
    assert.equal(startupEvent(new URLSearchParams({event:value}),events),undefined,value);
  }
  assert.equal(startupEvent(new URLSearchParams(),events),undefined);
});

test('valid event deep links resolve only against the loaded episode',()=>{
  assert.equal(startupEvent(new URLSearchParams('event=100'),events),100);
  assert.equal(startupEvent(new URLSearchParams('event=100'),{'10':{}}),undefined);
});

test('episode navigation and restart remove stale events while preserving other URL state',()=>{
  const original=new URL('http://localhost:5174/?episode=101001001&event=1170&manual&name=Alice&reaction=2#story');
  for(const uid of [101001001,101001002]){
    const next=episodeLocation(original,uid);
    assert.equal(next.searchParams.get('episode'),String(uid));
    assert.equal(next.searchParams.has('event'),false);
    assert.equal(next.searchParams.has('manual'),true);
    assert.equal(next.searchParams.get('name'),'Alice');
    assert.equal(next.searchParams.get('reaction'),'2');
    assert.equal(next.hash,'#story');
  }
  assert.equal(original.searchParams.get('event'),'1170','the input URL remains untouched');
});

test('initial valid deep links retain the validated event in the URL',()=>{
  const url=episodeLocation(new URL('http://localhost/?episode=1&event=100&manual'),1,100);
  assert.equal(url.searchParams.get('event'),'100');
  assert.equal(url.searchParams.has('manual'),true);
});

test('StoryPlayer.seek remains strict for internal invalid event calls',()=>{
  const player=new StoryPlayer(buildEpisode({ChapterUid:1,episodes:{1:{events:{10:{Uid:10,EpisodeUid:1,NextEvent:0,TextType:9,TextIndex:''}},characters:{}}}},1,{}));
  assert.throws(()=>player.seek(1170),/事件 1170 不存在/);
});
