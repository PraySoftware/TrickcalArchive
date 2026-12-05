import type { LoopMode } from './types.ts';
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
export function loopRange(a: number, b: number, duration: number, rate = 48000): [number, number] {
  const minimum = 1 / rate;
  const end = clamp(Number.isFinite(b) ? b : duration, minimum, Math.max(minimum, duration));
  return [clamp(Number.isFinite(a) ? a : 0, 0, end - minimum), end];
}
export function playbackPosition(
  offset: number,
  elapsed: number,
  duration: number,
  mode: LoopMode,
  a: number,
  b: number,
) {
  const raw = Math.max(0, offset + Math.max(0, elapsed));
  if (mode === 'off' || duration <= 0) return Math.min(duration, raw);
  const [start, end] = mode === 'ab' ? loopRange(a, b, duration) : [0, duration];
  return raw < end ? raw : start + ((raw - start) % (end - start));
}
export function formatTime(time: number, precise = false) {
  const t = Math.max(0, Number.isFinite(time) ? time : 0),
    minutes = Math.floor(t / 60),
    seconds = Math.floor(t % 60);
  return (
    `${minutes}:${String(seconds).padStart(2, '0')}` +
    (precise ? `.${String(Math.floor(t * 1000 + 1e-7) % 1000).padStart(3, '0')}` : '')
  );
}
export function parseTime(value: string): number | undefined {
  const m = /^(?:(\d+):)?(\d{1,3})(?:\.(\d{1,3}))?$/.exec(value.trim());
  if (!m) return;
  if (m[1] && Number(m[2]) >= 60) return;
  return Number(m[1] ?? 0) * 60 + Number(m[2]) + Number('0.' + (m[3] ?? 0));
}
