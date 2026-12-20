import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AudioDirector,
  VOICE_INTERRUPTED_EVENT,
  WebAudioSfxPool,
  type SfxAudioBufferLike,
  type SfxAudioContextLike,
  type SfxBufferSourceLike,
  type SfxDynamicsCompressorLike,
  type SfxGainNodeLike,
} from '../src/engine/audio.ts';
import {
  MAX_VOICE_GAIN_DB,
  MIN_VOICE_GAIN_DB,
  TARGET_VOICE_RMS_DB,
  VOICE_PEAK_CEILING,
  analyzeVoiceLoudness,
  computeVoiceNormalizationGain,
  measureVoiceNormalizationGain,
} from '../src/engine/voice-loudness.ts';

function makeSineSpeechBuffer(options: {
  rmsDb: number;
  durationSec?: number;
  leadSilenceSec?: number;
  trailSilenceSec?: number;
  breathDb?: number;
  sampleRate?: number;
  channels?: number;
  transientPeak?: number;
}): SfxAudioBufferLike {
  const sr = options.sampleRate ?? 8000;
  const channels = options.channels ?? 1;
  const totalSec = options.durationSec ?? 1.0;
  const lead = Math.round((options.leadSilenceSec ?? 0) * sr);
  const trail = Math.round((options.trailSilenceSec ?? 0) * sr);
  const totalSamples = Math.round(totalSec * sr);
  const speechEnd = Math.max(lead + 1, totalSamples - trail);
  const rmsLinear = Math.pow(10, options.rmsDb / 20);
  // Peak of a sine wave is RMS * sqrt(2)
  const amp = rmsLinear * Math.SQRT2;
  const breathAmp = options.breathDb !== undefined ? Math.pow(10, options.breathDb / 20) * Math.SQRT2 : 0;

  const pcm = new Float32Array(totalSamples);
  for (let i = 0; i < totalSamples; i++) {
    const phase = (2 * Math.PI * 440 * i) / sr;
    if (i >= lead && i < speechEnd) {
      pcm[i] = amp * Math.sin(phase);
    } else if (breathAmp > 0) {
      pcm[i] = breathAmp * Math.sin(phase);
    }
  }
  if (options.transientPeak !== undefined && speechEnd > lead) {
    pcm[lead + 5] = options.transientPeak;
  }
  const buffers = Array.from({length: channels}, () => pcm);
  return {
    duration: totalSec,
    sampleRate: sr,
    numberOfChannels: channels,
    getChannelData: (c) => buffers[c],
  };
}

test('analyzeVoiceLoudness ignores leading/trailing silence and quiet breaths via two-pass gating', () => {
  const clean = makeSineSpeechBuffer({rmsDb: -20.3, durationSec: 0.6});
  const padded = makeSineSpeechBuffer({
    rmsDb: -20.3,
    durationSec: 1.6,
    leadSilenceSec: 0.5,
    trailSilenceSec: 0.5,
    breathDb: -34, // >10 dB below speech, should be gated out by relative gate
  });
  const pClean = analyzeVoiceLoudness(clean);
  const pPadded = analyzeVoiceLoudness(padded);
  assert.ok(pClean && pPadded);
  assert.ok(Math.abs(pClean.activeRmsDb - -20.3) < 0.2, `expected ~-20.3 dBFS, got ${pClean.activeRmsDb}`);
  assert.ok(Math.abs(pPadded.activeRmsDb - -20.3) < 0.2, `padded speech must ignore silence/breath, got ${pPadded.activeRmsDb}`);
});

test('analyzeVoiceLoudness returns null for silent or non-PCM buffers and matches mono/stereo', () => {
  const silent = {duration: 1, sampleRate: 8000, numberOfChannels: 1, getChannelData: () => new Float32Array(8000)};
  assert.equal(analyzeVoiceLoudness(silent), null);
  assert.equal(measureVoiceNormalizationGain({duration: 1}), 1);

  const mono = analyzeVoiceLoudness(makeSineSpeechBuffer({rmsDb: -18, channels: 1}))!;
  const stereo = analyzeVoiceLoudness(makeSineSpeechBuffer({rmsDb: -18, channels: 2}))!;
  assert.ok(Math.abs(mono.activeRmsDb - stereo.activeRmsDb) < 0.05);
});

