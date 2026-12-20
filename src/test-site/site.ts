import '../compat.ts';
import './site.css';
import {LANGUAGE_STORAGE_KEY, LanguageSettings, type LanguagePreferences, type TextLanguage, type VoiceLanguage} from '../engine/languages.ts';
import {
  clearEpisodeBookmark,
  getEpisodeBookmark,
  markEpisodeCompleted,
  readBookmarks,
  readRecentEpisodes,
  readWatchedEpisodes,
  recordRecentEpisode,
  type EpisodeBookmark,
} from '../engine/bookmarks.ts';
import {
  MAX_PLAYER_NAME_LENGTH,
  defaultPlayerName,
  hasPromptedPlayerName,
  markPlayerNamePrompted,
  readStoredPlayerName,
  resolvePlayerName,
  sanitizePlayerName,
  savePlayerName,
} from '../engine/player-profile.ts';
import {clearGlobalCaches, getGlobalCacheStats, registerGlobalCache} from '../engine/global-cache.ts';
import {PerfPanelController, perfCopy, readPerfPanelEnabled} from '../engine/perf-monitor.ts';
import {TheaterAudio} from './theater-audio.ts';
import type {TheaterSpineHandle} from './theater-spine.ts';
import {PixiStoryTheater, type PixiTheaterRoute, type StoryPrefabsData} from './theater-pixi.ts';
import {
  FRONTIER_SECTION_CATEGORIES,
  HERO_SECTION_CATEGORIES,
  REPLAY_SECTION_CATEGORIES,
  adjacentEpisodes,
  browserPreferences,
  buildDirectoryModel,
  categoryDisplayTitle,
  episodeTitle,
  matchesSearch,
  playerURL,
  sanitizeDisplayText,
  selectPlayback,
  storyDirectoryEpisodes,
  theaterSectionForCategory,
  type CategoryGroup,
  type ChapterGroup,
  type HeroPersonality,
  type SiteCatalog,
  type SiteEpisode,
  type StoryUiChapterMeta,
  type StoryUiManifest,
  type TheaterSection,
} from './model.ts';

const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
const root = document.querySelector<HTMLDivElement>('#site')!;

function mediaUrl(rel: string | null | undefined): string {
  if (!rel) return '';
  if (/^https?:\/\//.test(rel)) return rel;
  if (rel.startsWith(base)) return rel;
  return base + rel.replace(/^\/+/, '');
}

const PERSONALITIES: readonly {id: HeroPersonality; color: string; labels: Record<TextLanguage, string>}[] = [
  {id: 'Naive', color: '#79d668', labels: {'zh-CN': '纯真', 'zh-TW': '純真', en: 'Naive', ja: '純粋'}},
  {id: 'Cool', color: '#6ec4ff', labels: {'zh-CN': '冷静', 'zh-TW': '冷靜', en: 'Cool', ja: '冷静'}},
  {id: 'Mad', color: '#ff7d7d', labels: {'zh-CN': '狂乱', 'zh-TW': '狂亂', en: 'Mad', ja: '狂気'}},
  {id: 'Jolly', color: '#ffe066', labels: {'zh-CN': '活泼', 'zh-TW': '活潑', en: 'Jolly', ja: '活発'}},
  {id: 'Gloomy', color: '#be95ff', labels: {'zh-CN': '忧郁', 'zh-TW': '憂鬱', en: 'Gloomy', ja: '憂鬱'}},
  {id: 'Resonance', color: '#ffa8e2', labels: {'zh-CN': '共鸣', 'zh-TW': '共鳴', en: 'Resonance', ja: '共鳴'}},
];

const TEXT_LANGS: readonly {code: TextLanguage; label: string}[] = [
  {code: 'zh-CN', label: '简体中文'},
  {code: 'zh-TW', label: '繁體中文'},
  {code: 'en', label: 'English'},
  {code: 'ja', label: '日本語'},
];

const VOICE_LANGS: readonly {code: VoiceLanguage; label: string}[] = [
  {code: 'kor', label: '한국어'},
  {code: 'jpn', label: '日本語'},
];

interface CopyPack {
  theaterName: string;
  back: string;
  search: string;
  settings: string;
  loading: string;
  portraitTitle: string;
  portraitDesc: string;
  lobbyDoorRerun: string;
  lobbyDoorRerunSub: string;
  lobbyDoorFrontier: string;
  lobbyDoorFrontierSub: string;
  lobbyBtnMain: string;
  lobbyBtnHero: string;
  lobbyBtnFrontier: string;
  lobbyBtnReplay: string;
  boothEyebrow: string;
  boothWelcome: (eps: number) => string;
  boothRecent: (chapter: string, ep: string) => string;
  boothContinueBtn: string;
  seasonLabel: (n: number) => string;
  bonusBadge: string;
  allPersonalities: string;
  elflixTag: string;
  enterWatch: string;
  screeningList: string;
  episodeOrder: (n: number) => string;
  statusWatched: string;
  statusResume: (pct: number) => string;
  statusPlay: string;
  chaptersCount: (n: number) => string;
  episodesCount: (n: number) => string;
  // Replay toolbar
  backToTheater: string;
  prevEp: string;
  nextEp: string;
  fullscreen: string;
  exitFullscreen: string;
  // Popups
  welcomeTitle: string;
  nameLabel: string;
  namePlaceholder: string;
  nameHint: string;
  saveEnter: string;
  skipDefault: (def: string) => string;
  save: string;
  cancel: string;
  settingsTitle: string;
  tabGeneral: string;
  tabLangCache: string;
  uiLangLabel: string;
  storyLangLabel: string;
  voiceLangLabel: string;
  cacheTitle: string;
  cacheClear: string;
  cacheCleared: string;
  cacheLoading: string;
  cacheUnsupported: string;
  cacheSummary: (total: number, media: number, data: number, mb: string | null) => string;
  resumeTitle: string;
  resumeBody: (pct: number, snippet: string) => string;
  resumeContinue: string;
  resumeRestart: string;
  searchTitle: string;
  searchPlaceholder: string;
  searchEmpty: string;
  searchHint: (total: number) => string;
}

function copy(lang: TextLanguage): CopyPack {
  switch (lang) {
    case 'zh-TW':
      return {
        theaterName: '艾利亞斯劇場',
        back: '返回',
        search: '搜尋',
        settings: '設定',
        loading: '正在準備艾利亞斯劇場…',
        portraitTitle: '請橫向旋轉裝置',
        portraitDesc: '艾利亞斯劇場與原版遊戲一致，僅支援橫屏瀏覽與播放，請將裝置轉為橫向。',
        lobbyDoorRerun: '主題劇場',
        lobbyDoorRerunSub: 'ELFLIX 重映中',
        lobbyDoorFrontier: '邊疆與次元',
        lobbyDoorFrontierSub: '特別上映廳',
        lobbyBtnMain: '主線劇情',
        lobbyBtnHero: '使徒劇情',
        lobbyBtnFrontier: '邊疆劇場',
        lobbyBtnReplay: '劇情回放',
        boothEyebrow: '售票亭播報',
        boothWelcome: n => `歡迎光臨艾利亞斯劇場！今日共上映 ${n} 話精彩劇情。`,
        boothRecent: (ch, ep) => `上次觀看到《${ch}》· ${ep}，要繼續入場嗎？`,
        boothContinueBtn: '繼續觀看',
        seasonLabel: n => `第 ${n} 季`,
        bonusBadge: '番外',
        allPersonalities: '全部性格',
        elflixTag: 'ELFLIX 主題劇院',
        enterWatch: '入場觀看',
        screeningList: '上映列表',
        episodeOrder: n => `第 ${n} 話`,
        statusWatched: '已看完 ✓',
        statusResume: pct => `續看 ${pct}%`,
        statusPlay: '入場觀看',
        chaptersCount: n => `${n} 章`,
        episodesCount: n => `${n} 話`,
        backToTheater: '返回劇場',
        prevEp: '上一話',
        nextEp: '下一話',
        fullscreen: '全螢幕',
        exitFullscreen: '退出全螢幕',
        welcomeTitle: '設定你的教主名字',
        nameLabel: '教主稱呼',
        namePlaceholder: '輸入你的名字（留空預設為「教主」）',
        nameHint: '劇情台詞、名牌與對話紀錄中的玩家名稱都將自動替換，隨時可在設定修改。',
        saveEnter: '保存並進入劇場',
        skipDefault: d => `暫用「${d}」`,
        save: '保存',
        cancel: '取消',
        settingsTitle: '劇場設定',
        tabGeneral: '基本與效能',
        tabLangCache: '語言與快取',
        uiLangLabel: '介面語言',
        storyLangLabel: '劇情字幕語言',
        voiceLangLabel: '角色配音語言',
        cacheTitle: '全域跨頁資源快取',
        cacheClear: '清空快取',
        cacheCleared: '快取已清空，下次進入劇情將重新建立快取。',
        cacheLoading: '正在統計快取…',
        cacheUnsupported: '目前瀏覽器不支援全域快取。',
        cacheSummary: (t, m, d, mb) =>
          t > 0 ? `已快取 ${t} 項資源（媒體 ${m} · 資料 ${d}${mb ? ` · 約 ${mb} MB` : ''}），跨話自動複用` : '尚無快取資源，觀看劇情後會自動快取。',
        resumeTitle: '發現上次觀看進度',
        resumeBody: (pct, s) => `上次觀看到約 ${pct}%${s ? `：「${s}」` : ''}，要從斷點繼續還是從頭播放？`,
        resumeContinue: '繼續觀看',
        resumeRestart: '從頭開始',
        searchTitle: '搜尋劇場影片',
        searchPlaceholder: '輸入章節名、話名、角色名或編號…',
        searchEmpty: '沒有找到符合條件的劇情。',
        searchHint: n => `輸入關鍵字即可從全站 ${n} 話劇情中直達播放。`,
      };
    case 'en':
      return {
        theaterName: 'Elias Theater',
        back: 'Back',
        search: 'Search',
        settings: 'Settings',
        loading: 'Preparing Elias Theater…',
        portraitTitle: 'Rotate to Landscape',
        portraitDesc: 'Just like the original game, Elias Theater supports landscape orientation only. Please rotate your device.',
        lobbyDoorRerun: 'Theme Theater',
        lobbyDoorRerunSub: 'ELFLIX Now Showing',
        lobbyDoorFrontier: 'Frontier & Rift',
        lobbyDoorFrontierSub: 'Special Hall',
        lobbyBtnMain: 'Main Story',
        lobbyBtnHero: 'Apostle Stories',
        lobbyBtnFrontier: 'Frontier Hall',
        lobbyBtnReplay: 'Story Replay',
        boothEyebrow: 'BOX OFFICE',
        boothWelcome: n => `Welcome to Elias Theater! ${n} episodes are now showing.`,
        boothRecent: (ch, ep) => `Last watched "${ch}" · ${ep}. Ready to resume?`,
        boothContinueBtn: 'Resume',
        seasonLabel: n => `Season ${n}`,
        bonusBadge: 'BONUS',
        allPersonalities: 'All',
        elflixTag: 'ELFLIX THEME THEATER',
        enterWatch: 'Enter Theater',
        screeningList: 'Screening List',
        episodeOrder: n => `Episode ${n}`,
        statusWatched: 'Watched ✓',
        statusResume: pct => `Resume ${pct}%`,
        statusPlay: 'Watch',
        chaptersCount: n => `${n} Ch.`,
        episodesCount: n => `${n} Ep.`,
        backToTheater: 'Theater',
        prevEp: 'Prev',
        nextEp: 'Next',
        fullscreen: 'Fullscreen',
        exitFullscreen: 'Exit Full',
        welcomeTitle: 'Set Your Master Name',
        nameLabel: 'Player Name',
        namePlaceholder: 'Enter your name (default: Master)',
        nameHint: 'Applied to story dialogues, nameplates, and history. You can change it anytime in Settings.',
        saveEnter: 'Save & Enter',
        skipDefault: d => `Use "${d}"`,
        save: 'Save',
        cancel: 'Cancel',
        settingsTitle: 'Theater Settings',
        tabGeneral: 'Profile & Perf',
        tabLangCache: 'Language & Cache',
        uiLangLabel: 'UI Language',
        storyLangLabel: 'Story Text',
        voiceLangLabel: 'Voice Language',
        cacheTitle: 'Global Persistent Cache',
        cacheClear: 'Clear Cache',
        cacheCleared: 'Cache cleared. Resources will be cached again when you watch.',
        cacheLoading: 'Checking cache…',
        cacheUnsupported: 'Persistent cache is unavailable in this browser.',
        cacheSummary: (t, m, d, mb) =>
          t > 0 ? `${t} cached items (${m} media · ${d} data${mb ? ` · ~${mb} MB` : ''})` : 'No cached items yet.',
        resumeTitle: 'Resume Episode?',
        resumeBody: (pct, s) => `Last reached ~${pct}%${s ? `: "${s}"` : ''}. Continue from bookmark or start over?`,
        resumeContinue: 'Continue',
        resumeRestart: 'Restart',
        searchTitle: 'Search Theater',
        searchPlaceholder: 'Search chapter, episode, hero, or UID…',
        searchEmpty: 'No matching episodes found.',
        searchHint: n => `Search across all ${n} episodes in Elias Theater.`,
      };
    case 'ja':
      return {
        theaterName: 'エリアス劇場',
        back: '戻る',
        search: '検索',
        settings: '設定',
        loading: 'エリアス劇場を準備中…',
        portraitTitle: '画面を横向きにしてください',
        portraitDesc: 'ゲーム本編と同様に横画面専用です。端末を横向きに回転させてご覧ください。',
        lobbyDoorRerun: 'テーマ劇場',
        lobbyDoorRerunSub: 'ELFLIX 上映中',
        lobbyDoorFrontier: 'フロンティア',
        lobbyDoorFrontierSub: '特別上映ホール',
        lobbyBtnMain: 'メインストーリー',
        lobbyBtnHero: '使徒ストーリー',
        lobbyBtnFrontier: 'フロンティア',
        lobbyBtnReplay: 'ストーリー回想',
        boothEyebrow: 'チケット窓口',
        boothWelcome: n => `エリアス劇場へようこそ！全 ${n} 話を上映中です。`,
        boothRecent: (ch, ep) => `前回の続き：「${ch}」・${ep}`,
        boothContinueBtn: '続きから見る',
        seasonLabel: n => `シーズン ${n}`,
        bonusBadge: '番外',
        allPersonalities: 'すべて',
        elflixTag: 'ELFLIX テーマ劇場',
        enterWatch: '入場する',
        screeningList: '上映リスト',
        episodeOrder: n => `第 ${n} 話`,
        statusWatched: '視聴済 ✓',
        statusResume: pct => `続き ${pct}%`,
        statusPlay: '視聴する',
        chaptersCount: n => `${n} 章`,
        episodesCount: n => `${n} 話`,
        backToTheater: '劇場へ戻る',
        prevEp: '前話',
        nextEp: '次話',
        fullscreen: '全画面',
        exitFullscreen: '解除',
        welcomeTitle: '教主の名前を設定',
        nameLabel: '教主名',
        namePlaceholder: '名前を入力（未入力時は「教主」）',
        nameHint: 'ストーリー本文・名前欄・ログに自動反映されます。設定からいつでも変更できます。',
        saveEnter: '保存して入場',
        skipDefault: d => `「${d}」のまま`,
        save: '保存',
        cancel: 'キャンセル',
        settingsTitle: '劇場設定',
        tabGeneral: 'プロフィール・性能',
        tabLangCache: '言語・キャッシュ',
        uiLangLabel: 'UI 言語',
        storyLangLabel: 'ストーリー言語',
        voiceLangLabel: 'ボイス言語',
        cacheTitle: 'グローバル永続キャッシュ',
        cacheClear: 'キャッシュ消去',
        cacheCleared: 'キャッシュを消去しました。',
        cacheLoading: 'キャッシュを確認中…',
        cacheUnsupported: 'このブラウザではキャッシュ機能を利用できません。',
        cacheSummary: (t, m, d, mb) =>
          t > 0 ? `${t} 件キャッシュ済み（メディア ${m}・データ ${d}${mb ? `・約 ${mb} MB` : ''}）` : 'まだキャッシュがありません。',
        resumeTitle: '前回の続きから再生しますか？',
        resumeBody: (pct, s) => `前回は約 ${pct}% まで視聴しました${s ? `：「${s}」` : ''}。`,
        resumeContinue: '続きから再生',
        resumeRestart: '最初から再生',
        searchTitle: 'エピソード検索',
        searchPlaceholder: '章名・話名・キャラ名・UID で検索…',
        searchEmpty: '一致するエピソードがありません。',
        searchHint: n => `全 ${n} 話からキーワード検索できます。`,
      };
    default:
      return {
        theaterName: '艾利亚斯剧场',
        back: '返回',
        search: '搜索',
        settings: '设置',
        loading: '正在筹备艾利亚斯剧场…',
        portraitTitle: '请横屏进入剧场',
        portraitDesc: '艾利亚斯剧场与原版游戏一致，仅支持横屏浏览与播放，请将设备旋转至横向。',
        lobbyDoorRerun: '主题剧场',
        lobbyDoorRerunSub: 'ELFLIX 正在热映',
        lobbyDoorFrontier: '边疆与次元',
        lobbyDoorFrontierSub: '特别上映厅',
        lobbyBtnMain: '主线剧情',
        lobbyBtnHero: '使徒剧情',
        lobbyBtnFrontier: '边疆剧场',
        lobbyBtnReplay: '剧情回放',
        boothEyebrow: '售票亭播报',
        boothWelcome: n => `欢迎来到艾利亚斯剧场！今日共上映 ${n} 话精彩剧情。`,
        boothRecent: (ch, ep) => `上次观看到《${ch}》· ${ep}，要继续入场吗？`,
        boothContinueBtn: '继续观看',
        seasonLabel: n => `第 ${n} 季`,
        bonusBadge: '番外',
        allPersonalities: '全部性格',
        elflixTag: 'ELFLIX 主题剧场',
        enterWatch: '入场观看',
        screeningList: '上映列表',
        episodeOrder: n => `第 ${n} 话`,
        statusWatched: '已看完 ✓',
        statusResume: pct => `续看 ${pct}%`,
        statusPlay: '入场观看',
        chaptersCount: n => `${n} 章`,
        episodesCount: n => `${n} 话`,
        backToTheater: '返回剧场',
        prevEp: '上一话',
        nextEp: '下一话',
        fullscreen: '全屏',
        exitFullscreen: '退出全屏',
        welcomeTitle: '设置你的教主名字',
        nameLabel: '教主称呼',
        namePlaceholder: '输入你的名字（留空默认为「教主」）',
        nameHint: '剧情台词、名牌与对话记录中的玩家名字都将自动替换，随时可在设置修改。',
        saveEnter: '保存并进入剧场',
        skipDefault: d => `暂用「${d}」`,
        save: '保存',
        cancel: '取消',
        settingsTitle: '剧场设置',
        tabGeneral: '基本与性能',
        tabLangCache: '语言与缓存',
        uiLangLabel: '界面语言',
        storyLangLabel: '剧情字幕语言',
        voiceLangLabel: '角色配音语言',
        cacheTitle: '全局跨页面资源缓存',
        cacheClear: '清空缓存',
        cacheCleared: '缓存已清空，下次进入剧情将自动重新缓存。',
        cacheLoading: '正在统计缓存…',
        cacheUnsupported: '当前浏览器不支持全局缓存。',
        cacheSummary: (t, m, d, mb) =>
          t > 0 ? `已缓存 ${t} 项资源（媒体 ${m} · 数据 ${d}${mb ? ` · 约 ${mb} MB` : ''}），跨话自动复用` : '暂无缓存资源，观看剧情后会自动缓存。',
        resumeTitle: '发现上次观看进度',
        resumeBody: (pct, s) => `上次观看到约 ${pct}%${s ? `：「${s}」` : ''}，要从断点继续还是从头播放？`,
        resumeContinue: '继续观看',
        resumeRestart: '从头开始',
        searchTitle: '搜索剧场影片',
        searchPlaceholder: '输入章节名、话名、使徒名或编号…',
        searchEmpty: '没有找到符合条件的剧情。',
        searchHint: n => `输入关键词即可从全站 ${n} 话剧情中直达播放。`,
      };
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

function svgIcon(
  name: 'back' | 'home' | 'search' | 'user' | 'gear' | 'prev' | 'next' | 'play' | 'rotate' | 'volOn' | 'volOff',
): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '2.6');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  s.classList.add('icon');
  const p = (d: string) => {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    s.append(path);
  };
  if (name === 'back') p('M15 18l-6-6 6-6');
  else if (name === 'home') {
    p('M3 11.5L12 4l9 7.5');
    p('M6 10.5V20h12v-9.5');
    p('M10 20v-5h4v5');
  } else if (name === 'prev') p('M15 19l-7-7 7-7');
  else if (name === 'next') p('M9 5l7 7-7 7');
  else if (name === 'play') {
    const poly = document.createElementNS(ns, 'polygon');
    poly.setAttribute('points', '7 5 19 12 7 19 7 5');
    poly.setAttribute('fill', 'currentColor');
    s.append(poly);
  } else if (name === 'search') {
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', '11');
    c.setAttribute('cy', '11');
    c.setAttribute('r', '7');
    s.append(c);
    p('M20 20l-3.6-3.6');
  } else if (name === 'user') {
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', '12');
    c.setAttribute('cy', '8');
    c.setAttribute('r', '4');
    s.append(c);
    p('M4 20c1.6-3.8 5-5.5 8-5.5s6.4 1.7 8 5.5');
  } else if (name === 'gear') {
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', '12');
    c.setAttribute('cy', '12');
    c.setAttribute('r', '3.2');
    s.append(c);
    p('M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z');
  } else if (name === 'rotate') {
    const r = document.createElementNS(ns, 'rect');
    r.setAttribute('x', '6');
    r.setAttribute('y', '3');
    r.setAttribute('width', '12');
    r.setAttribute('height', '18');
    r.setAttribute('rx', '2.5');
    s.append(r);
    p('M10 17h4');
  } else if (name === 'volOn') {
    p('M11 5L6 9H2v6h4l5 4V5z');
    p('M15.5 8.5a5 5 0 0 1 0 7');
    p('M18.5 5.5a9 9 0 0 1 0 13');
  } else if (name === 'volOff') {
    p('M11 5L6 9H2v6h4l5 4V5z');
    p('M22 9l-6 6');
    p('M16 9l6 6');
  }
  return s;
}

function attachHorizontalWheel(scroller: HTMLElement) {
  scroller.addEventListener(
    'wheel',
    e => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        scroller.scrollLeft += e.deltaY * 1.15;
      }
    },
    {passive: false},
  );
}

