import type {SfxAudioBufferLike} from './audio.ts';

/**
 * Target active-speech RMS loudness in dBFS.
 * Calibrated to the native Korean voice voiced-syllable median (-14.4 dBFS across 41k clips)
 * so Korean voices stay ~0 dB untouched while Japanese voices (-19.0 dBFS, ~4.4 dB quieter)
 * are boosted up to match Korean 1:1.
 */
export const TARGET_VOICE_RMS_DB = -14.5;
/** Maximum attenuation (dB) applied to unusually loud voice clips. */
export const MIN_VOICE_GAIN_DB = -4.0;
/** Maximum makeup gain (dB) applied to quiet voice clips (prevents excessive noise-floor boost). */
export const MAX_VOICE_GAIN_DB = 10.5;
/** Safe linear peak ceiling when no downstream limiter is attached (-0.45 dBFS). */
export const VOICE_PEAK_CEILING = 0.95;
/**
 * Extra transient headroom (dB) allowed above VOICE_PEAK_CEILING when a Web Audio
 * DynamicsCompressorNode safety limiter guards the voice bus, letting dynamic lines
 * hit full target speech loudness without hard digital clipping.
 */
export const VOICE_LIMITER_HEADROOM_DB = 3.5;

const ABSOLUTE_GATE_DB = -50;
const ABSOLUTE_GATE_ENERGY = Math.pow(10, ABSOLUTE_GATE_DB / 10);
const RELATIVE_GATE_RATIO = 0.1; // -10 dB relative gate (EBU R128 / BS.1770 style)
const P90_GATE_RATIO = Math.pow(10, -12 / 10); // -12 dB below 90th-percentile voiced frame
const BLOCK_SECONDS = 0.02; // 20 ms speech energy frames

export interface VoiceLoudnessProfile {
  /** Gated active-speech RMS in linear amplitude (0..1+). */
  activeRms: number;
  /** Gated active-speech RMS in dBFS. */
  activeRmsDb: number;
  /** Maximum absolute sample value across all channels. */
  peak: number;
  /** Peak level in dBFS. */
  peakDb: number;
  /** Number of speech frames included after two-pass gating. */
  gatedBlocks: number;
  /** Total frames analyzed. */
  totalBlocks: number;
}

export interface VoiceNormalizationOptions {
  targetRmsDb?: number;
  minGainDb?: number;
  maxGainDb?: number;
  peakCeiling?: number;
  hasLimiter?: boolean;
  limiterHeadroomDb?: number;
}

/**
 * Analyze active-speech RMS and true sample peak from a decoded AudioBuffer.
 * Uses a two-pass gate (-50 dBFS absolute, then -10 dB relative to active mean)
 * so leading/trailing silence and quiet breaths do not skew perceived loudness.
 */
