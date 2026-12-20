import test from 'node:test';
import assert from 'node:assert/strict';
import {WebAudioSfxPool, type SfxAudioBufferLike} from '../src/engine/audio.ts';
import {TheaterAudio} from '../src/test-site/theater-audio.ts';

function clip(level: number, transient?: number): SfxAudioBufferLike {
  const samples = new Float32Array(8000);
  samples.fill(level, 0, 3200); // A short sound with a long silent tail.
  if (transient) samples[8] = transient;
  return {duration: 1, sampleRate: 8000, numberOfChannels: 1, getChannelData: () => samples};
}

function fixture(decode: (id: number) => Promise<SfxAudioBufferLike>) {
  const gains: {value: number}[] = [];
  let active = 0;
  const pool = new WebAudioSfxPool(() => ({
    state: 'running', currentTime: 0, destination: {}, async resume() {},
    decodeAudioData: bytes => decode(new Uint8Array(bytes)[0]),
    createGain() {
      const gain = {value: 1};
      gains.push(gain);
      return {gain, connect() {}, disconnect() {}};
    },
    createBufferSource: () => ({
      buffer: null, loop: false, onended: null, connect() {}, disconnect() {},
      start() { active++; }, stop() { active--; },
    }),
  }), async url => Uint8Array.of(Number(url)).buffer);
  const theater = new TheaterAudio(undefined, pool);
  theater.configure({sfxClick: '1', sfxDoorOpen: '2', sfxEnterEpisodeList: '3'});
  return {theater, gains, active: () => active};
}

test('theater balances active effects, limits transients and replaces overlapping cues', async () => {
  const {theater, gains, active} = fixture(async id => id === 1 ? clip(0.06, 1) : clip(id === 2 ? 0.08 : 0.4));
  await theater.playSfx('sfxDoorOpen');
  await theater.playSfx('sfxEnterEpisodeList');
  assert.equal(active(), 1);
  for (const [i, level] of [0.08, 0.4].entries()) {
    assert.ok(Math.abs(20 * Math.log10(level * gains[i].value) + 35) < 0.1);
  }
  await theater.playSfx('sfxClick');
  assert.equal(gains[2].value, 0.1);
  theater.setMuted(true);
  assert.equal(active(), 0);
  await theater.playSfx('sfxClick');
  assert.equal(gains.length, 3);
  theater.setMuted(false);
  await theater.playSfx('sfxClick');
  theater.setSuspended(true);
  assert.equal(active(), 0);
});

test('a late decode cannot play after another click or after returning from the player', async () => {
  let finish!: (buffer: SfxAudioBufferLike) => void;
  const pending = new Promise<SfxAudioBufferLike>(resolve => { finish = resolve; });
  const {theater, gains} = fixture(id => id === 1 ? Promise.resolve(clip(0.1)) : pending);
  const first = theater.playSfx('sfxDoorOpen');
  await theater.playSfx('sfxClick');
  const last = theater.playSfx('sfxEnterEpisodeList');
  theater.setSuspended(true);
  theater.setSuspended(false);
  finish(clip(0.9));
  await Promise.all([first, last]);
  assert.equal(gains.length, 1);
});

test('a decode failure uses a quiet fallback and releases the failed cache entry', async () => {
  let attempts = 0;
  const {theater, gains} = fixture(async () => {
    if (++attempts === 1) throw new Error('unavailable');
    return clip(0.25);
  });
  const played: number[] = [];
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'Audio');
  Object.defineProperty(globalThis, 'Audio', {configurable: true, value: class {
    volume = 1;
    async play() { played.push(this.volume); }
    pause() {}
  }});
  try {
    await theater.playSfx('sfxEnterEpisodeList');
    assert.deepEqual(played, [0.052]);
    await theater.playSfx('sfxEnterEpisodeList');
    assert.equal(gains.length, 1);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'Audio', previous);
    else Reflect.deleteProperty(globalThis, 'Audio');
  }
});

test('event music follows the selected chapter, survives entry and ignores a stale error', () => {
  const {theater} = fixture(async () => clip(0.1));
  theater.configure({bgmTheater: 'lobby', bgmEpisodeList: 'episodes'});
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'Audio');
  const tracks: FakeAudio[] = [];
  class FakeAudio {
    paused = true;
    onerror?: () => void;
    url: string;
    constructor(url: string) { this.url = url; tracks.push(this); }
    async play() { this.paused = false; }
    pause() { this.paused = true; }
  }
  Object.defineProperty(globalThis, 'Audio', {configurable: true, value: FakeAudio});
  try {
    theater.setBgm('bgmEpisodeList', 'one');
    theater.setBgm('bgmEpisodeList', 'one');
    theater.setBgm('bgmEpisodeList', 'two');
    tracks[0].onerror?.();
    assert.deepEqual(tracks.map(t => [t.url, t.paused]), [['one', true], ['two', false]]);
    tracks[1].onerror?.();
    assert.equal(tracks[2].url, 'episodes');
    theater.setBgm('bgmTheater');
    assert.deepEqual(tracks.filter(t => !t.paused).map(t => t.url), ['lobby']);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'Audio', previous);
    else Reflect.deleteProperty(globalThis, 'Audio');
  }
});