// ============================================================================
// State
// ============================================================================
let prefs = loadPrefs();
let rawEpisodes: SiteEpisode[] = [];
let categories: CategoryGroup[] = [];
let categoryById = new Map<number, CategoryGroup>();
let episodeByUid = new Map<number, SiteEpisode>();
let storyUi: StoryUiManifest = {version: 1, sprites: {}, fonts: {}, seasons: {}, chapters: {}, heroes: {}};
let storyPrefabs: StoryPrefabsData | null = null;
let pixiTheater: PixiStoryTheater | null = null;

let completedSet = new Set<number>();
let recentUids: number[] = [];
let bookmarkMap = new Map<number, EpisodeBookmark>();

// Theater view state
let currentSection: TheaterSection = 'lobby';
let mainViewMode: 'seasons' | 'chapters' = 'seasons';
let activeMainSeason = 1;
let activeHeroCategory = 104;
let activePersonality: HeroPersonality | 'ALL' = 'ALL';
let activeRerunCategory = 107;
let activeRerunChapterId: string | null = null;
let activeFrontierCategory = 112;
let activeReplayCategory = 110;
let selectedChapter: {section: Exclude<TheaterSection, 'lobby'>; category: number; chapterId: string} | null = null;

// Active replay iframe & modal state
let activePlayerEpisode: number | null = null;
let activeModal: HTMLElement | null = null;
let playerFrame: HTMLIFrameElement | null = null;
let replayBar: HTMLDivElement | null = null;
let replayIdleTimer = 0;

// Persistent DOM containers
const portraitGuard = el('div', 'portrait-guard');
const theaterShell = el('div', 'theater-shell');
const topbar = el('header', 'theater-topbar');
const theaterStage = el('main', 'theater-stage');
const playerHost = el('div', 'player-host');
playerHost.hidden = true;

theaterShell.append(topbar, theaterStage);
root.append(portraitGuard, theaterShell, playerHost);

let dirPerfPanel: PerfPanelController | undefined;
const theaterAudio = new TheaterAudio(() => renderTopbar());
let activeSpines: TheaterSpineHandle[] = [];
let spineMountToken = 0;
let renewaLineIndex = 0;

function clearActiveSpines() {
  spineMountToken++;
  for (const sp of activeSpines) sp.destroy();
  activeSpines = [];
}

function buildStoryDigits(value: number, padTwo = false): DocumentFragment | null {
  const raw = String(Math.max(0, Math.floor(value)));
  const digits = (padTwo && raw.length < 2 ? raw.padStart(2, '0') : raw).split('');
  if (!digits.every(d => Boolean(storyUi.sprites[`Story_NumberFont_Base_${d}`]))) return null;
  const frag = document.createDocumentFragment();
  for (const d of digits) {
    const wrap = el('span', 'story-num-digit');
    const baseImg = el('img');
    baseImg.src = sprite(`Story_NumberFont_Base_${d}`);
    baseImg.alt = d;
    wrap.append(baseImg);
    const whiteUrl = sprite(`Story_NumberFont_White_${d}`);
    if (whiteUrl) {
      const wImg = el('img');
      wImg.src = whiteUrl;
      wImg.alt = '';
      wrap.append(wImg);
    }
    frag.append(wrap);
  }
  return frag;
}

function loadPrefs(): LanguagePreferences {
  const detected = browserPreferences(navigator.languages?.length ? navigator.languages : [navigator.language || 'zh-CN']);
  try {
    const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (saved) return new LanguageSettings(saved).value;
  } catch {
    // ignore
  }
  return detected;
}

function savePrefs(next: LanguagePreferences) {
  prefs = {...next};
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
  dirPerfPanel?.setLanguage(prefs.ui);
}

function syncProgress() {
  completedSet = readWatchedEpisodes();
  recentUids = readRecentEpisodes();
  bookmarkMap = readBookmarks();
}

function rebuildModel() {
  categories = buildDirectoryModel(rawEpisodes, prefs.ui);
  categoryById = new Map(categories.map(c => [c.category, c]));
  episodeByUid = new Map(rawEpisodes.map(e => [e.uid, e]));
}

function sprite(name: string): string {
  return mediaUrl(storyUi.sprites[name]);
}

function chapterMeta(chapter: ChapterGroup): StoryUiChapterMeta | undefined {
  for (const uid of chapter.chapterUids) {
    const m = storyUi.chapters[String(uid)];
    if (m) return m;
  }
  return storyUi.chapters[String(chapter.chapterUid)];
}

function chapterCover(chapter: ChapterGroup): string {
  const m = chapterMeta(chapter);
  return mediaUrl(m?.coverUrl || m?.portraitUrl);
}

function chapterWatchedCount(chapter: ChapterGroup): number {
  let n = 0;
  for (const ep of chapter.episodes) {
    if (completedSet.has(ep.uid)) n++;
  }
  return n;
}

