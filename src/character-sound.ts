import {
  InteractionAudio,
  type InteractionData,
  type InteractionEvent,
} from './engine/interactions.ts';
import { engine } from './audio-engine.ts';
import type { CharacterEntry } from './characters-model.ts';
export class CharacterSound {
  coordinator?: InteractionAudio;
  data?: InteractionData;
  private active = new Set<HTMLAudioElement>();
  private warmed = new Map<string, HTMLAudioElement>();
  private dead = false;
  private stopVolume: () => void;
  constructor(
    private entries: () => CharacterEntry[],
    onEffect: (slot: number, id: string) => void,
    onInterrupted: (slot: number) => void,
  ) {
    this.stopVolume = engine.subscribe(() => {
      for (const sound of this.active) sound.volume = engine.snapshot().volume * 0.65;
    });
    void fetch('/data/interaction-audio.json')
      .then((r) => {
        if (!r.ok) throw Error('互动音频目录读取失败');
        return r.json() as Promise<InteractionData>;
      })
      .then((data) => {
        if (this.dead) return;
        this.data = data;
        this.coordinator = new InteractionAudio(
          data,
          (key) => this.play(key),
          (sound) => {
            sound.pause();
            this.active.delete(sound as HTMLAudioElement);
          },
          { onEffect: (e) => onEffect(e.slot, e.effectId), onInterrupted },
        );
        this.prepare();
      })
      .catch((error) => console.warn(error));
  }
  prepare() {
    if (!this.data) return;
    const keys = new Set(Object.values(this.data.sfx).flatMap((x) => Object.values(x)));
    for (const entry of this.entries())
      for (const row of this.data.groups[String(entry.outfitId)]?.rows ?? [])
        if (row.audioKey) keys.add(row.audioKey);
    for (const key of keys) {
      const url = this.data.assets[key]?.url;
      if (!url || this.warmed.has(key)) continue;
      const audio = new Audio(url);
      audio.preload = 'auto';
      audio.loop = false;
      this.warmed.set(key, audio);
    }
  }
  private play(key: string) {
    const url = this.data?.assets[key]?.url;
    if (!url) return null;
    const sound = new Audio(url);
    sound.loop = false;
    sound.volume = engine.snapshot().volume * 0.65;
    this.active.add(sound);
    const clear = () => this.active.delete(sound);
    sound.addEventListener('ended', clear, { once: true });
    sound.addEventListener('error', clear, { once: true });
    void sound.play().catch(() => {
      sound.dispatchEvent(new Event('error'));
      clear();
    });
    return sound;
  }
  enter(event: InteractionEvent) {
    const entry = this.entries()[event.slot];
    if (entry)
      this.coordinator?.enter(event, {
        heroUid: entry.unitId,
        skinUid: entry.outfitId,
        reactionLevel: 1,
        affinityLevel: 5,
      });
  }
  deferEnd(slot: number, apply: () => void) {
    return this.coordinator?.deferEnd(slot, apply) ?? false;
  }
  tick() {
    this.coordinator?.tick();
  }
  clear() {
    this.coordinator?.clear();
    for (const sound of this.active) sound.pause();
    this.active.clear();
  }
  destroy() {
    this.dead = true;
    this.clear();
    for (const sound of this.warmed.values()) {
      sound.pause();
      sound.removeAttribute('src');
      sound.load();
    }
    this.warmed.clear();
    this.stopVolume();
  }
}
