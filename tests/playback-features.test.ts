import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeEqualizer,
  decodeEQPresets,
  decodeHistory,
  nextTrackId,
} from '../src/playback-features-model.ts';
import { ShuffleQueue } from '../src/listening.ts';
test('equalizer and user presets validate browser data without losing multiple presets', () => {
  assert.deepEqual(decodeEqualizer(null), { enabled: true, gains: Array(10).fill(0) });
  assert.deepEqual(
    decodeEqualizer({ enabled: false, gains: [99, -99, ...Array(8).fill(2)] }).gains,
    [12, -12, ...Array(8).fill(2)],
  );
  const presets = [
    { id: 'one', name: '夜晚', gains: Array(10).fill(1) },
    { id: 'two', name: '低频', gains: Array(10).fill(-2) },
  ];
  assert.deepEqual(decodeEQPresets({ version: 1, presets }), presets);
  assert.equal(
    decodeEQPresets({
      version: 1,
      presets: [...presets, presets[0], { id: 'bad', name: '', gains: [] }],
    }).length,
    2,
  );
});
test('history retains actual ordered starts and rejects corrupt or missing tracks', () => {
  const entries = [
    { trackId: 'a', playedAt: 10 },
    { trackId: 'a', playedAt: 20 },
    { trackId: 'b', playedAt: 30 },
  ];
  assert.deepEqual(decodeHistory({ version: 1, entries }, ['a', 'b']), entries);
  assert.deepEqual(
    decodeHistory(
      {
        version: 1,
        entries: [
          ...entries,
          { trackId: 'removed', playedAt: 40 },
          { trackId: 'a', playedAt: 'bad' },
        ],
      },
      ['a', 'b'],
    ),
    entries,
  );
});
test('temporary next items have priority, then base queue resumes after the interrupted track', () => {
  assert.equal(nextTrackId('temporary', ['a', 'b', 'c'], ['x', 'y'], 'a'), 'x');
  assert.equal(nextTrackId('temporary', ['a', 'b', 'c'], [], 'a'), 'b');
  assert.equal(nextTrackId('b', ['a', 'b', 'c'], [], null), 'c');
  assert.equal(nextTrackId('a', [], ['x'], null), 'x');
});
test('shuffle peek reserves the actual next item without consuming a round or history', () => {
  const q = new ShuffleQueue(() => 0.2),
    ids = ['a', 'b', 'c'];
  let current = 'a';
  q.select(current, ids);
  for (let i = 0; i < 10; i++) {
    const next = q.peek(current, ids);
    assert.equal(q.peek(current, ids), next);
    assert.equal(q.next(current, ids, 1), next);
    current = next!;
  }
});
