import type {LanguagePreferences, TextLanguage, VoiceLanguage} from '../engine/languages.ts';

export interface SiteEpisode {
  kind?: 'standard-story' | 'affinity-story' | 'interaction-short';
  officialTitleKey?: string;
  nativeCategoryTitle?: string;
  heroUid?: number;
  affinityLevel?: number | null;
  uid: number;
  chapterUid: number;
  title: string;
  titles?: Partial<Record<TextLanguage, string>>;
  chapterTitle: string;
  category: number;
  categoryTitle: string;
  order: number;
  languages: {story: TextLanguage; voice: VoiceLanguage}[];
  catalog: string;
  manifest: string;
}

export interface SiteCatalog {
  version: 1;
  generatedAt: string;
  episodes: SiteEpisode[];
  audit?: {candidates: number; accepted: number; rejected: number};
}

export interface ChapterGroup {
  id: string;
  chapterUid: number;
  chapterUids: number[];
  title: string;
  category: number;
  episodes: SiteEpisode[];
}

export interface CategoryGroup {
  category: number;
  title: string;
  episodes: SiteEpisode[];
  chapters: ChapterGroup[];
  layout: 'chapters' | 'grid';
}

export interface AdjacentEpisodes {
  prev: SiteEpisode | null;
  next: SiteEpisode | null;
  chapterTitle: string;
  index: number;
  total: number;
}

const CATEGORY_ORDER: readonly number[] = [
  101, // Main Story
  107, // Theme Events
  104, // Affinity Stories
  114, // Adventure Association
  111, // Ideation Stories
  108, // Mini Events
  109, // Dimension Stories
  112, // Stage Cutscenes
  113, // Anniversary Stories
  117, // Elias Frontier / Arena
  116, // Teasers & Extras
  110, // Recap / Replay
  106, // Tutorial
];

const CATEGORY_LABELS: Record<number, Record<TextLanguage, string>> = {
  101: {'zh-CN': '主线剧情', 'zh-TW': '主線劇情', en: 'Main Story', ja: 'メインストーリー'},
  104: {'zh-CN': '亲密度剧情', 'zh-TW': '親密度劇情', en: 'Affinity Stories', ja: '親愛度ストーリー'},
  106: {'zh-CN': '引导剧情', 'zh-TW': '引導劇情', en: 'Tutorial', ja: 'チュートリアル'},
  107: {'zh-CN': '活动剧情', 'zh-TW': '活動劇情', en: 'Event Stories', ja: 'イベントストーリー'},
  108: {'zh-CN': '迷你活动', 'zh-TW': '迷你活動', en: 'Mini Events', ja: 'ミニイベント'},
  109: {'zh-CN': '次元剧情', 'zh-TW': '次元劇情', en: 'Dimension Stories', ja: '次元ストーリー'},
  110: {'zh-CN': '再次查看', 'zh-TW': '再次查看', en: 'Recap & Extras', ja: '振り返り'},
  111: {'zh-CN': '意念体故事', 'zh-TW': '意念體故事', en: 'Memory Stories', ja: '思念体ストーリー'},
  112: {'zh-CN': '关卡内演出', 'zh-TW': '關卡內演出', en: 'Stage Cutscenes', ja: 'ステージ演出'},
  113: {'zh-CN': '周年剧情', 'zh-TW': '週年劇情', en: 'Anniversary', ja: 'アニバーサリー'},
  114: {'zh-CN': '冒险协会', 'zh-TW': '冒險協會', en: 'Adventure Guild', ja: '冒険協会'},
  116: {'zh-CN': '预告与附加剧情', 'zh-TW': '預告與附加劇情', en: 'Teasers & Bonus', ja: '予告・追加ストーリー'},
  117: {'zh-CN': '艾利亚斯竞技场', 'zh-TW': '艾利亞斯競技場', en: 'Elias Arena', ja: 'エリアスアリーナ'},
};

export function browserPreferences(values: readonly string[]): LanguagePreferences {
  for (const raw of values) {
    const v = raw.toLowerCase();
    if (v.startsWith('ja')) return {ui: 'ja', story: 'ja', voice: 'jpn'};
    if (v.startsWith('zh')) {
      const lang = /hant|(?:^|-)tw(?:-|$)|(?:^|-)hk(?:-|$)|(?:^|-)mo(?:-|$)/.test(v) ? 'zh-TW' : 'zh-CN';
      return {ui: lang, story: lang, voice: 'kor'};
    }
    if (v.startsWith('en')) return {ui: 'en', story: 'en', voice: 'kor'};
    if (v.startsWith('ko')) return {ui: 'en', story: 'en', voice: 'kor'};
  }
  return {ui: 'en', story: 'en', voice: 'kor'};
}

