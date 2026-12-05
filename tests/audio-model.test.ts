import test from 'node:test';
import assert from 'node:assert/strict';
import { loopRange, playbackPosition, formatTime, parseTime } from '../src/audio-model.ts';
test('audio-clock playhead wraps AB at the exact boundary without adding a waiting interval', () => {
  assert.equal(playbackPosition(12, 8, 100, 'ab', 12, 20), 12);
  assert.equal(playbackPosition(12, 16, 100, 'ab', 12, 20), 12);
  assert.equal(playbackPosition(15, 6, 100, 'ab', 12, 20), 13);
  assert.equal(playbackPosition(0, 200, 100, 'track', 0, 100), 0);
  assert.equal(playbackPosition(0, 200, 100, 'off', 0, 100), 100);
});
test('loop ranges cannot reverse, overflow or have zero samples', () => {
  assert.deepEqual(loopRange(-5, 300, 120), [0, 120]);
  const [a, b] = loopRange(10, 10, 120);
  assert.ok(b - a >= 1 / 48000 - 1e-12);
  assert.deepEqual(loopRange(NaN, Infinity, 30), [0, 30]);
});
test('AB time fields parse minutes and exact milliseconds', () => {
  assert.equal(parseTime('1:23.456'), 83.456);
  assert.equal(parseTime('5.25'), 5.25);
  assert.equal(parseTime('1:65'), undefined);
  assert.equal(parseTime('oops'), undefined);
  assert.equal(formatTime(83.456, true), '1:23.456');
});
