import '../compat.ts';
import './site.css';
import {
  textLanguages,
  voiceLanguages,
  LanguageSettings,
  LANGUAGE_STORAGE_KEY,
  type LanguagePreferences,
  type TextLanguage,
} from '../engine/languages.ts';
import {
  clearEpisodeBookmark,
  clearRecentEpisodes,
  formatBookmarkPercent,
  getEpisodeBookmark,
  readBookmarks,
  readRecentEpisodes,
  readWatchedEpisodes,
  recordRecentEpisode,
  type EpisodeBookmark,
} from '../engine/bookmarks.ts';
import {
  defaultPlayerName,
  hasPromptedPlayerName,
  markPlayerNamePrompted,
  MAX_PLAYER_NAME_LENGTH,
  readStoredPlayerName,
  resolvePlayerName,
  sanitizePlayerName,
  savePlayerName,
} from '../engine/player-profile.ts';
import {
  clearGlobalCaches,
  getGlobalCacheStats,
  registerGlobalCache,
} from '../engine/global-cache.ts';
import {
  adjacentEpisodes,
  browserPreferences,
  buildDirectoryModel,
  categoryDisplayTitle,
  episodeSecondaryTitle,
  episodeTitle,
  playerURL,
  sanitizeDisplayText,
  selectPlayback,
  storyDirectoryEpisodes,
  voiceAvailability,
  type CategoryGroup,
  type ChapterGroup,
  type SiteCatalog,
  type SiteEpisode,
} from './model.ts';

const STATE_STORAGE_KEY = 'trickcal.story-directory.view.v1';
const SEARCH_PAGE_SIZE = 80;

const root = document.querySelector<HTMLDivElement>('#site')!;
const base = import.meta.env.BASE_URL;
void registerGlobalCache(base);

interface CopyPack {
  title: string;
  subtitle: string;
  search: string;
  searchClear: string;
  searchScopeAll: string;
  searchScopeCategory: string;
  searchSummary: (n: number, query: string) => string;
  searchLoadMore: (remaining: number) => string;
  chapterFilter: string;
  chaptersHeading: string;
  charactersHeading: string;
  chapterCount: (n: number) => string;
  episodeCount: (n: number) => string;
  totalBadge: (n: number) => string;
  watchedProgress: (done: number, total: number) => string;
  watchedTag: string;
  inProgressTag: (pct: number) => string;
  playFromStart: string;
  continueEpisode: (n: number) => string;
  continueEpisodeProgress: (n: number, pct: number) => string;
  recentHeading: string;
  clearRecent: string;
  chapterLabel: (n: number) => string;
  prevEpisode: string;
  nextEpisode: string;
  prevChapter: string;
  nextChapter: string;
  back: string;
  full: string;
  exitFull: string;
  empty: string;
  emptyChapterFilter: string;
  loading: string;
  ui: string;
  story: string;
  voice: string;
  voiceJpnOnly: string;
  voiceKorOnly: string;
  fail: string;
  retry: string;
  resumeTitle: string;
  resumeProgress: (pct: number) => string;
  resumeContinue: string;
  resumeRestart: string;
  resumeCancel: string;
  profileBtnTitle: string;
  profileWelcomeEyebrow: string;
  profileWelcomeTitle: string;
  profileEditTitle: string;
  profileNameLabel: string;
  profileNamePlaceholder: string;
  profileNameHint: string;
  profileSaveEnter: string;
  profileSave: string;
  profileSkipDefault: (def: string) => string;
  cacheSectionTitle: string;
  cacheLoading: string;
  cacheSummary: (entries: number, media: number, data: number, mb: string | null) => string;
  cacheUnsupported: string;
  cacheClear: string;
  cacheCleared: string;
}

