import test from 'node:test';
import assert from 'node:assert/strict';
import { samplePlacement } from '../src/placement-model.ts';
const start = {
  x: 100,
  y: 200,
  rotation: 0,
  scale: 0.5,
  size: 1,
  center: { x: 100, y: 100 },
  pointer: { x: 100, y: 0 },
};
test('rotation handle turns around visible center while preserving the visual center', () => {
  const p = samplePlacement(start, { x: 200, y: 100 }, 'rotate');
  assert.ok(Math.abs(p.rotation - Math.PI / 2) < 1e-8);
  assert.ok(Math.abs(p.x) < 1e-8);
  assert.ok(Math.abs(p.y - 100) < 1e-8);
  assert.equal(p.scale, 0.5);
});
test('scale handle resizes around visible center, stores user size and clamps bounds', () => {
  const p = samplePlacement(start, { x: 100, y: -50 }, 'scale');
  assert.equal(p.size, 1.5);
  assert.equal(p.scale, 0.75);
  assert.equal(p.y, 250);
  assert.equal(p.x, 100);
  const small = samplePlacement(start, start.center, 'scale');
  assert.equal(small.size, 0.5);
  assert.equal(small.y, 150);
  const big = samplePlacement(start, { x: 100, y: -1000 }, 'scale');
  assert.equal(big.size, 2);
  assert.equal(big.scale, 1);
});
test('movement changes only position; zero-radius scale cannot create invalid values', () => {
  const p = samplePlacement(start, { x: 140, y: 30 }, 'move');
  assert.equal(p.x, 140);
  assert.equal(p.y, 230);
  assert.equal(p.rotation, 0);
  const zero = samplePlacement({ ...start, pointer: start.center }, start.center, 'scale');
  assert.ok(Object.values(zero).every(Number.isFinite));
});
