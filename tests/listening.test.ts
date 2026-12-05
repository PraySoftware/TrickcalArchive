import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ShuffleQueue,
  decodePlaylists,
  decodeRepeatCounts,
  remainingPlayback,
  passedLoops,
} from '../src/listening.ts';

test('shuffle exhausts a round without repeats, remembers previous and stays in scope', () => {
  const q = new ShuffleQueue(() => 0.3),
    ids = ['a', 'b', 'c', 'd'];
  let current = 'a';
  q.select(current, ids);
  const round = [current];
  for (let i = 0; i < 3; i++) {
    current = q.next(current, ids, 1)!;
    round.push(current);
  }
  assert.equal(new Set(round).size, 4);
  const previous = q.next(current, ids, -1)!;
  assert.equal(previous, round[2]);
  assert.equal(q.next(previous, ids, 1), current);
  const next = q.next(current, ids, 1)!;
  assert.notEqual(next, current);
  assert.equal(q.next(next, ['x'], 1), 'x');
  assert.equal(q.next('x', [], 1), undefined);
  q.select('a', ids);
  q.select('b', ids);
  q.reset('b', ids);
  const restarted = ['b'];
  for (let i = 0; i < 3; i++) restarted.push(q.next(restarted.at(-1)!, ids, 1)!);
  assert.equal(new Set(restarted).size, 4);
});
test('local playlists are validated and stale or duplicate track ids removed', () => {
  const data = {
    version: 1,
    lists: [
      { id: 'one', name: '  夜晚  ', trackIds: ['a', 'a', 'gone'] },
      { id: 'one', name: 'duplicate', trackIds: [] },
      { id: 3, name: 'bad', trackIds: [] },
    ],
  };
  assert.deepEqual(decodePlaylists(data, ['a', 'b']), [
    { id: 'one', name: '夜晚', trackIds: ['a'] },
  ]);
  assert.deepEqual(decodePlaylists({ version: 99, lists: [] }, ['a']), []);
  assert.deepEqual(decodeRepeatCounts({ a: 3, b: 0, c: 2.5, d: Infinity }, ['a', 'b', 'c', 'd']), {
    a: 3,
  });
});
test('finite repeat deadlines use the remaining current round and completed rounds', () => {
  assert.equal(remainingPlayback(0, 10, 0, 3, 0), 30);
  assert.equal(remainingPlayback(0, 10, 4, 3, 0), 26);
  assert.equal(remainingPlayback(2, 4, 2.5, 3, 1), 3.5);
  assert.equal(remainingPlayback(2, 4, 2, 3, 3), 0);
  assert.equal(passedLoops(2, 4, 2.5, 4), 2);
});
