import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeCharacters, decodeWidth, layoutCharacters } from '../src/characters-model.ts';
test('browser cast round trips without a count cap and rejects corrupt entries', () => {
  const cast = Array.from({ length: 125 }, (_, i) => ({
    id: 'actor' + i,
    unitId: 10001,
    outfitId: 1000101,
    animation: 'Idle_1',
    loop: true,
  }));
  assert.deepEqual(decodeCharacters(JSON.stringify({ version: 1, entries: cast })), cast);
  assert.equal(
    decodeCharacters(
      JSON.stringify({ version: 1, entries: [...cast, cast[0], null, { id: 'bad', unitId: -1 }] }),
    ).length,
    125,
  );
  assert.deepEqual(decodeCharacters('broken'), []);
});
test('width preference clamps to supported bounds and preserves automatic', () => {
  assert.equal(decodeWidth(null), null);
  assert.equal(decodeWidth(1), 720);
  assert.equal(decodeWidth(8000), 1600);
  assert.equal(decodeWidth('800'), null);
});
test('arbitrary cast sizes fit within available space with finite original skeleton transforms', () => {
  for (const count of [1, 8, 25, 125]) {
    const bounds = { x: -300, y: -600, width: 600, height: 620 };
    const poses = layoutCharacters(Array(count).fill(bounds), {
      x: 24,
      y: 200,
      width: 700,
      height: 420,
    });
    assert.equal(poses.length, count);
    for (const p of poses) {
      assert.ok(Number.isFinite(p.scale) && p.scale > 0);
      assert.ok(p.y + bounds.y * p.scale >= 199);
      assert.ok(p.y + (bounds.y + bounds.height) * p.scale <= 621);
    }
  }
});

test('free placement survives storage, clamps corrupt transforms and keeps independent layer order', () => {
  const entry = {
    id: 'one',
    unitId: 10016,
    outfitId: 1001601,
    animation: 'Idle_1',
    loop: true,
    position: { x: 0.24, y: 0.85 },
    rotation: 35,
    size: 1.4,
    baseScale: 0.41,
    order: 12,
  };
  assert.deepEqual(decodeCharacters(JSON.stringify({ version: 1, entries: [entry] })), [entry]);
  const [bad] = decodeCharacters(
    JSON.stringify({
      version: 1,
      entries: [{ ...entry, position: { x: 'bad', y: 0 }, rotation: 'bad', size: -5, order: null }],
    }),
  );
  assert.equal(bad.position, undefined);
  assert.equal(bad.rotation, undefined);
  assert.equal(bad.size, 0.5);
  assert.equal(bad.order, undefined);
});
