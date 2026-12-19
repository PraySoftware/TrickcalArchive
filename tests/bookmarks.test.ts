import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearEpisodeBookmark,
  formatBookmarkPercent,
  getEpisodeBookmark,
  markEpisodeCompleted,
  readBookmarks,
  readRecentEpisodes,
  readWatchedEpisodes,
  recordRecentEpisode,
  saveEpisodeBookmark,
  type StorageLike,
} from '../src/engine/bookmarks.ts';
import {StoryPlayer, buildEpisode, type StoryEpisode} from '../src/engine/story.ts';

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

function episodeFixture(): StoryEpisode {
  return buildEpisode(
    {
      ChapterUid: 101001,
      episodes: {
        '101001001': {
          events: {
            '10': {Uid: 10, EpisodeUid: 101001001, NextEvent: 20, TextType: 5, TextIndex: 't0'},
            '20': {Uid: 20, EpisodeUid: 101001001, NextEvent: 30, TextType: 0, TextIndex: 't1', SenderName: 'A'},
            '30': {Uid: 30, EpisodeUid: 101001001, NextEvent: 40, TextType: 0, TextIndex: 't2', SenderName: 'B'},
            '40': {Uid: 40, EpisodeUid: 101001001, NextEvent: 0, TextType: 0, TextIndex: 't3', SenderName: 'A'},
          },
          characters: {},
        },
      },
    },
    101001001,
    {t0: '序章', t1: '第一句', t2: '第二句', t3: '第三句'},
    '序章',
  );
}

test('recording recent episode does not falsely mark episode as watched', () => {
  const storage = memoryStorage();
  recordRecentEpisode(101001001, storage);
  assert.deepEqual(readRecentEpisodes(storage), [101001001]);
  assert.equal(readWatchedEpisodes(storage).has(101001001), false);
  assert.equal(getEpisodeBookmark(101001001, storage), undefined);
});

test('mid-episode bookmark saves progress without marking watched, and completion marks watched and clears bookmark', () => {
  const storage = memoryStorage();
  saveEpisodeBookmark(
    101001001,
    {eventUid: 30, progress: 0.45, speaker: '艾舒尔', snippet: '第二句', updatedAt: 1000},
    storage,
  );
  assert.equal(readWatchedEpisodes(storage).has(101001001), false);
  const bm = getEpisodeBookmark(101001001, storage);
  assert.equal(bm?.eventUid, 30);
  assert.equal(bm?.progress, 0.45);
  assert.equal(bm?.speaker, '艾舒尔');
  assert.equal(bm?.snippet, '第二句');
  assert.equal(formatBookmarkPercent(bm!.progress), 45);
  assert.equal(readBookmarks(storage).size, 1);

  markEpisodeCompleted(101001001, storage);
  assert.equal(readWatchedEpisodes(storage).has(101001001), true);
  assert.equal(getEpisodeBookmark(101001001, storage), undefined);
});

test('clearEpisodeBookmark removes only the targeted episode bookmark', () => {
  const storage = memoryStorage();
  saveEpisodeBookmark(101, {eventUid: 20, progress: 0.2, updatedAt: 1}, storage);
  saveEpisodeBookmark(102, {eventUid: 40, progress: 0.6, updatedAt: 2}, storage);
  clearEpisodeBookmark(101, storage);
  assert.equal(getEpisodeBookmark(101, storage), undefined);
  assert.equal(getEpisodeBookmark(102, storage)?.eventUid, 40);
});

test('reaching 99% progress counts as completed and clears any bookmark', () => {
  const storage = memoryStorage();
  saveEpisodeBookmark(101001001, {eventUid: 50, progress: 0.5, updatedAt: 1}, storage);
  assert.equal(readWatchedEpisodes(storage).has(101001001), false);
  const saved = saveEpisodeBookmark(101001001, {eventUid: 990, progress: 0.99, updatedAt: 2}, storage);
  assert.equal(saved, undefined);
  assert.equal(readWatchedEpisodes(storage).has(101001001), true);
  assert.equal(getEpisodeBookmark(101001001, storage), undefined);
  assert.equal(formatBookmarkPercent(0.989), 98);
});

test('StoryPlayer.resume restores prior dialogue history along the valid path', () => {
  const player = new StoryPlayer(episodeFixture());
  player.start();
  player.resume(30);
  const snap = player.snapshot();
  assert.equal(snap.event?.Uid, 30);
  assert.equal(snap.discontinuous, true);
  assert.deepEqual(
    snap.history.map(h => h.uid),
    [10, 20],
  );
  assert.equal(player.hasPrevious(), true);
});

test('empty transition events do not queue a retiring dialogue box on advance', () => {
  const ep = buildEpisode(
    {
      ChapterUid: 101001,
      episodes: {
        '101001001': {
          events: {
            '10': {Uid: 10, EpisodeUid: 101001001, NextEvent: 20, TextType: 0, TextIndex: ''},
            '20': {Uid: 20, EpisodeUid: 101001001, NextEvent: 0, TextType: 0, TextIndex: 'hello'},
          },
          characters: {},
        },
      },
    },
    101001001,
    {hello: '你好'},
    '测试',
  );
  const player = new StoryPlayer(ep);
  player.start();
  player.advance();
  player.advance();
  const snap = player.snapshot();
  assert.equal(snap.event?.Uid, 20);
  assert.equal(snap.retiringPresentation, undefined);
});
