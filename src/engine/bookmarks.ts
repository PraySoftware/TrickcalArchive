export const RECENT_STORAGE_KEY = 'trickcal.story-directory.recent.v1';
export const WATCHED_STORAGE_KEY = 'trickcal.story-directory.watched.v1';
export const BOOKMARKS_STORAGE_KEY = 'trickcal.story-directory.bookmarks.v1';
export const MAX_RECENT = 6;
export const COMPLETION_PROGRESS_THRESHOLD = 0.99;

export function isCompletedProgress(progress: number): boolean {
  return Number.isFinite(progress) && progress >= COMPLETION_PROGRESS_THRESHOLD;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface EpisodeBookmark {
  eventUid: number;
  progress: number;
  snippet?: string;
  speaker?: string;
  updatedAt: number;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function writeJson(storage: StorageLike | null, key: string, value: unknown): void {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

function readNumberArray(storage: StorageLike | null, key: string): number[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((v): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0)
      : [];
  } catch {
    return [];
  }
}

export function readWatchedEpisodes(storage: StorageLike | null = defaultStorage()): Set<number> {
  return new Set(readNumberArray(storage, WATCHED_STORAGE_KEY));
}

export function readRecentEpisodes(storage: StorageLike | null = defaultStorage()): number[] {
  return readNumberArray(storage, RECENT_STORAGE_KEY).slice(0, MAX_RECENT);
}

export function readBookmarks(storage: StorageLike | null = defaultStorage()): Map<number, EpisodeBookmark> {
  const result = new Map<number, EpisodeBookmark>();
  if (!storage) return result;
  try {
    const raw = storage.getItem(BOOKMARKS_STORAGE_KEY);
    if (!raw) return result;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return result;
    for (const [key, value] of Object.entries(parsed)) {
      const uid = Number(key);
      if (!Number.isSafeInteger(uid) || uid <= 0 || !value || typeof value !== 'object') continue;
      const rec = value as Record<string, unknown>;
      const eventUid = Number(rec.eventUid);
      const progress = Number(rec.progress);
      const updatedAt = Number(rec.updatedAt);
      if (!Number.isSafeInteger(eventUid) || eventUid <= 0) continue;
      const clampedProgress = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
      if (isCompletedProgress(clampedProgress)) continue;
      result.set(uid, {
        eventUid,
        progress: clampedProgress,
        ...(typeof rec.snippet === 'string' && rec.snippet ? {snippet: rec.snippet} : {}),
        ...(typeof rec.speaker === 'string' && rec.speaker ? {speaker: rec.speaker} : {}),
        updatedAt: Number.isFinite(updatedAt) ? updatedAt : 0,
      });
    }
  } catch {
    // Ignore malformed bookmark data.
  }
  return result;
}

function writeBookmarks(storage: StorageLike | null, bookmarks: Map<number, EpisodeBookmark>): void {
  const obj: Record<string, EpisodeBookmark> = {};
  for (const [uid, entry] of bookmarks) obj[String(uid)] = entry;
  writeJson(storage, BOOKMARKS_STORAGE_KEY, obj);
}

export function getEpisodeBookmark(
  uid: number,
  storage: StorageLike | null = defaultStorage(),
): EpisodeBookmark | undefined {
  return readBookmarks(storage).get(uid);
}

export function recordRecentEpisode(
  uid: number,
  storage: StorageLike | null = defaultStorage(),
): number[] {
  const recent = [uid, ...readRecentEpisodes(storage).filter(id => id !== uid)].slice(0, MAX_RECENT);
  writeJson(storage, RECENT_STORAGE_KEY, recent);
  return recent;
}

export function clearRecentEpisodes(storage: StorageLike | null = defaultStorage()): void {
  writeJson(storage, RECENT_STORAGE_KEY, []);
}

export function saveEpisodeBookmark(
  uid: number,
  bookmark: Omit<EpisodeBookmark, 'updatedAt'> & {updatedAt?: number},
  storage: StorageLike | null = defaultStorage(),
): EpisodeBookmark | undefined {
  const progress = Number.isFinite(bookmark.progress) ? Math.max(0, Math.min(1, bookmark.progress)) : 0;
  if (isCompletedProgress(progress)) {
    markEpisodeCompleted(uid, storage);
    return undefined;
  }
  const entry: EpisodeBookmark = {
    eventUid: bookmark.eventUid,
    progress,
    ...(bookmark.snippet ? {snippet: bookmark.snippet.slice(0, 48)} : {}),
    ...(bookmark.speaker ? {speaker: bookmark.speaker.slice(0, 24)} : {}),
    updatedAt: bookmark.updatedAt ?? Date.now(),
  };
  const bookmarks = readBookmarks(storage);
  bookmarks.set(uid, entry);
  writeBookmarks(storage, bookmarks);
  recordRecentEpisode(uid, storage);
  return entry;
}

export function clearEpisodeBookmark(
  uid: number,
  storage: StorageLike | null = defaultStorage(),
): void {
  const bookmarks = readBookmarks(storage);
  if (bookmarks.delete(uid)) writeBookmarks(storage, bookmarks);
}

export function markEpisodeCompleted(
  uid: number,
  storage: StorageLike | null = defaultStorage(),
): void {
  const watched = readWatchedEpisodes(storage);
  watched.add(uid);
  writeJson(storage, WATCHED_STORAGE_KEY, [...watched]);
  clearEpisodeBookmark(uid, storage);
  recordRecentEpisode(uid, storage);
}

export function formatBookmarkPercent(progress: number): number {
  if (!Number.isFinite(progress) || progress <= 0) return 1;
  return Math.max(1, Math.min(98, Math.floor(progress * 100)));
}