function sectionEpisodeStats(cats: readonly number[]): {chapters: number; episodes: number; watched: number} {
  let ch = 0;
  let ep = 0;
  let watched = 0;
  for (const id of cats) {
    const g = categoryById.get(id);
    if (!g) continue;
    ch += g.chapters.length;
    ep += g.episodes.length;
    for (const row of g.episodes) {
      if (completedSet.has(row.uid)) watched++;
    }
  }
  return {chapters: ch, episodes: ep, watched};
}

function injectGameFonts() {
  if (document.getElementById('trickcal-theater-fonts')) return;
  const f = storyUi.fonts;
  const rules: string[] = [];
  if (f.regularUrl) {
    rules.push(`@font-face{font-family:'ONE Mobile POP';src:url('${mediaUrl(f.regularUrl)}');font-display:swap;}`);
  }
  if (f.cjkUrl) {
    rules.push(`@font-face{font-family:'KN Bobohei';src:url('${mediaUrl(f.cjkUrl)}');font-display:swap;}`);
  }
  if (f.japaneseUrl) {
    rules.push(`@font-face{font-family:'DFP-Pop1-W9';src:url('${mediaUrl(f.japaneseUrl)}');font-display:swap;}`);
  }
  if (rules.length) {
    const st = document.createElement('style');
    st.id = 'trickcal-theater-fonts';
    st.textContent = rules.join('\n');
    document.head.append(st);
  }
}

function renderPortraitGuard() {
  const c = copy(prefs.ui);
  portraitGuard.replaceChildren();
  const card = el('div', 'portrait-card');
  card.append(el('div', 'portrait-card-head', c.portraitTitle));
  const body = el('div', 'portrait-card-body');
  const iconWrap = el('div', 'portrait-phone-icon');
  iconWrap.append(svgIcon('rotate'));
  body.append(iconWrap, el('p', 'portrait-desc', c.portraitDesc));
  card.append(body);
  portraitGuard.append(card);
}

// ============================================================================
// Top HUD Bar (Exact In-Game Floating Green Back Button + White Outlined Title)
// ============================================================================
function currentScreenTitle(): string {
  const c = copy(prefs.ui);
  if (selectedChapter) {
    const cat = categoryById.get(selectedChapter.category);
    const chIdx = cat ? cat.chapters.findIndex(x => x.id === selectedChapter!.chapterId) : -1;
    const ch = chIdx >= 0 && cat ? cat.chapters[chIdx] : undefined;
    if (ch?.category === 101) {
      const order = chapterMeta(ch)?.chapterOrder || chIdx + 1;
      return prefs.ui === 'en' ? `Chapter ${order}` : prefs.ui === 'ja' ? `チャプター${order}` : `章节${order}`;
    }
    return ch ? ch.title : c.theaterName;
  }
  switch (currentSection) {
    case 'main':
      return c.lobbyBtnMain;
    case 'heroes':
      return c.lobbyBtnHero;
    case 'rerun':
      return prefs.ui === 'zh-CN' ? '重映馆' : prefs.ui === 'zh-TW' ? '重映館' : c.lobbyDoorRerun;
    case 'frontier':
      return prefs.ui === 'zh-CN' ? '次元剧情' : prefs.ui === 'zh-TW' ? '次元劇情' : c.lobbyBtnFrontier;
    case 'replay':
      return prefs.ui === 'zh-CN' ? '再次查看' : prefs.ui === 'zh-TW' ? '再次查看' : c.lobbyBtnReplay;
    default:
      return prefs.ui === 'zh-CN' ? '剧院' : prefs.ui === 'zh-TW' ? '劇院' : c.theaterName;
  }
}

function renderTopbar() {
  const c = copy(prefs.ui);
  topbar.replaceChildren();

  const left = el('div', 'topbar-left');
  const canGoBack = Boolean(selectedChapter || currentSection !== 'lobby');
  if (canGoBack) {
    const backBtn = el('button', 'tc-circle-btn back-btn');
    backBtn.type = 'button';
    backBtn.title = c.back;
    backBtn.setAttribute('aria-label', c.back);
    backBtn.append(svgIcon('back'));
    backBtn.addEventListener('click', () => {
      theaterAudio.playSfx('sfxClick');
      if (selectedChapter) {
        selectedChapter = null;
      } else if (currentSection === 'main' && mainViewMode === 'chapters') {
        mainViewMode = 'seasons';
      } else {
        currentSection = 'lobby';
      }
      renderTheater();
    });
    left.append(backBtn);
  }

  const titleEl = el('h1', 'topbar-screen-title', currentScreenTitle());
  left.append(titleEl);

  const right = el('div', 'topbar-right');

  // Cream-pill Player Name badge (matches Trickcal top-right currency pills)
  const profilePill = el('button', 'tc-pill-hud profile-btn');
  profilePill.type = 'button';
  const displayName = resolvePlayerName(null, undefined, prefs.ui);
  const userBadge = el('span', 'tc-pill-icon');
  userBadge.append(svgIcon('user'));
  profilePill.append(userBadge, el('span', 'tc-pill-text', displayName));
  profilePill.title = displayName;
  profilePill.addEventListener('click', () => {
    theaterAudio.playSfx('sfxClick');
    openSettingsModal('general');
  });

  const audioBtn = el('button', 'tc-circle-btn sm');
  audioBtn.type = 'button';
  const muted = theaterAudio.isMuted();
  audioBtn.title = muted ? '开启剧场音乐' : '静音剧场音乐';
  audioBtn.setAttribute('aria-label', audioBtn.title);
  audioBtn.append(svgIcon(muted ? 'volOff' : 'volOn'));
  audioBtn.addEventListener('click', () => {
    theaterAudio.toggleMuted();
  });

  const searchBtn = el('button', 'tc-circle-btn sm');
  searchBtn.type = 'button';
  searchBtn.title = c.search;
  searchBtn.setAttribute('aria-label', c.search);
  searchBtn.append(svgIcon('search'));
  searchBtn.addEventListener('click', () => {
    theaterAudio.playSfx('sfxClick');
    openSearchModal();
  });

  const settingsBtn = el('button', 'tc-circle-btn sm');
  settingsBtn.type = 'button';
  settingsBtn.title = c.settings;
  settingsBtn.setAttribute('aria-label', c.settings);
  settingsBtn.append(svgIcon('gear'));
  settingsBtn.addEventListener('click', () => {
    theaterAudio.playSfx('sfxClick');
    openSettingsModal('general');
  });

  right.append(profilePill, audioBtn, searchBtn, settingsBtn);

  if (canGoBack) {
    const homeBtn = el('button', 'tc-circle-btn sm home-btn');
    homeBtn.type = 'button';
    homeBtn.title = c.theaterName;
    homeBtn.setAttribute('aria-label', c.theaterName);
    homeBtn.append(svgIcon('home'));
    homeBtn.addEventListener('click', () => {
      theaterAudio.playSfx('sfxClick');
      selectedChapter = null;
      currentSection = 'lobby';
      mainViewMode = 'seasons';
      renderTheater();
    });
    right.append(homeBtn);
  }

  topbar.append(left, right);
}

// ============================================================================
// Reusable Live Renewa Ticket Booth (Used in Lobby, Season Select, Dimension, Replay)
// ============================================================================
function createTicketBooth(opts: {
  placement: 'center' | 'right' | 'left' | 'left-tabbed';
  showResumeCta?: boolean;
}): HTMLDivElement {
  const c = copy(prefs.ui);
  const boothWrap = el('div', `theater-booth-wrap placement-${opts.placement}`);
  const boothStage = el('button', 'theater-booth-stage');
  boothStage.type = 'button';
  const receptionistName = storyUi.receptionist?.name?.[prefs.ui] ?? storyUi.receptionist?.name?.['zh-CN'] ?? '莉纽阿';
  boothStage.title = receptionistName;
  boothStage.setAttribute('aria-label', receptionistName);

  const boothBack = el('img', 'theater-booth-back');
  boothBack.src = sprite('StoryMenu_Booth_1');
  boothBack.alt = '';
  const boothWindow = el('div', 'theater-booth-window');
  const boothSpineHost = el('div', 'theater-booth-spine');
  boothWindow.append(boothSpineHost);
  const boothFront = el('img', 'theater-booth-front');
  boothFront.src = sprite('StoryMenu_Booth_2');
  boothFront.alt = '';
  boothStage.append(boothBack, boothWindow, boothFront);
  boothWrap.append(boothStage);

  // Native StoryMenu_Base_Text speech bubble (exact 500x300 @ (+454,+284) in Lobby, counter-below on sub-views)
  const bubblePos = opts.placement === 'center' ? 'upper-right' : 'counter-below';
  const bubble = el('div', `booth-speech-bubble pos-${bubblePos}`);
  const bubbleBg = sprite('storymenu_base_text');
  if (bubbleBg) {
    const bgImg = el('img', 'booth-bubble-bg');
    bgImg.src = bubbleBg;
    bgImg.alt = '';
    bubble.append(bgImg);
  }
  const bubbleTextEl = el('p', 'booth-bubble-text');
  const interactions = storyUi.receptionist?.interactions ?? [];

  const getLine = (idx: number): string => {
    const row = interactions[idx % Math.max(1, interactions.length)];
    return row?.texts?.[prefs.ui] ?? row?.texts?.['zh-CN'] ?? c.boothWelcome(rawEpisodes.length);
  };

  bubbleTextEl.textContent = getLine(renewaLineIndex);
  bubble.append(bubbleTextEl);

  if (opts.showResumeCta) {
    const latestEp = recentUids.map(u => episodeByUid.get(u)).find((e): e is SiteEpisode => Boolean(e));
    if (latestEp) {
      const resumeBtn = el('button', 'booth-resume-pill');
      resumeBtn.type = 'button';
      const epShort = episodeTitle(latestEp, prefs.ui);
      resumeBtn.append(svgIcon('play'), el('span', undefined, `${c.boothContinueBtn} · ${epShort}`));
      resumeBtn.title = `${sanitizeDisplayText(latestEp.chapterTitle)} · ${epShort}`;
      resumeBtn.addEventListener('click', e => {
        e.stopPropagation();
        theaterAudio.playSfx('sfxClick');
        requestOpenEpisode(latestEp);
      });
      bubble.append(resumeBtn);
    }
  }
  boothWrap.append(bubble);

  // Mount live RenewaNPC Spine at exact Unity HeroPos scale inside the glass booth window
  let renewaHandle: TheaterSpineHandle | null = null;
  const renewaSpineRef = storyUi.spines?.renewa;
  if (renewaSpineRef) {
    const token = spineMountToken;
    void import('./theater-spine.ts')
      .then(({mountTheaterSpine}) =>
        mountTheaterSpine(boothSpineHost, {
          skeletonUrl: mediaUrl(renewaSpineRef.skeletonUrl),
          atlasUrl: mediaUrl(renewaSpineRef.atlasUrl),
          width: 480,
          height: 480,
          animation: 'Idle_1',
          scale: 0.64,
          anchorX: 0.5,
          anchorY: 1.44,
        }),
      )
      .then(handle => {
        if (token !== spineMountToken || !boothSpineHost.isConnected) {
          handle.destroy();
          return;
        }
        renewaHandle = handle;
        activeSpines.push(handle);
      })
      .catch(() => {});
  }

  boothStage.addEventListener('click', () => {
    if (!interactions.length) return;
    renewaLineIndex = (renewaLineIndex + 1) % interactions.length;
    const item = interactions[renewaLineIndex];
    bubbleTextEl.textContent = item.texts?.[prefs.ui] ?? item.texts?.['zh-CN'] ?? c.boothWelcome(rawEpisodes.length);
    renewaHandle?.play(item.anim, 'Idle_1');
    const voiceUrl = mediaUrl(prefs.voice === 'jpn' ? (item.voiceJpn || item.voiceKor) : (item.voiceKor || item.voiceJpn));
    if (voiceUrl) theaterAudio.playVoice(voiceUrl);
    else theaterAudio.playSfx('sfxClick');
  });

  return boothWrap;
}