const copy: Record<TextLanguage, CopyPack> = {
  'zh-CN': {
    title: '剧情目录',
    subtitle: 'Trickcal Story Archive',
    search: '搜索剧情、章节、角色或 UID…',
    searchClear: '清除搜索',
    searchScopeAll: '全部分类',
    searchScopeCategory: '当前分类',
    searchSummary: (n, q) => `搜索“${q}” · 共 ${n} 条结果`,
    searchLoadMore: n => `显示更多结果（剩余 ${n} 条）`,
    chapterFilter: '筛选章节或角色…',
    chaptersHeading: '章节列表',
    charactersHeading: '使徒列表',
    chapterCount: n => `${n} 组`,
    episodeCount: n => `${n} 话`,
    totalBadge: n => `共 ${n} 话`,
    watchedProgress: (done, total) => `已看 ${done} / ${total}`,
    watchedTag: '已看',
    inProgressTag: pct => `观看至 ${pct}%`,
    playFromStart: '从第 1 话播放',
    continueEpisode: n => `继续第 ${n} 话`,
    continueEpisodeProgress: (n, pct) => `续看第 ${n} 话 · ${pct}%`,
    recentHeading: '最近观看',
    clearRecent: '清空',
    chapterLabel: n => `第 ${n} 章`,
    prevEpisode: '上一话',
    nextEpisode: '下一话',
    prevChapter: '上一章',
    nextChapter: '下一章',
    back: '返回目录',
    full: '全屏',
    exitFull: '退出全屏',
    empty: '没有符合条件的剧情',
    emptyChapterFilter: '没有匹配的章节或角色',
    loading: '正在读取已检查的剧情…',
    ui: '界面',
    story: '剧情',
    voice: '语音',
    voiceJpnOnly: '仅日配',
    voiceKorOnly: '仅韩配',
    fail: '无法读取剧情目录，请检查部署资源。',
    retry: '重试',
    resumeTitle: '继续上次进度？',
    resumeProgress: pct => `上次观看至约 ${pct}%`,
    resumeContinue: '继续观看',
    resumeRestart: '从头观看',
    resumeCancel: '取消',
    profileBtnTitle: '设置教主名字与全局缓存',
    profileWelcomeEyebrow: '首次访问',
    profileWelcomeTitle: '设置你的教主名字',
    profileEditTitle: '教主称呼与全局缓存',
    profileNameLabel: '玩家称呼（用于剧情对话与 {Player}）',
    profileNamePlaceholder: '例如：教主',
    profileNameHint: '留空将使用默认称呼“教主”，之后随时可在顶部修改。',
    profileSaveEnter: '保存并进入',
    profileSave: '保存设置',
    profileSkipDefault: def => `暂用默认（${def}）`,
    cacheSectionTitle: '全局跨页资源缓存',
    cacheLoading: '正在统计已缓存资源…',
    cacheSummary: (n, m, d, mb) => `已缓存 ${n} 项资源（媒体 ${m} · 数据 ${d}${mb ? ` · 约 ${mb} MB` : ''}），跨话/刷新自动复用`,
    cacheUnsupported: '当前浏览器环境不支持 CacheStorage 离线缓存。',
    cacheClear: '清除缓存',
    cacheCleared: '缓存已清空，下次进入剧情将重新缓存。',
  },
  'zh-TW': {
    title: '劇情目錄',
    subtitle: 'Trickcal Story Archive',
    search: '搜尋劇情、章節、角色或 UID…',
    searchClear: '清除搜尋',
    searchScopeAll: '全部分類',
    searchScopeCategory: '目前分類',
    searchSummary: (n, q) => `搜尋「${q}」 · 共 ${n} 筆結果`,
    searchLoadMore: n => `顯示更多結果（剩餘 ${n} 筆）`,
    chapterFilter: '篩選章節或角色…',
    chaptersHeading: '章節列表',
    charactersHeading: '使徒列表',
    chapterCount: n => `${n} 組`,
    episodeCount: n => `${n} 話`,
    totalBadge: n => `共 ${n} 話`,
    watchedProgress: (done, total) => `已看 ${done} / ${total}`,
    watchedTag: '已看',
    inProgressTag: pct => `觀看至 ${pct}%`,
    playFromStart: '從第 1 話播放',
    continueEpisode: n => `繼續第 ${n} 話`,
    continueEpisodeProgress: (n, pct) => `續看第 ${n} 話 · ${pct}%`,
    recentHeading: '最近觀看',
    clearRecent: '清空',
    chapterLabel: n => `第 ${n} 章`,
    prevEpisode: '上一話',
    nextEpisode: '下一話',
    prevChapter: '上一章',
    nextChapter: '下一章',
    back: '返回目錄',
    full: '全螢幕',
    exitFull: '退出全螢幕',
    empty: '沒有符合條件的劇情',
    emptyChapterFilter: '沒有符合的章節或角色',
    loading: '正在讀取已檢查的劇情…',
    ui: '介面',
    story: '劇情',
    voice: '語音',
    voiceJpnOnly: '僅日配',
    voiceKorOnly: '僅韓配',
    fail: '無法讀取劇情目錄，請檢查部署資源。',
    retry: '重試',
    resumeTitle: '繼續上次進度？',
    resumeProgress: pct => `上次觀看至約 ${pct}%`,
    resumeContinue: '繼續觀看',
    resumeRestart: '從頭觀看',
    resumeCancel: '取消',
    profileBtnTitle: '設定教主名字與全域快取',
    profileWelcomeEyebrow: '首次造訪',
    profileWelcomeTitle: '設定你的教主名字',
    profileEditTitle: '教主稱呼與全域快取',
    profileNameLabel: '玩家稱呼（用於劇情對話與 {Player}）',
    profileNamePlaceholder: '例如：教主',
    profileNameHint: '留空將使用預設稱呼「教主」，之後隨時可在頂部修改。',
    profileSaveEnter: '儲存並進入',
    profileSave: '儲存設定',
    profileSkipDefault: def => `暫用預設（${def}）`,
    cacheSectionTitle: '全域跨頁資源快取',
    cacheLoading: '正在統計已快取資源…',
    cacheSummary: (n, m, d, mb) => `已快取 ${n} 項資源（媒體 ${m} · 資料 ${d}${mb ? ` · 約 ${mb} MB` : ''}），跨話/重新整理自動複用`,
    cacheUnsupported: '目前瀏覽器環境不支援 CacheStorage 快取。',
    cacheClear: '清除快取',
    cacheCleared: '快取已清空，下次進入劇情將重新快取。',
  },
  en: {
    title: 'Story Archive',
    subtitle: 'Trickcal Storyteller',
    search: 'Search title, chapter, hero, or UID…',
    searchClear: 'Clear search',
    searchScopeAll: 'All categories',
    searchScopeCategory: 'This category',
    searchSummary: (n, q) => `${n} results for "${q}"`,
    searchLoadMore: n => `Show more (${n} remaining)`,
    chapterFilter: 'Filter chapters or heroes…',
    chaptersHeading: 'Chapters',
    charactersHeading: 'Apostles',
    chapterCount: n => `${n}`,
    episodeCount: n => `${n} ep${n === 1 ? '' : 's'}`,
    totalBadge: n => `${n} episodes`,
    watchedProgress: (done, total) => `${done} / ${total} watched`,
    watchedTag: 'Watched',
    inProgressTag: pct => `In progress · ${pct}%`,
    playFromStart: 'Play from Ep. 1',
    continueEpisode: n => `Continue Ep. ${n}`,
    continueEpisodeProgress: (n, pct) => `Resume Ep. ${n} · ${pct}%`,
    recentHeading: 'Recently watched',
    clearRecent: 'Clear',
    chapterLabel: n => `Chapter ${n}`,
    prevEpisode: 'Prev',
    nextEpisode: 'Next',
    prevChapter: 'Prev chapter',
    nextChapter: 'Next chapter',
    back: 'Directory',
    full: 'Fullscreen',
    exitFull: 'Exit fullscreen',
    empty: 'No matching stories',
    emptyChapterFilter: 'No matching chapters',
    loading: 'Loading checked stories…',
    ui: 'UI',
    story: 'Text',
    voice: 'Voice',
    voiceJpnOnly: 'JP voice only',
    voiceKorOnly: 'KR voice only',
    fail: 'Could not load the story catalog. Check the deployed resource pack.',
    retry: 'Retry',
    resumeTitle: 'Resume playback?',
    resumeProgress: pct => `Last watched to ~${pct}%`,
    resumeContinue: 'Resume',
    resumeRestart: 'Start from beginning',
    resumeCancel: 'Cancel',
    profileBtnTitle: 'Player name & global cache',
    profileWelcomeEyebrow: 'Welcome',
    profileWelcomeTitle: 'Set your player name',
    profileEditTitle: 'Player Name & Cache',
    profileNameLabel: 'Display name in story dialogue ({Player})',
    profileNamePlaceholder: 'e.g. Master',
    profileNameHint: 'Leave blank to use the default name. You can change this anytime from the top bar.',
    profileSaveEnter: 'Save & continue',
    profileSave: 'Save',
    profileSkipDefault: def => `Use default (${def})`,
    cacheSectionTitle: 'Global cross-page cache',
    cacheLoading: 'Inspecting cached assets…',
    cacheSummary: (n, m, d, mb) => `${n} cached items (${m} media · ${d} data${mb ? ` · ~${mb} MB` : ''}) reused across episodes`,
    cacheUnsupported: 'Persistent CacheStorage is unavailable in this browser context.',
    cacheClear: 'Clear cache',
    cacheCleared: 'Cache cleared. Assets will be re-cached on next playback.',
  },
  ja: {
    title: 'ストーリー一覧',
    subtitle: 'Trickcal Story Archive',
    search: 'タイトル・章・使徒・UIDを検索…',
    searchClear: '検索をクリア',
    searchScopeAll: 'すべて',
    searchScopeCategory: '現在のカテゴリ',
    searchSummary: (n, q) => `「${q}」の検索結果 · ${n} 件`,
    searchLoadMore: n => `さらに表示（残り ${n} 件）`,
    chapterFilter: '章・使徒を絞り込み…',
    chaptersHeading: 'チャプター',
    charactersHeading: '使徒一覧',
    chapterCount: n => `${n} 件`,
    episodeCount: n => `${n} 話`,
    totalBadge: n => `全 ${n} 話`,
    watchedProgress: (done, total) => `視聴済み ${done} / ${total}`,
    watchedTag: '視聴済み',
    inProgressTag: pct => `途中 ${pct}%`,
    playFromStart: '第 1 話から再生',
    continueEpisode: n => `第 ${n} 話から続ける`,
    continueEpisodeProgress: (n, pct) => `第 ${n} 話の続き · ${pct}%`,
    recentHeading: '最近見たストーリー',
    clearRecent: '履歴を消去',
    chapterLabel: n => `第 ${n} 章`,
    prevEpisode: '前の話',
    nextEpisode: '次の話',
    prevChapter: '前の章',
    nextChapter: '次の章',
    back: '一覧に戻る',
    full: '全画面',
    exitFull: '全画面終了',
    empty: '該当するストーリーはありません',
    emptyChapterFilter: '一致する章・使徒がありません',
    loading: '確認済みストーリーを読み込み中…',
    ui: '表示',
    story: '本文',
    voice: '音声',
    voiceJpnOnly: '日本語音声のみ',
    voiceKorOnly: '韓国語音声のみ',
    fail: '一覧を読み込めません。配信データを確認してください。',
    retry: '再試行',
    resumeTitle: '前回の続きから再生しますか？',
    resumeProgress: pct => `前回の進捗：約 ${pct}%`,
    resumeContinue: '続きから見る',
    resumeRestart: '最初から見る',
    resumeCancel: 'キャンセル',
    profileBtnTitle: '教主名の設定とグローバルキャッシュ',
    profileWelcomeEyebrow: '初回設定',
    profileWelcomeTitle: 'プレイヤー名を設定',
    profileEditTitle: 'プレイヤー名とキャッシュ',
    profileNameLabel: 'ストーリー内で表示される名前（{Player}）',
    profileNamePlaceholder: '例：教主',
    profileNameHint: '空欄の場合はデフォルト名を使用します。上部バーからいつでも変更できます。',
    profileSaveEnter: '保存して進む',
    profileSave: '保存',
    profileSkipDefault: def => `デフォルトを使う（${def}）`,
    cacheSectionTitle: 'グローバルキャッシュ',
    cacheLoading: 'キャッシュを集計中…',
    cacheSummary: (n, m, d, mb) => `${n} 件キャッシュ済み（メディア ${m} · データ ${d}${mb ? ` · 約 ${mb} MB` : ''}）`,
    cacheUnsupported: 'この環境では CacheStorage を利用できません。',
    cacheClear: 'キャッシュを消去',
    cacheCleared: 'キャッシュを消去しました。',
  },
};

let catalog: SiteCatalog | undefined;
let categories: CategoryGroup[] = [];
let episodeByUid = new Map<number, SiteEpisode>();
let searchIndex = new Map<number, string>();
let modelUiLang: TextLanguage | null = null;
let activeCategoryId: number | null = null;
const selectedChapterByCategory = new Map<number, string>();
let chapterFilterText = '';
let searchScope: 'all' | 'category' = 'all';
let recentUids: number[] = readRecentEpisodes();
let watchedUids: Set<number> = readWatchedEpisodes();
let bookmarks: Map<number, EpisodeBookmark> = readBookmarks();

