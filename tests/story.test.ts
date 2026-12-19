import test from 'node:test';
import assert from 'node:assert/strict';
import { StoryPlayer, buildEpisode, type StoryEpisode } from '../src/engine/story.ts';

function fixture(): StoryEpisode {
  return buildEpisode({ ChapterUid: 101001, episodes: { '101001001': {
    events: {
      '10': { Uid: 10, EpisodeUid: 101001001, NextEvent: 30, TextType: 9, TextIndex: 'a' },
      '20': { Uid: 20, EpisodeUid: 101001001, NextEvent: 0, TextType: 9, TextIndex: 'wrong' },
      '30': { Uid: 30, EpisodeUid: 101001001, NextEvent: 0, TextType: 9, TextIndex: 'b' },
    }, characters: { '10': { Characters: [0, 10016, 0, 10006, 0, 0, 0], Moves: Array(35).fill(null) } },
  } } }, 101001001, { a: '第一句', b: '第二句', wrong: '不可到达' }, '序章');
}

test('preserves seven actor slots and real graph identity', () => {
  const ep=fixture();
  assert.deepEqual(ep.characters['10'].Characters,[0,10016,0,10006,0,0,0]);
  assert.equal(ep.characters['10'].Moves?.length,35);
  const player=new StoryPlayer(ep);player.start();player.completeText();player.advance();
  assert.equal(player.snapshot().event?.Uid,30);
});

test('first press completes text and second press advances', () => {
  const p=new StoryPlayer(fixture());p.start();p.advance();
  assert.equal(p.snapshot().event?.Uid,10);assert.equal(p.snapshot().phase,'waiting');
  p.advance();assert.equal(p.snapshot().event?.Uid,30);
});

test('terminal target ends instead of wrapping to an earlier event', () => {
  const p=new StoryPlayer(fixture());p.start();p.completeText();p.advance();p.completeText();p.advance();
  assert.equal(p.snapshot().phase,'ended');assert.equal(p.snapshot().history.length,2);
});

test('branches retain original slots and require explicit selection', () => {
  const ep=fixture();ep.events['10'].Branchs=[0,30,20];ep.events['10'].BranchTexts=['','b','wrong'];
  const p=new StoryPlayer(ep);p.start();p.completeText();p.advance();
  assert.equal(p.snapshot().phase,'choice');assert.deepEqual(p.snapshot().choices.map(x=>x.slot),[1,2]);
  assert.throws(()=>p.choose(0));p.choose(1);assert.equal(p.snapshot().event?.Uid,30);
});

test('a seek invalidates asynchronous work from the old event', () => {
  const p=new StoryPlayer(fixture());p.start();const old=p.snapshot().epoch;
  p.seek(30);assert.equal(p.isCurrent(old),false);assert.equal(p.snapshot().history.length,0);
});

test('automatic advance waits for text completion and configured delay', () => {
  const ep=fixture();ep.events['10'].AutoDelay=1;
  const p=new StoryPlayer(ep);p.start();p.setAuto(true);p.completeText();p.completeVisual(p.snapshot().epoch);p.tick(.5);
  assert.equal(p.snapshot().event?.Uid,10);p.tick(.6);assert.equal(p.snapshot().event?.Uid,30);
});

test('typewriter counts literal angles and graphemes while ignoring nested TMP tags',()=>{
  const ep=fixture();
  ep.texts.a='<<color=#6EA00A>甲</color>的回复>\\n<color=orange><火星></color><br><b>🌳</b>';
  const p=new StoryPlayer(ep);p.start();p.completeText();
  const snapshot=p.snapshot();
  assert.equal(snapshot.plainText,'<甲的回复>\n<火星>\n🌳');
  assert.equal(snapshot.totalCharacters,13);
  assert.equal(snapshot.visibleCharacters,snapshot.totalCharacters);
});

test('markup is not revealed as visible characters', () => {
  const ep=fixture();ep.texts.a='<color=#ff0000>红色</color><br>🌳';
  const p=new StoryPlayer(ep);p.start();p.completeText();
  assert.equal(p.snapshot().plainText,'红色\n🌳');assert.equal(p.snapshot().visibleCharacters,4);
});
