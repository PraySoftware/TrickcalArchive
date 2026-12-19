const MUTE_KEY = 'trickcal-theater-muted-v1';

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
  private voiceEl: HTMLAudioElement | null = null;
  private currentBgmKey: 'bgmTheater' | 'bgmEpisodeList' | null = null;
  private desiredBgmKey: 'bgmTheater' | 'bgmEpisodeList' | null = null;
  private muted = false;
  private suspended = false;
  private unlocked = false;
  private onStateChange?: () => void;

  constructor(onStateChange?: () => void) {
    this.onStateChange = onStateChange;
    try {
      this.muted = localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      this.muted = false;
    }
    if (typeof window !== 'undefined') {
      const unlock = () => {
        if (this.unlocked) return;
        this.unlocked = true;
        this.syncBgmPlayback();
      };
      window.addEventListener('pointerdown', unlock, {capture: true, passive: true});
      window.addEventListener('keydown', unlock, {capture: true, passive: true});
    }
  }

  configure(map: TheaterAudioMap): void {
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
    } else {
      this.syncBgmPlayback();
    }
  }

  setBgm(key: 'bgmTheater' | 'bgmEpisodeList'): void {
    this.desiredBgmKey = key;
    this.syncBgmPlayback();
  }

  playSfx(key: 'sfxClick' | 'sfxDoorOpen' | 'sfxEnterEpisodeList'): void {
    if (this.muted || this.suspended) return;
    const url = this.map[key];
    if (!url) return;
    try {
      const a = new Audio(url);
      a.volume = key === 'sfxClick' ? 0.42 : 0.55;
      void a.play().catch(() => {});
    } catch {
      // ignore
    }
  }

  playVoice(url: string | null | undefined): void {
    if (this.muted || this.suspended || !url) return;
    this.stopVoice();
    try {
      const a = new Audio(url);
      a.volume = 0.72;
      this.voiceEl = a;
      void a.play().catch(() => {});
    } catch {
      // ignore
    }
  }

  stopVoice(): void {
    if (this.voiceEl) {
      this.voiceEl.pause();
      this.voiceEl.src = '';
      this.voiceEl = null;
    }
  }

  private syncBgmPlayback(): void {
    if (this.muted || this.suspended || !this.desiredBgmKey) {
      this.bgmEl?.pause();
      return;
    }
    const url = this.map[this.desiredBgmKey];
    if (!url) return;
    if (this.currentBgmKey !== this.desiredBgmKey || !this.bgmEl) {
      this.bgmEl?.pause();
      const el = new Audio(url);
      el.loop = true;
      el.volume = 0.28;
      this.bgmEl = el;
      this.currentBgmKey = this.desiredBgmKey;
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
