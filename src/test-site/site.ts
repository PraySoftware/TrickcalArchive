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
  adjacentEpisodes,
  browserPreferences,
  buildDirectoryModel,
  episodeSecondaryTitle,
  episodeTitle,
  matchesSearch,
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

const RECENT_STORAGE_KEY = 'trickcal.story-directory.recent.v1';
const WATCHED_STORAGE_KEY = 'trickcal.story-directory.watched.v1';
const STATE_STORAGE_KEY = 'trickcal.story-directory.view.v1';
const MAX_RECENT = 6;

const root = document.querySelector<HTMLDivElement>('#site')!;
const base = import.meta.env.BASE_URL;

interface CopyPack {
  title: string;
  subtitle: string;
  search: string;
  searchClear: string;
  searchScopeAll: string;
  searchScopeCategory: string;
  searchSummary: (n: number, query: string) => string;
  chapterFilter: string;
  chaptersHeading: string;
  charactersHeading: string;
  chapterCount: (n: number) => string;
  episodeCount: (n: number) => string;
  totalBadge: (n: number) => string;
  watchedProgress: (done: number, total: number) => string;
  watchedTag: string;
  playFromStart: string;
  continueEpisode: (n: number) => string;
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
    chapterFilter: '筛选章节或角色…',
    chaptersHeading: '章节列表',
    charactersHeading: '使徒列表',
    chapterCount: n => `${n} 组`,
    episodeCount: n => `${n} 话`,
    totalBadge: n => `共 ${n} 话`,
    watchedProgress: (done, total) => `已看 ${done} / ${total}`,
    watchedTag: '已看',
    playFromStart: '从第 1 话播放',
    continueEpisode: n => `继续第 ${n} 话`,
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
  },
  'zh-TW': {
    title: '劇情目錄',
    subtitle: 'Trickcal Story Archive',
    search: '搜尋劇情、章節、角色或 UID…',
    searchClear: '清除搜尋',
    searchScopeAll: '全部分類',
    searchScopeCategory: '目前分類',
    searchSummary: (n, q) => `搜尋「${q}」 · 共 ${n} 筆結果`,
    chapterFilter: '篩選章節或角色…',
    chaptersHeading: '章節列表',
    charactersHeading: '使徒列表',
    chapterCount: n => `${n} 組`,
    episodeCount: n => `${n} 話`,
    totalBadge: n => `共 ${n} 話`,
    watchedProgress: (done, total) => `已看 ${done} / ${total}`,
    watchedTag: '已看',
    playFromStart: '從第 1 話播放',
    continueEpisode: n => `繼續第 ${n} 話`,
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
  },
  en: {
    title: 'Story Archive',
    subtitle: 'Trickcal Storyteller',
    search: 'Search title, chapter, hero, or UID…',
    searchClear: 'Clear search',
    searchScopeAll: 'All categories',
    searchScopeCategory: 'This category',
    searchSummary: (n, q) => `${n} results for "${q}"`,
    chapterFilter: 'Filter chapters or heroes…',
    chaptersHeading: 'Chapters',
    charactersHeading: 'Apostles',
    chapterCount: n => `${n}`,
    episodeCount: n => `${n} ep${n === 1 ? '' : 's'}`,
    totalBadge: n => `${n} episodes`,
    watchedProgress: (done, total) => `${done} / ${total} watched`,
    watchedTag: 'Watched',
    playFromStart: 'Play from Ep. 1',
    continueEpisode: n => `Continue Ep. ${n}`,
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
  },
  ja: {
    title: 'ストーリー一覧',
    subtitle: 'Trickcal Story Archive',
    search: 'タイトル・章・使徒・UIDを検索…',
    searchClear: '検索をクリア',
    searchScopeAll: 'すべて',
    searchScopeCategory: '現在のカテゴリ',
    searchSummary: (n, q) => `「${q}」の検索結果 · ${n} 件`,
    chapterFilter: '章・使徒を絞り込み…',
    chaptersHeading: 'チャプター',
    charactersHeading: '使徒一覧',
    chapterCount: n => `${n} 件`,
    episodeCount: n => `${n} 話`,
    totalBadge: n => `全 ${n} 話`,
    watchedProgress: (done, total) => `視聴済み ${done} / ${total}`,
    watchedTag: '視聴済み',
    playFromStart: '第 1 話から再生',
    continueEpisode: n => `第 ${n} 話から続ける`,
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
  },
};