let frame: HTMLIFrameElement | undefined;
let currentEpisodeUid: number | null = null;
let lastFocusHref: string | null = null;
let fullBtnRef: HTMLButtonElement | undefined;
let toolbarBarRef: HTMLElement | undefined;
let activeModal: HTMLElement | undefined;
let searchDebounceTimer: number | undefined;
let railFilterTimer: number | undefined;

let prefs: LanguagePreferences;
try {
  const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY);
  prefs = stored ? new LanguageSettings(stored).value : browserPreferences(navigator.languages);
} catch {
  prefs = browserPreferences(navigator.languages);
}

restoreViewState();

function writeStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore private-mode storage quota errors.
  }
}

function syncProgressFromStorage() {
  watchedUids = readWatchedEpisodes();
  recentUids = readRecentEpisodes();
  bookmarks = readBookmarks();
}

function restoreViewState() {
  try {
    const raw = sessionStorage.getItem(STATE_STORAGE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (typeof data?.category === 'number') activeCategoryId = data.category;
    if (data?.chapters && typeof data.chapters === 'object') {
      for (const [k, v] of Object.entries(data.chapters)) {
        if (typeof v === 'string') selectedChapterByCategory.set(Number(k), v);
      }
    }
  } catch {
    // Ignore malformed state.
  }
}

function persistViewState() {
  try {
    sessionStorage.setItem(
      STATE_STORAGE_KEY,
      JSON.stringify({
        category: activeCategoryId,
        chapters: Object.fromEntries(selectedChapterByCategory),
      }),
    );
  } catch {
    // Ignore storage errors.
  }
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

type IconKind = 'book' | 'search' | 'clear' | 'play' | 'check' | 'back' | 'prev' | 'next' | 'full' | 'user';
const iconCache = new Map<IconKind, SVGSVGElement>();

function iconSvg(kind: IconKind): SVGSVGElement {
  let template = iconCache.get(kind);
  if (!template) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('icon');
    const path = (d: string, fill = 'none', stroke = 'currentColor', width = '1.8') => {
      const p = document.createElementNS(ns, 'path');
      p.setAttribute('d', d);
      p.setAttribute('fill', fill);
      if (stroke !== 'none') {
        p.setAttribute('stroke', stroke);
        p.setAttribute('stroke-width', width);
        p.setAttribute('stroke-linecap', 'round');
        p.setAttribute('stroke-linejoin', 'round');
      }
      svg.append(p);
    };
    switch (kind) {
      case 'book':
        path('M4.5 3.5h11a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1z');
        path('M7 7.5h6M7 10.5h6M7 13.5h4');
        break;
      case 'search':
        path('M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z');
        path('M13.2 13.2L16.8 16.8');
        break;
      case 'clear':
        path('M5.5 5.5l9 9M14.5 5.5l-9 9');
        break;
      case 'play':
        path('M6.5 4.5l9 5.5-9 5.5V4.5z', 'currentColor', 'none');
        break;
      case 'check':
        path('M4.5 10.5l3.5 3.5 7.5-8', 'none', 'currentColor', '2.1');
        break;
      case 'back':
        path('M12.5 4.5L7 10l5.5 5.5');
        break;
      case 'prev':
        path('M12 5l-5 5 5 5');
        break;
      case 'next':
        path('M8 5l5 5-5 5');
        break;
      case 'full':
        path('M4 8V4h4M12 4h4v4M16 12v4h-4M8 16H4v-4');
        break;
      case 'user':
        path('M10 3.8a3.2 3.2 0 1 1 0 6.4 3.2 3.2 0 0 1 0-6.4z');
        path('M4.2 16.2c.6-2.7 2.8-4.2 5.8-4.2s5.2 1.5 5.8 4.2');
        break;
    }
    iconCache.set(kind, svg);
    template = svg;
  }
  return template.cloneNode(true) as SVGSVGElement;
}

// --- Static Shell ---
const directory = el('div', 'directory-shell');
const playerHost = el('section', 'replay-host');
playerHost.hidden = true;
root.append(directory, playerHost);

const header = el('header', 'site-header');
const headerInner = el('div', 'header-inner');
const brand = el('div', 'brand');
const brandMark = el('span', 'brand-mark');
brandMark.append(iconSvg('book'));
const brandText = el('div', 'brand-text');
const headingRow = el('div', 'heading-row');
const heading = el('h1');
const totalBadge = el('span', 'total-badge');
headingRow.append(heading, totalBadge);
const brandSub = el('span', 'brand-sub');
brandText.append(headingRow, brandSub);
brand.append(brandMark, brandText);

const searchWrap = el('div', 'search-wrap');
const searchIcon = iconSvg('search');
searchIcon.classList.add('search-icon');
const searchInput = el('input', 'search-input');
searchInput.type = 'search';
searchInput.autocomplete = 'off';
searchInput.spellcheck = false;
const searchShortcut = el('kbd', 'search-kbd', '/');
const searchClearBtn = el('button', 'search-clear');
searchClearBtn.type = 'button';
searchClearBtn.hidden = true;
searchClearBtn.append(iconSvg('clear'));
searchWrap.append(searchIcon, searchInput, searchShortcut, searchClearBtn);

const languageBar = el('div', 'languages');
const selectors: HTMLSelectElement[] = [];
for (const kind of ['ui', 'story', 'voice'] as const) {
  const label = el('label', 'lang-field');
  const span = el('span', 'lang-label');
  const select = el('select', 'lang-select');
  select.dataset.kind = kind;
  for (const v of kind === 'voice' ? voiceLanguages : textLanguages) {
    const opt = el('option', undefined, v.label);
    opt.value = v.value;
    select.append(opt);
  }
  select.value = prefs[kind];
  select.addEventListener('change', () => {
    prefs = {...prefs, [kind]: select.value};
    writeStorage(LANGUAGE_STORAGE_KEY, prefs);
    if (kind === 'ui') rebuildModel();
    render();
  });
  label.append(span, select);
  selectors.push(select);
  languageBar.append(label);
}

const profileBtn = el('button', 'profile-btn');
profileBtn.type = 'button';
const profileBtnIcon = iconSvg('user');
const profileBtnLabel = el('span', 'profile-btn-name');
profileBtn.append(profileBtnIcon, profileBtnLabel);
profileBtn.addEventListener('click', () => {
  showProfileModal({onboarding: false});
});
languageBar.append(profileBtn);

headerInner.append(brand, searchWrap, languageBar);
header.append(headerInner);

const categoryNav = el('nav', 'category-bar');
const categoryRail = el('div', 'category-rail');
categoryRail.setAttribute('role', 'tablist');
categoryNav.append(categoryRail);

const main = el('main', 'directory-main');
const recentStrip = el('section', 'recent-strip');
recentStrip.hidden = true;
const statusLine = el('p', 'status-banner');
statusLine.setAttribute('role', 'status');
statusLine.setAttribute('aria-live', 'polite');
const workspace = el('div', 'workspace');
const footer = el('footer', 'site-footer', '开发者：祈愈工造 Pray Software · 游戏版权：EPID Games');

main.append(recentStrip, statusLine, workspace, footer);
directory.append(header, categoryNav, main);

// --- Global Events ---
searchInput.addEventListener('input', () => {
  const hasValue = searchInput.value.trim().length > 0;
  searchClearBtn.hidden = !hasValue;
  searchShortcut.hidden = hasValue;
  if (searchDebounceTimer !== undefined) window.clearTimeout(searchDebounceTimer);
  searchDebounceTimer = window.setTimeout(() => {
    searchDebounceTimer = undefined;
    renderWorkspace();
  }, hasValue ? 100 : 0);
});

searchClearBtn.addEventListener('click', () => {
  if (searchDebounceTimer !== undefined) {
    window.clearTimeout(searchDebounceTimer);
    searchDebounceTimer = undefined;
  }
  searchInput.value = '';
  searchClearBtn.hidden = true;
  searchShortcut.hidden = false;
  searchInput.focus();
  renderWorkspace();
});

window.addEventListener('keydown', event => {
  if (activeModal) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeResumeModal();
    }
    return;
  }
  if (!playerHost.hidden) return;
  const target = event.target as HTMLElement | null;
  const inField = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
  if (event.key === '/' && !inField && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    searchInput.focus();
    searchInput.select();
  } else if (event.key === 'Escape' && document.activeElement === searchInput && searchInput.value) {
    searchInput.value = '';
    searchClearBtn.hidden = true;
    searchShortcut.hidden = false;
    renderWorkspace();
  }
});

