import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPlayerName,
  defaultPlayerName,
  hasPromptedPlayerName,
  markPlayerNamePrompted,
  readStoredPlayerName,
  resolvePlayerName,
  sanitizePlayerName,
  savePlayerName,
} from '../src/engine/player-profile.ts';
import {StoryPlayer, buildEpisode} from '../src/engine/story.ts';
import type {StorageLike} from '../src/engine/bookmarks.ts';

function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem(key) {
      return map.get(key) ?? null;
    },
    setItem(key, value) {
      map.set(key, value);
    },
  };
}

test('sanitizePlayerName trims, strips angle brackets, and caps length', () => {
  assert.equal(sanitizePlayerName('  <color=red>爱丽丝</color>  '), 'color=red爱丽丝/col');
  assert.equal(sanitizePlayerName('   '), '');
  assert.equal(sanitizePlayerName('祈愈教主'), '祈愈教主');
});

test('first-visit prompt tracks prompted state and resolves URL > storage > default', () => {
  const storage = memoryStorage();
  assert.equal(hasPromptedPlayerName(storage), false);
  assert.equal(readStoredPlayerName(storage), null);
  assert.equal(resolvePlayerName(null, storage, 'zh-CN'), defaultPlayerName('zh-CN'));
  assert.equal(resolvePlayerName(null, storage, 'en'), 'Master');

  markPlayerNamePrompted(storage);
  assert.equal(hasPromptedPlayerName(storage), true);
  assert.equal(readStoredPlayerName(storage), null);

  savePlayerName('小圆', storage);
  assert.equal(readStoredPlayerName(storage), '小圆');
  assert.equal(resolvePlayerName(null, storage, 'zh-CN'), '小圆');
  assert.equal(resolvePlayerName('覆盖名', storage, 'zh-CN'), '覆盖名');
});

test('applyPlayerName replaces {Player} case-insensitively inside dialogue, history, and choices', () => {
  assert.equal(
    applyPlayerName('我是世界树圣团的圣团长，<color=#6EA00A>{Player}</color>。', '小明'),
    '我是世界树圣团的圣团长，<color=#6EA00A>小明</color>。',
  );
  const ep = buildEpisode(
    {
      ChapterUid: 106001,
      episodes: {
        '106001001': {
          events: {
            '10': {
              Uid: 10,
              EpisodeUid: 106001001,
              NextEvent: 20,
              TextType: 0,
              TextIndex: 'a',
              SenderName: 'Player',
              Branchs: [20],
              BranchTexts: ['choiceA'],
            },
            '20': {Uid: 20, EpisodeUid: 106001001, NextEvent: 0, TextType: 0, TextIndex: 'b'},
          },
          characters: {},
        },
      },
    },
    106001001,
    {
      a: '嗯，我的名字是<color=#6EA00A>{Player}</color>。',
      b: '{Player}？！你什么时候来的？',
      choiceA: '我叫{Player}',
    },
    '引导',
  );
  const player = new StoryPlayer(ep, '阿明');
  player.start();
  assert.equal(player.snapshot().text, '嗯，我的名字是<color=#6EA00A>阿明</color>。');
  assert.equal(player.snapshot().plainText, '嗯，我的名字是阿明。');
  assert.equal(player.snapshot().choices[0].text, '我叫阿明');
  player.completeText();
  player.advance();
  player.choose(0);
  assert.equal(player.snapshot().plainText, '阿明？！你什么时候来的？');
  assert.equal(player.snapshot().history[0].text, '嗯，我的名字是<color=#6EA00A>阿明</color>。');
});
