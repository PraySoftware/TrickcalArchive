import test from 'node:test';
import assert from 'node:assert/strict';
import {installBrowserCompat} from '../src/compat.ts';

test('compat polyfills structuredClone for older mobile browsers without modifying native support', () => {
  const fakeGlobal: Record<string, unknown> = {};
  installBrowserCompat(fakeGlobal as unknown as typeof globalThis);
  const clone = fakeGlobal.structuredClone as <T>(v: T) => T;
  assert.equal(typeof clone, 'function');

  const source: {nested: {n: number}; list: number[]; map: Map<string, number>; bytes: Uint8Array; self?: unknown} = {
    nested: {n: 42},
    list: [1, 2, 3],
    map: new Map([['a', 1]]),
    bytes: new Uint8Array([9, 8, 7]),
  };
  source.self = source;

  const copy = clone(source);
  assert.notEqual(copy, source);
  assert.notEqual(copy.nested, source.nested);
  assert.equal(copy.nested.n, 42);
  assert.deepEqual(copy.list, [1, 2, 3]);
  assert.equal(copy.map.get('a'), 1);
  assert.deepEqual([...copy.bytes], [9, 8, 7]);
  assert.equal(copy.self, copy);
});

test('compat polyfills AbortSignal.timeout when absent', async () => {
  class FakeSignal {}
  const fakeGlobal = {
    AbortSignal: FakeSignal,
    AbortController,
  };
  installBrowserCompat(fakeGlobal as unknown as typeof globalThis);
  const timeoutFn = (FakeSignal as unknown as {timeout: (ms: number) => AbortSignal}).timeout;
  assert.equal(typeof timeoutFn, 'function');
  const signal = timeoutFn(15);
  assert.equal(signal.aborted, false);
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(signal.aborted, true);
});