document.addEventListener('fullscreenchange', () => {
  if (!fullBtnRef) return;
  const c = copy[prefs.ui];
  const label = fullBtnRef.querySelector('.btn-text');
  if (label) label.textContent = document.fullscreenElement ? c.exitFull : c.full;
});

window.addEventListener('message', event => {
  if (event.origin !== location.origin || !frame || event.source !== frame.contentWindow) return;
  const payload = event.data as Record<string, unknown> | null;
  if (!payload || typeof payload !== 'object') return;
  if (payload.type === 'trickcal-episode-state') {
    syncProgressFromStorage();
  } else if (payload.type === 'trickcal-episode-change') {
    const uid = Number(payload.episodeUid);
    const ep = episodeByUid.get(uid);
    if (!ep) return;
    currentEpisodeUid = ep.uid;
    lastFocusHref = base + '?episode=' + ep.uid;
    history.replaceState({}, '', lastFocusHref);
    syncProgressFromStorage();
    if (toolbarBarRef) updateReplayToolbar(toolbarBarRef, ep);
  }
});

function rebuildModel() {
  if (!catalog) {
    categories = [];
    episodeByUid = new Map();
    searchIndex = new Map();
    modelUiLang = null;
    return;
  }
  categories = buildDirectoryModel(catalog.episodes, prefs.ui);
  episodeByUid = new Map(catalog.episodes.map(e => [e.uid, e]));
  searchIndex = new Map();
  for (const entry of catalog.episodes) {
    const haystack = [
      entry.title,
      ...Object.values(entry.titles ?? {}),
      sanitizeDisplayText(entry.chapterTitle),
      categoryDisplayTitle(entry.category, entry.categoryTitle, prefs.ui),
      entry.categoryTitle,
      entry.nativeCategoryTitle ?? '',
      String(entry.uid),
      String(entry.chapterUid),
    ]
      .join(' ')
      .toLocaleLowerCase();
    searchIndex.set(entry.uid, haystack);
  }
  modelUiLang = prefs.ui;
  if (activeCategoryId === null || !categories.some(cat => cat.category === activeCategoryId)) {
    activeCategoryId = categories[0]?.category ?? null;
  }
  for (const cat of categories) {
    const existing = selectedChapterByCategory.get(cat.category);
    if (!existing || !cat.chapters.some(ch => ch.id === existing)) {
      if (cat.chapters[0]) selectedChapterByCategory.set(cat.category, cat.chapters[0].id);
    }
  }
}

function getActiveCategory(): CategoryGroup | undefined {
  return categories.find(c => c.category === activeCategoryId) ?? categories[0];
}

function getActiveChapter(cat: CategoryGroup): ChapterGroup | undefined {
  const id = selectedChapterByCategory.get(cat.category);
  return cat.chapters.find(ch => ch.id === id) ?? cat.chapters[0];
}

function closeResumeModal() {
  activeModal?.remove();
  activeModal = undefined;
}

function showProfileModal(options: {onboarding: boolean; onDone?: () => void}) {
  closeResumeModal();
  const c = copy[prefs.ui];
  const defName = defaultPlayerName(prefs.ui);
  const storedName = readStoredPlayerName();

  const backdrop = el('div', 'resume-backdrop');
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', options.onboarding ? c.profileWelcomeTitle : c.profileEditTitle);

  const card = el('div', 'resume-modal profile-modal');

  const head = el('div', 'resume-head');
  const titleBlock = el('div', 'resume-head-text');
  if (options.onboarding) {
    titleBlock.append(el('span', 'resume-eyebrow', c.profileWelcomeEyebrow));
  }
  titleBlock.append(el('h2', 'resume-heading', options.onboarding ? c.profileWelcomeTitle : c.profileEditTitle));
  const closeBtn = el('button', 'resume-close');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', c.resumeCancel);
  closeBtn.append(iconSvg('clear'));
  head.append(titleBlock, closeBtn);

  const form = el('form', 'profile-form');
  const field = el('label', 'profile-field');
  field.append(el('span', 'profile-field-label', c.profileNameLabel));
  const input = el('input', 'profile-input');
  input.type = 'text';
  input.maxLength = MAX_PLAYER_NAME_LENGTH;
  input.setAttribute('autocomplete', 'nickname');
  input.placeholder = c.profileNamePlaceholder;
  input.value = storedName ?? '';
  field.append(input);
  form.append(field, el('p', 'profile-hint', c.profileNameHint));

  if (!options.onboarding) {
    const cacheBox = el('div', 'cache-section');
    const cacheHead = el('div', 'cache-head');
    cacheHead.append(el('span', 'cache-title', c.cacheSectionTitle));
    const clearCacheBtn = el('button', 'text-btn cache-clear-btn', c.cacheClear);
    clearCacheBtn.type = 'button';
    cacheHead.append(clearCacheBtn);
    const cacheStatus = el('p', 'cache-status', c.cacheLoading);
    cacheBox.append(cacheHead, cacheStatus);
    form.append(cacheBox);

    const refreshStats = () => {
      void getGlobalCacheStats().then(stats => {
        if (!backdrop.isConnected) return;
        if (!stats.supported) {
          cacheStatus.textContent = c.cacheUnsupported;
          clearCacheBtn.disabled = true;
          return;
        }
        const mb =
          typeof stats.usageBytes === 'number' && stats.usageBytes > 0
            ? (stats.usageBytes / (1024 * 1024)).toFixed(1)
            : null;
        cacheStatus.textContent = c.cacheSummary(stats.entries, stats.mediaEntries, stats.dataEntries, mb);
        clearCacheBtn.disabled = stats.entries === 0;
      });
    };
    refreshStats();

    clearCacheBtn.addEventListener('click', () => {
      clearCacheBtn.disabled = true;
      void clearGlobalCaches().then(() => {
        if (!backdrop.isConnected) return;
        cacheStatus.textContent = c.cacheCleared;
      });
    });
  }

  const actions = el('div', 'resume-actions');
  const secondaryBtn = el(
    'button',
    'resume-btn resume-btn--secondary',
    options.onboarding ? c.profileSkipDefault(defName) : c.resumeCancel,
  );
  secondaryBtn.type = 'button';
  const primaryBtn = el(
    'button',
    'resume-btn resume-btn--primary',
    options.onboarding ? c.profileSaveEnter : c.profileSave,
  );
  primaryBtn.type = 'submit';
  actions.append(secondaryBtn, primaryBtn);
  form.append(actions);

  card.append(head, form);
  backdrop.append(card);

  const finish = () => {
    closeResumeModal();
    updateProfileButton();
    options.onDone?.();
  };

  const dismiss = () => {
    if (options.onboarding) markPlayerNamePrompted();
    finish();
  };

  backdrop.addEventListener('click', ev => {
    if (ev.target === backdrop) dismiss();
  });
  closeBtn.addEventListener('click', dismiss);
  secondaryBtn.addEventListener('click', dismiss);

  form.addEventListener('submit', ev => {
    ev.preventDefault();
    const clean = sanitizePlayerName(input.value);
    if (clean) savePlayerName(clean);
    else if (options.onboarding) markPlayerNamePrompted();
    else savePlayerName('');
    finish();
  });

  const mountTarget = (document.fullscreenElement as HTMLElement | null) ?? root;
  mountTarget.append(backdrop);
  activeModal = backdrop;
  input.focus();
  input.select();
}

function updateProfileButton() {
  const c = copy[prefs.ui];
  const display = resolvePlayerName(null, undefined, prefs.ui);
  profileBtnLabel.textContent = display;
  profileBtn.title = c.profileBtnTitle;
  profileBtn.setAttribute('aria-label', `${c.profileBtnTitle}: ${display}`);
}

function launchEpisode(
  e: SiteEpisode,
  fullscreen = false,
  push = true,
  resumeEventUid?: number,
) {
  const href = base + '?episode=' + e.uid;
  lastFocusHref = href;
  if (push) history.pushState({}, '', href);
  else history.replaceState({}, '', href);
  showReplay(e, fullscreen, resumeEventUid);
}