// ============================================================================
// Screen 1: Theater Lobby (WindowStoryMenu — Built Directly from Unity Prefab)
// ============================================================================
function renderLobby() {
  const c = copy(prefs.ui);
  const view = el('section', 'lobby-view');

  // WindowStoryMenu/Panel/Background: sz=(4100, 2266) centered in 1440-height space
  const bg = el('img', 'lobby-scene-bg');
  bg.src = sprite('storymenu_bg');
  bg.alt = '';
  view.append(bg);

  // Left Door: RerunContentsBase pos=(-884, +113) sz=(608, 954)
  const leftDoor = el('button', 'lobby-door left');
  leftDoor.type = 'button';
  const leftIcon = el('img', 'door-wall-icon rerun');
  leftIcon.src = sprite('StoryMenu_Rerun_Icon');
  leftIcon.alt = '';
  const leftHeader = el('div', 'door-gold-sign', prefs.ui === 'zh-CN' ? '重映馆' : prefs.ui === 'zh-TW' ? '重映館' : c.lobbyDoorRerun);
  const leftMarquee = el('div', 'door-cyan-marquee', prefs.ui === 'zh-CN' ? '正在上映' : prefs.ui === 'zh-TW' ? '正在上映' : 'NOW SHOWING');
  leftDoor.append(leftIcon, leftHeader, leftMarquee);
  leftDoor.addEventListener('click', () => {
    theaterAudio.playSfx('sfxDoorOpen');
    currentSection = 'rerun';
    renderTheater();
  });

  // Right Door: SoloEndContentsBase pos=(+882, +113) sz=(608, 954) + StoryMenu_Bg_Door closed panel!
  const rightDoor = el('button', 'lobby-door right');
  rightDoor.type = 'button';
  const doorClosedUrl = sprite('StoryMenu_Bg_Door');
  if (doorClosedUrl) {
    const closedImg = el('img', 'door-closed-panel');
    closedImg.src = doorClosedUrl;
    closedImg.alt = '';
    rightDoor.append(closedImg);
  }
  const rightIcon = el('img', 'door-wall-icon soloend');
  rightIcon.src = sprite('StoryMenu_SoloEndContents_Icon');
  rightIcon.alt = '';
  const rightHeader = el('div', 'door-gold-sign', prefs.ui === 'zh-CN' ? '艾利亚斯边境' : prefs.ui === 'zh-TW' ? '艾利亞斯邊境' : c.lobbyDoorFrontier);
  const rightMarquee = el('div', 'door-cyan-marquee subtle', prefs.ui === 'zh-CN' ? '特别上映中' : prefs.ui === 'zh-TW' ? '特別上映中' : 'SPECIAL HALL');
  rightDoor.append(rightIcon, rightHeader, rightMarquee);
  rightDoor.addEventListener('click', () => {
    theaterAudio.playSfx('sfxDoorOpen');
    currentSection = 'frontier';
    renderTheater();
  });

  // Center Live RenewaNPC Ticket Booth (MainPanel: BoothBack 1200x1700 + HeroPos + Booth + TextBox)
  const boothWrap = createTicketBooth({placement: 'center', showResumeCta: true});

  // WindowStoryMenu/ButtonGroup: exact 4 Hologram Projector Pedestals (560x416, gap 25.8)
  const stripeUrl = sprite('storymenu_btn_deco_stripe');
  const pedestalUrl = sprite('storymenu_btn_base_name');
  const maskUrl = sprite('StoryMenu_Btn_BGMask');
  const baseLightUrl = sprite('StoryMenu_Btn_Base_Name_Light');

  const entries: {
    section: Exclude<TheaterSection, 'lobby'>;
    title: string;
    bg: string;
    light: string;
    lightColor: string;
    themeClass: string;
    buildDiorama: (host: HTMLElement) => void;
  }[] = [
    {
      section: 'main',
      title: c.lobbyBtnMain,
      bg: sprite('storymenu_btn_1_bg'),
      light: sprite('StoryMenu_Btn_1_Light'),
      lightColor: '#d49721',
      themeClass: 'theme-warm',
      buildDiorama: host => {
        // Exact WindowStoryMenu/MainStoryBtn layers: BGDeco (World Tree) -> BGDeco2 (Castle Wall) -> Deco_L & Deco_R
        for (const [cls, key] of [
          ['diorama-main-tree', 'StoryMenu_Btn_1_BGDeco'],
          ['diorama-main-wall', 'storymenu_btn_1_bgdeco_2'],
          ['diorama-main-l', 'storymenu_btn_1_deco_l_01'],
          ['diorama-main-r', 'storymenu_btn_1_deco_r_01'],
        ] as const) {
          const u = sprite(key);
          if (u) {
            const im = el('img', cls);
            im.src = u;
            im.alt = '';
            host.append(im);
          }
        }
      },
    },
    {
      section: 'heroes',
      title: c.lobbyBtnHero,
      bg: sprite('StoryMenu_Btn_2_BG'),
      light: sprite('StoryMenu_Btn_2_Light'),
      lightColor: '#32957c',
      themeClass: 'theme-cyan',
      buildDiorama: host => {
        // Exact WindowStoryMenu/HeroStoryBtn: shared Minimi skeleton with skins Mini_Barie, Mini_Kyarot, Mini_Aya!
        const spineHost = el('div', 'diorama-mini-spines');
        host.append(spineHost);
        const minimiRef = storyUi.spines?.minimi;
        if (minimiRef) {
          const token = spineMountToken;
          const sk = mediaUrl(minimiRef.skeletonUrl);
          const at = mediaUrl(minimiRef.atlasUrl);
          void import('./theater-spine.ts')
            .then(({mountTheaterSpineGroup}) =>
              mountTheaterSpineGroup(spineHost, 480, 290, [
                {
                  skeletonUrl: sk,
                  atlasUrl: at,
                  skin: 'Mini_Kyarot',
                  animation: 'Idle',
                  scale: 0.42,
                  anchorX: 0.51,
                  anchorY: 0.72,
                },
                {
                  skeletonUrl: sk,
                  atlasUrl: at,
                  skin: 'Mini_Barie',
                  animation: 'Idle',
                  scale: 0.46,
                  anchorX: 0.27,
                  anchorY: 0.88,
                },
                {
                  skeletonUrl: sk,
                  atlasUrl: at,
                  skin: 'Mini_Aya',
                  animation: 'Idle',
                  scale: 0.46,
                  anchorX: 0.74,
                  anchorY: 0.88,
                },
              ]),
            )
            .then(handle => {
              if (token !== spineMountToken || !spineHost.isConnected) {
                handle.destroy();
                return;
              }
              activeSpines.push(handle);
            })
            .catch(() => {});
        }
      },
    },
    {
      section: 'frontier',
      title: prefs.ui === 'zh-CN' ? '次元剧情' : prefs.ui === 'zh-TW' ? '次元劇情' : c.lobbyBtnFrontier,
      bg: sprite('storymenu_btn_3_bg'),
      light: sprite('StoryMenu_Btn_3_Light'),
      lightColor: '#5ab3fd',
      themeClass: 'theme-blue',
      buildDiorama: host => {
        const u = sprite('StoryMenu_Btn_3_Deco');
        if (u) {
          const im = el('img', 'diorama-drone');
          im.src = u;
          im.alt = '';
          host.append(im);
        }
      },
    },
    {
      section: 'replay',
      title: prefs.ui === 'zh-CN' ? '再次查看' : prefs.ui === 'zh-TW' ? '再次查看' : c.lobbyBtnReplay,
      bg: sprite('StoryMenu_Btn_4_BG'),
      light: sprite('StoryMenu_Btn_4_Light'),
      lightColor: '#946640',
      themeClass: 'theme-sepia',
      buildDiorama: host => {
        const u1 = sprite('StoryMenu_Btn_4_Deco_1');
        const u2 = sprite('StoryMenu_Btn_4_Deco_2');
        if (u2) {
          const im = el('img', 'diorama-photo-l');
          im.src = u2;
          im.alt = '';
          host.append(im);
        }
        if (u1) {
          const im = el('img', 'diorama-photo-r');
          im.src = u1;
          im.alt = '';
          host.append(im);
        }
      },
    },
  ];

  const bottomBar = el('nav', 'lobby-bottom-bar');
  bottomBar.append(el('div', 'lobby-under-glow'));
  for (const item of entries) {
    const btn = el('button', `lobby-entry-btn ${item.themeClass}`);
    btn.type = 'button';
    btn.dataset.section = item.section;

    const screen = el('div', 'lobby-btn-screen');
    if (maskUrl) {
      screen.style.webkitMaskImage = `url("${maskUrl}")`;
      screen.style.maskImage = `url("${maskUrl}")`;
    }
    if (item.bg) {
      const bgImg = el('img', 'lobby-btn-bg');
      bgImg.src = item.bg;
      bgImg.alt = '';
      screen.append(bgImg);
    }
    if (stripeUrl) {
      const st = el('img', 'lobby-btn-stripe');
      st.src = stripeUrl;
      st.alt = '';
      screen.append(st);
    }
    const diorama = el('div', 'lobby-btn-diorama');
    item.buildDiorama(diorama);
    screen.append(diorama);
    btn.append(screen);

    // Exact Unity Btm lights: Light_C (tinted base light) + symmetric Light_L & Light_R
    if (baseLightUrl) {
      const cLight = el('div', 'lobby-btn-light-c');
      cLight.style.backgroundColor = item.lightColor;
      cLight.style.webkitMaskImage = `url("${baseLightUrl}")`;
      cLight.style.maskImage = `url("${baseLightUrl}")`;
      btn.append(cLight);
    }
    if (item.light) {
      const lImg = el('img', 'lobby-btn-light left');
      lImg.src = item.light;
      lImg.alt = '';
      const rImg = el('img', 'lobby-btn-light right');
      rImg.src = item.light;
      rImg.alt = '';
      btn.append(lImg, rImg);
    }

    const pedestal = el('div', 'lobby-btn-pedestal');
    if (pedestalUrl) {
      const pBg = el('img', 'lobby-btn-pedestal-bg');
      pBg.src = pedestalUrl;
      pBg.alt = '';
      pedestal.append(pBg);
    }
    pedestal.append(el('span', 'lobby-entry-title', item.title));
    btn.append(pedestal);

    btn.addEventListener('click', () => {
      theaterAudio.playSfx('sfxClick');
      if (item.section === 'main') mainViewMode = 'seasons';
      currentSection = item.section;
      renderTheater();
    });
    bottomBar.append(btn);
  }

  view.append(leftDoor, rightDoor, boothWrap, bottomBar);
  theaterStage.append(view);
}

// ============================================================================
// Reusable Art-Deco Cinema Poster Card (Exact MainStoryChapterSlot 9-Slice Frame!)
// ============================================================================
function createPosterCard(
  chapter: ChapterGroup,
  index: number,
  section: Exclude<TheaterSection, 'lobby'>,
  opts: {showWhiteTitlePill: boolean; showNumericBadge: boolean},
): HTMLButtonElement {
  const c = copy(prefs.ui);
  const meta = chapterMeta(chapter);
  const watched = chapterWatchedCount(chapter);
  const total = chapter.episodes.length;

  const card = el('button', 'poster-card');
  card.type = 'button';
  card.dataset.chapterId = chapter.id;

  // Exact Unity MainStoryChapterSlot/Panel/GaugeBase (storychapter_gauge.png)
  const gaugeUrl = sprite('storychapter_gauge');
  if (gaugeUrl) {
    const gImg = el('img', 'poster-gauge-glow');
    gImg.src = gaugeUrl;
    gImg.alt = '';
    card.append(gImg);
  }

  // Exact Unity MainStoryChapterSlot/Panel/Base (storychapter_base.png 9-sliced border=(0,197,0,231)!)
  const baseFrame = el('div', 'poster-native-frame');
  const baseUrl = sprite('storychapter_base');
  if (baseUrl) {
    baseFrame.style.borderImageSource = `url("${baseUrl}")`;
  }
  card.append(baseFrame);

  // NumberLayout pos=(0, +658.91)
  const topNum = el('div', 'poster-top-num');
  if (meta?.isBonus) {
    topNum.append(el('span', 'poster-bonus-text', c.bonusBadge));
  } else {
    const chNum = opts.showNumericBadge ? (meta?.chapterOrder || index + 1) : index + 1;
    const digitsFrag = buildStoryDigits(chNum, true);
    if (digitsFrag) topNum.append(digitsFrag);
    else topNum.append(el('span', 'poster-num-fallback', String(chNum).padStart(2, '0')));
  }
  card.append(topNum);

  // Pos: 812x1137 inner movie poster window
  const artWindow = el('div', 'poster-art-window');
  const coverUrl = chapterCover(chapter);
  if (coverUrl) {
    const img = el('img', 'poster-art-img');
    img.src = coverUrl;
    img.alt = chapter.title;
    img.loading = 'lazy';
    artWindow.append(img);
  } else {
    artWindow.append(el('div', 'poster-art-fallback', chapter.title));
  }

  if (opts.showWhiteTitlePill || !coverUrl) {
    artWindow.append(el('div', 'poster-white-banner', chapter.title));
  } else {
    artWindow.append(el('div', 'poster-hover-caption', chapter.title));
  }
  card.append(artWindow);

  // EpisodeCount pos=(0, -624): Now #fdea89 / Slash #62867e / Max #fdea89
  const bottomCount = el('div', `poster-bottom-count${total > 0 && watched >= total ? ' is-done' : ''}`);
  bottomCount.append(
    el('span', 'pc-now', String(watched)),
    el('span', 'pc-slash', '/'),
    el('span', 'pc-max', String(total)),
  );
  card.append(bottomCount);

  card.addEventListener('click', () => {
    if (chapter.episodes.length === 1) {
      theaterAudio.playSfx('sfxClick');
      requestOpenEpisode(chapter.episodes[0]);
      return;
    }
    theaterAudio.playSfx('sfxEnterEpisodeList');
    selectedChapter = {section, category: chapter.category, chapterId: chapter.id};
    renderTheater();
  });

  return card;
}

function buildPosterStrip(
  chapters: readonly ChapterGroup[],
  section: Exclude<TheaterSection, 'lobby'>,
  opts: {showWhiteTitlePill: boolean; showNumericBadge: boolean},
): HTMLDivElement {
  const wrap = el('div', 'poster-strip-wrap');
  const strip = el('div', 'poster-strip');
  attachHorizontalWheel(strip);

  chapters.forEach((ch, idx) => {
    strip.append(createPosterCard(ch, idx, section, opts));
  });

  wrap.append(strip);
  return wrap;
}