test('computeVoiceNormalizationGain levels typical JPN (-20.3 dBFS) to match KOR (-15.6 dBFS)', () => {
  const korBuf = makeSineSpeechBuffer({rmsDb: -15.6});
  const jpnBuf = makeSineSpeechBuffer({rmsDb: -20.3});
  const korProfile = analyzeVoiceLoudness(korBuf)!;
  const jpnProfile = analyzeVoiceLoudness(jpnBuf)!;

  const korGain = computeVoiceNormalizationGain(korProfile, {hasLimiter: true});
  const jpnGain = computeVoiceNormalizationGain(jpnProfile, {hasLimiter: true});

  const korOutDb = korProfile.activeRmsDb + 20 * Math.log10(korGain);
  const jpnOutDb = jpnProfile.activeRmsDb + 20 * Math.log10(jpnGain);

  assert.ok(jpnGain > korGain * 1.5, `JPN clip must receive substantial makeup gain (${jpnGain} vs ${korGain})`);
  assert.ok(Math.abs(korOutDb - TARGET_VOICE_RMS_DB) < 0.2, `KOR output ${korOutDb} dBFS`);
  assert.ok(Math.abs(jpnOutDb - TARGET_VOICE_RMS_DB) < 0.2, `JPN output ${jpnOutDb} dBFS`);
  assert.ok(Math.abs(korOutDb - jpnOutDb) < 0.2, `KOR (${korOutDb}) and JPN (${jpnOutDb}) must match`);
});

test('computeVoiceNormalizationGain clamps gain bounds and enforces peak ceiling with/without limiter', () => {
  const ultraQuiet = analyzeVoiceLoudness(makeSineSpeechBuffer({rmsDb: -34}))!;
  const loud = analyzeVoiceLoudness(makeSineSpeechBuffer({rmsDb: -8}))!;
  const maxLinear = Math.pow(10, MAX_VOICE_GAIN_DB / 20);
  const minLinear = Math.pow(10, MIN_VOICE_GAIN_DB / 20);

  const quietGain = computeVoiceNormalizationGain(ultraQuiet, {hasLimiter: true});
  assert.ok(Math.abs(quietGain - maxLinear) < 1e-4, `ultra-quiet gain clamped to +${MAX_VOICE_GAIN_DB} dB`);

  const loudGain = computeVoiceNormalizationGain(loud, {hasLimiter: true});
  assert.ok(Math.abs(loudGain - minLinear) < 1e-4, `loud gain clamped to ${MIN_VOICE_GAIN_DB} dB`);

  // Dynamic clip: -24 dBFS active speech with a 0.55 peak transient
  const dynamic = analyzeVoiceLoudness(makeSineSpeechBuffer({rmsDb: -24, transientPeak: 0.55}))!;
  const noLimiterGain = computeVoiceNormalizationGain(dynamic, {hasLimiter: false});
  const withLimiterGain = computeVoiceNormalizationGain(dynamic, {hasLimiter: true});
  assert.ok(noLimiterGain * dynamic.peak <= VOICE_PEAK_CEILING + 1e-6, 'without limiter, peak stays <= 0.95');
  assert.ok(withLimiterGain > noLimiterGain, 'with voice bus limiter, dynamic quiet clip gets fuller makeup gain');
});