function showResumeModal(
  e: SiteEpisode,
  bookmark: EpisodeBookmark,
  fullscreen: boolean,
  push: boolean,
  onCancel?: () => void,
) {
  closeResumeModal();
  const c = copy[prefs.ui];
  const pct = formatBookmarkPercent(bookmark.progress);
  const titleText = episodeTitle(e, prefs.ui);
  const chText = sanitizeDisplayText(e.chapterTitle);

  const backdrop = el('div', 'resume-backdrop');
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', c.resumeTitle);

  const card = el('div', 'resume-modal');

  const head = el('div', 'resume-head');
  const titleBlock = el('div', 'resume-head-text');
  if (chText && chText !== titleText) {
    titleBlock.append(el('span', 'resume-eyebrow', chText));
  }
  titleBlock.append(el('h2', 'resume-heading', c.resumeTitle));
  const closeBtn = el('button', 'resume-close');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', c.resumeCancel);
  closeBtn.append(iconSvg('clear'));
  head.append(titleBlock, closeBtn);

  const body = el('div', 'resume-body');
  body.append(el('div', 'resume-ep-title', titleText));

  const progressRow = el('div', 'resume-progress-row');
  progressRow.append(el('span', 'resume-progress-label', c.resumeProgress(pct)));
  const barTrack = el('div', 'resume-progress-track');
  const barFill = el('div', 'resume-progress-fill');
  barFill.style.width = `${pct}%`;
  barTrack.append(barFill);
  body.append(progressRow, barTrack);

  if (bookmark.snippet) {
    const quote = el('p', 'resume-snippet');
    quote.textContent = bookmark.speaker
      ? `${bookmark.speaker}：「${bookmark.snippet}」`
      : `「${bookmark.snippet}」`;
    body.append(quote);
  }

  const actions = el('div', 'resume-actions');
  const restartBtn = el('button', 'resume-btn resume-btn--secondary', c.resumeRestart);
  restartBtn.type = 'button';
  const continueBtn = el('button', 'resume-btn resume-btn--primary');
  continueBtn.type = 'button';
  continueBtn.append(iconSvg('play'), el('span', undefined, c.resumeContinue));
  actions.append(restartBtn, continueBtn);

  card.append(head, body, actions);
  backdrop.append(card);

  const dismiss = () => {
    closeResumeModal();
    onCancel?.();
  };

  backdrop.addEventListener('click', ev => {
    if (ev.target === backdrop) dismiss();
  });
  closeBtn.addEventListener('click', dismiss);

  continueBtn.addEventListener('click', () => {
    closeResumeModal();
    launchEpisode(e, fullscreen, push, bookmark.eventUid);
  });

  restartBtn.addEventListener('click', () => {
    closeResumeModal();
    clearEpisodeBookmark(e.uid);
    bookmarks.delete(e.uid);
    launchEpisode(e, fullscreen, push);
  });

  const mountTarget = (document.fullscreenElement as HTMLElement | null) ?? root;
  mountTarget.append(backdrop);
  activeModal = backdrop;
  continueBtn.focus();
}

function openEpisode(
  e: SiteEpisode,
  fullscreen = false,
  push = true,
  onCancel?: () => void,
) {
  syncProgressFromStorage();
  const bookmark = getEpisodeBookmark(e.uid);
  if (bookmark) {
    showResumeModal(e, bookmark, fullscreen, push, onCancel);
    return;
  }
  launchEpisode(e, fullscreen, push);
}

function createEpisodeRow(
  e: SiteEpisode,
  indexLabel: string | null,
  options: {compact?: boolean; contextBadge?: string; gridMode?: boolean} = {},
): HTMLAnchorElement {
  const c = copy[prefs.ui];
  const card = el('a', options.gridMode ? 'story-card story-card--grid' : 'story-card');
  card.href = base + '?episode=' + e.uid;
  const isWatched = watchedUids.has(e.uid);
  const bookmark = bookmarks.get(e.uid);
  const bookmarkPct = bookmark ? formatBookmarkPercent(bookmark.progress) : 0;
  if (isWatched) card.classList.add('is-watched');
  if (bookmark) card.classList.add('is-in-progress');

  const primaryTitle = episodeTitle(e, prefs.ui);
  const secondary = episodeSecondaryTitle(e, prefs.ui, prefs.story);
  const voice = voiceAvailability(e);

  if (options.gridMode) {
    const cleanChapter = sanitizeDisplayText(e.chapterTitle);
    const topMeta = el('div', 'card-top');
    const eyebrowText =
      options.contextBadge ??
      (cleanChapter && cleanChapter !== primaryTitle
        ? cleanChapter
        : indexLabel !== null
          ? `#${indexLabel}`
          : '');
    if (eyebrowText) topMeta.append(el('span', 'card-eyebrow', eyebrowText));
    const badges = el('span', 'card-badges');
    if (voice === 'jpn') badges.append(el('span', 'pill pill--voice', c.voiceJpnOnly));
    else if (voice === 'kor') badges.append(el('span', 'pill pill--voice', c.voiceKorOnly));
    if (bookmark) badges.append(el('span', 'pill pill--progress', c.inProgressTag(bookmarkPct)));
    if (isWatched) badges.append(el('span', 'pill pill--watched', c.watchedTag));
    if (badges.childElementCount) topMeta.append(badges);

    const titleEl = el('strong', 'card-title', primaryTitle);
    const footRow = el('div', 'card-foot');
    footRow.append(el('small', 'card-uid', `#${e.uid}`));
    const playCue = el('span', 'play-cue');
    playCue.append(iconSvg('play'));
    footRow.append(playCue);

    if (topMeta.childElementCount) card.append(topMeta);
    card.append(titleEl);
    if (secondary) card.append(el('span', 'card-secondary', secondary));
    if (bookmark) {
      const bar = el('div', 'card-progress-bar');
      const fill = el('div', 'card-progress-fill');
      fill.style.width = `${bookmarkPct}%`;
      bar.append(fill);
      card.append(bar);
    }
    card.append(footRow);
  } else {
    if (indexLabel !== null) {
      const idx = el('span', 'ep-index');
      if (isWatched && !bookmark) {
        idx.append(iconSvg('check'));
        idx.title = c.watchedTag;
      } else {
        idx.textContent = indexLabel;
      }
      card.append(idx);
    }

    const body = el('div', 'ep-body');
    const titleLine = el('div', 'ep-title-line');
    titleLine.append(el('strong', 'ep-title', primaryTitle));
    if (options.contextBadge) {
      titleLine.append(el('span', 'pill pill--context', options.contextBadge));
    }
    body.append(titleLine);

    if (secondary) body.append(el('span', 'ep-secondary', secondary));

    const meta = el('div', 'ep-meta');
    meta.append(el('small', 'ep-uid', `#${e.uid}`));
    if (voice === 'jpn') meta.append(el('span', 'pill pill--voice', c.voiceJpnOnly));
    else if (voice === 'kor') meta.append(el('span', 'pill pill--voice', c.voiceKorOnly));
    if (bookmark) meta.append(el('span', 'pill pill--progress', c.inProgressTag(bookmarkPct)));
    if (isWatched) meta.append(el('span', 'pill pill--watched', c.watchedTag));
    body.append(meta);

    if (bookmark) {
      const bar = el('div', 'card-progress-bar');
      const fill = el('div', 'card-progress-fill');
      fill.style.width = `${bookmarkPct}%`;
      bar.append(fill);
      body.append(bar);
    }

    const arrow = el('span', 'play-cue');
    arrow.append(iconSvg('play'));

    card.append(body, arrow);
  }

  card.addEventListener('click', event => {
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openEpisode(e, true, true);
  });

  return card;
}

function renderRecentStrip() {
  const c = copy[prefs.ui];
  const items = recentUids
    .map(uid => episodeByUid.get(uid))
    .filter((e): e is SiteEpisode => Boolean(e));
  if (!items.length || searchInput.value.trim()) {
    recentStrip.hidden = true;
    recentStrip.replaceChildren();
    return;
  }
  recentStrip.hidden = false;
  recentStrip.replaceChildren();

  const barHead = el('div', 'recent-head');
  barHead.append(el('span', 'recent-label', c.recentHeading));
  const clearBtn = el('button', 'text-btn', c.clearRecent);
  clearBtn.type = 'button';
  clearBtn.addEventListener('click', () => {
    recentUids = [];
    clearRecentEpisodes();
    renderRecentStrip();
  });
  barHead.append(clearBtn);

  const rail = el('div', 'recent-rail');
  const frag = document.createDocumentFragment();
  for (const ep of items) {
    const chip = el('a', 'recent-chip');
    chip.href = base + '?episode=' + ep.uid;
    const ch = sanitizeDisplayText(ep.chapterTitle);
    const t = episodeTitle(ep, prefs.ui);
    const bm = bookmarks.get(ep.uid);
    const chipIcon = el('span', 'recent-play');
    chipIcon.append(iconSvg('play'));
    const textWrap = el('span', 'recent-text');
    textWrap.append(el('strong', undefined, t));
    const subParts: string[] = [];
    if (ch && ch !== t) subParts.push(ch);
    if (bm) subParts.push(`${formatBookmarkPercent(bm.progress)}%`);
    if (subParts.length) textWrap.append(el('small', undefined, subParts.join(' · ')));
    chip.append(chipIcon, textWrap);
    chip.addEventListener('click', event => {
      if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      openEpisode(ep, true, true);
    });
    frag.append(chip);
  }
  rail.append(frag);
  recentStrip.append(barHead, rail);
}

