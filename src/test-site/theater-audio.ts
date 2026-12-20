import {getSharedWebAudioSfxPool, type AudioPort, type SfxAudioBufferLike} from '../engine/audio.ts';
import {analyzeVoiceLoudness, computeVoiceNormalizationGain} from '../engine/voice-loudness.ts';

const MUTE_KEY = 'trickcal-theater-muted-v1';

// The two music loops sit near -36 dBFS active RMS at the current music level.
// Match effects to that bed and cap the short transients that cut through it.
// Measured gains for the bundled clips when only HTMLAudioElement is available.
const SFX_FALLBACK = {sfxClick: 0.136, sfxDoorOpen: 0.232, sfxEnterEpisodeList: 0.052};
type TheaterEffect = keyof typeof SFX_FALLBACK;
const effectGains = new WeakMap<SfxAudioBufferLike, number>();

function effectVolume(buffer: SfxAudioBufferLike, key: TheaterEffect): number {
  const cached = effectGains.get(buffer);
  if (cached !== undefined) return cached;
  const profile = analyzeVoiceLoudness(buffer);
  if (!profile) return SFX_FALLBACK[key];
  // Reuse the gated 20 ms analysis so long reverb tails don't boost the attack.
  const volume = computeVoiceNormalizationGain(profile, {
    targetRmsDb: -35, minGainDb: -40, maxGainDb: -10, peakCeiling: 0.1, hasLimiter: false,
  });
  effectGains.set(buffer, volume);
  return volume;
}

export interface TheaterAudioMap {
  bgmTheater?: string;
  bgmEpisodeList?: string;
  sfxEnterEpisodeList?: string;
  sfxDoorOpen?: string;
  sfxClick?: string;
}

export class TheaterAudio {
  private map: TheaterAudioMap = {};
  private bgmEl: HTMLAudioElement | null = null;
  private effectPort: AudioPort | null = null;
  private effectRequest = 0;
  private voicePort: AudioPort | null = null;
  private currentBgmUrl?: string;
  private eventMusic?: string;
  private desiredBgmKey: 'bgmTheater' | 'bgmEpisodeList' | null = null;
  private muted = false;
  private suspended = false;
  private unlocked = false;
  private onStateChange?: () => void;

  private readonly pool: ReturnType<typeof getSharedWebAudioSfxPool>;

  constructor(onStateChange?: () => void, pool = getSharedWebAudioSfxPool()) {
    this.pool = pool;
    this.onStateChange = onStateChange;
    try {
      this.muted = localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      this.muted = false;
    }
    if (typeof window !== 'undefined') {
      const unlock = () => {
        this.pool?.unlock();
        if (this.unlocked) return;
        this.unlocked = true;
        this.syncBgmPlayback();
      };
      window.addEventListener('pointerdown', unlock, {capture: true, passive: true});
      window.addEventListener('keydown', unlock, {capture: true, passive: true});
    }
  }

  configure(map: TheaterAudioMap): void {
    this.stopEffect();
    this.map = {...map};
    this.syncBgmPlayback();
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch {
      // ignore
    }
    if (muted) {
      this.bgmEl?.pause();
      this.stopVoice();
      this.stopEffect();
    } else {
      this.unlocked = true;
      this.syncBgmPlayback();
    }
    this.onStateChange?.();
  }

  toggleMuted(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  setSuspended(suspended: boolean): void {
    this.suspended = suspended;
    if (suspended) {
      this.bgmEl?.pause();
      this.stopVoice();
      this.stopEffect();
    } else {
      this.syncBgmPlayback();
    }
  }

  setBgm(key: 'bgmTheater' | 'bgmEpisodeList', eventMusic?: string): void {
    this.eventMusic = eventMusic;
    this.desiredBgmKey = key;
    this.syncBgmPlayback();
  }

  private stopEffect(): void {
    this.effectRequest++;
    this.effectPort?.pause();
    this.effectPort = null;
  }

  async playSfx(key: TheaterEffect): Promise<void> {
    const url = this.map[key];
    if (!url || this.muted || this.suspended) return;
    // One foreground UI cue at a time, including requests still being decoded.
    this.stopEffect();
    const request = this.effectRequest;
    try {
      const buffer = this.pool && (this.pool.getCached(url) ?? await this.pool.decode(url).catch(() => null));
      if (request !== this.effectRequest) return;
      const port = buffer && this.pool ? this.pool.createPort(url) : new Audio(url);
      port.volume = buffer ? effectVolume(buffer, key) : SFX_FALLBACK[key];
      this.effectPort = port;
      await port.play();
    } catch {
      if (request === this.effectRequest) this.stopEffect();
    }
  }

  playVoice(url: string | null | undefined): void {
    if (this.muted || this.suspended || !url) return;
    this.stopVoice();
    try {
      const pool = this.pool;
      const port: AudioPort = pool ? pool.createPort(url, {normalizeLoudness: true}) : new Audio(url);
      // Leave the booth voice about 10 dB above the music for intelligibility.
      port.volume = 0.28;
      this.voicePort = port;
      void port.play().catch(() => {});
    } catch {
      // ignore
    }
  }

  stopVoice(): void {
    if (this.voicePort) {
      this.voicePort.pause();
      if (typeof HTMLAudioElement !== 'undefined' && this.voicePort instanceof HTMLAudioElement) {
        this.voicePort.src = '';
      }
      this.voicePort = null;
    }
  }

  private syncBgmPlayback(): void {
    if (this.muted || this.suspended || !this.desiredBgmKey) {
      this.bgmEl?.pause();
      return;
    }
    const url = this.eventMusic || this.map[this.desiredBgmKey];
    if (!url) {
      this.bgmEl?.pause();
      return;
    }
    if (this.currentBgmUrl !== url || !this.bgmEl) {
      this.bgmEl?.pause();
      const el = new Audio(url);
      el.loop = true;
      el.volume = 0.28;
      this.bgmEl = el;
      this.currentBgmUrl = url;
      if (this.eventMusic) {
        el.onerror = () => {
          if (el !== this.bgmEl || this.eventMusic !== url) return;
          this.eventMusic = undefined;
          this.syncBgmPlayback();
        };
      }
    }
    if (this.bgmEl.paused) {
      void this.bgmEl
        .play()
        .then(() => {
          this.unlocked = true;
        })
        .catch(() => {
          // Will resume automatically on first pointerdown/keydown gesture.
        });
    }
  }
}