// ============================================================================
// Screen 2A: Main Story Season Select (05_main_story) & Chapter Wall (06_main_chapters)
// ============================================================================
function renderMainStory() {
  const mainCat = categoryById.get(101);
  const allChapters = mainCat?.chapters ?? [];
  const seasons = new Map<number, ChapterGroup[]>();
  for (const ch of allChapters) {
    const s = chapterMeta(ch)?.seasonUid || (ch.chapterUid >= 101200 ? 2 : 1);
    const list = seasons.get(s) ?? [];
    list.push(ch);
    seasons.set(s, list);
  }
  const seasonNums = [...seasons.keys()].sort((a, b) => a - b);
  if (!seasons.has(activeMainSeason) && seasonNums.length) {
    activeMainSeason = seasonNums[0];
  }

  const view = el('section', `theater-subview main-${mainViewMode}`);
  const bg = el('img', 'theater-scene-bg dimmed');
  bg.src = sprite('storymenu_bg');
  bg.alt = '';
  view.append(bg);

  if (mainViewMode === 'seasons') {
    // Exact StorySeasonSlot prefab: SeasonStoryChapterSlot_Slot (9-sliced) + ScreenMask + ScreenFrame (9-sliced)
    const seasonArea = el('div', 'season-cards-area');
    attachHorizontalWheel(seasonArea);
    const slotBaseUrl = sprite('SeasonStoryChapterSlot_Slot');
    const slotFrameUrl = sprite('SeasonStoryChapterSlot_SlotFrame');
    const pat1Url = sprite('SeasonStoryChapterSlot_Pattern_1');

    for (const s of seasonNums) {
      const list = seasons.get(s) ?? [];
      const card = el('button', 'season-crt-card');
      card.type = 'button';
      card.dataset.season = String(s);

      if (slotBaseUrl) {
        const baseDiv = el('div', 'season-slot-base');
        baseDiv.style.borderImageSource = `url("${slotBaseUrl}")`;
        card.append(baseDiv);
      }

      const screen = el('div', 'season-crt-screen');
      const coverUrl = mediaUrl(storyUi.seasons[String(s)]?.coverUrl) || (list[0] ? chapterCover(list[0]) : '');
      if (coverUrl) {
        const im = el('img', 'season-crt-img');
        im.src = coverUrl;
        im.alt = `Season ${s}`;
        screen.append(im);
      }
      if (pat1Url) {
        const pat = el('div', 'season-crt-pattern');
        pat.style.backgroundImage = `url("${pat1Url}")`;
        screen.append(pat);
      }
      card.append(screen);

      if (slotFrameUrl) {
        const frameDiv = el('div', 'season-slot-frame');
        frameDiv.style.borderImageSource = `url("${slotFrameUrl}")`;
        card.append(frameDiv);
      }

      card.append(
        el('span', 'crt-cinema-mark', prefs.ui === 'en' ? 'CINEMA' : prefs.ui === 'ja' ? 'シネマ' : '影院'),
      );

      const badge = el('div', 'season-crt-badge');
      const numSpan = el('span', 'season-crt-num');
      const digits = buildStoryDigits(s, false);
      if (digits) numSpan.append(digits);
      else numSpan.textContent = String(s);
      badge.append(numSpan, el('span', 'season-crt-word', prefs.ui === 'en' ? 'SEASON' : prefs.ui === 'ja' ? 'シーズン' : '赛季'));
      card.append(badge);

      card.addEventListener('click', () => {
        theaterAudio.playSfx('sfxClick');
        activeMainSeason = s;
        mainViewMode = 'chapters';
        renderTheater();
      });
      seasonArea.append(card);
    }

    const rightBooth = createTicketBooth({placement: 'right'});
    view.append(seasonArea, rightBooth);
  } else {
    // 06_main_chapters.png: Clean full-width horizontal movie poster gallery!
    const visibleChapters = seasons.get(activeMainSeason) ?? [];
    if (seasonNums.length > 1) {
      const pillBar = el('div', 'floating-filter-bar');
      for (const s of seasonNums) {
        const btn = el(
          'button',
          `tc-filter-pill${s === activeMainSeason ? ' active' : ''}`,
          prefs.ui === 'en' ? `Season ${s}` : prefs.ui === 'ja' ? `シーズン ${s}` : `第 ${s} 季`,
        );
        btn.type = 'button';
        btn.addEventListener('click', () => {
          theaterAudio.playSfx('sfxClick');
          activeMainSeason = s;
          renderTheater();
        });
        pillBar.append(btn);
      }
      view.append(pillBar);
    }
    view.append(buildPosterStrip(visibleChapters, 'main', {showWhiteTitlePill: false, showNumericBadge: true}));
  }

  theaterStage.append(view);
}

// ============================================================================
// Screen 2B: Hero Story 2-Row Film-Reel Shelf (Exact Match to 08_hero_list.png)
// ============================================================================
function renderHeroesView() {
  const c = copy(prefs.ui);
  const view = el('section', 'heroes-view');

  const shelfBg = sprite('hero_list_bg');
  if (shelfBg) {
    const bg = el('img', 'theater-scene-bg hero-shelf-bg');
    bg.src = shelfBg;
    bg.alt = '';
    view.append(bg);
  }

  const availableCats = HERO_SECTION_CATEGORIES.filter(id => categoryById.has(id));
  if (!availableCats.includes(activeHeroCategory) && availableCats.length) {
    activeHeroCategory = availableCats[0];
  }

  // Top-right cream-green filter pills matching 08_hero_list.png
  const controls = el('div', 'heroes-controls');
  const subtabs = el('div', 'heroes-pill-group');
  for (const id of availableCats) {
    const g = categoryById.get(id)!;
    const btn = el('button', `tc-filter-pill${id === activeHeroCategory ? ' active' : ''}`, g.title);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      theaterAudio.playSfx('sfxClick');
      activeHeroCategory = id;
      renderTheater();
    });
    subtabs.append(btn);
  }

  const persWrap = el('div', 'heroes-pill-group');
  const allBtn = el('button', `tc-filter-pill${activePersonality === 'ALL' ? ' active' : ''}`, c.allPersonalities);
  allBtn.type = 'button';
  allBtn.addEventListener('click', () => {
    theaterAudio.playSfx('sfxClick');
    activePersonality = 'ALL';
    renderTheater();
  });
  persWrap.append(allBtn);

  for (const p of PERSONALITIES) {
    const btn = el('button', `tc-filter-pill${activePersonality === p.id ? ' active' : ''}`, p.labels[prefs.ui]);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      theaterAudio.playSfx('sfxClick');
      activePersonality = p.id;
      renderTheater();
    });
    persWrap.append(btn);
  }
  controls.append(subtabs, persWrap);
  view.append(controls);

  // 2-Row Horizontal Film-Reel Display Shelf
  const shelf = el('div', 'heroes-reel-shelf');
  attachHorizontalWheel(shelf);

  const activeCat = categoryById.get(activeHeroCategory);
  const chapters = (activeCat?.chapters ?? []).filter(ch => {
    if (activePersonality === 'ALL') return true;
    return chapterMeta(ch)?.personality === activePersonality;
  });

  // Exact StoryMenuHeroListSlot prefab: pink FilmCase_1 + FilmCase_Back + HeroSlot + Film_4 strip
  const pinkCaseUrl = sprite('StoryMenuHeroListSlot_FilmCase_1');
  const caseBackUrl = sprite('StoryMenuHeroListSlot_FilmCase_Back');

  for (const ch of chapters) {
    const meta = chapterMeta(ch);
    const portraitUrl = mediaUrl(meta?.portraitUrl || meta?.coverUrl);
    const watched = chapterWatchedCount(ch);
    const total = ch.episodes.length;

    const card = el('button', 'film-reel-card');
    card.type = 'button';

    const disc = el('div', 'reel-disc-wrap');
    if (caseBackUrl) {
      const bk = el('img', 'reel-case-back');
      bk.src = caseBackUrl;
      bk.alt = '';
      bk.loading = 'lazy';
      disc.append(bk);
    }
    if (pinkCaseUrl) {
      const caseImg = el('img', 'reel-case-img');
      caseImg.src = pinkCaseUrl;
      caseImg.alt = '';
      caseImg.loading = 'lazy';
      disc.append(caseImg);
    }
    const ring = el('div', 'reel-portrait-ring');
    if (portraitUrl) {
      const pImg = el('img', 'reel-portrait-img');
      pImg.src = portraitUrl;
      pImg.alt = ch.title;
      pImg.loading = 'lazy';
      ring.append(pImg);
    }
    disc.append(ring);

    const prog = el('span', `reel-progress-pill${total > 0 && watched >= total ? ' done' : ''}`, `${watched}/${total}`);
    disc.append(prog);

    const stripName = el('div', 'reel-filmstrip-name');
    stripName.append(el('span', 'reel-name-text', ch.title));
    card.append(disc, stripName);

    card.addEventListener('click', () => {
      if (ch.episodes.length === 1) {
        theaterAudio.playSfx('sfxClick');
        requestOpenEpisode(ch.episodes[0]);
      } else {
        theaterAudio.playSfx('sfxEnterEpisodeList');
        selectedChapter = {section: 'heroes', category: ch.category, chapterId: ch.id};
        renderTheater();
      }
    });
    shelf.append(card);
  }

  view.append(shelf);
  theaterStage.append(view);
}

// ============================================================================
// Screen 2C: Rerun Cinema Preview Stage (Exact Match to 12_rerun_events.png)
// ============================================================================
function renderRerunView() {
  const c = copy(prefs.ui);
  const rerunCatIds = [107, 108].filter(id => categoryById.has(id));
  if (!rerunCatIds.includes(activeRerunCategory) && rerunCatIds.length) {
    activeRerunCategory = rerunCatIds[0];
  }
  const activeCat = categoryById.get(activeRerunCategory);
  const chapters = activeCat?.chapters ?? [];
  if (!chapters.length) {
    currentSection = 'lobby';
    renderTheater();
    return;
  }

  const featured = chapters.find(ch => ch.id === activeRerunChapterId) ?? chapters[0];
  activeRerunChapterId = featured.id;

  const view = el('section', 'rerun-view');
  const bgUrl = sprite('rerun_bg');
  if (bgUrl) {
    const bg = el('img', 'theater-scene-bg rerun-cinema-bg');
    bg.src = bgUrl;
    bg.alt = '';
    view.append(bg);
  }

  const openFeatured = () => {
    if (featured.episodes.length === 1) {
      theaterAudio.playSfx('sfxClick');
      requestOpenEpisode(featured.episodes[0]);
    } else {
      theaterAudio.playSfx('sfxEnterEpisodeList');
      selectedChapter = {section: 'rerun', category: featured.category, chapterId: featured.id};
      renderTheater();
    }
  };

  // Left: Stylized Glowing Event Title + Episode Preview Summary
  const info = el('div', 'rerun-left-info');
  info.append(
    el('h2', 'rerun-logo-title', featured.title),
    el(
      'p',
      'rerun-synopsis',
      featured.episodes
        .slice(0, 4)
        .map((e, i) => `${i + 1}. ${episodeTitle(e, prefs.ui)}`)
        .join('\n') + (featured.episodes.length > 4 ? `\n… (${c.episodesCount(featured.episodes.length)})` : ''),
    ),
  );

  // Right: Framed Cinema Screen aligned right into windowstoryrerun_background.png
  const screenBtn = el('button', 'rerun-screen-viewport');
  screenBtn.type = 'button';
  screenBtn.addEventListener('click', openFeatured);
  const cover = chapterCover(featured);
  if (cover) {
    const img = el('img', 'rerun-screen-img');
    img.src = cover;
    img.alt = featured.title;
    screenBtn.append(img);
  } else {
    screenBtn.append(el('div', 'poster-art-fallback', featured.title));
  }

  // Native WindowStoryRerun_Btn_1 green CTA button (9-sliced border 124,0,122,0)
  const enterBtn = el('button', 'rerun-enter-btn');
  enterBtn.type = 'button';
  const enterBgUrl = sprite('WindowStoryRerun_Btn_1');
  if (enterBgUrl) enterBtn.style.borderImageSource = `url("${enterBgUrl}")`;
  enterBtn.append(svgIcon('play'), el('span', undefined, prefs.ui === 'zh-CN' ? '入场' : prefs.ui === 'zh-TW' ? '入場' : c.enterWatch));
  enterBtn.addEventListener('click', openFeatured);

  // Bottom Teal Category Tabs (native WindowStoryRerun_Btn_3 active / Btn_4 dim) + StoryRerunSlot Strip
  const bottomDock = el('div', 'rerun-bottom-dock');
  const tabRow = el('div', 'rerun-cat-tabs');
  const tabOnUrl = sprite('WindowStoryRerun_Btn_3');
  const tabOffUrl = sprite('WindowStoryRerun_Btn_4');
  for (const id of rerunCatIds) {
    const g = categoryById.get(id)!;
    const isAct = id === activeRerunCategory;
    const label = id === 107 ? (prefs.ui === 'zh-CN' ? '主题剧院' : prefs.ui === 'zh-TW' ? '主題劇院' : g.title) : g.title;
    const btn = el('button', `rerun-teal-tab${isAct ? ' active' : ''}`, label);
    btn.type = 'button';
    const tUrl = isAct ? tabOnUrl : tabOffUrl;
    if (tUrl) btn.style.backgroundImage = `url("${tUrl}")`;
    btn.addEventListener('click', () => {
      theaterAudio.playSfx('sfxClick');
      activeRerunCategory = id;
      activeRerunChapterId = null;
      renderTheater();
    });
    tabRow.append(btn);
  }
  bottomDock.append(tabRow);

  const checkUrl = sprite('WindowStoryRerun_Icon_Check_1');
  const scroller = el('div', 'rerun-banner-scroll');
  attachHorizontalWheel(scroller);
  for (const ch of chapters) {
    const chW = chapterWatchedCount(ch);
    const chT = ch.episodes.length;
    const pct = chT > 0 ? Math.round((chW / chT) * 100) : 0;
    const isSel = ch.id === featured.id;
    const slot = el('button', `rerun-slot${isSel ? ' active' : ''}`);
    slot.type = 'button';

    const thumbWrap = el('div', 'rerun-slot-thumb');
    const url = chapterCover(ch);
    if (url) {
      const img = el('img', 'rerun-slot-img');
      img.src = url;
      img.alt = ch.title;
      img.loading = 'lazy';
      thumbWrap.append(img);
    } else {
      thumbWrap.append(el('div', 'poster-art-fallback', ch.title));
    }
    if (isSel) {
      const chkWrap = el('div', 'rerun-sel-check');
      if (checkUrl) {
        const ci = el('img');
        ci.src = checkUrl;
        ci.alt = '✓';
        chkWrap.append(ci);
      } else {
        chkWrap.textContent = '✓';
      }
      thumbWrap.append(chkWrap);
    }
    thumbWrap.append(el('div', 'rerun-slot-title', ch.title));

    const bar = el('div', 'rerun-slot-bar');
    const fill = el('div', 'rerun-slot-bar-fill');
    fill.style.width = `${pct}%`;
    bar.append(fill);

    slot.append(thumbWrap, bar, el('div', 'rerun-slot-count', `${chW} / ${chT}`));
    slot.addEventListener('click', () => {
      theaterAudio.playSfx('sfxClick');
      if (activeRerunChapterId === ch.id) {
        openFeatured();
      } else {
        activeRerunChapterId = ch.id;
        renderTheater();
      }
    });
    scroller.append(slot);
  }
  bottomDock.append(scroller);

  view.append(info, screenBtn, enterBtn, bottomDock);
  theaterStage.append(view);
}