function renderCategoryTabs() {
  const frag = document.createDocumentFragment();
  for (const cat of categories) {
    const active = cat.category === activeCategoryId;
    const btn = el('button', active ? 'cat-tab is-active' : 'cat-tab');
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(active));
    btn.append(el('span', 'cat-tab-name', cat.title), el('span', 'cat-tab-count', String(cat.episodes.length)));
    btn.addEventListener('click', () => {
      if (activeCategoryId === cat.category && !searchInput.value.trim()) return;
      activeCategoryId = cat.category;
      chapterFilterText = '';
      if (searchInput.value.trim()) searchScope = 'category';
      persistViewState();
      renderCategoryTabs();
      renderWorkspace();
    });
    frag.append(btn);
  }
  categoryRail.replaceChildren(frag);
}

function renderSearchResults(query: string) {
  const c = copy[prefs.ui];
  const activeCat = getActiveCategory();
  const sourceCategories =
    searchScope === 'category' && activeCat ? [activeCat] : categories;
  const tokens = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);

  interface FlatMatch {
    cat: CategoryGroup;
    chapter: ChapterGroup;
    ep: SiteEpisode;
    epPos: number;
  }

  const allMatches: FlatMatch[] = [];
  for (const cat of sourceCategories) {
    for (const ch of cat.chapters) {
      for (let i = 0; i < ch.episodes.length; i++) {
        const ep = ch.episodes[i];
        const haystack = searchIndex.get(ep.uid) ?? '';
        if (tokens.every(t => haystack.includes(t))) {
          allMatches.push({cat, chapter: ch, ep, epPos: i});
        }
      }
    }
  }

  const totalMatches = allMatches.length;

  const bar = el('div', 'search-bar-summary');
  bar.append(el('div', 'search-summary-text', c.searchSummary(totalMatches, query)));
  const controls = el('div', 'search-scope-controls');
  if (activeCat) {
    const scopeAll = el('button', searchScope === 'all' ? 'scope-pill is-active' : 'scope-pill', c.searchScopeAll);
    scopeAll.type = 'button';
    scopeAll.addEventListener('click', () => {
      searchScope = 'all';
      renderWorkspace();
    });
    const scopeCat = el(
      'button',
      searchScope === 'category' ? 'scope-pill is-active' : 'scope-pill',
      `${c.searchScopeCategory} (${activeCat.title})`,
    );
    scopeCat.type = 'button';
    scopeCat.addEventListener('click', () => {
      searchScope = 'category';
      renderWorkspace();
    });
    controls.append(scopeAll, scopeCat);
  }
  const clearBtn = el('button', 'text-btn', c.searchClear);
  clearBtn.type = 'button';
  clearBtn.addEventListener('click', () => {
    searchInput.value = '';
    searchClearBtn.hidden = true;
    searchShortcut.hidden = false;
    renderWorkspace();
  });
  controls.append(clearBtn);
  bar.append(controls);
  workspace.append(bar);

  if (!totalMatches) {
    workspace.append(el('div', 'empty-state', c.empty));
    return;
  }

  const resultsContainer = el('div', 'search-results');
  const sectionLists = new Map<number, HTMLElement>();
  const categoryTotals = new Map<number, number>();
  for (const m of allMatches) {
    categoryTotals.set(m.cat.category, (categoryTotals.get(m.cat.category) ?? 0) + 1);
  }

  let renderedCount = 0;
  let loadMoreWrap: HTMLElement | undefined;

  const appendBatch = () => {
    const slice = allMatches.slice(renderedCount, renderedCount + SEARCH_PAGE_SIZE);
    renderedCount += slice.length;

    const batchFrags = new Map<HTMLElement, DocumentFragment>();
    const newSectionsFrag = document.createDocumentFragment();

    for (const {cat, chapter, ep, epPos} of slice) {
      let listEl = sectionLists.get(cat.category);
      if (!listEl) {
        const section = el('section', 'search-group');
        const groupHead = el('div', 'search-group-head');
        groupHead.append(
          el('h2', undefined, cat.title),
          el('span', 'count-pill', c.episodeCount(categoryTotals.get(cat.category) ?? 0)),
        );
        listEl = el('div', 'episode-list');
        section.append(groupHead, listEl);
        sectionLists.set(cat.category, listEl);
        newSectionsFrag.append(section);
      }
      let frag = batchFrags.get(listEl);
      if (!frag) {
        frag = document.createDocumentFragment();
        batchFrags.set(listEl, frag);
      }
      const idxLabel = chapter.episodes.length > 1 ? String(epPos + 1).padStart(2, '0') : null;
      const context = chapter.title !== episodeTitle(ep, prefs.ui) ? chapter.title : undefined;
      frag.append(createEpisodeRow(ep, idxLabel, {contextBadge: context}));
    }

    for (const [listEl, frag] of batchFrags) listEl.append(frag);
    if (newSectionsFrag.childNodes.length) resultsContainer.append(newSectionsFrag);

    loadMoreWrap?.remove();
    const remaining = totalMatches - renderedCount;
    if (remaining > 0) {
      loadMoreWrap = el('div', 'load-more-wrap');
      const moreBtn = el('button', 'load-more-btn', c.searchLoadMore(remaining));
      moreBtn.type = 'button';
      moreBtn.addEventListener('click', appendBatch);
      loadMoreWrap.append(moreBtn);
      resultsContainer.append(loadMoreWrap);
    } else {
      loadMoreWrap = undefined;
    }
  };

  appendBatch();
  workspace.append(resultsContainer);
}

function buildChapterStage(cat: CategoryGroup, activeChapter: ChapterGroup, activeChapterIdx: number): HTMLElement {
  const c = copy[prefs.ui];
  const stage = el('section', 'chapter-stage');
  const watchedCount = activeChapter.episodes.filter(ep => watchedUids.has(ep.uid)).length;

  let bookmarkedIdx = -1;
  let latestBookmarkAt = -1;
  activeChapter.episodes.forEach((ep, idx) => {
    const bm = bookmarks.get(ep.uid);
    if (bm && bm.updatedAt >= latestBookmarkAt) {
      latestBookmarkAt = bm.updatedAt;
      bookmarkedIdx = idx;
    }
  });

  const firstUnwatchedIdx = activeChapter.episodes.findIndex(ep => !watchedUids.has(ep.uid));
  let ctaEpisode = activeChapter.episodes[0];
  let ctaLabel = c.playFromStart;
  if (bookmarkedIdx >= 0) {
    ctaEpisode = activeChapter.episodes[bookmarkedIdx];
    const pct = formatBookmarkPercent(bookmarks.get(ctaEpisode.uid)!.progress);
    ctaLabel = c.continueEpisodeProgress(bookmarkedIdx + 1, pct);
  } else if (watchedCount > 0 && firstUnwatchedIdx > 0) {
    ctaEpisode = activeChapter.episodes[firstUnwatchedIdx];
    ctaLabel = c.continueEpisode(firstUnwatchedIdx + 1);
  }

  const hero = el('div', 'chapter-hero');
  const heroInfo = el('div', 'chapter-hero-info');
  const eyebrowParts = [cat.title];
  if (cat.category === 101) eyebrowParts.push(c.chapterLabel(activeChapterIdx + 1));
  heroInfo.append(el('span', 'chapter-eyebrow', eyebrowParts.join(' · ')));
  heroInfo.append(el('h2', 'chapter-heading', activeChapter.title));

  const heroStats = el('div', 'chapter-stats');
  heroStats.append(el('span', undefined, c.episodeCount(activeChapter.episodes.length)));
  if (watchedCount > 0) {
    heroStats.append(
      el('span', 'dot', '·'),
      el('span', 'watched-stat', c.watchedProgress(watchedCount, activeChapter.episodes.length)),
    );
  }
  heroInfo.append(heroStats);

  if (watchedCount > 0) {
    const track = el('div', 'progress-track');
    const fill = el('div', 'progress-fill');
    fill.style.width = `${Math.round((watchedCount / activeChapter.episodes.length) * 100)}%`;
    track.append(fill);
    heroInfo.append(track);
  }

  const cta = el('a', 'primary-play-btn');
  cta.href = base + '?episode=' + ctaEpisode.uid;
  cta.append(iconSvg('play'), el('span', undefined, ctaLabel));
  cta.addEventListener('click', event => {
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openEpisode(ctaEpisode, true, true);
  });

  hero.append(heroInfo, cta);

  const listEl = el('div', 'episode-list');
  const frag = document.createDocumentFragment();
  activeChapter.episodes.forEach((ep, idx) => {
    frag.append(createEpisodeRow(ep, String(idx + 1).padStart(2, '0')));
  });
  listEl.append(frag);

  stage.append(hero, listEl);
  return stage;
}

