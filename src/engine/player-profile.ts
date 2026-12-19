import type {TextLanguage} from './languages.ts';
import type {StorageLike} from './bookmarks.ts';

export const PLAYER_NAME_STORAGE_KEY = 'trickcal.storyteller.player-name.v1';
export const PLAYER_NAME_PROMPTED_KEY = 'trickcal.storyteller.player-name-prompted.v1';
export const MAX_PLAYER_NAME_LENGTH = 16;

const GRAPHEME_SEGMENTER = new Intl.Segmenter(undefined, {granularity: 'grapheme'});

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function defaultPlayerName(uiLang: TextLanguage = 'zh-CN'): string {
  return uiLang === 'en' ? 'Master' : '教主';
}

/** Trim, strip TMP/HTML angle brackets and control chars, and cap grapheme length. */
export function sanitizePlayerName(raw: string | null | undefined): string {
  if (!raw) return '';
  const cleaned = raw
    .replace(/[\r\n\t\u0000-\u001f\u007f]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  const parts = [...GRAPHEME_SEGMENTER.segment(cleaned)].map(s => s.segment);
  return parts.slice(0, MAX_PLAYER_NAME_LENGTH).join('').trim();
}

export function readStoredPlayerName(storage: StorageLike | null = defaultStorage()): string | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PLAYER_NAME_STORAGE_KEY);
    const clean = sanitizePlayerName(raw);
    return clean || null;
  } catch {
    return null;
  }
}

export function savePlayerName(raw: string, storage: StorageLike | null = defaultStorage()): string {
  const clean = sanitizePlayerName(raw);
  if (!storage) return clean;
  try {
    if (clean) storage.setItem(PLAYER_NAME_STORAGE_KEY, clean);
    else storage.setItem(PLAYER_NAME_STORAGE_KEY, '');
    storage.setItem(PLAYER_NAME_PROMPTED_KEY, '1');
  } catch {
    // Ignore storage errors in restricted contexts.
  }
  return clean;
}

export function hasPromptedPlayerName(storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage) return true;
  try {
    return storage.getItem(PLAYER_NAME_PROMPTED_KEY) === '1' || Boolean(readStoredPlayerName(storage));
  } catch {
    return true;
  }
}

export function markPlayerNamePrompted(storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(PLAYER_NAME_PROMPTED_KEY, '1');
  } catch {
    // Ignore storage errors.
  }
}

export function resolvePlayerName(
  explicitParam?: string | null,
  storage: StorageLike | null = defaultStorage(),
  uiLang: TextLanguage = 'zh-CN',
): string {
  const fromParam = sanitizePlayerName(explicitParam);
  if (fromParam) return fromParam;
  const fromStorage = readStoredPlayerName(storage);
  if (fromStorage) return fromStorage;
  return defaultPlayerName(uiLang);
}

/** Replace native {Player} placeholder inside dialogue/choice/title strings. */
export function applyPlayerName(text: string, playerName: string): string {
  if (!text || !text.includes('{')) return text;
  return text.replace(/\{Player\}/gi, playerName);
}