let catalog: SiteCatalog | undefined;
let categories: CategoryGroup[] = [];
let episodeByUid = new Map<number, SiteEpisode>();
let activeCategoryId: number | null = null;
const selectedChapterByCategory = new Map<number, string>();
let chapterFilterText = '';
let searchScope: 'all' | 'category' = 'all';
let recentUids: number[] = readNumberList(RECENT_STORAGE_KEY);
let watchedUids = new Set<number>(readNumberList(WATCHED_STORAGE_KEY));

let frame: HTMLIFrameElement | undefined;
let currentEpisodeUid: number | null = null;
let lastFocusHref: string | null = null;
let fullBtnRef: HTMLButtonElement | undefined;

let prefs: LanguagePreferences;
try {
  const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY);
  prefs = stored ? new LanguageSettings(stored).value : browserPreferences(navigator.languages);
} catch {
  prefs = browserPreferences(navigator.languages);
}

restoreViewState();

function readNumberList(key: string): number[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((v): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0)
      : [];
  } catch {
    return [];
  }
}

function writeStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore private-mode storage quota errors.
  }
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

function recordWatched(uid: number) {
  watchedUids.add(uid);
  recentUids = [uid, ...recentUids.filter(id => id !== uid)].slice(0, MAX_RECENT);
  writeStorage(WATCHED_STORAGE_KEY, [...watchedUids]);
  writeStorage(RECENT_STORAGE_KEY, recentUids);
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

function iconSvg(kind: 'book' | 'search' | 'clear' | 'play' | 'check' | 'back' | 'prev' | 'next' | 'full'): SVGSVGElement {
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
  }
  return svg;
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
    rebuildModel();
    render();
  });
  label.append(span, select);
  selectors.push(select);
  languageBar.append(label);
}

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
  renderWorkspace();
});

searchClearBtn.addEventListener('click', () => {
  searchInput.value = '';
  searchClearBtn.hidden = true;
  searchShortcut.hidden = false;
  searchInput.focus();
  renderWorkspace();
});