export function analyzeVoiceLoudness(buffer: SfxAudioBufferLike): VoiceLoudnessProfile | null {
  const channels = buffer.numberOfChannels ?? 0;
  if (!channels || typeof buffer.getChannelData !== 'function') return null;

  const channelData: Float32Array[] = [];
  for (let c = 0; c < channels; c++) {
    const data = buffer.getChannelData(c);
    if (data && data.length > 0) channelData.push(data);
  }
  const len = channelData[0]?.length ?? 0;
  if (!len || !channelData.length) return null;

  const sampleRate = buffer.sampleRate && buffer.sampleRate > 0 ? buffer.sampleRate : 44100;
  const blockSize = Math.max(32, Math.min(len, Math.round(sampleRate * BLOCK_SECONDS)));
  const minTail = Math.floor(blockSize / 2);

  let peak = 0;
  const activePass1: number[] = [];
  const allNonZero: number[] = [];
  let totalBlocks = 0;

  for (let offset = 0; offset < len; offset += blockSize) {
    const end = Math.min(len, offset + blockSize);
    const count = end - offset;
    if (offset > 0 && count < minTail) {
      // Still inspect tail samples for global peak safety.
      for (let c = 0; c < channelData.length; c++) {
        const ch = channelData[c];
        for (let i = offset; i < end; i++) {
          const a = Math.abs(ch[i]);
          if (a > peak) peak = a;
        }
      }
      break;
    }

    let sumSq = 0;
    for (let c = 0; c < channelData.length; c++) {
      const ch = channelData[c];
      for (let i = offset; i < end; i++) {
        const s = ch[i];
        const a = Math.abs(s);
        if (a > peak) peak = a;
        sumSq += s * s;
      }
    }

    const energy = sumSq / (count * channelData.length);
    totalBlocks++;
    if (energy > 0) {
      allNonZero.push(energy);
      if (energy >= ABSOLUTE_GATE_ENERGY) {
        activePass1.push(energy);
      }
    }
  }

  if (peak <= 1e-6 || allNonZero.length === 0) return null;

  const baseBlocks = activePass1.length > 0 ? activePass1 : allNonZero;
  let sumPass1 = 0;
  for (let i = 0; i < baseBlocks.length; i++) sumPass1 += baseBlocks[i];
  const meanEnergy1 = sumPass1 / baseBlocks.length;

  const sorted = [...baseBlocks].sort((a, b) => a - b);
  const p90Energy = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))];
  const relativeThreshold = Math.max(meanEnergy1 * RELATIVE_GATE_RATIO, p90Energy * P90_GATE_RATIO);
  let sumPass2 = 0;
  let gatedBlocks = 0;
  for (let i = 0; i < baseBlocks.length; i++) {
    const e = baseBlocks[i];
    if (e >= relativeThreshold) {
      sumPass2 += e;
      gatedBlocks++;
    }
  }

  const activeEnergy = gatedBlocks > 0 ? sumPass2 / gatedBlocks : meanEnergy1;
  const activeRms = Math.sqrt(activeEnergy);
  if (!Number.isFinite(activeRms) || activeRms <= 1e-6) return null;

  return {
    activeRms,
    activeRmsDb: 20 * Math.log10(activeRms),
    peak,
    peakDb: 20 * Math.log10(peak),
    gatedBlocks: gatedBlocks || baseBlocks.length,
    totalBlocks,
  };
}

/**
 * Compute linear makeup/trim gain for a measured voice loudness profile.
 * Clamps gain to safe dB bounds and enforces peak-safe headroom.
 */
export function computeVoiceNormalizationGain(
  profile: VoiceLoudnessProfile | null,
  options?: VoiceNormalizationOptions,
): number {
  if (!profile || !Number.isFinite(profile.activeRmsDb) || profile.peak <= 1e-6) return 1;

  const targetRmsDb = options?.targetRmsDb ?? TARGET_VOICE_RMS_DB;
  const minGainDb = options?.minGainDb ?? MIN_VOICE_GAIN_DB;
  const maxGainDb = options?.maxGainDb ?? MAX_VOICE_GAIN_DB;
  const peakCeiling = options?.peakCeiling ?? VOICE_PEAK_CEILING;
  const hasLimiter = options?.hasLimiter ?? true;
  const limiterHeadroomDb = options?.limiterHeadroomDb ?? VOICE_LIMITER_HEADROOM_DB;

  const desiredDb = Math.max(minGainDb, Math.min(maxGainDb, targetRmsDb - profile.activeRmsDb));
  const desiredGain = Math.pow(10, desiredDb / 20);

  const effectivePeakCeiling = hasLimiter
    ? peakCeiling * Math.pow(10, Math.max(0, limiterHeadroomDb) / 20)
    : peakCeiling;
  const maxSafeGain = effectivePeakCeiling / profile.peak;

  const finalGain = Math.min(desiredGain, maxSafeGain);
  return Number.isFinite(finalGain) && finalGain > 0 ? finalGain : 1;
}

/** Convenience helper: analyze decoded buffer and return its linear normalization gain. */
export function measureVoiceNormalizationGain(
  buffer: SfxAudioBufferLike,
  options?: VoiceNormalizationOptions,
): number {
  return computeVoiceNormalizationGain(analyzeVoiceLoudness(buffer), options);
}
