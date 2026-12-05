import test from 'node:test';
import assert from 'node:assert/strict';
import { spectrumBands } from '../src/spectrum.ts';

test('inaudible high-frequency tail does not consume spectrum columns', () => {
  for (const rate of [44100, 48000]) {
    const bins = new Float32Array(1024).fill(-Infinity);
    bins[Math.round(14000 / (rate / 2048))] = -10;
    assert.ok(spectrumBands(bins, rate).every((height) => height === 0));
    bins[Math.round(5000 / (rate / 2048))] = -30;
    const bands = spectrumBands(bins, rate);
    assert.ok(bands.slice(48).some((height) => height > 0.5));
    assert.ok(bands.slice(0, 32).every((height) => height === 0));
  }
});