window.addEventListener('keydown', event => {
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

function rebuildModel() {
  if (!catalog) {
    categories = [];
    episodeByUid = new Map();
    return;
  }
  categories = buildDirectoryModel(catalog.episodes, prefs.ui);
  episodeByUid = new Map(catalog.episodes.map(e => [e.uid, e]));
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

function openEpisode(e: SiteEpisode, fullscreen = false, push = true) {
  const href = base + '?episode=' + e.uid;
  lastFocusHref = href;
  if (push) history.pushState({}, '', href);
  else history.replaceState({}, '', href);
  showReplay(e, fullscreen);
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
  if (isWatched) card.classList.add('is-watched');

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
    card.append(footRow);
  } else {
    if (indexLabel !== null) {
      const idx = el('span', 'ep-index');
      if (isWatched) {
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
    if (isWatched) meta.append(el('span', 'pill pill--watched', c.watchedTag));
    body.append(meta);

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
    writeStorage(RECENT_STORAGE_KEY, []);
    renderRecentStrip();
  });
  barHead.append(clearBtn);

  const rail = el('div', 'recent-rail');
  for (const ep of items) {
    const chip = el('a', 'recent-chip');
    chip.href = base + '?episode=' + ep.uid;
    const ch = sanitizeDisplayText(ep.chapterTitle);
    const t = episodeTitle(ep, prefs.ui);
    const chipIcon = el('span', 'recent-play');
    chipIcon.append(iconSvg('play'));
    const textWrap = el('span', 'recent-text');
    textWrap.append(el('strong', undefined, t));
    if (ch && ch !== t) textWrap.append(el('small', undefined, ch));
    chip.append(chipIcon, textWrap);
    chip.addEventListener('click', event => {
      if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      openEpisode(ep, true, true);
    });
    rail.append(chip);
  }
  recentStrip.append(barHead, rail);
}

function renderCategoryTabs() {
  categoryRail.replaceChildren();
  for (const cat of categories) {
    const active = cat.category === activeCategoryId;
    const btn = el('button', active ? 'cat-tab is-active' : 'cat-tab');
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(active));
    btn.append(el('span', 'cat-tab-name', cat.title), el('span', 'cat-tab-count', String(cat.episodes.length)));
    btn.addEventListener('click', () => {
      activeCategoryId = cat.category;
      chapterFilterText = '';
      if (searchInput.value.trim()) searchScope = 'category';
      persistViewState();
      renderCategoryTabs();
      renderWorkspace();
    });
    categoryRail.append(btn);
  }
}

function renderSearchResults(query: string) {
  const c = copy[prefs.ui];
  const activeCat = getActiveCategory();
  const sourceCategories =
    searchScope === 'category' && activeCat ? [activeCat] : categories;

  const matchedGroups: {cat: CategoryGroup; chapters: {chapter: ChapterGroup; episodes: SiteEpisode[]}[]}[] = [];
  let totalMatches = 0;

  for (const cat of sourceCategories) {
    const matchedChapters: {chapter: ChapterGroup; episodes: SiteEpisode[]}[] = [];
    for (const ch of cat.chapters) {
      const eps = ch.episodes.filter(e => matchesSearch(e, query, prefs.ui));
      if (eps.length) {
        matchedChapters.push({chapter: ch, episodes: eps});
        totalMatches += eps.length;
      }
    }
    if (matchedChapters.length) matchedGroups.push({cat, chapters: matchedChapters});
  }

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
  for (const group of matchedGroups) {
    const section = el('section', 'search-group');
    const groupHead = el('div', 'search-group-head');
    const count = group.chapters.reduce((sum, item) => sum + item.episodes.length, 0);
    groupHead.append(el('h2', undefined, group.cat.title), el('span', 'count-pill', c.episodeCount(count)));
    section.append(groupHead);

    const listEl = el('div', 'episode-list');
    for (const {chapter, episodes} of group.chapters) {
      for (const ep of episodes) {
        const epPos = chapter.episodes.findIndex(x => x.uid === ep.uid);
        const idxLabel = chapter.episodes.length > 1 ? String(epPos + 1).padStart(2, '0') : null;
        const context = chapter.title !== episodeTitle(ep, prefs.ui) ? chapter.title : undefined;
        listEl.append(createEpisodeRow(ep, idxLabel, {contextBadge: context}));
      }
    }
    section.append(listEl);
    resultsContainer.append(section);
  }
  workspace.append(resultsContainer);
}

function renderChapterWorkspace(cat: CategoryGroup) {
  const c = copy[prefs.ui];
  const activeChapter = getActiveChapter(cat);
  if (!activeChapter) {
    workspace.append(el('div', 'empty-state', c.empty));
    return;
  }

  const activeChapterIdx = cat.chapters.findIndex(ch => ch.id === activeChapter.id);
  const split = el('div', 'master-detail');

  // --- Mobile Chapter Switcher ---
  const mobileBar = el('div', 'mobile-chapter-bar');
  const prevChBtn = el('button', 'icon-btn');
  prevChBtn.type = 'button';
  prevChBtn.disabled = activeChapterIdx <= 0;
  prevChBtn.setAttribute('aria-label', c.prevChapter);
  prevChBtn.append(iconSvg('prev'));
  prevChBtn.addEventListener('click', () => {
    const prev = cat.chapters[activeChapterIdx - 1];
    if (!prev) return;
    selectedChapterByCategory.set(cat.category, prev.id);
    persistViewState();
    renderWorkspace();
  });

  const mobileSelect = el('select', 'mobile-chapter-select');
  mobileSelect.setAttribute('aria-label', cat.category === 104 ? c.charactersHeading : c.chaptersHeading);
  cat.chapters.forEach((ch, idx) => {
    const opt = el('option');
    opt.value = ch.id;
    const prefix = cat.category === 101 ? `${String(idx + 1).padStart(2, '0')} · ` : '';
    opt.textContent = `${prefix}${ch.title} (${ch.episodes.length})`;
    mobileSelect.append(opt);
  });
  mobileSelect.value = activeChapter.id;
  mobileSelect.addEventListener('change', () => {
    selectedChapterByCategory.set(cat.category, mobileSelect.value);
    persistViewState();
    renderWorkspace();
  });

  const nextChBtn = el('button', 'icon-btn');
  nextChBtn.type = 'button';
  nextChBtn.disabled = activeChapterIdx >= cat.chapters.length - 1;
  nextChBtn.setAttribute('aria-label', c.nextChapter);
  nextChBtn.append(iconSvg('next'));
  nextChBtn.addEventListener('click', () => {
    const next = cat.chapters[activeChapterIdx + 1];
    if (!next) return;
    selectedChapterByCategory.set(cat.category, next.id);
    persistViewState();
    renderWorkspace();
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
    railList.replaceChildren();
    const filterQ = chapterFilterText.trim().toLocaleLowerCase();
    const visible = cat.chapters
      .map((ch, idx) => ({ch, idx}))
      .filter(({ch}) => !filterQ || ch.title.toLocaleLowerCase().includes(filterQ) || String(ch.chapterUid).includes(filterQ));

    if (!visible.length) {
      railList.append(el('div', 'rail-empty', c.emptyChapterFilter));
      return;
    }

    for (const {ch, idx} of visible) {
      const isSelected = ch.id === activeChapter.id;
      const done = ch.episodes.filter(ep => watchedUids.has(ep.uid)).length;
      const btn = el('button', isSelected ? 'chapter-item is-active' : 'chapter-item');
      btn.type = 'button';
      btn.setAttribute('aria-current', isSelected ? 'true' : 'false');

      const left = el('div', 'chapter-item-main');
      if (cat.category === 101) {
        left.append(el('span', 'chapter-num', String(idx + 1).padStart(2, '0')));
      }
      left.append(el('span', 'chapter-name', ch.title));

      const right = el(
        'span',
        done > 0 ? 'chapter-count has-progress' : 'chapter-count',
        done > 0 ? `${done}/${ch.episodes.length}` : String(ch.episodes.length),
      );
      btn.append(left, right);
      btn.addEventListener('click', () => {
        selectedChapterByCategory.set(cat.category, ch.id);
        persistViewState();
        renderWorkspace();
      });
      railList.append(btn);
    }
  };

  if (cat.chapters.length > 12) {
    const filterInput = el('input', 'rail-filter');
    filterInput.type = 'search';
    filterInput.placeholder = c.chapterFilter;
    filterInput.setAttribute('aria-label', c.chapterFilter);
    filterInput.value = chapterFilterText;
    filterInput.addEventListener('input', () => {
      chapterFilterText = filterInput.value;
      renderRailItems();
    });
    rail.append(filterInput);
  }

  renderRailItems();
  rail.append(railList);

  // --- Right Detail Stage ---
  const stage = el('section', 'chapter-stage');
  const watchedCount = activeChapter.episodes.filter(ep => watchedUids.has(ep.uid)).length;
  const firstUnwatchedIdx = activeChapter.episodes.findIndex(ep => !watchedUids.has(ep.uid));
  const ctaEpisode =
    watchedCount > 0 && firstUnwatchedIdx > 0
      ? activeChapter.episodes[firstUnwatchedIdx]
      : activeChapter.episodes[0];
  const ctaLabel =
    watchedCount > 0 && firstUnwatchedIdx > 0
      ? c.continueEpisode(firstUnwatchedIdx + 1)
      : c.playFromStart;

  const hero = el('div', 'chapter-hero');
  const heroInfo = el('div', 'chapter-hero-info');
  const eyebrowParts = [cat.title];
  if (cat.category === 101) eyebrowParts.push(c.chapterLabel(activeChapterIdx + 1));
  heroInfo.append(el('span', 'chapter-eyebrow', eyebrowParts.join(' · ')));
  heroInfo.append(el('h2', 'chapter-heading', activeChapter.title));

  const heroStats = el('div', 'chapter-stats');
  heroStats.append(el('span', undefined, c.episodeCount(activeChapter.episodes.length)));
  if (watchedCount > 0) {
    heroStats.append(el('span', 'dot', '·'), el('span', 'watched-stat', c.watchedProgress(watchedCount, activeChapter.episodes.length)));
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
  activeChapter.episodes.forEach((ep, idx) => {
    listEl.append(createEpisodeRow(ep, String(idx + 1).padStart(2, '0')));
  });

  stage.append(hero, listEl);
  split.append(mobileBar, rail, stage);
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
  cat.episodes.forEach((ep, idx) => {
    grid.append(createEpisodeRow(ep, String(idx + 1).padStart(2, '0'), {gridMode: true}));
  });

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

  renderCategoryTabs();
  renderWorkspace();
}

function showReplay(e: SiteEpisode, fullscreen = false) {
  const selected = selectPlayback(e, prefs);
  const c = copy[prefs.ui];
  currentEpisodeUid = e.uid;
  recordWatched(e.uid);

  directory.hidden = true;
  playerHost.hidden = false;
  playerHost.replaceChildren();
  document.body.classList.add('playing');

  const navInfo = adjacentEpisodes(categories, e.uid);
  const bar = el('nav', 'replay-toolbar');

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

  frame = el('iframe');
  frame.title = titleText;
  frame.allow = 'autoplay; fullscreen';
  frame.setAttribute('allowfullscreen', '');
  frame.src = playerURL(base, e, selected);

  playerHost.append(frame, bar);
  back.focus();
  if (fullscreen) void playerHost.requestFullscreen?.().catch(() => {});
}

function showDirectory() {
  frame?.remove();
  frame = undefined;
  fullBtnRef = undefined;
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

  rebuildModel();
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
  const raw = new URLSearchParams(location.search).get('episode');
  if (raw) {
    const e = catalog?.episodes.find(item => String(item.uid) === raw);
    if (e) {
      showReplay(e);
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
    route();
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