function renderChapterWorkspace(cat: CategoryGroup) {
  const c = copy[prefs.ui];
  const initialChapter = getActiveChapter(cat);
  if (!initialChapter) {
    workspace.append(el('div', 'empty-state', c.empty));
    return;
  }

  let currentChapter = initialChapter;
  let currentChapterIdx = cat.chapters.findIndex(ch => ch.id === currentChapter.id);
  const split = el('div', 'master-detail');
  const railButtons = new Map<string, HTMLButtonElement>();
  let stageRef: HTMLElement;

  // --- Mobile Chapter Switcher ---
  const mobileBar = el('div', 'mobile-chapter-bar');
  const prevChBtn = el('button', 'icon-btn');
  prevChBtn.type = 'button';
  prevChBtn.setAttribute('aria-label', c.prevChapter);
  prevChBtn.append(iconSvg('prev'));

  const mobileSelect = el('select', 'mobile-chapter-select');
  mobileSelect.setAttribute('aria-label', cat.category === 104 ? c.charactersHeading : c.chaptersHeading);
  const optFrag = document.createDocumentFragment();
  cat.chapters.forEach((ch, idx) => {
    const opt = el('option');
    opt.value = ch.id;
    const prefix = cat.category === 101 ? `${String(idx + 1).padStart(2, '0')} · ` : '';
    opt.textContent = `${prefix}${ch.title} (${ch.episodes.length})`;
    optFrag.append(opt);
  });
  mobileSelect.append(optFrag);

  const nextChBtn = el('button', 'icon-btn');
  nextChBtn.type = 'button';
  nextChBtn.setAttribute('aria-label', c.nextChapter);
  nextChBtn.append(iconSvg('next'));

  const selectChapter = (chapterId: string) => {
    const nextIdx = cat.chapters.findIndex(ch => ch.id === chapterId);
    if (nextIdx < 0 || cat.chapters[nextIdx].id === currentChapter.id) return;
    const prevBtn = railButtons.get(currentChapter.id);
    if (prevBtn) {
      prevBtn.classList.remove('is-active');
      prevBtn.setAttribute('aria-current', 'false');
    }
    currentChapter = cat.chapters[nextIdx];
    currentChapterIdx = nextIdx;
    selectedChapterByCategory.set(cat.category, currentChapter.id);
    persistViewState();

    const nextBtn = railButtons.get(currentChapter.id);
    if (nextBtn) {
      nextBtn.classList.add('is-active');
      nextBtn.setAttribute('aria-current', 'true');
    }
    mobileSelect.value = currentChapter.id;
    prevChBtn.disabled = currentChapterIdx <= 0;
    nextChBtn.disabled = currentChapterIdx >= cat.chapters.length - 1;

    const nextStage = buildChapterStage(cat, currentChapter, currentChapterIdx);
    stageRef.replaceWith(nextStage);
    stageRef = nextStage;
  };

  prevChBtn.disabled = currentChapterIdx <= 0;
  nextChBtn.disabled = currentChapterIdx >= cat.chapters.length - 1;
  mobileSelect.value = currentChapter.id;

  prevChBtn.addEventListener('click', () => {
    const prev = cat.chapters[currentChapterIdx - 1];
    if (prev) selectChapter(prev.id);
  });
  mobileSelect.addEventListener('change', () => selectChapter(mobileSelect.value));
  nextChBtn.addEventListener('click', () => {
    const next = cat.chapters[currentChapterIdx + 1];
    if (next) selectChapter(next.id);
  });

  mobileBar.append(prevChBtn, mobileSelect, nextChBtn);

  // --- Desktop Left Chapter Rail ---
  const rail = el('aside', 'chapter-rail');
  const railHead = el('div', 'rail-head');
  railHead.append(
    el('span', 'rail-title', cat.category === 104 ? c.charactersHeading : c.chaptersHeading),
    el('span', 'count-pill', c.chapterCount(cat.chapters.length)),
  );
  rail.append(railHead);

  const railList = el('div', 'chapter-list');

  const renderRailItems = () => {
    railButtons.clear();
    const filterQ = chapterFilterText.trim().toLocaleLowerCase();
    const visible = cat.chapters
      .map((ch, idx) => ({ch, idx}))
      .filter(({ch}) => !filterQ || ch.title.toLocaleLowerCase().includes(filterQ) || String(ch.chapterUid).includes(filterQ));

    if (!visible.length) {
      railList.replaceChildren(el('div', 'rail-empty', c.emptyChapterFilter));
      return;
    }

    const frag = document.createDocumentFragment();
    for (const {ch, idx} of visible) {
      const isSelected = ch.id === currentChapter.id;
      const done = ch.episodes.filter(ep => watchedUids.has(ep.uid)).length;
      const hasInProgress = ch.episodes.some(ep => bookmarks.has(ep.uid));
      const btn = el('button', isSelected ? 'chapter-item is-active' : 'chapter-item');
      btn.type = 'button';
      btn.setAttribute('aria-current', isSelected ? 'true' : 'false');

      const left = el('div', 'chapter-item-main');
      if (cat.category === 101) {
        left.append(el('span', 'chapter-num', String(idx + 1).padStart(2, '0')));
      }
      left.append(el('span', 'chapter-name', ch.title));

      const rightClass =
        done > 0 || hasInProgress ? 'chapter-count has-progress' : 'chapter-count';
      const rightText = done > 0 ? `${done}/${ch.episodes.length}` : String(ch.episodes.length);
      btn.append(left, el('span', rightClass, rightText));
      btn.addEventListener('click', () => selectChapter(ch.id));
      railButtons.set(ch.id, btn);
      frag.append(btn);
    }
    railList.replaceChildren(frag);
  };

  if (cat.chapters.length > 12) {
    const filterInput = el('input', 'rail-filter');
    filterInput.type = 'search';
    filterInput.placeholder = c.chapterFilter;
    filterInput.setAttribute('aria-label', c.chapterFilter);
    filterInput.value = chapterFilterText;
    filterInput.addEventListener('input', () => {
      chapterFilterText = filterInput.value;
      if (railFilterTimer !== undefined) window.clearTimeout(railFilterTimer);
      railFilterTimer = window.setTimeout(() => {
        railFilterTimer = undefined;
        renderRailItems();
      }, 60);
    });
    rail.append(filterInput);
  }

  renderRailItems();
  rail.append(railList);

  stageRef = buildChapterStage(cat, currentChapter, currentChapterIdx);
  split.append(mobileBar, rail, stageRef);
  workspace.append(split);
}

function renderGridWorkspace(cat: CategoryGroup) {
  const c = copy[prefs.ui];
  const watchedCount = cat.episodes.filter(ep => watchedUids.has(ep.uid)).length;

  const head = el('div', 'grid-header');
  const headInfo = el('div', 'grid-header-info');
  headInfo.append(el('h2', 'chapter-heading', cat.title));
  const stats = el('div', 'chapter-stats');
  stats.append(el('span', undefined, c.episodeCount(cat.episodes.length)));
  if (watchedCount > 0) {
    stats.append(el('span', 'dot', '·'), el('span', 'watched-stat', c.watchedProgress(watchedCount, cat.episodes.length)));
  }
  headInfo.append(stats);
  head.append(headInfo);

  const grid = el('div', 'story-grid');
  const frag = document.createDocumentFragment();
  cat.episodes.forEach((ep, idx) => {
    frag.append(createEpisodeRow(ep, String(idx + 1).padStart(2, '0'), {gridMode: true}));
  });
  grid.append(frag);

  workspace.append(head, grid);
}