export function selectPlayback(entry: SiteEpisode, prefs: LanguagePreferences): LanguagePreferences {
  for (const story of [...new Set([prefs.story, 'zh-CN', 'zh-TW', 'en', 'ja'] as TextLanguage[])]) {
    const rows = entry.languages.filter(r => r.story === story);
    const row = rows.find(r => r.voice === prefs.voice) ?? rows[0];
    if (row) return {ui: prefs.ui, ...row};
  }
  throw Error('No checked language combination');
}

export function playerURL(
  base: string,
  entry: SiteEpisode,
  prefs: LanguagePreferences,
  options?: {eventUid?: number; resume?: boolean; playerName?: string | null},
) {
  const p = new URLSearchParams({
    episode: String(entry.uid),
    ...prefs,
    catalog: entry.catalog,
    manifest: entry.manifest,
  });
  if (options?.eventUid && Number.isSafeInteger(options.eventUid) && options.eventUid > 0) {
    p.set('event', String(options.eventUid));
    if (options.resume) p.set('resume', '1');
  }
  if (options?.playerName && options.playerName.trim()) {
    p.set('name', options.playerName.trim());
  }
  return base.replace(/\/?$/, '/') + 'player.html?' + p;
}

/** Legacy category 105 was previously mislabeled: it contains untitled interaction lines. */
export function storyDirectoryEpisodes(rows: readonly SiteEpisode[]): SiteEpisode[] {
  return rows
    .filter(
      e =>
        e.kind !== 'interaction-short' &&
        (Number(e.category) !== 105 || (e.kind === 'affinity-story' && Boolean(e.officialTitleKey))),
    )
    .map(e =>
      e.kind === 'affinity-story' || Number(e.category) === 104
        ? {...e, nativeCategoryTitle: e.nativeCategoryTitle ?? e.categoryTitle, categoryTitle: '亲密度剧情'}
        : e,
    );
}