// ============================================================================
// Screen 2D: Dimension (09_dimension) & Story Replay (10_replay) with Left Booth
// ============================================================================
function renderTabbedPosterView(section: 'frontier' | 'replay') {
  const catIds = (section === 'frontier' ? FRONTIER_SECTION_CATEGORIES : REPLAY_SECTION_CATEGORIES).filter(id =>
    categoryById.has(id),
  );
  let activeId = section === 'frontier' ? activeFrontierCategory : activeReplayCategory;
  if (!catIds.includes(activeId) && catIds.length) {
    activeId = catIds[0];
    if (section === 'frontier') activeFrontierCategory = activeId;
    else activeReplayCategory = activeId;
  }

  const view = el('section', `theater-subview booth-left-view section-${section}`);
  const bg = el('img', 'theater-scene-bg dimmed');
  bg.src = sprite('storymenu_bg');
  bg.alt = '';
  view.append(bg);

  // Far-left StoryChapterTabGroup: native storytab_back pole + storytab_btnbase1/2 + storytab_btnicon!
  if (catIds.length > 1) {
    const rail = el('aside', 'replay-pole-rail');
    const pole = el('div', 'replay-pole-bar');
    const poleUrl = sprite('storytab_back');
    if (poleUrl) pole.style.backgroundImage = `url("${poleUrl}")`;
    rail.append(pole);
    const btnIconUrl = sprite('storytab_btnicon');
    const tabOn = sprite('storytab_btnbase1');
    const tabOff = sprite('storytab_btnbase2');
    for (const id of catIds) {
      const g = categoryById.get(id)!;
      const isActive = id === activeId;
      const btn = el('button', `replay-pole-tab${isActive ? ' active' : ''}`);
      btn.type = 'button';
      const baseSrc = isActive ? tabOn : tabOff;
      if (baseSrc) btn.style.backgroundImage = `url("${baseSrc}")`;
      if (isActive && btnIconUrl) {
        const ic = el('img', 'replay-tab-icon');
        ic.src = btnIconUrl;
        ic.alt = '';
        btn.append(ic);
      }
      btn.append(el('span', 'replay-tab-label', g.title));
      btn.addEventListener('click', () => {
        theaterAudio.playSfx('sfxClick');
        if (section === 'frontier') activeFrontierCategory = id;
        else activeReplayCategory = id;
        renderTheater();
      });
      rail.append(btn);
    }
    view.append(rail);
  }

  // Left-slid Renewa Booth (matches 09_dimension.png & 10_replay.png!)
  const leftBooth = createTicketBooth({placement: catIds.length > 1 ? 'left-tabbed' : 'left'});
  view.append(leftBooth);

  // Right-side horizontal movie poster strip with crisp white title pill
  const activeCat = categoryById.get(activeId);
  const stripContainer = el('div', 'booth-side-posters');
  stripContainer.append(
    buildPosterStrip(activeCat?.chapters ?? [], section, {showWhiteTitlePill: true, showNumericBadge: false}),
  );
  view.append(stripContainer);
  theaterStage.append(view);
}

// ============================================================================
// Screen 3: Episode List Theater (Exact Match to 07_episode_list.png)
// ============================================================================
function renderEpisodeList() {
  if (!selectedChapter) return;
  const c = copy(prefs.ui);
  const cat = categoryById.get(selectedChapter.category);
  if (!cat) {
    selectedChapter = null;
    renderTheater();
    return;
  }
  const chIndex = cat.chapters.findIndex(x => x.id === selectedChapter!.chapterId);
  const chapter = chIndex >= 0 ? cat.chapters[chIndex] : cat.chapters[0];
  if (!chapter) {
    selectedChapter = null;
    renderTheater();
    return;
  }

  const view = el('section', 'episodes-view');
  const meta = chapterMeta(chapter);

  // Layer 1 (Back): Live ScenarioPage_Background_Back Spine (exact Unity anim=Idle_2, sc=0.80!)
  const backSpineHost = el('div', 'ep-auditorium-back');
  // Layer 3 (Front): Live ScenarioPage_Background_Front Spine (exact Unity anim=Idle_1, sc=0.80!)
  const frontSpineHost = el('div', 'ep-auditorium-front');

  const backRef = storyUi.spines?.scenariopage_back;
  const frontRef = storyUi.spines?.scenariopage_front;
  if (backRef) {
    const token = spineMountToken;
    void import('./theater-spine.ts')
      .then(({mountTheaterSpine}) =>
        mountTheaterSpine(backSpineHost, {
          skeletonUrl: mediaUrl(backRef.skeletonUrl),
          atlasUrl: mediaUrl(backRef.atlasUrl),
          width: 2560,
          height: 1440,
          animation: 'Idle_2',
          scale: 0.8,
          anchorX: 0.5,
          anchorY: 0.503,
        }),
      )
      .then(handle => {
        if (token !== spineMountToken || !backSpineHost.isConnected) {
          handle.destroy();
          return;
        }
        activeSpines.push(handle);
      })
      .catch(() => {});
  }
  if (frontRef) {
    const token = spineMountToken;
    void import('./theater-spine.ts')
      .then(({mountTheaterSpine}) =>
        mountTheaterSpine(frontSpineHost, {
          skeletonUrl: mediaUrl(frontRef.skeletonUrl),
          atlasUrl: mediaUrl(frontRef.atlasUrl),
          width: 2560,
          height: 1440,
          animation: 'Idle_1',
          scale: 0.8,
          anchorX: 0.5,
          anchorY: 0.503,
        }),
      )
      .then(handle => {
        if (token !== spineMountToken || !frontSpineHost.isConnected) {
          handle.destroy();
          return;
        }
        activeSpines.push(handle);
      })
      .catch(() => {});
  }

  // Layer 2 (Middle): WindowEpisodeList/BGPanel/Center at EXACT Unity pos=(+226.81, +195.06)!
  const screenStage = el('div', 'ep-cinema-screen-stage');
  const chNum = chapter.category === 101 ? (meta?.chapterOrder || chIndex + 1) : chIndex + 1;
  const neonHeader = el('div', 'ep-neon-header');
  const numRow = el('div', 'ep-neon-num-row');
  const titleDecoUrl = sprite('StoryRerun_Title_Deco');
  if (titleDecoUrl) {
    const dL = el('img', 'ep-title-deco left');
    dL.src = titleDecoUrl;
    dL.alt = '';
    numRow.append(dL);
  }
  const numBox = el('div', 'ep-neon-num');
  if (meta?.isBonus) {
    numBox.textContent = c.bonusBadge;
  } else {
    const digits = buildStoryDigits(chNum, false);
    if (digits) numBox.append(digits);
    else numBox.textContent = String(chNum);
  }
  numRow.append(numBox);
  if (titleDecoUrl) {
    const dR = el('img', 'ep-title-deco right');
    dR.src = titleDecoUrl;
    dR.alt = '';
    numRow.append(dR);
  }
  neonHeader.append(numRow, el('h2', 'ep-neon-title', chapter.title));

  const projectionBox = el('div', 'ep-projection-screen');
  const coverUrl = chapterCover(chapter);
  if (coverUrl) {
    const img = el('img', 'ep-projection-img');
    img.src = coverUrl;
    img.alt = chapter.title;
    projectionBox.append(img);
  } else {
    projectionBox.append(el('div', 'poster-art-fallback', chapter.title));
  }
  const gridOverlay = el('div', 'ep-projection-grid');
  const patLineUrl = sprite('PopUpContentStoryUnlock_Pattern_Line');
  if (patLineUrl) gridOverlay.style.backgroundImage = `url("${patLineUrl}")`;
  projectionBox.append(gridOverlay);
  screenStage.append(neonHeader, projectionBox);

  // Prev / Next Chapter Neon Pink Chevrons
  if (chIndex > 0) {
    const prevCh = el('button', 'ep-neon-chevron prev');
    prevCh.type = 'button';
    prevCh.title = cat.chapters[chIndex - 1].title;
    prevCh.append(svgIcon('prev'));
    prevCh.addEventListener('click', () => {
      theaterAudio.playSfx('sfxClick');
      selectedChapter = {...selectedChapter!, chapterId: cat.chapters[chIndex - 1].id};
      renderTheater();
    });
    view.append(prevCh);
  }
  if (chIndex < cat.chapters.length - 1) {
    const nextCh = el('button', 'ep-neon-chevron next');
    nextCh.type = 'button';
    nextCh.title = cat.chapters[chIndex + 1].title;
    nextCh.append(svgIcon('next'));
    nextCh.addEventListener('click', () => {
      theaterAudio.playSfx('sfxClick');
      selectedChapter = {...selectedChapter!, chapterId: cat.chapters[chIndex + 1].id};
      renderTheater();
    });
    view.append(nextCh);
  }

  // Layer 4 (Bottom Dock): Exact EpisodeSlot prefab with all 5 native layered ticket sprites!
  const bottomDock = el('div', 'ep-ticket-dock');
  const watched = chapterWatchedCount(chapter);
  const total = chapter.episodes.length;
  const listHead = el('div', 'ep-list-header');
  const iconUrl = sprite('Story_Icon_List');
  if (iconUrl) {
    const ic = el('img', 'ep-list-icon');
    ic.src = iconUrl;
    ic.alt = '';
    listHead.append(ic);
  }
  const countPill = el('span', 'ep-count-pill');
  const epCountIcon = sprite('StoryMenu_Icon_EpisodeCount');
  if (epCountIcon) {
    const ci = el('img', 'ep-count-icon-img');
    ci.src = epCountIcon;
    ci.alt = '';
    countPill.append(ci);
  } else {
    countPill.append(el('span', 'ep-bars-icon'));
  }
  countPill.append(el('span', undefined, `${watched} / ${total}`));
  listHead.append(el('span', 'ep-list-label', c.screeningList), countPill);
  bottomDock.append(listHead);

  const strip = el('div', 'ep-ticket-strip');
  attachHorizontalWheel(strip);
  const outBaseUrl = sprite('Story_Ticket_OutBase');
  const outEdgeUrl = sprite('Story_Ticket_OutEdge');
  const inBaseUrl = sprite('story_ticket_inbase');
  const inEdgeUrl = sprite('story_ticket_inedge');
  const ticketHead = sprite('Story_Ticket_Head');
  const episodeWord = prefs.ui === 'en' ? 'EPISODE' : prefs.ui === 'ja' ? 'エピソード' : '片段';

  chapter.episodes.forEach((ep, idx) => {
    const isDone = completedSet.has(ep.uid);
    const bm = !isDone ? bookmarkMap.get(ep.uid) : undefined;
    const pct = bm ? Math.max(1, Math.min(99, Math.round(bm.progress * 100))) : 0;

    const ticket = el('button', `cinema-ticket${isDone ? ' is-watched' : ''}${bm ? ' has-resume' : ''}`);
    ticket.type = 'button';
    ticket.dataset.episodeUid = String(ep.uid);

    // 1. Native 9-sliced Story_Ticket_OutBase (border 151,0,22,0)
    const outBase = el('div', 'ticket-out-base');
    if (outBaseUrl) outBase.style.borderImageSource = `url("${outBaseUrl}")`;
    ticket.append(outBase);

    // 2. Native 9-sliced Story_Ticket_OutEdge (border 85,0,39,0)
    const outEdge = el('div', 'ticket-out-edge');
    if (outEdgeUrl) outEdge.style.borderImageSource = `url("${outEdgeUrl}")`;
    ticket.append(outEdge);

    // 3. Native story_ticket_inbase + story_ticket_inedge (contains real pink leaves & 3 stars!)
    if (inBaseUrl) {
      const ib = el('img', 'ticket-in-base');
      ib.src = inBaseUrl;
      ib.alt = '';
      ticket.append(ib);
    }
    if (inEdgeUrl) {
      const ie = el('img', 'ticket-in-edge');
      ie.src = inEdgeUrl;
      ie.alt = '';
      ticket.append(ie);
    }

    // 4. Native Story_Ticket_Head + Story_NumberFont digits
    const headCloud = el('div', 'ticket-head-cloud');
    if (ticketHead) {
      const hImg = el('img', 'ticket-head-bg');
      hImg.src = ticketHead;
      hImg.alt = '';
      headCloud.append(hImg);
    }
    const numSpan = el('span', 'ticket-head-num');
    const digits = buildStoryDigits(idx + 1, false);
    if (digits) numSpan.append(digits);
    else numSpan.textContent = String(idx + 1);
    headCloud.append(numSpan);
    ticket.append(headCloud);

    // 5. Text_Subtitle (#af535f) + Text_Name (#4a3030) + optional resume badge
    const content = el('div', 'ticket-text-layer');
    content.append(
      el('span', 'ticket-subtitle', episodeWord),
      el('p', 'ticket-title', episodeTitle(ep, prefs.ui)),
    );
    if (bm) {
      content.append(el('span', 'ticket-resume-tag', c.statusResume(pct)));
    }
    ticket.append(content);

    ticket.addEventListener('click', () => {
      theaterAudio.playSfx('sfxClick');
      requestOpenEpisode(ep);
    });
    strip.append(ticket);
  });

  bottomDock.append(strip);
  view.append(backSpineHost, screenStage, frontSpineHost, bottomDock);
  theaterStage.append(view);
}