test('AudioDirector routes voices through WebAudioSfxPool with loudness normalization, limiter bus, live volume updates, and metadata events', async () => {
  const korBuf = makeSineSpeechBuffer({rmsDb: -15.6, durationSec: 1.8});
  const jpnBuf = makeSineSpeechBuffer({rmsDb: -20.3, durationSec: 2.1});
  const sfxBuf = makeSineSpeechBuffer({rmsDb: -24.0, durationSec: 0.4});

  const bufferByByte: Record<number, SfxAudioBufferLike> = {1: korBuf, 2: jpnBuf, 3: sfxBuf};
  const compressorDest = {kind: 'destination'};
  let compressorCreates = 0;
  let compressorConnectedTo: unknown = null;
  let lastCompressor: SfxDynamicsCompressorLike | null = null;

  const gainRecords: {node: SfxGainNodeLike; dest: unknown}[] = [];

  const ctx: SfxAudioContextLike = {
    state: 'running',
    currentTime: 0,
    destination: compressorDest,
    async resume() {},
    async decodeAudioData(data: ArrayBuffer) {
      const tag = new Uint8Array(data)[0];
      return bufferByByte[tag];
    },
    createDynamicsCompressor(): SfxDynamicsCompressorLike {
      compressorCreates++;
      const node: SfxDynamicsCompressorLike = {
        threshold: {value: 0},
        knee: {value: 0},
        ratio: {value: 1},
        attack: {value: 0},
        release: {value: 0},
        connect(dest) {
          compressorConnectedTo = dest;
        },
        disconnect() {},
      };
      lastCompressor = node;
      return node;
    },
    createGain(): SfxGainNodeLike {
      const rec: {node: SfxGainNodeLike; dest: unknown} = {
        node: {
          gain: {value: 1},
          connect(dest) {
            rec.dest = dest;
          },
          disconnect() {},
        },
        dest: null,
      };
      gainRecords.push(rec);
      return rec.node;
    },
    createBufferSource(): SfxBufferSourceLike {
      return {
        buffer: null,
        loop: false,
        onended: null,
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
      };
    },
  };

  const tagByUrl: Record<string, number> = {'/kor.mp3': 1, '/jpn.mp3': 2, '/sfx.mp3': 3};
  const pool = new WebAudioSfxPool(() => ctx, async (url) => new Uint8Array([tagByUrl[url]]).buffer);
  const audio = new AudioDirector({kor: '/kor.mp3', jpn: '/jpn.mp3', sfx: '/sfx.mp3'}, undefined, pool);
  audio.setVolumes({voice: 0.5, sfx: 0.5});

  // 1. Play KOR voice -> connects through voice limiter with ~1.0x loudness gain
  const durations: number[] = [];
  audio.enter({Voice: 'kor'}, 1, (d) => durations.push(d));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(compressorCreates, 1, 'Voice bus DynamicsCompressorNode created lazily once');
  assert.equal(compressorConnectedTo, compressorDest);
  assert.equal(gainRecords.length, 1);
  assert.equal(gainRecords[0].dest, lastCompressor, 'Voice connects into safety limiter');
  assert.deepEqual(durations, [1.8], 'loadedmetadata reports decoded voice duration');
  const korGainVal = gainRecords[0].node.gain.value;

  // 2. Play JPN voice -> interrupts KOR, connects through same limiter with higher makeup gain
  let interrupted = 0;
  const firstVoice = audio.playCue('jpn', 'voice')!;
  firstVoice.addEventListener(VOICE_INTERRUPTED_EVENT, () => interrupted++);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(compressorCreates, 1, 'Voice bus limiter is shared across voice clips');
  assert.equal(gainRecords.length, 2);
  assert.equal(gainRecords[1].dest, lastCompressor);
  const jpnGainVal = gainRecords[1].node.gain.value;
  assert.ok(jpnGainVal > korGainVal * 1.5, `JPN effective gain (${jpnGainVal}) boosts over KOR (${korGainVal})`);

  // 3. Live volume slider change preserves loudness normalization multiplier
  const jpnMultiplier = jpnGainVal / 0.5;
  audio.setVolumes({voice: 0.8});
  assert.ok(
    Math.abs(gainRecords[1].node.gain.value - 0.8 * jpnMultiplier) < 1e-6,
    'setVolumes must preserve voice loudness normalization factor',
  );

  // 4. Cached voice replay delivers onDuration immediately and interrupts previous voice
  const replayDurations: number[] = [];
  audio.replayVoice('jpn', 1, (d) => replayDurations.push(d));
  assert.equal(interrupted, 1, 'Previous voice receives VOICE_INTERRUPTED_EVENT');
  assert.deepEqual(replayDurations, [2.1], 'Cached WebAudio voice delivers duration immediately');

  // 5. SFX connects straight to ctx.destination without voice loudness normalization
  audio.playCue('sfx', 'sfx');
  await new Promise((r) => setTimeout(r, 0));
  const sfxRecord = gainRecords[gainRecords.length - 1];
  assert.equal(sfxRecord.dest, compressorDest, 'SFX bypasses voice bus limiter');
  assert.equal(sfxRecord.node.gain.value, 0.5, 'SFX keeps un-normalized channel gain');
});

test('WebAudioSfxPool evicts oldest inactive decoded buffers beyond LRU limit while pinning active ports', async () => {
  let decodes = 0;
  const ctx: SfxAudioContextLike = {
    state: 'running',
    currentTime: 0,
    destination: {},
    async resume() {},
    async decodeAudioData() {
      decodes++;
      return {duration: 1.0};
    },
    createGain(): SfxGainNodeLike {
      return {gain: {value: 1}, connect() {}, disconnect() {}};
    },
    createBufferSource(): SfxBufferSourceLike {
      return {buffer: null, loop: false, onended: null, connect() {}, disconnect() {}, start() {}, stop() {}};
    },
  };
  const pool = new WebAudioSfxPool(() => ctx, async () => new Uint8Array([1]).buffer, 4);

  // Keep clip-0 active (pinned), decode 5 more clips
  const activePort = pool.createPort('/clip-0.mp3');
  await activePort.play();
  for (let i = 1; i <= 5; i++) {
    await pool.decode(`/clip-${i}.mp3`);
  }
  assert.ok(pool.getCached('/clip-0.mp3'), 'Actively playing buffer must remain pinned');
  assert.equal(pool.getCached('/clip-1.mp3'), undefined, 'Oldest inactive buffer evicted');
  assert.equal(pool.getCached('/clip-2.mp3'), undefined, 'Second oldest inactive buffer evicted');
  assert.ok(pool.getCached('/clip-5.mp3'), 'Most recent buffer retained');
  assert.equal(decodes, 6);
  activePort.pause();
});