/** Strip leaked Unity rich-text markup and escaped/raw newlines from catalog titles. */
export function sanitizeDisplayText(raw: string | undefined | null): string {
  if (!raw) return '';
  return raw
    .replace(/<\s*\/?\s*[a-zA-Z][^>]*>/g, '')
    .replace(/\\n|\r?\n/g, ' · ')
    .replace(/\s*·\s*·\s*/g, ' · ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function episodeTitle(entry: SiteEpisode, uiLang: TextLanguage): string {
  return sanitizeDisplayText(entry.titles?.[uiLang] ?? entry.title) || String(entry.uid);
}

export function episodeSecondaryTitle(
  entry: SiteEpisode,
  uiLang: TextLanguage,
  storyLang: TextLanguage,
): string | null {
  if (storyLang === uiLang) return null;
  const primary = episodeTitle(entry, uiLang);
  const secondary = sanitizeDisplayText(entry.titles?.[storyLang]);
  if (!secondary || secondary === primary) return null;
  return secondary;
}

export function categoryDisplayTitle(
  category: number | string,
  fallback: string,
  uiLang: TextLanguage,
): string {
  const id = Number(category);
  return CATEGORY_LABELS[id]?.[uiLang] ?? sanitizeDisplayText(fallback) ?? String(category);
}

export function voiceAvailability(entry: SiteEpisode): 'both' | 'kor' | 'jpn' {
  let hasKor = false;
  let hasJpn = false;
  for (const row of entry.languages) {
    if (row.voice === 'kor') hasKor = true;
    if (row.voice === 'jpn') hasJpn = true;
  }
  if (hasKor && hasJpn) return 'both';
  return hasJpn ? 'jpn' : 'kor';
}

function categoryRank(id: number): number {
  const idx = CATEGORY_ORDER.indexOf(id);
  return idx === -1 ? CATEGORY_ORDER.length + id : idx;
}

export function buildDirectoryModel(
  episodes: readonly SiteEpisode[],
  uiLang: TextLanguage,
): CategoryGroup[] {
  const byCategory = new Map<number, SiteEpisode[]>();
  for (const ep of episodes) {
    const id = Number(ep.category);
    const list = byCategory.get(id) ?? [];
    list.push(ep);
    byCategory.set(id, list);
  }

  const orderedCategories = [...byCategory.entries()].sort(
    ([a], [b]) => categoryRank(a) - categoryRank(b) || a - b,
  );

  return orderedCategories.map(([category, rawRows]) => {
    const sorted = [...rawRows].sort(
      (a, b) => a.chapterUid - b.chapterUid || a.order - b.order || a.uid - b.uid,
    );
    const chapterMap = new Map<string, ChapterGroup>();
    for (const ep of sorted) {
      const cleanChapter = sanitizeDisplayText(ep.chapterTitle) || String(ep.chapterUid);
      let group = chapterMap.get(cleanChapter);
      if (!group) {
        group = {
          id: `${category}:${ep.chapterUid}`,
          chapterUid: ep.chapterUid,
          chapterUids: [ep.chapterUid],
          title: cleanChapter,
          category,
          episodes: [],
        };
        chapterMap.set(cleanChapter, group);
      } else if (!group.chapterUids.includes(ep.chapterUid)) {
        group.chapterUids.push(ep.chapterUid);
      }
      group.episodes.push(ep);
    }

    const chapters = [...chapterMap.values()];
    const maxPerChapter = chapters.reduce((m, ch) => Math.max(m, ch.episodes.length), 0);
    const layout: 'chapters' | 'grid' = maxPerChapter <= 1 ? 'grid' : 'chapters';

    return {
      category,
      title: categoryDisplayTitle(category, sorted[0]?.categoryTitle ?? String(category), uiLang),
      episodes: sorted,
      chapters,
      layout,
    };
  });
}

export function matchesSearch(
  entry: SiteEpisode,
  rawQuery: string,
  uiLang: TextLanguage,
): boolean {
  const tokens = rawQuery.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return true;
  const haystack = [
    entry.title,
    ...Object.values(entry.titles ?? {}),
    sanitizeDisplayText(entry.chapterTitle),
    categoryDisplayTitle(entry.category, entry.categoryTitle, uiLang),
    entry.categoryTitle,
    entry.nativeCategoryTitle ?? '',
    String(entry.uid),
    String(entry.chapterUid),
  ]
    .join(' ')
    .toLocaleLowerCase();
  return tokens.every(token => haystack.includes(token));
}

export function adjacentEpisodes(
  categories: readonly CategoryGroup[],
  currentUid: number,
): AdjacentEpisodes | null {
  for (const cat of categories) {
    if (cat.layout === 'grid') {
      const idx = cat.episodes.findIndex(e => e.uid === currentUid);
      if (idx !== -1) {
        return {
          prev: idx > 0 ? cat.episodes[idx - 1] : null,
          next: idx + 1 < cat.episodes.length ? cat.episodes[idx + 1] : null,
          chapterTitle: cat.title,
          index: idx,
          total: cat.episodes.length,
        };
      }
    } else {
      for (const ch of cat.chapters) {
        const idx = ch.episodes.findIndex(e => e.uid === currentUid);
        if (idx !== -1) {
          return {
            prev: idx > 0 ? ch.episodes[idx - 1] : null,
            next: idx + 1 < ch.episodes.length ? ch.episodes[idx + 1] : null,
            chapterTitle: ch.title,
            index: idx,
            total: ch.episodes.length,
          };
        }
      }
    }
  }
  return null;
}

export type HeroPersonality = 'Naive' | 'Cool' | 'Mad' | 'Jolly' | 'Gloomy' | 'Resonance';

export interface StoryUiChapterMeta {
  seasonUid: number;
  chapterOrder: number;
  isBonus: boolean;
  coverUrl: string | null;
  heroUid: number | null;
  personality: HeroPersonality | null;
  heroColor: string | null;
  portraitUrl: string | null;
  replayTabUid: number;
}

export interface StoryUiHeroMeta {
  uid: number;
  code: string;
  personality: HeroPersonality;
  color: string;
  portraitUrl: string | null;
}

export interface StoryUiSpineRef {
  skeletonUrl: string;
  atlasUrl: string;
  textureUrl?: string;
}

export interface ReceptionistInteraction {
  key: string;
  anim: string;
  voiceKor?: string | null;
  voiceJpn?: string | null;
  texts: Partial<Record<TextLanguage, string>>;
}

export interface StoryUiManifest {
  version: number;
  sprites: Record<string, string>;
  fonts: Record<string, string>;
  spines?: Record<string, StoryUiSpineRef>;
  audio?: Record<string, string>;
  receptionist?: {
    name: Partial<Record<TextLanguage, string>>;
    interactions: ReceptionistInteraction[];
  };
  seasons: Record<string, {uid: number; coverUrl: string | null}>;
  chapters: Record<string, StoryUiChapterMeta>;
  heroes: Record<string, StoryUiHeroMeta>;
}

export type TheaterSection = 'lobby' | 'main' | 'heroes' | 'rerun' | 'frontier' | 'replay';

export const HERO_SECTION_CATEGORIES: readonly number[] = [104, 114, 111];
export const FRONTIER_SECTION_CATEGORIES: readonly number[] = [112, 109, 117];
export const REPLAY_SECTION_CATEGORIES: readonly number[] = [108, 113, 116, 110, 106];

export function theaterSectionForCategory(category: number): Exclude<TheaterSection, 'lobby'> {
  if (category === 101) return 'main';
  if (category === 107) return 'rerun';
  if (HERO_SECTION_CATEGORIES.includes(category)) return 'heroes';
  if (FRONTIER_SECTION_CATEGORIES.includes(category)) return 'frontier';
  return 'replay';
}