// ============================================================================
// Master Render Dispatcher
// ============================================================================
function renderTheater() {
  renderPortraitGuard();
  if (pixiTheater) {
    topbar.hidden = true;
    pixiTheater.updateContext({
      categories,
      allEpisodes: rawEpisodes,
      prefs,
      playerName: readStoredPlayerName() || defaultPlayerName(prefs.ui),
      watched: completedSet,
      bookmarks: bookmarkMap,
    });
    return;
  }
  topbar.hidden = false;
  clearActiveSpines();
  renderTopbar();
  theaterStage.replaceChildren();

  if (selectedChapter) {
    theaterAudio.setBgm('bgmEpisodeList');
    renderEpisodeList();
    return;
  }
  theaterAudio.setBgm('bgmTheater');
  switch (currentSection) {
    case 'main':
      renderMainStory();
      break;
    case 'heroes':
      renderHeroesView();
      break;
    case 'rerun':
      renderRerunView();
      break;
    case 'frontier':
      renderTabbedPosterView('frontier');
      break;
    case 'replay':
      renderTabbedPosterView('replay');
      break;
    default:
      renderLobby();
      break;
  }
}

// ============================================================================
// Native Trickcal Popup Chrome Builder (PopupOption Style)
// ============================================================================
function closeModal() {
  activeModal?.remove();
  activeModal = null;
}

function createTrickcalModal(title: string, options?: {wide?: boolean; onDismiss?: () => void}): {
  backdrop: HTMLDivElement;
  popup: HTMLDivElement;
  body: HTMLDivElement;
} {
  closeModal();
  const backdrop = el('div', 'tc-modal-backdrop');
  const popup = el('div', `tc-popup${options?.wide ? ' wide' : ''}`);
  popup.setAttribute('role', 'dialog');
  popup.setAttribute('aria-modal', 'true');

  const header = el('div', 'tc-popup-header');
  const leafL = sprite('popupHeaderLeft');
  const leafR = sprite('popupHeaderRight');
  if (leafL) {
    const maskL = el('span', 'tc-popup-leaf-l');
    maskL.style.webkitMaskImage = `url("${leafL}")`;
    maskL.style.maskImage = `url("${leafL}")`;
    header.append(maskL);
  }
  if (leafR) {
    const maskR = el('span', 'tc-popup-leaf-r');
    maskR.style.webkitMaskImage = `url("${leafR}")`;
    maskR.style.maskImage = `url("${leafR}")`;
    header.append(maskR);
  }
  header.append(el('h2', 'tc-popup-title', title));

  const closeBtn = el('button', 'tc-popup-close');
  closeBtn.type = 'button';
  const closeIconUrl = sprite('popupCloseIcon');
  if (closeIconUrl) {
    const img = el('img');
    img.src = closeIconUrl;
    img.alt = '×';
    closeBtn.append(img);
  } else {
    closeBtn.textContent = '×';
  }
  const dismiss = () => {
    closeModal();
    options?.onDismiss?.();
  };
  closeBtn.addEventListener('click', dismiss);
  backdrop.addEventListener('click', e => {
    if (e.target === backdrop) dismiss();
  });
  header.append(closeBtn);

  const body = el('div', 'tc-popup-body');
  popup.append(header, body);
  backdrop.append(popup);
  document.body.append(backdrop);
  activeModal = backdrop;
  return {backdrop, popup, body};
}

// ============================================================================
// First-Visit Player Name Onboarding Modal
// ============================================================================
function openOnboardingModal(onDone?: () => void) {
  const c = copy(prefs.ui);
  const defName = defaultPlayerName(prefs.ui);
  const {body} = createTrickcalModal(c.welcomeTitle, {
    onDismiss: () => {
      markPlayerNamePrompted();
      renderTopbar();
      onDone?.();
    },
  });

  const form = el('form');
  form.style.display = 'flex';
  form.style.flexDirection = 'column';
  form.style.gap = '12px';

  const group = el('div', 'tc-group-box');
  group.append(el('div', 'tc-group-head', c.nameLabel));
  const input = el('input', 'tc-input profile-input');
  input.type = 'text';
  input.maxLength = MAX_PLAYER_NAME_LENGTH;
  input.setAttribute('autocomplete', 'nickname');
  input.placeholder = c.namePlaceholder;
  input.value = readStoredPlayerName() ?? '';
  group.append(input, el('p', 'tc-hint', c.nameHint));

  const actions = el('div', 'tc-popup-actions');
  const skipBtn = el('button', 'tc-btn secondary', c.skipDefault(defName));
  skipBtn.type = 'button';
  skipBtn.addEventListener('click', () => {
    markPlayerNamePrompted();
    closeModal();
    renderTopbar();
    onDone?.();
  });
  const saveBtn = el('button', 'tc-btn primary', c.saveEnter);
  saveBtn.type = 'submit';
  actions.append(skipBtn, saveBtn);

  form.append(group, actions);
  form.addEventListener('submit', e => {
    e.preventDefault();
    const clean = sanitizePlayerName(input.value);
    if (clean) savePlayerName(clean);
    else markPlayerNamePrompted();
    closeModal();
    renderTopbar();
    onDone?.();
  });

  body.append(form);
  queueMicrotask(() => input.focus());
}

// ============================================================================
// Unified Trickcal PopupOption Settings Modal (Profile + Perf Panel + Lang + Cache)
// ============================================================================
function openSettingsModal(initialTab: 'general' | 'langCache' = 'general') {
  const c = copy(prefs.ui);
  const {popup, body} = createTrickcalModal(c.settingsTitle, {wide: true});

  let activeTab = initialTab;
  const tabBar = el('div', 'tc-popup-tabs');
  popup.insertBefore(tabBar, body);

  const renderTabsAndBody = () => {
    const curC = copy(prefs.ui);
    const curPc = perfCopy(prefs.ui);
    tabBar.replaceChildren();
    body.replaceChildren();

    const makeTab = (id: 'general' | 'langCache', label: string) => {
      const btn = el('button', `tc-popup-tab${activeTab === id ? ' active' : ''}`, label);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        activeTab = id;
        renderTabsAndBody();
      });
      return btn;
    };
    tabBar.append(makeTab('general', curC.tabGeneral), makeTab('langCache', curC.tabLangCache));

    if (activeTab === 'general') {
      // 1. Player Name Card
      const nameBox = el('div', 'tc-group-box');
      nameBox.append(el('div', 'tc-group-head', curC.nameLabel));
      const form = el('form');
      form.style.display = 'flex';
      form.style.gap = '8px';
      const input = el('input', 'tc-input profile-input');
      input.type = 'text';
      input.maxLength = MAX_PLAYER_NAME_LENGTH;
      input.setAttribute('autocomplete', 'nickname');
      input.placeholder = curC.namePlaceholder;
      input.value = readStoredPlayerName() ?? '';
      const saveBtn = el('button', 'tc-btn primary', curC.save);
      saveBtn.type = 'submit';
      form.append(input, saveBtn);
      form.addEventListener('submit', e => {
        e.preventDefault();
        const clean = sanitizePlayerName(input.value);
        savePlayerName(clean ?? '');
        renderTopbar();
        closeModal();
      });
      nameBox.append(form, el('p', 'tc-hint', curC.nameHint));
      body.append(nameBox);

      // 2. Performance Panel Toggle (Default OFF, synced with Player PopupDialogueSetting)
      const perfBox = el('div', 'tc-group-box');
      perfBox.append(el('div', 'tc-group-head', `${curPc.sectionTitle} · ${curPc.rowName}`));
      const perfRow = el('div', 'tc-option-row');
      const perfEnabled = readPerfPanelEnabled();
      const makePerfBtn = (val: boolean, label: string) => {
        const btn = el('button', `tc-radio-btn${perfEnabled === val ? ' selected' : ''}`);
        btn.type = 'button';
        btn.dataset.perfToggle = val ? 'on' : 'off';
        btn.append(el('span', 'radio-dot'), el('span', undefined, label));
        btn.addEventListener('click', () => {
          setGlobalPerfPanel(val);
          renderTabsAndBody();
        });
        return btn;
      };
      perfRow.append(makePerfBtn(false, curPc.off), makePerfBtn(true, curPc.on));
      perfBox.append(perfRow);
      body.append(perfBox);
    } else {
      // 1. UI Language
      const uiBox = el('div', 'tc-group-box');
      uiBox.append(el('div', 'tc-group-head', curC.uiLangLabel));
      const uiRow = el('div', 'tc-option-row');
      for (const item of TEXT_LANGS) {
        const btn = el('button', `tc-radio-btn${prefs.ui === item.code ? ' selected' : ''}`);
        btn.type = 'button';
        btn.append(el('span', 'radio-dot'), el('span', undefined, item.label));
        btn.addEventListener('click', () => {
          savePrefs({...prefs, ui: item.code});
          rebuildModel();
          renderTheater();
          popup.querySelector('.tc-popup-title')!.textContent = copy(prefs.ui).settingsTitle;
          renderTabsAndBody();
        });
        uiRow.append(btn);
      }
      uiBox.append(uiRow);
      body.append(uiBox);

      // 2. Story Language
      const stBox = el('div', 'tc-group-box');
      stBox.append(el('div', 'tc-group-head', curC.storyLangLabel));
      const stRow = el('div', 'tc-option-row');
      for (const item of TEXT_LANGS) {
        const btn = el('button', `tc-radio-btn${prefs.story === item.code ? ' selected' : ''}`);
        btn.type = 'button';
        btn.append(el('span', 'radio-dot'), el('span', undefined, item.label));
        btn.addEventListener('click', () => {
          savePrefs({...prefs, story: item.code});
          renderTabsAndBody();
        });
        stRow.append(btn);
      }
      stBox.append(stRow);
      body.append(stBox);

      // 3. Voice Language
      const vBox = el('div', 'tc-group-box');
      vBox.append(el('div', 'tc-group-head', curC.voiceLangLabel));
      const vRow = el('div', 'tc-option-row');
      for (const item of VOICE_LANGS) {
        const btn = el('button', `tc-radio-btn${prefs.voice === item.code ? ' selected' : ''}`);
        btn.type = 'button';
        btn.append(el('span', 'radio-dot'), el('span', undefined, item.label));
        btn.addEventListener('click', () => {
          savePrefs({...prefs, voice: item.code});
          renderTabsAndBody();
        });
        vRow.append(btn);
      }
      vBox.append(vRow);
      body.append(vBox);

      // 4. Global Cache Status & Clear
      const cacheBox = el('div', 'tc-group-box');
      const cacheHead = el('div', 'tc-group-head');
      cacheHead.append(el('span', undefined, curC.cacheTitle));
      const clearBtn = el('button', 'tc-btn danger-soft cache-clear-btn', curC.cacheClear);
      clearBtn.type = 'button';
      cacheHead.append(clearBtn);
      const statusP = el('p', 'tc-hint cache-status', curC.cacheLoading);
      cacheBox.append(cacheHead, statusP);
      body.append(cacheBox);

      void getGlobalCacheStats().then(stats => {
        if (!statusP.isConnected) return;
        if (!stats.supported) {
          statusP.textContent = curC.cacheUnsupported;
          clearBtn.disabled = true;
          return;
        }
        const mb =
          typeof stats.usageBytes === 'number' && stats.usageBytes > 0
            ? (stats.usageBytes / (1024 * 1024)).toFixed(1)
            : null;
        statusP.textContent = curC.cacheSummary(stats.entries, stats.mediaEntries, stats.dataEntries, mb);
        clearBtn.disabled = stats.entries === 0;
      });
      clearBtn.addEventListener('click', () => {
        clearBtn.disabled = true;
        void clearGlobalCaches().then(() => {
          if (!statusP.isConnected) return;
          statusP.textContent = curC.cacheCleared;
        });
      });
    }
  };

  renderTabsAndBody();
}

// ============================================================================
// Breakpoint Resume Modal (PopupOption Style)
// ============================================================================
function openResumeModal(ep: SiteEpisode, bookmark: EpisodeBookmark) {
  const c = copy(prefs.ui);
  const pct = Math.max(1, Math.min(99, Math.round(bookmark.progress * 100)));
  const {body} = createTrickcalModal(c.resumeTitle);

  const box = el('div', 'tc-group-box');
  box.append(
    el('div', 'tc-group-head', `${sanitizeDisplayText(ep.chapterTitle)} · ${episodeTitle(ep, prefs.ui)}`),
    el('p', 'tc-hint', c.resumeBody(pct, bookmark.snippet ?? '')),
  );

  const actions = el('div', 'tc-popup-actions');
  const restartBtn = el('button', 'tc-btn secondary', c.resumeRestart);
  restartBtn.type = 'button';
  restartBtn.addEventListener('click', () => {
    clearEpisodeBookmark(ep.uid);
    closeModal();
    launchEpisode(ep);
  });

  const contBtn = el('button', 'tc-btn primary', `${c.resumeContinue} (${pct}%)`);
  contBtn.type = 'button';
  contBtn.addEventListener('click', () => {
    closeModal();
    launchEpisode(ep, {eventUid: bookmark.eventUid, resume: true});
  });

  actions.append(restartBtn, contBtn);
  body.append(box, actions);
}

