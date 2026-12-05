export const EQ_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export interface Equalizer {
  enabled: boolean;
  gains: number[];
}
export interface EQPreset {
  id: string;
  name: string;
  gains: number[];
}
export interface HistoryEntry {
  trackId: string;
  playedAt: number;
}
export interface QueuedTrack {
  id: string;
  trackId: string;
}
const gains = (v: unknown) =>
  Array.isArray(v) && v.length === 10 && v.every((n) => typeof n === 'number' && Number.isFinite(n))
    ? v.map((n) => Math.max(-12, Math.min(12, n)))
    : Array(10).fill(0);
export function decodeEqualizer(v: unknown): Equalizer {
  const e = v as Partial<Equalizer> | null;
  return { enabled: typeof e?.enabled === 'boolean' ? e.enabled : true, gains: gains(e?.gains) };
}
export function decodeEQPresets(v: unknown): EQPreset[] {
  const data = v as { version: number; presets: EQPreset[] } | null;
  if (data?.version !== 1 || !Array.isArray(data.presets)) return [];
  const ids = new Set<string>();
  return data.presets
    .filter((p) => {
      if (
        !p ||
        typeof p.id !== 'string' ||
        !p.id ||
        ids.has(p.id) ||
        typeof p.name !== 'string' ||
        !p.name.trim() ||
        !Array.isArray(p.gains) ||
        p.gains.length !== 10 ||
        !p.gains.every(Number.isFinite)
      )
        return false;
      ids.add(p.id);
      return true;
    })
    .map((p) => ({ id: p.id, name: p.name.trim().slice(0, 40), gains: gains(p.gains) }));
}
export function decodeHistory(v: unknown, knownIds: string[]): HistoryEntry[] {
  const d = v as { version: number; entries: HistoryEntry[] } | null,
    known = new Set(knownIds);
  return d?.version === 1 && Array.isArray(d.entries)
    ? d.entries
        .filter(
          (e) =>
            e &&
            known.has(e.trackId) &&
            typeof e.playedAt === 'number' &&
            Number.isFinite(e.playedAt) &&
            e.playedAt > 0,
        )
        .map((e) => ({ trackId: e.trackId, playedAt: e.playedAt }))
    : [];
}
export function nextTrackId(
  current: string,
  ids: string[],
  queued: string[],
  anchor: string | null,
  shuffleNext?: string,
) {
  if (queued.length) return queued[0];
  if (shuffleNext) return shuffleNext;
  if (!ids.length) return undefined;
  const at = ids.indexOf(anchor ?? current);
  return ids[(at + 1) % ids.length];
}
