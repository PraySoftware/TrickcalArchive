import * as Tone from 'tone';
import { clamp, loopRange, playbackPosition } from './audio-model.ts';
import { EQ_FREQUENCIES, decodeEqualizer, type Equalizer } from './playback-features-model.ts';
import type { Track, LoopMode } from './types.ts';
import { passedLoops, remainingPlayback } from './listening.ts';

export interface PlaybackState {
  track: Track | null;
  playing: boolean;
  loading: boolean;
  progress: number;
  duration: number;
  mode: LoopMode;
  repeatCount: number | null;
  a: number;
  b: number;
  volume: number;
  error: string | null;
  revision: number;
}
export class AudioEngine {
  private state: PlaybackState = {
    track: null,
    playing: false,
    loading: false,
    progress: 0,
    duration: 0,
    mode: 'track',
    repeatCount: null,
    a: 0,
    b: 0,
    volume: 0.7,
    error: null,
    revision: 0,
  };
  private listeners = new Set<() => void>();
  private player?: Tone.Player;
  private buffer?: AudioBuffer;
  private gain?: Tone.Gain;
  private analyser?: Tone.FFT;
  private jobs = new Map<string, { controller: AbortController; promise: Promise<AudioBuffer> }>();
  private nextId: string | null = null;
  private filters: Tone.Filter[] = [];
  private limiter?: Tone.Limiter;
  private equalizer: Equalizer = decodeEqualizer(null);
  private announcedRevision = -1;
  onTrackStarted?: (track: Track) => void;
  private revision = 0;
  private command = 0;
  private offset = 0;
  private anchor = 0;
  private completed = 0;
  private cache = new Map<string, AudioBuffer>();
  private disposed = false;
  onEnded?: () => void;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  snapshot = () => this.state;
  private patch(values: Partial<PlaybackState>) {
    this.state = { ...this.state, ...values, revision: this.state.revision + 1 };
    for (const fn of this.listeners) fn();
  }
  private ensure() {
    if (this.gain) return;
    Tone.setContext(new Tone.Context({ latencyHint: 'interactive', lookAhead: 0 }));
    this.gain = new Tone.Gain(this.state.volume);
    this.filters = EQ_FREQUENCIES.map(
      (frequency, i) =>
        new Tone.Filter({
          type: 'peaking',
          frequency,
          Q: 1.4,
          gain: this.equalizer.enabled ? this.equalizer.gains[i] : 0,
        }),
    );
    this.gain.connect(this.filters[0]);
    for (let i = 0; i < this.filters.length - 1; i++) this.filters[i].connect(this.filters[i + 1]);
    this.limiter = new Tone.Limiter(-1).toDestination();
    this.filters.at(-1)!.connect(this.limiter);
    this.analyser = new Tone.FFT({ size: 1024, smoothing: 0.82 });
    this.limiter!.connect(this.analyser);
  }
  private releasePlayer() {
    const previous = this.player;
    this.player = undefined;
    previous?.dispose();
  }
  private installPlayer() {
    this.releasePlayer();
    // Manual seeks replace the source; native loop iterations never do.
    // Retired sources cannot advance a newer track through an old ended callback.
    const player = new Tone.Player({
      url: this.buffer,
      fadeIn: 0,
      fadeOut: 0,
      loop: true,
      onstop: () => {
        if (
          this.player === player &&
          this.state.playing &&
          (this.state.mode === 'off' || this.state.repeatCount !== null)
        ) {
          this.offset = this.state.mode === 'ab' ? this.state.b : this.state.duration;
          this.completed = this.state.repeatCount ?? 0;
          this.patch({ playing: false });
          this.onEnded?.();
        }
      },
    }).connect(this.gain!);
    this.player = player;
    this.applyLoop();
  }
  position = () =>
    this.state.playing
      ? playbackPosition(
          this.offset,
          Tone.immediate() - this.anchor,
          this.state.duration,
          this.effectiveMode(),
          this.state.a,
          this.state.b,
        )
      : this.offset;
  fft = () => this.analyser?.getValue() ?? new Float32Array(1024).fill(-Infinity);
  private effectiveMode(): LoopMode {
    return this.state.mode === 'ab'
      ? 'ab'
      : this.state.repeatCount !== null
        ? 'track'
        : this.state.mode;
  }
  private range() {
    return this.state.mode === 'ab' ? [this.state.a, this.state.b] : [0, this.state.duration];
  }
  private capture() {
    const now = this.gain ? Tone.immediate() : 0;
    if (this.state.playing) {
      const [a, b] = this.range();
      if (this.effectiveMode() !== 'off')
        this.completed += passedLoops(a, b, this.offset, now - this.anchor);
      this.offset = this.position();
    }
    this.anchor = now;
  }
  private startSource() {
    this.installPlayer();
    this.anchor = Tone.immediate();
    const [a, b] = this.range();
    const duration =
      this.state.repeatCount === null
        ? undefined
        : remainingPlayback(a, b, this.offset, this.state.repeatCount, this.completed);
    this.player!.start(this.anchor, this.offset, duration);
  }
  round() {
    const [a, b] = this.range();
    return Math.min(
      this.state.repeatCount ?? Infinity,
      this.completed +
        (this.state.playing && this.effectiveMode() !== 'off'
          ? passedLoops(a, b, this.offset, Tone.immediate() - this.anchor)
          : 0) +
        1,
    );
  }
  private cancelUnusedPreparations() {
    for (const [id, job] of this.jobs)
      if (id !== this.state.track?.id && id !== this.nextId) {
        job.controller.abort();
        this.jobs.delete(id);
      }
  }
  private prepare(track: Track): Promise<AudioBuffer> {
    const cached = this.cache.get(track.id);
    if (cached) {
      this.cache.delete(track.id);
      this.cache.set(track.id, cached);
      return Promise.resolve(cached);
    }
    const existing = this.jobs.get(track.id);
    if (existing) return existing.promise;
    const controller = new AbortController();
    const promise = (async () => {
      const response = await fetch(track.url, { signal: controller.signal });
      if (!response.ok) throw Error(`音频读取失败（${response.status}）`);
      const total = Number(response.headers.get('content-length')) || track.bytes,
        reader = response.body?.getReader();
      let raw: ArrayBuffer;
      if (reader) {
        const chunks: Uint8Array[] = [];
        let size = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          size += value.length;
          if (this.state.track?.id === track.id && this.state.loading)
            this.patch({ progress: Math.min(0.9, (size / total) * 0.9) });
        }
        const bytes = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.length;
        }
        raw = bytes.buffer;
      } else raw = await response.arrayBuffer();
      if (controller.signal.aborted || this.disposed)
        throw new DOMException('Canceled', 'AbortError');
      if (this.state.track?.id === track.id && this.state.loading) this.patch({ progress: 0.94 });
      const buffer = await Tone.getContext().decodeAudioData(raw);
      if (controller.signal.aborted || this.disposed)
        throw new DOMException('Canceled', 'AbortError');
      this.cache.set(track.id, buffer);
      while (this.cache.size > 3) {
        const victim = [...this.cache.keys()].find(
          (id) => id !== this.state.track?.id && id !== this.nextId,
        );
        if (!victim) break;
        this.cache.delete(victim);
      }
      return buffer;
    })();
    this.jobs.set(track.id, { controller, promise });
    void promise
      .finally(() => {
        if (this.jobs.get(track.id)?.promise === promise) this.jobs.delete(track.id);
      })
      .catch(() => {});
    return promise;
  }
  prefetch(track: Track | undefined) {
    if (this.disposed) return;
    this.ensure();
    this.nextId = track && track.id !== this.state.track?.id ? track.id : null;
    this.cancelUnusedPreparations();
    if (track && this.nextId) void this.prepare(track).catch(() => {});
  }
  // Peaking gain is signed dB (Tone convert:false); rampTo chooses an invalid exponential path across zero.
  setEqualizer(value: Equalizer) {
    this.equalizer = decodeEqualizer(value);
    this.filters.forEach((filter, i) =>
      filter.gain.linearRampTo(this.equalizer.enabled ? this.equalizer.gains[i] : 0, 0.025),
    );
  }
  frequencyResponse(size = 128) {
    if (!this.filters.length) return Array(size).fill(0) as number[];
    const response = Array(size).fill(1);
    for (const filter of this.filters)
      filter.getFrequencyResponse(size).forEach((gain, i) => (response[i] *= gain));
    return response.map((gain) => 20 * Math.log10(Math.max(1e-8, gain)));
  }
  async load(track: Track, autoplay = false, repeatCount: number | null = null) {
    if (this.disposed) return;
    this.ensure();
    const revision = ++this.revision;
    this.command++;

    this.patch({
      playing: false,
      loading: true,
      track,
      progress: 0,
      duration: track.duration,
      error: null,
      a: 0,
      b: track.duration,
      repeatCount,
    });
    this.releasePlayer();
    this.buffer = undefined;
    this.offset = 0;
    this.completed = 0;
    // Unlock from the user gesture before awaiting the network or decoder.
    const unlocked = autoplay ? Tone.start() : Promise.resolve();
    try {
      this.cancelUnusedPreparations();
      const buffer = await this.prepare(track);
      if (revision !== this.revision || this.disposed) return;
      this.buffer = buffer;
      this.patch({
        loading: false,
        progress: 1,
        duration: buffer.duration,
        a: 0,
        b: buffer.duration,
      });
      this.applyLoop();
      await unlocked;
      if (revision === this.revision && autoplay) await this.play();
    } catch (error) {
      if (revision !== this.revision || this.disposed) return;
      this.patch({
        loading: false,
        error: error instanceof Error ? error.message : String(error),
        playing: false,
      });
    }
  }
  async play() {
    if (this.state.loading || !this.buffer) return;
    const revision = this.revision,
      command = ++this.command;
    try {
      await Tone.start();
      if (
        this.state.playing ||
        this.state.loading ||
        this.disposed ||
        revision !== this.revision ||
        command !== this.command
      )
        return;
      if (this.offset >= this.state.duration)
        this.offset = this.state.mode === 'ab' ? this.state.a : 0;
      if (this.state.repeatCount !== null && this.completed >= this.state.repeatCount) {
        this.completed = 0;
        this.offset = this.state.mode === 'ab' ? this.state.a : 0;
      }
      this.startSource();
      this.patch({ playing: true, error: null });
      if (this.announcedRevision !== revision && this.state.track) {
        this.announcedRevision = revision;
        this.onTrackStarted?.(this.state.track);
      }
    } catch (error) {
      this.patch({ error: '播放未能开始：' + String(error) });
    }
  }
  pause() {
    this.command++;
    if (!this.state.playing) return;
    this.capture();
    this.patch({ playing: false });
    this.releasePlayer();
  }
  toggle() {
    if (this.state.playing) this.pause();
    else void this.play();
  }
  seek(time: number) {
    if (this.state.loading || !this.buffer) return;
    const min = this.state.mode === 'ab' ? this.state.a : 0,
      max = this.state.mode === 'ab' ? this.state.b : this.state.duration;
    this.capture();
    this.offset = clamp(time, min, Math.max(min, max - 1 / this.buffer.sampleRate));
    if (this.state.playing) {
      this.startSource();
    }
    this.patch({});
  }
  setLoop(mode: LoopMode) {
    this.capture();
    const position = this.offset;
    this.completed = 0;
    this.patch({ mode });
    if (mode === 'ab' && (position < this.state.a || position >= this.state.b))
      this.offset = this.state.a;
    if (this.state.playing) this.startSource();
    else this.applyLoop();
  }
  setRange(a: number, b: number) {
    this.capture();
    const position = this.offset,
      range = loopRange(a, b, this.state.duration, this.buffer?.sampleRate);
    this.patch({ a: range[0], b: range[1] });
    if (this.state.mode === 'ab') {
      this.completed = 0;
      if (position < range[0] || position >= range[1]) this.offset = range[0];
      if (this.state.playing) this.startSource();
      else this.applyLoop();
    }
  }
  setRepeatCount(count: number | null) {
    if (count !== null && (!Number.isInteger(count) || count < 1 || count > 9999)) return;
    this.capture();
    this.completed = 0;
    this.patch({ repeatCount: count });
    if (this.state.playing) this.startSource();
    else this.applyLoop();
  }
  private applyLoop() {
    if (!this.player?.loaded) return;
    const s = this.state;
    this.player.setLoopPoints(s.mode === 'ab' ? s.a : 0, s.mode === 'ab' ? s.b : s.duration);
    this.player.loop = this.effectiveMode() !== 'off';
  }
  setVolume(volume: number) {
    const v = clamp(volume, 0, 1);
    this.gain?.gain.rampTo(v, 0.015);
    this.patch({ volume: v });
  }
  diagnostics() {
    return {
      backend: 'Tone.Player / AudioBufferSourceNode',
      sampleRate: this.gain?.context.sampleRate ?? 48000,
      bufferLoaded: !!this.buffer,
      mode: this.state.mode,
      repeatCount: this.state.repeatCount,
      round: this.round(),
      a: this.state.a,
      b: this.state.b,
      position: this.position(),
      playing: this.state.playing,
      cachedBuffers: this.cache.size,
      preparedTrackIds: [...this.cache.keys()],
      preparingTrackIds: [...this.jobs.keys()],
      nextTrackId: this.nextId,
      eq: this.equalizer,
      contextState: this.gain ? Tone.getContext().state : 'uninitialized',
    };
  }
  dispose() {
    this.disposed = true;
    this.revision++;
    this.command++;
    for (const job of this.jobs.values()) job.controller.abort();
    this.jobs.clear();
    this.patch({ playing: false });
    this.releasePlayer();
    this.buffer = undefined;
    this.analyser?.dispose();
    this.gain?.dispose();
    for (const filter of this.filters) filter.dispose();
    this.filters = [];
    this.limiter?.dispose();
    this.cache.clear();
  }
}
export const engine = new AudioEngine();