function renderWorkspace() {
  const c = copy[prefs.ui];
  workspace.replaceChildren();
  renderRecentStrip();

  if (!catalog) {
    statusLine.hidden = false;
    statusLine.textContent = c.loading;
    return;
  }

  statusLine.hidden = true;
  statusLine.textContent = '';

  const query = searchInput.value.trim();
  if (query) {
    renderSearchResults(query);
    return;
  }

  const activeCat = getActiveCategory();
  if (!activeCat) {
    workspace.append(el('div', 'empty-state', c.empty));
    return;
  }

  if (activeCat.layout === 'grid') renderGridWorkspace(activeCat);
  else renderChapterWorkspace(activeCat);
}

function render() {
  const c = copy[prefs.ui];
  document.documentElement.lang = prefs.ui;
  document.title = `Trickcal · ${c.title}`;
  heading.textContent = c.title;
  brandSub.textContent = c.subtitle;
  totalBadge.textContent = catalog ? c.totalBadge(catalog.episodes.length) : '';
  totalBadge.hidden = !catalog;
  searchInput.placeholder = c.search;
  searchInput.setAttribute('aria-label', c.search);
  searchClearBtn.setAttribute('aria-label', c.searchClear);

  for (const s of selectors) {
    const kind = s.dataset.kind as keyof LanguagePreferences;
    s.value = prefs[kind];
    s.previousElementSibling!.textContent = c[kind];
  }
  updateProfileButton();

  renderCategoryTabs();
  renderWorkspace();
}

function updateReplayToolbar(bar: HTMLElement, e: SiteEpisode) {
  const c = copy[prefs.ui];
  const navInfo = adjacentEpisodes(categories, e.uid);
  bar.replaceChildren();

  const back = el('a', 'toolbar-btn');
  back.href = base;
  back.append(iconSvg('back'), el('span', 'btn-text', c.back));
  back.addEventListener('click', event => {
    event.preventDefault();
    history.pushState({}, '', base);
    showDirectory();
  });

  const meta = el('span', 'replay-meta');
  const titleText = episodeTitle(e, prefs.ui);
  const chText = sanitizeDisplayText(e.chapterTitle);
  meta.textContent = chText && chText !== titleText ? `${chText} · ${titleText}` : titleText;
  meta.title = meta.textContent;

  bar.append(back, meta);

  if (navInfo && (navInfo.prev || navInfo.next)) {
    const stepGroup = el('div', 'toolbar-step-group');
    const prevBtn = el('button', 'toolbar-btn');
    prevBtn.type = 'button';
    prevBtn.dataset.action = 'prev';
    prevBtn.disabled = !navInfo.prev;
    prevBtn.append(iconSvg('prev'), el('span', 'btn-text', c.prevEpisode));
    if (navInfo.prev) {
      prevBtn.title = episodeTitle(navInfo.prev, prefs.ui);
      prevBtn.addEventListener('click', () => openEpisode(navInfo.prev!, Boolean(document.fullscreenElement), true));
    }

    const nextBtn = el('button', 'toolbar-btn');
    nextBtn.type = 'button';
    nextBtn.dataset.action = 'next';
    nextBtn.disabled = !navInfo.next;
    nextBtn.append(el('span', 'btn-text', c.nextEpisode), iconSvg('next'));
    if (navInfo.next) {
      nextBtn.title = episodeTitle(navInfo.next, prefs.ui);
      nextBtn.addEventListener('click', () => openEpisode(navInfo.next!, Boolean(document.fullscreenElement), true));
    }

    stepGroup.append(prevBtn, nextBtn);
    bar.append(stepGroup);
  }

  const full = el('button', 'toolbar-btn');
  full.type = 'button';
  full.dataset.action = 'fullscreen';
  full.append(iconSvg('full'), el('span', 'btn-text', document.fullscreenElement ? c.exitFull : c.full));
  full.addEventListener('click', () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void playerHost.requestFullscreen?.().catch(() => {});
  });
  fullBtnRef = full;
  bar.append(full);
  return back;
}

function showReplay(e: SiteEpisode, fullscreen = false, resumeEventUid?: number) {
  const selected = selectPlayback(e, prefs);
  currentEpisodeUid = e.uid;
  recentUids = recordRecentEpisode(e.uid);

  directory.hidden = true;
  playerHost.hidden = false;
  playerHost.replaceChildren();
  document.body.classList.add('playing');

  const bar = el('nav', 'replay-toolbar');
  toolbarBarRef = bar;
  const back = updateReplayToolbar(bar, e);

  const titleText = episodeTitle(e, prefs.ui);
  frame = el('iframe');
  frame.title = titleText;
  frame.allow = 'autoplay; fullscreen';
  frame.setAttribute('allowfullscreen', '');
  frame.src = playerURL(
    base,
    e,
    selected,
    {
      ...(resumeEventUid ? {eventUid: resumeEventUid, resume: true} : {}),
      playerName: readStoredPlayerName(),
    },
  );

  playerHost.append(frame, bar);
  back.focus();
  if (fullscreen) void playerHost.requestFullscreen?.().catch(() => {});
}

function showDirectory() {
  closeResumeModal();
  frame?.remove();
  frame = undefined;
  fullBtnRef = undefined;
  toolbarBarRef = undefined;
  playerHost.replaceChildren();
  playerHost.hidden = true;
  directory.hidden = false;
  document.body.classList.remove('playing');

  const exiting = document.fullscreenElement
    ? document.exitFullscreen().catch(() => {})
    : Promise.resolve();

  try {
    const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (saved) prefs = new LanguageSettings(saved).value;
  } catch {
    // Keep current prefs.
  }

  syncProgressFromStorage();

  // Sync active category & chapter to the episode just watched so the user returns right where they were!
  if (currentEpisodeUid !== null) {
    const lastEp = episodeByUid.get(currentEpisodeUid);
    if (lastEp) {
      const cat = categories.find(catItem => catItem.category === Number(lastEp.category));
      if (cat) {
        activeCategoryId = cat.category;
        const ch = cat.chapters.find(chItem => chItem.episodes.some(ep => ep.uid === lastEp.uid));
        if (ch) selectedChapterByCategory.set(cat.category, ch.id);
        persistViewState();
      }
    }
    currentEpisodeUid = null;
  }

  if (modelUiLang !== prefs.ui) rebuildModel();
  render();

  const href = lastFocusHref;
  void exiting.then(() => {
    if (href && playerHost.hidden) {
      [...workspace.querySelectorAll<HTMLAnchorElement>('.story-card')]
        .find(a => a.getAttribute('href') === href)
        ?.focus();
    }
  });
}

function route() {
  closeResumeModal();
  const raw = new URLSearchParams(location.search).get('episode');
  if (raw) {
    const e = catalog?.episodes.find(item => String(item.uid) === raw);
    if (e) {
      openEpisode(e, false, false, () => {
        history.replaceState({}, '', base);
        showDirectory();
      });
    } else {
      showDirectory();
      statusLine.hidden = false;
      statusLine.textContent = copy[prefs.ui].empty;
    }
  } else {
    showDirectory();
  }
}

window.addEventListener('popstate', route);

async function load() {
  try {
    const response = await fetch(base + 'data/test-catalog.json', {cache: 'no-cache'});
    if (!response.ok) throw Error(String(response.status));
    const value = await response.json();
    if (
      value.version !== 1 ||
      !Array.isArray(value.episodes) ||
      !value.episodes.every(
        (e: SiteEpisode) => Number.isSafeInteger(e.uid) && e.uid > 0 && e.languages?.length,
      )
    ) {
      throw Error('Invalid catalog');
    }
    catalog = {...value, episodes: storyDirectoryEpisodes(value.episodes)};
    rebuildModel();
    render();
    const hasEpisodeParam = Boolean(new URLSearchParams(location.search).get('episode'));
    if (!hasPromptedPlayerName()) {
      if (hasEpisodeParam) {
        showProfileModal({onboarding: true, onDone: route});
      } else {
        route();
        showProfileModal({onboarding: true});
      }
    } else {
      route();
    }
  } catch (error) {
    statusLine.hidden = false;
    statusLine.textContent = copy[prefs.ui].fail;
    const retryBtn = el('button', 'retry-btn', copy[prefs.ui].retry);
    retryBtn.type = 'button';
    retryBtn.onclick = () => {
      retryBtn.remove();
      void load();
    };
    statusLine.append(' ', retryBtn);
    console.error(error);
  }
}

render();
void load();
