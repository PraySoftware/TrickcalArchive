export interface CharacterEntry {
  id: string;
  unitId: number;
  outfitId: number;
  animation: string;
  loop: boolean;
  position?: { x: number; y: number };
  rotation?: number;
  size?: number;
  baseScale?: number;
  order?: number;
}
export interface CharacterOutfit {
  id: number;
  name: string;
  isDefault: boolean;
  portrait: string | null;
  skin: string;
  actor: { id: string; skeletonUrl: string; atlasUrl: string; unitySkeletonScale: number };
  bounds: Bounds;
  animations: { name: string; duration: number }[];
  defaultAnimation: string;
  gestures: ('pinch' | 'pat' | 'tickle' | 'smash')[];
}
export interface CharacterUnit {
  id: number;
  name: string;
  outfits: CharacterOutfit[];
}
export interface CharacterSummary {
  id: number;
  name: string;
  portrait: string | null;
  defaultOutfit: number;
  outfitCount: number;
  url: string;
}
export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}
export function decodeCharacters(raw: string | null): CharacterEntry[] {
  try {
    const data = JSON.parse(raw ?? 'null');
    if (data?.version !== 1 || !Array.isArray(data.entries)) return [];
    const ids = new Set<string>();
    return data.entries
      .filter((v: unknown): v is CharacterEntry => {
        if (!v || typeof v !== 'object') return false;
        const e = v as CharacterEntry;
        if (
          typeof e.id !== 'string' ||
          !e.id ||
          ids.has(e.id) ||
          !Number.isSafeInteger(e.unitId) ||
          e.unitId <= 0 ||
          !Number.isSafeInteger(e.outfitId) ||
          e.outfitId <= 0 ||
          typeof e.animation !== 'string' ||
          typeof e.loop !== 'boolean'
        )
          return false;
        ids.add(e.id);
        return true;
      })
      .map((e: CharacterEntry) => ({
        id: e.id,
        unitId: e.unitId,
        outfitId: e.outfitId,
        animation: e.animation,
        loop: e.loop,
        ...(e.position && Number.isFinite(e.position.x) && Number.isFinite(e.position.y)
          ? {
              position: {
                x: Math.max(-1, Math.min(2, e.position.x)),
                y: Math.max(-1, Math.min(2, e.position.y)),
              },
            }
          : {}),
        ...(typeof e.rotation === 'number' && Number.isFinite(e.rotation)
          ? { rotation: Math.max(-180, Math.min(180, e.rotation)) }
          : {}),
        ...(typeof e.size === 'number' && Number.isFinite(e.size)
          ? { size: Math.max(0.5, Math.min(2, e.size)) }
          : {}),
        ...(typeof e.baseScale === 'number' && Number.isFinite(e.baseScale) && e.baseScale > 0
          ? { baseScale: e.baseScale }
          : {}),
        ...(typeof e.order === 'number' && Number.isFinite(e.order)
          ? { order: Math.trunc(e.order) }
          : {}),
      }));
  } catch {
    return [];
  }
}
export function decodeWidth(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(720, Math.min(1600, Math.round(value / 20) * 20))
    : null;
}
export function layoutCharacters(bounds: Bounds[], area: Bounds) {
  const n = bounds.length;
  if (!n) return [];
  const cols = Math.min(
    n,
    Math.max(1, Math.ceil(Math.sqrt(((n * area.width) / area.height) * 0.7))),
  );
  const rows = Math.ceil(n / cols),
    w = area.width / cols,
    h = area.height / rows;
  return bounds.map((b, i) => {
    const scale = Math.min((w * 0.86) / b.width, (h * 0.9) / b.height, 330 / b.height);
    return {
      scale,
      x: area.x + ((i % cols) + 0.5) * w - (b.x + b.width / 2) * scale,
      y: area.y + (Math.floor(i / cols) + 1) * h - h * 0.04 - (b.y + b.height) * scale,
    };
  });
}
const units = new Map<number, Promise<CharacterUnit>>();
let catalog: Promise<{ units: CharacterSummary[] }> | undefined;
async function json<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw Error('资源载入失败：' + url.split('/').pop());
  return response.json();
}
export function loadCharacterIndex() {
  return (catalog ??= json<{ units: CharacterSummary[] }>('/data/characters/index.json').catch(
    (e) => {
      catalog = undefined;
      throw e;
    },
  ));
}
export function loadCharacterUnit(id: number) {
  let promise = units.get(id);
  if (!promise) {
    promise = json<CharacterUnit>(`/data/characters/${id}.json`).catch((e) => {
      units.delete(id);
      throw e;
    });
    units.set(id, promise);
  }
  return promise;
}