// ============================================================================
// Search Modal (PopupOption Style)
// ============================================================================
function openSearchModal() {
  const c = copy(prefs.ui);
  const {body} = createTrickcalModal(c.searchTitle, {wide: true});

  const box = el('div', 'tc-group-box');
  const input = el('input', 'tc-input');
  input.type = 'search';
  input.placeholder = c.searchPlaceholder;
  box.append(input);

  const results = el('div', 'tc-search-results');
  const renderResults = () => {
    results.replaceChildren();
    const q = input.value.trim();
    if (!q) {
      results.append(el('p', 'tc-hint', c.searchHint(rawEpisodes.length)));
      return;
    }
    const hits = rawEpisodes.filter(ep => matchesSearch(ep, q, prefs.ui)).slice(0, 60);
    if (!hits.length) {
      results.append(el('p', 'tc-hint', c.searchEmpty));
      return;
    }
    for (const ep of hits) {
      const btn = el('button', 'tc-search-item');
      btn.type = 'button';
      const main = el('div', 'tc-search-item-main');
      main.append(
        el('span', 'tc-search-item-title', episodeTitle(ep, prefs.ui)),
        el(
          'span',
          'tc-search-item-sub',
          `${categoryDisplayTitle(ep.category, ep.categoryTitle, prefs.ui)} · ${sanitizeDisplayText(ep.chapterTitle)}`,
        ),
      );
      const badge = el('span', `ticket-status-pill${completedSet.has(ep.uid) ? ' done' : ''}`, completedSet.has(ep.uid) ? c.statusWatched : c.statusPlay);
      btn.append(main, badge);
      btn.addEventListener('click', () => {
        closeModal();
        requestOpenEpisode(ep);
      });
      results.append(btn);
    }
  };

  input.addEventListener('input', renderResults);
  body.append(box, results);
  renderResults();
  queueMicrotask(() => input.focus());
}

// ============================================================================
// Replay Player Lifecycle
// ============================================================================
function setGlobalPerfPanel(enabled: boolean) {
  dirPerfPanel?.setEnabled(enabled && activePlayerEpisode === null, false);
  try {
    localStorage.setItem('trickcal-storyteller-perf-panel-v1', enabled ? '1' : '0');
  } catch {
    // ignore
  }
  if (playerFrame?.contentWindow) {
    try {
      playerFrame.contentWindow.postMessage({type: 'trickcal-perf-panel', enabled}, location.origin);
    } catch {
      // ignore
    }
  }
}

function requestOpenEpisode(ep: SiteEpisode) {
  syncProgress();
  if (!completedSet.has(ep.uid)) {
    const bm = getEpisodeBookmark(ep.uid);
    if (bm && bm.eventUid > 0) {
      openResumeModal(ep, bm);
      return;
    }
  }
  launchEpisode(ep);
}

function launchEpisode(ep: SiteEpisode, opts?: {eventUid?: number; resume?: boolean}) {
  closeModal();
  const nextUrl = new URL(location.href);
  nextUrl.searchParams.set('episode', String(ep.uid));
  if (location.search !== nextUrl.search) {
    history.pushState(null, '', nextUrl.pathname + nextUrl.search);
  }
  openPlayerStage(ep, opts);
}

function openPlayerStage(ep: SiteEpisode, opts?: {eventUid?: number; resume?: boolean}) {
  activePlayerEpisode = ep.uid;
  recordRecentEpisode(ep.uid);
  clearActiveSpines();
  pixiTheater?.setPaused(true);
  theaterAudio.setSuspended(true);
  // Pause directory perf panel while player iframe renders its own PixiJS/Spine perf HUD
  dirPerfPanel?.setEnabled(false, false);

  const c = copy(prefs.ui);
  const playback = selectPlayback(ep, prefs);
  const src = playerURL(base, ep, playback, {
    eventUid: opts?.eventUid,
    resume: opts?.resume,
    playerName: readStoredPlayerName(),
  });

  theaterShell.hidden = true;
  playerHost.hidden = false;
  playerHost.replaceChildren();

  const iframe = el('iframe', 'player-frame');
  iframe.src = src;
  iframe.allow = 'autoplay; fullscreen';
  playerFrame = iframe;

  const adj = adjacentEpisodes(categories, ep.uid);
  const bar = el('div', 'replay-bar');
  replayBar = bar;

  const backBtn = el('button', 'replay-pill back');
  backBtn.type = 'button';
  backBtn.append(svgIcon('back'), el('span', undefined, c.backToTheater));
  backBtn.addEventListener('click', () => exitPlayerStage(true));

  const titleChip = el('span', 'replay-title-chip', `${sanitizeDisplayText(ep.chapterTitle)} · ${episodeTitle(ep, prefs.ui)}`);

  const prevBtn = el('button', 'replay-pill', c.prevEp);
  prevBtn.type = 'button';
  prevBtn.disabled = !adj?.prev;
  if (adj?.prev) {
    const target = adj.prev;
    prevBtn.addEventListener('click', () => launchEpisode(target));
  }

  const nextBtn = el('button', 'replay-pill', c.nextEp);
  nextBtn.type = 'button';
  nextBtn.disabled = !adj?.next;
  if (adj?.next) {
    const target = adj.next;
    nextBtn.addEventListener('click', () => launchEpisode(target));
  }

  const fullBtn = el('button', 'replay-pill', document.fullscreenElement ? c.exitFullscreen : c.fullscreen);
  fullBtn.type = 'button';
  fullBtn.addEventListener('click', () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void playerHost.requestFullscreen?.().catch(() => {});
    }
  });

  bar.append(backBtn, titleChip, prevBtn, nextBtn, fullBtn);
  playerHost.append(iframe, bar);

  const resetIdle = () => {
    bar.classList.remove('idle');
    clearTimeout(replayIdleTimer);
    replayIdleTimer = window.setTimeout(() => bar.classList.add('idle'), 3200);
  };
  bar.addEventListener('pointerenter', resetIdle);
  resetIdle();
}

function exitPlayerStage(pushHistory = false) {
  const lastUid = activePlayerEpisode;
  activePlayerEpisode = null;
  clearTimeout(replayIdleTimer);
  playerFrame?.remove();
  playerFrame = null;
  replayBar = null;
  playerHost.replaceChildren();
  playerHost.hidden = true;
  theaterShell.hidden = false;

  if (document.fullscreenElement) {
    void document.exitFullscreen().catch(() => {});
  }

  if (pushHistory) {
    const cleanUrl = new URL(location.href);
    cleanUrl.searchParams.delete('episode');
    history.pushState(null, '', cleanUrl.pathname + cleanUrl.search);
  }

  try {
    const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (saved) prefs = new LanguageSettings(saved).value;
  } catch {
    // ignore
  }
  syncProgress();
  rebuildModel();

  if (lastUid !== null) {
    const ep = episodeByUid.get(lastUid);
    if (ep) {
      const section = theaterSectionForCategory(ep.category);
      const cat = categoryById.get(ep.category);
      const ch = cat?.chapters.find(x => x.episodes.some(r => r.uid === ep.uid));
      if (ch && ch.episodes.length > 1) {
        currentSection = section;
        selectedChapter = {section, category: ep.category, chapterId: ch.id};
      }
    }
  }

  pixiTheater?.setPaused(false);
  renderTheater();
  theaterAudio.setSuspended(false);
  // Restore directory perf panel if user enabled it
  if (readPerfPanelEnabled()) {
    dirPerfPanel?.setEnabled(true, false);
  }
}

// Listen for messages from player iframe (completion, episode change, perf toggle)
window.addEventListener('message', ev => {
  if (ev.origin !== location.origin || !ev.data || typeof ev.data !== 'object') return;
  const msg = ev.data as {type?: string; episodeUid?: number; completed?: boolean; enabled?: boolean};
  if (msg.type === 'trickcal-episode-state' && typeof msg.episodeUid === 'number' && msg.completed) {
    markEpisodeCompleted(msg.episodeUid);
    syncProgress();
  } else if (msg.type === 'trickcal-episode-change' && typeof msg.episodeUid === 'number') {
    activePlayerEpisode = msg.episodeUid;
    const ep = episodeByUid.get(msg.episodeUid);
    if (ep && replayBar) {
      const chip = replayBar.querySelector('.replay-title-chip');
      if (chip) chip.textContent = `${sanitizeDisplayText(ep.chapterTitle)} · ${episodeTitle(ep, prefs.ui)}`;
    }
  } else if (msg.type === 'trickcal-perf-panel' && typeof msg.enabled === 'boolean') {
    try {
      localStorage.setItem('trickcal-storyteller-perf-panel-v1', msg.enabled ? '1' : '0');
    } catch {
      // ignore
    }
  }
});

window.addEventListener('popstate', () => {
  const raw = new URLSearchParams(location.search).get('episode');
  const uid = raw ? Number(raw) : NaN;
  if (Number.isFinite(uid) && episodeByUid.has(uid)) {
    const ep = episodeByUid.get(uid)!;
    if (activePlayerEpisode !== ep.uid) openPlayerStage(ep);
  } else if (activePlayerEpisode !== null) {
    exitPlayerStage(false);
  }
});

document.addEventListener('fullscreenchange', () => {
  if (!replayBar) return;
  const c = copy(prefs.ui);
  const pills = replayBar.querySelectorAll<HTMLButtonElement>('.replay-pill');
  const fullBtn = pills[pills.length - 1];
  if (fullBtn) fullBtn.textContent = document.fullscreenElement ? c.exitFullscreen : c.fullscreen;
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && activeModal) {
    closeModal();
  }
});

// ============================================================================
// Boot
// ============================================================================
async function boot() {
  void registerGlobalCache(base);
  renderPortraitGuard();
  const bootStatus = el('div', 'theater-loading is-loading', copy(prefs.ui).loading);
  bootStatus.setAttribute('role', 'status');
  theaterStage.append(bootStatus);

  const [catRes, uiRes, prefabsRes] = await Promise.all([
    fetch(base + 'data/test-catalog.json'),
    fetch(base + 'data/story-ui.json').catch(() => null),
    fetch(base + 'data/story-prefabs.json').catch(() => null),
  ]);
  if (!catRes.ok) throw new Error(`HTTP ${catRes.status}`);
  const catalog = (await catRes.json()) as SiteCatalog;
  if (uiRes && uiRes.ok) {
    try {
      storyUi = (await uiRes.json()) as StoryUiManifest;
    } catch {
      // Fall back to empty manifest if malformed
    }
  }
  if (prefabsRes && prefabsRes.ok) {
    try {
      storyPrefabs = (await prefabsRes.json()) as StoryPrefabsData;
    } catch {
      storyPrefabs = null;
    }
  }

  injectGameFonts();
  if (storyUi.audio) {
    theaterAudio.configure({
      bgmTheater: mediaUrl(storyUi.audio.bgmTheater),
      bgmEpisodeList: mediaUrl(storyUi.audio.bgmEpisodeList),
      sfxEnterEpisodeList: mediaUrl(storyUi.audio.sfxEnterEpisodeList),
      sfxDoorOpen: mediaUrl(storyUi.audio.sfxDoorOpen),
      sfxClick: mediaUrl(storyUi.audio.sfxClick),
    });
  }
  rawEpisodes = storyDirectoryEpisodes(catalog.episodes);
  syncProgress();
  rebuildModel();

  dirPerfPanel = new PerfPanelController({
    lang: prefs.ui,
    canMount: () => activePlayerEpisode === null,
    provider: () => ({
      mode: 'directory',
      locationLabel: currentScreenTitle(),
    }),
  });

  if (storyPrefabs) {
    topbar.hidden = true;
    // Pixi rasterizes text on first draw. A later CSS font swap cannot
    // retroactively replace those textures or their measured line widths.
    await Promise.allSettled([
      document.fonts.load('44px "KN Bobohei"', '剧院'),
      document.fonts.load('44px "ONE Mobile POP"', '123'),
      ...(prefs.ui === 'ja' ? [document.fonts.load('44px "DFP-Pop1-W9"', 'あ')] : []),
    ]);
    pixiTheater = new PixiStoryTheater(theaterStage, {
      base,
      mediaUrl,
      prefabs: storyPrefabs,
      storyUi,
      categories,
      allEpisodes: rawEpisodes,
      prefs,
      playerName: readStoredPlayerName() || defaultPlayerName(prefs.ui),
      watched: completedSet,
      bookmarks: bookmarkMap,
      audio: theaterAudio,
      onOpenEpisode: (ep) => launchEpisode(ep),
      onOpenSettings: () => openSettingsModal('general'),
      onOpenSearch: () => openSearchModal(),
      onOpenNameModal: () => openOnboardingModal(),
      onToggleMute: () => {
        theaterAudio.toggleMuted();
      },
      onRouteChange: (route: PixiTheaterRoute) => {
        if (route.view === 'lobby') currentSection = 'lobby';
        else if (route.view === 'main-seasons' || route.view === 'main-chapters') currentSection = 'main';
        else if (route.view === 'heroes') currentSection = 'heroes';
        else if (route.view === 'dimension') currentSection = 'frontier';
        else if (route.view === 'replay') currentSection = 'replay';
        else if (route.view === 'rerun' || route.view === 'rerun-seasons' || route.view === 'rerun-entry') currentSection = 'rerun';
      },
    });
    await pixiTheater.init({view: 'lobby'});
    bootStatus.remove();
  } else {
    renderTheater();
  }

  const initialParam = new URLSearchParams(location.search).get('episode');
  const initialUid = initialParam ? Number(initialParam) : NaN;
  const openInitial = () => {
    if (Number.isFinite(initialUid) && episodeByUid.has(initialUid)) {
      const ep = episodeByUid.get(initialUid)!;
      if (!completedSet.has(ep.uid)) {
        const bm = getEpisodeBookmark(ep.uid);
        if (bm && bm.eventUid > 0) {
          openResumeModal(ep, bm);
          return;
        }
      }
      openPlayerStage(ep);
    }
  };

  if (!hasPromptedPlayerName()) {
    openOnboardingModal(openInitial);
  } else {
    openInitial();
  }
}

void boot().catch(err => {
  theaterStage.replaceChildren(
    el('div', 'theater-loading', `剧场载入失败：${err instanceof Error ? err.message : String(err)}`),
  );
});
