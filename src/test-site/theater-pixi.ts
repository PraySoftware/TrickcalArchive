import {
  Application,
  ALPHA_MODES,
  BaseTexture,
  createTexture,
  extensions,
  ExtensionType,
  LoaderParserPriority,
  loadTextures,
  type Loader,
  type Renderer,
  type ResolvedAsset,
  ImageResource,
  Assets,
  Container,
  ColorMatrixFilter,
  BlurFilter,
  BLEND_MODES,
  Graphics,
  NineSlicePlane,
  Rectangle,
  Sprite,
  Text,
  TextStyle,
  Texture,
  type FederatedPointerEvent,
} from 'pixi.js';
import {Spine} from '@esotericsoftware/spine-pixi';
import {sharedCGAnimation} from '../render/shared-cg.ts';
import {useAtlasDimensions} from '../actors/atlas-size.ts';
import {crc32, decodeCurves, evaluateCurve, type Curve} from '../render/unity-curves.ts';
import type {AnimationSample} from '../render/prefab-animation.ts';
import {PrefabView, type UILayout, type UIManifest, type UISpineAsset, type UISprite} from '../ui/prefab.ts';
import type {LanguagePreferences, TextLanguage} from '../engine/languages.ts';
import type {EpisodeBookmark} from '../engine/bookmarks.ts';
import type {TheaterAudio} from './theater-audio.ts';
import {
  FRONTIER_SECTION_CATEGORIES,
  HERO_SECTION_CATEGORIES,
  REPLAY_SECTION_CATEGORIES,
  categoryDisplayTitle,
  episodeTitle,
  sanitizeDisplayText,
  type CategoryGroup,
  type ChapterGroup,
  type HeroPersonality,
  type SiteEpisode,
  type StoryUiManifest,
} from './model.ts';

// Spine disables Pixi's bitmap loader because the default decoder premultiplies
// the PNG a second time. Decode these fixed, frequently reused pages from the
// response blob off the render path, retaining their original alpha values.
extensions.add({
  name: 'theaterAtlasPages',
  extension: {type: ExtensionType.LoadParser, priority: LoaderParserPriority.High + 1},
  test(url: string, asset?: ResolvedAsset) {
    return typeof createImageBitmap === 'function' && asset?.data?.alphaMode === ALPHA_MODES.PMA
      && /\/story-ui\/spine\/(?:posters|scenariopage_front|scenariopage_back)\/.*\.png(?:[?#]|$)/i.test(url);
  },
  async load(url: string, asset: ResolvedAsset, loader: Loader) {
    const response = await fetch(url);
    if (!response.ok) throw new Error('Atlas page ' + response.status + ' ' + url);
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(await response.blob(), {premultiplyAlpha: 'none'});
    } catch {
      return loadTextures.load!(url, asset, loader);
    }
    const base = new BaseTexture(bitmap, {...asset.data, resourceOptions: {ownsImageBitmap: true}});
    return createTexture(base, loader, url);
  },
  unload: loadTextures.unload,
});

export type PixiTheaterViewName =
  | 'lobby'
  | 'main-seasons'
  | 'main-chapters'
  | 'heroes'
  | 'dimension'
  | 'replay'
  | 'episodes'
  | 'rerun-entry'
  | 'rerun-seasons'
  | 'rerun';

export interface PixiTheaterRoute {
  view: PixiTheaterViewName;
  season?: number;
  chapterKey?: string;
  category?: number;
  replayTab?: number;
  rerunTab?: 'theme' | 'mini' | 'eternal' | 'archive';
  rerunChapterKey?: string;
  backView?: PixiTheaterViewName;
}

export interface TmpMaterialMeta {
  name?: string;
  faceColor?: {r: number; g: number; b: number; a: number};
  outlineColor?: {r: number; g: number; b: number; a: number};
  outlineWidth?: number;
  underlayColor?: {r: number; g: number; b: number; a: number};
  underlayOffsetX?: number;
  underlayOffsetY?: number;
  outlineOn?: boolean;
  underlayOn?: boolean;
}

interface RerunArt {
  order: number;
  season: number;
  bgm?: string;
  movie?: {skeletonUrl: string; atlasUrl: string; cue?: string};
  opening?: string;
  openingKey?: string;
  openingMovie?: RerunArt['movie'];
  openingBgm?: string;
  cover?: string;
  tab: NonNullable<PixiTheaterRoute['rerunTab']>;
  title?: string;
  banner?: string;
  logo?: string;
  background?: string;
  description: string;
  skin?: string;
}

export interface StoryPrefabsData {
  reruns?: Record<string, RerunArt>;
  version: number;
  ui: Record<string, UISprite & {maskUrl?: string; name?: string}>;
  namedSprites: Record<string, string>;
  textMaterials: Record<string, TmpMaterialMeta>;
  uiSpines: Record<string, Record<string, unknown>>;
  strings: Record<string, string>;
  layouts: Record<string, UILayout & {bindings?: Record<string, string>}>;
}

export interface PixiTheaterContext {
  base: string;
  mediaUrl: (rel: string | null | undefined) => string;
  prefabs: StoryPrefabsData;
  storyUi: StoryUiManifest | null;
  categories: CategoryGroup[];
  allEpisodes: SiteEpisode[];
  prefs: LanguagePreferences;
  playerName: string;
  watched: Set<number>;
  bookmarks: Map<number, EpisodeBookmark>;
  audio: TheaterAudio;
  onOpenEpisode: (ep: SiteEpisode) => void;
  onOpenSettings: () => void;
  onOpenSearch: () => void;
  onOpenNameModal: () => void;
  onToggleMute: () => void;
  onRouteChange: (route: PixiTheaterRoute) => void;
}

const FONT_STACK = ['KN Bobohei', 'ONE Mobile POP', 'DFP-Pop1-W9', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'sans-serif'];

function rgbaToHex(c?: {r: number; g: number; b: number; a?: number}): number {
  if (!c) return 0xffffff;
  return (
    ((Math.round(Math.max(0, Math.min(1, c.r)) * 255) & 0xff) << 16) |
    ((Math.round(Math.max(0, Math.min(1, c.g)) * 255) & 0xff) << 8) |
    (Math.round(Math.max(0, Math.min(1, c.b)) * 255) & 0xff)
  );
}

function rgbaToCss(c?: {r: number; g: number; b: number; a?: number}): string {
  if (!c) return 'rgba(0,0,0,0)';
  const r = Math.round(Math.max(0, Math.min(1, c.r)) * 255);
  const g = Math.round(Math.max(0, Math.min(1, c.g)) * 255);
  const b = Math.round(Math.max(0, Math.min(1, c.b)) * 255);
  const a = Math.max(0, Math.min(1, c.a ?? 1));
  return `rgba(${r},${g},${b},${a.toFixed(3)})`;
}

function localizeLabel(lang: TextLanguage, zhCN: string, zhTW: string, en: string, ja: string): string {
  if (lang === 'zh-TW') return zhTW;
  if (lang === 'en') return en;
  if (lang === 'ja') return ja;
  return zhCN;
}

const PERSONALITY_CYCLE: readonly (HeroPersonality | 'ALL')[] = ['ALL', 'Naive', 'Cool', 'Mad', 'Jolly', 'Gloomy', 'Resonance'];

function personalityLabel(p: HeroPersonality | 'ALL', lang: TextLanguage): string {
  switch (p) {
    case 'ALL':
      return localizeLabel(lang, '筛选OFF', '篩選OFF', 'Filter OFF', 'フィルタOFF');
    case 'Naive':
      return localizeLabel(lang, '纯真', '純真', 'Naive', '純粋');
    case 'Cool':
      return localizeLabel(lang, '冷静', '冷靜', 'Cool', '冷静');
    case 'Mad':
      return localizeLabel(lang, '狂乱', '狂亂', 'Mad', '狂気');
    case 'Jolly':
      return localizeLabel(lang, '活泼', '活潑', 'Jolly', '活発');
    case 'Gloomy':
      return localizeLabel(lang, '忧郁', '憂鬱', 'Gloomy', '憂鬱');
    case 'Resonance':
      return localizeLabel(lang, '共鸣', '共鳴', 'Resonance', '共鳴');
  }
}

interface RawPrefabClip {
  rootPath: string;
  name: string;
  clipName?: string;
  duration: number;
  data: unknown;
  bindings: {genericBindings: {path: number; attribute: number; typeID: number; isPPtrCurve?: number}[]};
  pptrKeys?: (string | null)[];
}

interface CompiledLoopClip {
  name: string;
  duration: number;
  scalarChannels: {path: string; property: string; curve: Curve}[];
  spriteChannels: {path: string; curve: Curve; pptrKeys: (string | null)[]; lastIndex: number}[];
}

interface ScrollState {
  viewport: Container;
  content: Container;
  mask: Graphics;
  axis: 'x' | 'y';
  offset: number;
  velocity: number;
  maxOffset: number;
  viewportW: number;
  viewportH: number;
  dragging: boolean;
  moved: boolean;
  lastPos: number;
  startPos: number;
  onScroll?: (offset: number) => void;
}

/**
 * Full-WebGL PixiJS Story Theater powered by the native Unity PrefabView engine.
 */
export class PixiStoryTheater {
  private host: HTMLElement;
  private ctx: PixiTheaterContext;
  private app: Application;
  private stageRoot = new Container();
  private windowLayer = new Container();
  private hudLayer = new Container();

  private logicalW = 2560;
  private logicalH = 1440;
  private paused = false;
  private destroyed = false;

  private route: PixiTheaterRoute = {view: 'lobby'};
  private heroFilter: HeroPersonality | 'ALL' = 'ALL';
  private heroSort: 'name' | 'episodes' = 'name';
  private heroAsc = true;
  private rerunSortAsc = true;

  private manifest: UIManifest;
  private storyMenuView: PrefabView | null = null;
  private episodeListView: PrefabView | null = null;
  private episodeLoad?: Promise<PrefabView>;
  private episodeWarmTimer = 0;
  private rerunView: PrefabView | null = null;
  private renewaSpine: Spine | null = null;
  private renewaVoiceIndex = 0;
  private activeSlotViews: Container[] = [];
  private activeCarousels: Container[] = [];
  private activeScrollers: ScrollState[] = [];
  private elasticButtons = new Map<Container, {targetScale: number; baseX: number; baseY: number}>();
  private buttonHitAreas: {view: PrefabView; path: string; node: Container}[] = [];
  private maskEntries: {view: PrefabView; path: string; sprite: Sprite | NineSlicePlane; isSliced: boolean}[] = [];
  private nodeCustomSprites = new WeakMap<Container, Sprite>();
  private lobbyLoopClips: CompiledLoopClip[] = [];
  private lobbyAnimClock = 0;
  private episodeClips: CompiledLoopClip[] = [];
  private reelClips: CompiledLoopClip[] = [];
  private seasonClips: CompiledLoopClip[] = [];
  private sceneTime = 0;
  private sceneEffects: ((time: number) => void)[] = [];
  private greeting: {text: string; elapsed: number; count: number} | null = null;
  private resizeTimer?: number;
  private scrollMemory = new Map<string, number>();
  private rerunSelectView: PrefabView | null = null;
  private episodeClip = 'Start';
  private performer?: Spine;
  private directoryItems: ChapterGroup[] = [];
  private readonly posters = new Map<string, Spine>();
  private rerunClips: CompiledLoopClip[] = [];
  private openingKey?: string;
  private highlight?: Spine;
  private highlightAtlas?: string;
  private rerunSelection = new Map<NonNullable<PixiTheaterRoute['rerunTab']>, string>();
  private recommendationOpen = true;
  private imageRequests = new WeakMap<Container, string>();

  // HUD references
  private hudTitleText: Text | null = null;
  private hudBackBtn: Container | null = null;
  private hudHomeBtn: Container | null = null;
  private hudNameText: Text | null = null;
  private hudMuteText: Text | null = null;
  private hudLangText: Text | null = null;
  private hudRightGroup: Container | null = null;

  // Render token to cancel stale async view transitions
  private viewToken = 0;
  private readonly status = document.createElement('div');
  private pending = false;
  private fetchingCards = false;
  private statusTimer = 0;
  private readonly mainCards = new Map<string, {stamp: string; ready: Promise<PrefabView>}>();
  private readonly reusable = new WeakSet<Container>();
  private readonly cardSpines = new WeakMap<PrefabView, Spine>();
  private resizeObserver: ResizeObserver | null = null;
  private wheelHandler: ((e: WheelEvent) => void) | null = null;
  private pointerMoveHandler: ((e: FederatedPointerEvent) => void) | null = null;
  private pointerUpHandler: (() => void) | null = null;
  private activeDragScroller: ScrollState | null = null;

  // External texture registration cache (covers / hero icons)
  private dynamicSpriteKeys = new Map<string, string>();
  private heroSlotPool: {
    container: Container;
    items: ChapterGroup[];
    built: Map<number, PrefabView>;
    token: number;
  } | null = null;

  constructor(host: HTMLElement, ctx: PixiTheaterContext) {
    this.host = host;
    this.ctx = ctx;
    this.manifest = this.buildManifest(ctx.prefabs);

    this.app = new Application({
      backgroundColor: 0x0e1017,
      antialias: true,
      eventFeatures: {globalMove: false, wheel: false},
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      width: Math.max(1, host.clientWidth || window.innerWidth),
      height: Math.max(1, host.clientHeight || window.innerHeight),
    });
    const canvas = this.app.view as HTMLCanvasElement;
    canvas.className = 'pixi-theater-canvas';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    this.status.className = 'theater-status';
    this.status.setAttribute('role', 'status');
    this.status.hidden = true;
    host.append(canvas, this.status);

    this.stageRoot.eventMode = 'passive';
    this.windowLayer.eventMode = 'passive';
    this.hudLayer.eventMode = 'passive';
    this.stageRoot.addChild(this.windowLayer, this.hudLayer);
    this.app.stage.eventMode = 'static';
    this.app.stage.hitArea = new Rectangle(0, 0, 10000, 10000);
    this.app.stage.addChild(this.stageRoot);

    this.setupGlobalInput();
    this.app.ticker.add(this.onTick, this);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(host);
    this.handleResize();

    (window as unknown as Record<string, unknown>).__storyTheaterDebug = () => ({
      route: this.route,
      logicalW: this.logicalW,
      logicalH: this.logicalH,
      activeSlots: this.activeSlotViews.length,
      busy: this.pending || this.fetchingCards,
      items: this.directoryItems.map(ch => ({
        id: ch.id, title: this.displayChapterTitle(ch), tickets: ch.episodes.map(ep => ep.uid),
        image: this.route.view === 'heroes' ? this.heroIconUrl(ch) : this.chapterCoverUrl(ch),
      })),
      posters: [...this.posters].map(([id, spine]) => ({
        id, time: spine.state.getCurrent(0)?.trackTime, visible: spine.renderable,
      })),
      scrollers: this.activeScrollers.map((s) => ({axis: s.axis, offset: Math.round(s.offset), max: Math.round(s.maxOffset)})),
      hasStoryMenu: Boolean(this.storyMenuView),
      hasEpisodeList: Boolean(this.episodeListView),
      hasRerun: Boolean(this.rerunView),
      rerun: this.route.view.startsWith('rerun') ? {
        opening: this.openingKey,
        movie: this.highlight?.state.getCurrent(0)?.animation?.name,
        performer: this.performer?.visible && this.performer.skeleton.skin?.name,
        ascending: this.rerunSortAsc,
        recommended: this.recommendationOpen,
        items: this.getRerunChapters(this.route.rerunTab ?? 'theme').map(c => c.id),
      } : undefined,
      hasRenewaSpine: Boolean(this.renewaSpine),
      fps: Math.round(this.app.ticker.FPS),
      go: (r: PixiTheaterRoute) => this.navigate(r),
      firstChapterId: (catId: number) => this.ctx.categories.find((c) => c.category === catId)?.chapters[0]?.id,
    });
  }

  private buildManifest(prefabs: StoryPrefabsData): UIManifest {
    const ui: Record<string, UISprite & {maskUrl?: string; name?: string}> = {};
    for (const [k, v] of Object.entries(prefabs.ui)) {
      ui[k] = {
        ...v,
        url: this.ctx.mediaUrl(v.url),
        ...(v.maskUrl ? {maskUrl: this.ctx.mediaUrl(v.maskUrl)} : {}),
      };
    }
    const uiSpines: Record<string, UISpineAsset> = {};
    for (const [path, sp] of Object.entries(prefabs.uiSpines ?? {})) {
      const skel = this.ctx.mediaUrl(String(sp.skeletonUrl ?? sp.skeleton ?? ''));
      const atlas = this.ctx.mediaUrl(String(sp.atlasUrl ?? sp.atlas ?? ''));
      uiSpines[path] = {
        id: String(sp.id ?? path),
        skeletonUrl: skel,
        atlasUrl: atlas,
        scale: typeof sp.scale === 'number' ? sp.scale : 1,
        skin: typeof sp.skin === 'string' && sp.skin ? sp.skin : undefined,
        animation: typeof sp.animation === 'string' && sp.animation ? sp.animation : undefined,
        loop: sp.loop !== false,
      };
    }
    // TMP measures the glyph face, while Pixi includes shadow/stroke in Text.height.
    // Don't shrink short labels to compensate for transparent effect padding.
    for (const layout of Object.values(prefabs.layouts)) {
      for (const {path, style} of layout.texts) {
        if (/\/Btm\/Text$|\/EpisodeCount\/|SeasonHeaderLayOut\/Text$|\/Info\/Name\/Text$|\/TitleGroup\/Text_Title_Base$/.test(path)) {
          style.m_enableAutoSizing = 0;
          style.m_enableWordWrapping = 0;
        }
      }
      for (const image of layout.images) {
        if (image.spriteName === 'StoryMenu_SoloEndContents_Closed_Base') image.image.m_Type = 1;
      }
    }
    const fontFamilies: Record<string, string> = {};
    return {
      ui,
      uiSpines,
      strings: prefabs.strings,
      measureCanvasLabels: true,
      fontFamilies,
    };
  }

  private namedSpriteKey(name: string): string | undefined {
    return this.ctx.prefabs.namedSprites[name];
  }

  private registerExternalSprite(url: string, width = 512, height = 512): string {
    const abs = this.ctx.mediaUrl(url);
    const existing = this.dynamicSpriteKeys.get(abs);
    if (existing) return existing;
    const key = `ext:${abs}`;
    this.manifest.ui[key] = {url: abs, width, height, border: [0, 0, 0, 0]};
    this.dynamicSpriteKeys.set(abs, key);
    return key;
  }

  // spine-pixi loads PNG pages as Image elements to preserve premultiplied
  // alpha. Decoding only on the first WebGL draw can stall an entire frame.
  private async prepareAtlas(url: string) {
    const atlas = Assets.get(url);
    if (!atlas?.pages || this.destroyed) return;
    await Promise.all(atlas.pages.map(async (page: {texture?: {texture?: Texture}}) => {
      const tex = page.texture?.texture;
      if (!tex || tex.baseTexture.destroyed) return;
      const renderer = this.app.renderer as Renderer;
      if (tex.baseTexture._glTextures[renderer.CONTEXT_UID]) return;
      const resource = tex.baseTexture.resource;
      if (resource instanceof ImageResource && typeof createImageBitmap === 'function') {
        const source = resource.source as HTMLImageElement;
        try {
          await source.decode();
          const bitmap = await createImageBitmap(source, {
            premultiplyAlpha: tex.baseTexture.alphaMode === ALPHA_MODES.PMA ? 'none' : 'premultiply',
          });
          if (this.destroyed || resource.destroyed || resource.bitmap) {
            bitmap.close();
            return;
          }
          resource.bitmap = bitmap;
          resource.createBitmap = true;
          try {
            renderer.texture.bind(tex);
          } finally {
            resource.createBitmap = false;
          }
          return;
        } catch { /* Older browsers retain the original image upload path. */ }
      }
      if (!this.destroyed && !tex.baseTexture.destroyed) renderer.texture.bind(tex);
    }));
  }

  private async warmLayout(layout: UILayout) {
    const urls = new Set<string>();
    for (const image of layout.images) {
      const meta = this.manifest.ui[image.spriteKey];
      if (meta) urls.add(meta.url);
      if (typeof meta?.maskUrl === 'string') urls.add(meta.maskUrl);
    }
    await Promise.allSettled([...urls].map(url => Assets.load(url)));
  }

  async init(initialRoute: PixiTheaterRoute): Promise<void> {
    await this.buildTopHud();
    await this.navigate(initialRoute, true);
    if (!this.destroyed && initialRoute.view === 'lobby') {
      void this.warmLayout(this.ctx.prefabs.layouts.storyseasonslot);
    }
  }

  updateContext(partial: Partial<PixiTheaterContext>): void {
    Object.assign(this.ctx, partial);
    this.syncHudLabels();
    if (!this.paused) {
      void this.navigate(this.route, true);
    }
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.app.ticker.stop();
    } else if (!this.destroyed) {
      this.app.ticker.start();
      this.handleResize();
    }
  }

  getRoute(): PixiTheaterRoute {
    return {...this.route};
  }

  getFps(): number {
    return this.app.ticker.FPS;
  }

  private handleResize(): void {
    if (this.destroyed) return;
    const w = Math.max(1, this.host.clientWidth || window.innerWidth);
    const h = Math.max(1, this.host.clientHeight || window.innerHeight);
    this.app.renderer.resize(w, h);
    // Keep the 2560-wide button row and the booth roof below the utility bar.
    const scale = Math.min(w / 2560, h / 1600);
    const width = Math.round(w / scale), height = Math.round(h / scale);
    const changed = width !== this.logicalW || height !== this.logicalH;
    this.logicalW = width;
    this.logicalH = height;
    this.stageRoot.scale.set(scale);
    this.stageRoot.position.set(0, 0);

    this.rerunSelectView?.resize(width, height);
    if (changed && this.storyMenuView) {
      window.clearTimeout(this.resizeTimer);
      this.resizeTimer = window.setTimeout(() => {
        if (!this.destroyed && !this.paused) void this.navigate(this.route, true);
      }, 90);
    }
    this.storyMenuView?.resize(this.logicalW, this.logicalH);
    this.episodeListView?.resize(this.logicalW, this.logicalH);
    this.rerunView?.resize(this.logicalW, this.logicalH);
    this.syncMasks();
    this.syncButtonHitAreas();
    this.layoutTopHud();
    this.syncScrollerBounds();
  }

  private syncButtonHitAreas(): void {
    this.buttonHitAreas = this.buttonHitAreas.filter((b) => !b.view.destroyed && !b.node.destroyed);
    for (const b of this.buttonHitAreas) {
      const rect = b.view.getRect(b.path);
      if (rect && rect.width > 0 && rect.height > 0) {
        b.node.hitArea = new Rectangle(0, 0, rect.width, rect.height);
      }
    }
  }

  private setupGlobalInput(): void {
    this.pointerMoveHandler = (e: FederatedPointerEvent) => {
      const sc = this.activeDragScroller;
      if (!sc || !sc.dragging) return;
      const pos = sc.axis === 'x' ? e.global.x / this.stageRoot.scale.x : e.global.y / this.stageRoot.scale.y;
      const delta = pos - sc.lastPos;
      if (Math.abs(pos - sc.startPos) > 10) sc.moved = true;
      sc.lastPos = pos;
      sc.velocity = -delta * 60;
      this.setScrollOffset(sc, sc.offset - delta);
    };
    this.pointerUpHandler = () => {
      if (this.activeDragScroller) {
        this.activeDragScroller.dragging = false;
        this.activeDragScroller = null;
      }
      for (const state of this.elasticButtons.values()) {
        state.targetScale = 1;
      }
    };
    this.app.stage.on('pointermove', this.pointerMoveHandler);
    this.app.stage.on('pointerup', this.pointerUpHandler);
    this.app.stage.on('pointerupoutside', this.pointerUpHandler);

    const canvas = this.app.view as HTMLCanvasElement;
    this.wheelHandler = (e: WheelEvent) => {
      if (this.paused || !this.activeScrollers.length) return;
      const sc = this.activeScrollers[this.activeScrollers.length - 1];
      if (!sc || sc.maxOffset <= 0) return;
      e.preventDefault();
      const raw = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      this.setScrollOffset(sc, sc.offset + raw * 1.4);
      sc.velocity = 0;
    };
    canvas.addEventListener('wheel', this.wheelHandler, {passive: false});
  }

  private onTick(deltaFrames: number): void {
    if (this.paused || this.destroyed) return;
    const dt = Math.min(0.1, deltaFrames / 60);

    this.sceneTime += dt;
    if (this.performer?.visible) this.performer.update(dt);
    this.highlight?.update(dt);
    for (const spine of this.posters.values()) {
      // Parent visibility is updated from the scroller, even when the
      // previous world matrix belongs to a card that was off screen.
      const wasVisible = spine.renderable;
      spine.renderable = spine.worldVisible;
      if (spine.renderable) spine.update(wasVisible ? dt : 0);
      else spine.state.update(dt);
    }
    for (const update of this.sceneEffects) update(this.sceneTime);
    const line = this.greeting;
    if (line && this.storyMenuView?.visible) {
      line.elapsed += dt;
      const count = Math.min(line.text.length, Math.floor(line.elapsed * 21));
      if (count !== line.count) {
        this.storyMenuView.setText('WindowStoryMenu/Panel/MainPanel/TextBox/Text', line.text.slice(0, count));
        line.count = count;
      }
      if (count === line.text.length) this.greeting = null;
    }
    // Tick active PrefabView Spines
    if (this.storyMenuView?.visible && this.route.view === 'lobby') this.storyMenuView.tick(dt);
    if (this.episodeListView?.visible) this.episodeListView.tick(dt);
    if (this.rerunView?.visible) this.rerunView.tick(dt);
    if (this.renewaSpine && this.storyMenuView?.visible && this.storyMenuView.getNode('WindowStoryMenu/Panel/MainPanel')?.visible) {
      this.renewaSpine.update(dt);
    }

    if (this.storyMenuView?.visible && this.route.view === 'lobby') {
      this.lobbyAnimClock += dt;
      this.sampleClips(this.storyMenuView, this.lobbyLoopClips, this.lobbyAnimClock, 'Start', dt);
    }
    if (this.episodeListView?.visible && this.route.view === 'episodes') {
      this.sampleClips(this.episodeListView, this.episodeClips, this.sceneTime, this.episodeClip, dt);
    }

    // Smooth elastic button scale interpolation
    for (const [node, st] of this.elasticButtons) {
      if (node.destroyed) {
        this.elasticButtons.delete(node);
        continue;
      }
      const cur = node.scale.x / (st.baseX || 1);
      const next = cur + (st.targetScale - cur) * Math.min(1, dt * 22);
      if (Math.abs(next - st.targetScale) < 0.002) {
        node.scale.set(st.baseX * st.targetScale, st.baseY * st.targetScale);
        if (st.targetScale === 1) this.elasticButtons.delete(node);
      } else {
        node.scale.set(st.baseX * next, st.baseY * next);
      }
    }

    // Inertia scroll decay
    for (const sc of this.activeScrollers) {
      if (!sc.dragging && Math.abs(sc.velocity) > 5) {
        this.setScrollOffset(sc, sc.offset + sc.velocity * dt);
        sc.velocity *= Math.pow(0.06, dt);
        if (Math.abs(sc.velocity) <= 5) sc.velocity = 0;
      }
    }
  }

  private sampleClips(view: PrefabView, clips: CompiledLoopClip[], time: number, action: string, dt: number) {
    const samples: AnimationSample[] = [];
    for (const clip of clips) {
      const loop = clip.name.endsWith('Loop') || clip.name.includes('::Loop_') ||
        clip.name.startsWith('SeasonStoryChapterSlot::');
      if (!loop && (!clip.name.endsWith('::' + action) || time - dt > clip.duration)) continue;
      const t = loop ? time % clip.duration : Math.min(time, clip.duration);
      for (const ch of clip.scalarChannels) {
        samples.push({path: ch.path, property: ch.property, value: evaluateCurve(ch.curve, t)});
      }
      for (const sp of clip.spriteChannels) {
        const i = Math.max(0, Math.min(sp.pptrKeys.length - 1, Math.round(evaluateCurve(sp.curve, t))));
        if (i === sp.lastIndex) continue;
        sp.lastIndex = i;
        const key = sp.pptrKeys[i];
        if (key) void view.setSprite(sp.path, key);
      }
    }
    if (samples.length) view.applyAnimation(samples, time, clips === this.seasonClips);
  }

  private scrollKey() {
    const {view, season, replayTab, rerunTab, chapterKey} = this.route;
    return [view, season, replayTab, rerunTab, chapterKey].join('/');
  }

  private setScrollOffset(sc: ScrollState, next: number): void {
    const clamped = Math.max(0, Math.min(sc.maxOffset, next));
    sc.offset = clamped;
    if (sc.axis === 'x') sc.content.position.x = -clamped;
    else sc.content.position.y = -clamped;
    sc.onScroll?.(clamped);
  }

  private syncScrollerBounds(): void {
    for (const sc of this.activeScrollers) {
      sc.mask.clear().beginFill(0xffffff).drawRect(0, 0, sc.viewportW, sc.viewportH).endFill();
      this.setScrollOffset(sc, sc.offset);
    }
  }

  private clearActiveSlots(): void {
    window.clearTimeout(this.episodeWarmTimer);
    for (const v of this.activeSlotViews) {
      if (this.reusable.has(v)) {
        this.elasticButtons.delete(v);
        v.parent?.removeChild(v);
      } else if (!v.destroyed) v.destroy({children: true});
    }
    this.activeSlotViews = [];
    this.openingKey = undefined;
    this.directoryItems = [];
    this.posters.clear();
    this.sceneEffects = [];
    this.greeting = null;
    if (this.performer) this.performer.visible = false;
    if (this.highlight) {
      this.highlight.destroy({children: true});
      this.highlight = undefined;
      // A single event can have several 2048px pages. Release their GPU copies
      // when the projection is removed. Pixi reuploads them on the next visit.
      if (this.highlightAtlas) {
        const atlas = Assets.get(this.highlightAtlas);
        for (const page of atlas?.pages ?? []) page.texture?.texture?.baseTexture?.dispose();
        this.highlightAtlas = undefined;
      }
    }
    for (const c of this.activeCarousels) {
      if (!c.destroyed) c.destroy({children: true});
    }
    this.activeCarousels = [];
    for (const sc of this.activeScrollers) {
      sc.viewport.off('pointerdown');
      if (sc.viewport.mask === sc.mask) sc.viewport.mask = null;
      if (!sc.mask.destroyed) sc.mask.destroy();
    }
    this.activeScrollers = [];
    this.maskEntries = this.maskEntries.filter(m => !m.view.destroyed && !m.sprite.destroyed);
    this.buttonHitAreas = this.buttonHitAreas.filter(b => !b.view.destroyed && !b.node.destroyed);
    this.activeDragScroller = null;
    if (this.heroSlotPool) {
      this.heroSlotPool.token++;
      this.heroSlotPool = null;
    }
  }

  private bindButton(
    node: Container | undefined,
    onClick: () => void,
    options?: {
      sfx?: 'sfxClick' | 'sfxDoorOpen' | 'sfxEnterEpisodeList' | 'none';
      elastic?: boolean;
      hitRect?: {x?: number; y?: number; width: number; height: number};
    },
  ): void {
    if (!node) return;
    node.eventMode = 'static';
    node.cursor = 'pointer';
    if (options?.hitRect) {
      node.hitArea = new Rectangle(
        options.hitRect.x ?? 0,
        options.hitRect.y ?? 0,
        Math.max(1, options.hitRect.width),
        Math.max(1, options.hitRect.height),
      );
    }
    node.removeAllListeners('pointerdown');
    node.removeAllListeners('pointerup');
    node.removeAllListeners('pointerupoutside');
    node.removeAllListeners('pointertap');

    const elastic = options?.elastic !== false;
    const baseX = node.scale.x || 1;
    const baseY = node.scale.y || 1;
    let downX = 0;
    let downY = 0;

    node.on('pointerdown', (e: FederatedPointerEvent) => {
      downX = e.global.x;
      downY = e.global.y;
      if (elastic) {
        node.scale.set(baseX * 0.96, baseY * 0.96);
        this.elasticButtons.set(node, {targetScale: 0.94, baseX, baseY});
      }
    });
    const release = () => {
      const st = this.elasticButtons.get(node);
      if (st) st.targetScale = 1;
    };
    node.on('pointerup', release);
    node.on('pointerupoutside', release);
    node.on('pointertap', (e: FederatedPointerEvent) => {
      const dist = Math.hypot(e.global.x - downX, e.global.y - downY);
      if (dist > 14) return;
      if (options?.sfx !== 'none') {
        this.ctx.audio.playSfx(options?.sfx ?? 'sfxClick');
      }
      onClick();
    });
  }

  /** Bind a PrefabView node with an automatic Unity RectTransform hitArea (required because PrefabView images use eventMode='none'). */
  private bindPrefabButton(
    view: PrefabView,
    path: string,
    onClick: () => void,
    options?: {sfx?: 'sfxClick' | 'sfxDoorOpen' | 'sfxEnterEpisodeList' | 'none'; elastic?: boolean},
  ): void {
    const node = view.getNode(path);
    if (!node) return;
    const rect = view.getRect(path);
    this.bindButton(node, onClick, {
      ...options,
      ...(rect && rect.width > 0 && rect.height > 0 ? {hitRect: {width: rect.width, height: rect.height}} : {}),
    });
    if (!this.buttonHitAreas.some((b) => b.view === view && b.path === path)) {
      this.buttonHitAreas.push({view, path, node});
    }
  }

  /** Compile native Unity Animator Loop clips from a Prefab layout (gracefully skipping unsupported shader params). */
  private compileLoopAnimations(layout: UILayout): CompiledLoopClip[] {
    const rawClips = (layout.animations as RawPrefabClip[] | undefined) ?? [];
    if (!rawClips.length) return [];

    const propNames = [
      'm_Alpha',
      'm_IsActive',
      'm_Enabled',
      'm_fontColor.a',
      'm_FillAmount',
      'm_Color.r',
      'm_Color.g',
      'm_Color.b',
      'm_Color.a',
      'm_AnchoredPosition.x',
      'm_AnchoredPosition.y',
      'm_AnchoredPosition.z',
      'm_SizeDelta.x',
      'm_SizeDelta.y',
    ];
    const propByCrc = new Map<number, string>(propNames.map((p) => [crc32(p), p]));
    const spriteCrc = crc32('m_Sprite');

    const compiled: CompiledLoopClip[] = [];
    for (const clip of rawClips) {
      if (!clip.data || !clip.bindings?.genericBindings?.length) continue;
      let curves: Curve[];
      try {
        curves = decodeCurves(clip.data);
      } catch {
        continue;
      }
      const rootPath = clip.rootPath;
      const pathByCrc = new Map<number, string>();
      pathByCrc.set(crc32(''), rootPath);
      for (const n of layout.nodes) {
        if (n.path === rootPath) {
          pathByCrc.set(crc32(''), n.path);
        } else if (n.path.startsWith(rootPath + '/')) {
          pathByCrc.set(crc32(n.path.slice(rootPath.length + 1)), n.path);
        }
      }

      const scalarChannels: CompiledLoopClip['scalarChannels'] = [];
      const spriteChannels: CompiledLoopClip['spriteChannels'] = [];
      let chIdx = 0;

      for (const binding of clip.bindings.genericBindings) {
        const isTransform = binding.typeID === 4 && binding.attribute >= 1 && binding.attribute <= 4;
        const count = isTransform ? (binding.attribute === 2 ? 4 : 3) : 1;
        const targetPath = pathByCrc.get(binding.path);

        if (binding.isPPtrCurve && binding.attribute === spriteCrc && targetPath && clip.pptrKeys?.length) {
          const curve = curves[chIdx];
          if (curve) {
            spriteChannels.push({path: targetPath, curve, pptrKeys: clip.pptrKeys, lastIndex: -1});
          }
          chIdx += count;
          continue;
        }

        for (let c = 0; c < count; c++, chIdx++) {
          const curve = curves[chIdx];
          if (!targetPath || !curve) continue;
          if (isTransform) {
            const prefix = ({1: 'position', 2: 'quaternion', 3: 'scale', 4: 'euler'} as Record<number, string>)[binding.attribute];
            const comp = ['x', 'y', 'z', 'w'][c];
            if (prefix && comp && prefix !== 'position') {
              scalarChannels.push({path: targetPath, property: `${prefix}.${comp}`, curve});
            }
          } else {
            const prop = propByCrc.get(binding.attribute);
            // Door visibility belongs to the clip. The other panels are switched by navigation.
            if (prop && (prop !== 'm_IsActive' || targetPath.startsWith('WindowEpisodeList/StartAniGroup'))) {
              scalarChannels.push({path: targetPath, property: prop, curve});
            }
          }
        }
      }

      if (scalarChannels.length > 0 || spriteChannels.length > 0) {
        compiled.push({
          name: clip.name,
          duration: Math.max(0.1, clip.duration || 1),
          scalarChannels,
          spriteChannels,
        });
      }
    }
    return compiled;
  }

  /** Set an image texture directly onto a PrefabView node with exact stretch/cover/contain fitting. */
  private clearNodeImage(view: PrefabView, path: string) {
    const node = view.getNode(path);
    if (!node) return;
    this.imageRequests.delete(node);
    const sprite = this.nodeCustomSprites.get(node);
    if (sprite) sprite.visible = false;
  }

  private async setNodeImage(
    view: PrefabView,
    path: string,
    urlOrSpriteName: string,
    fit: 'stretch' | 'cover' | 'contain' = 'stretch',
    isSpriteName = false,
  ): Promise<void> {
    const node = view.getNode(path);
    const rect = view.getRect(path);
    if (!node || !rect) return;
    let url = urlOrSpriteName;
    if (isSpriteName) {
      const key = this.namedSpriteKey(urlOrSpriteName);
      if (!key || !this.manifest.ui[key]) return;
      url = this.manifest.ui[key].url;
    } else {
      url = this.ctx.mediaUrl(urlOrSpriteName);
    }
    if (!url) return;
    try {
      this.imageRequests.set(node, url);
      const tex = await Assets.load<Texture>(url);
      if (this.imageRequests.get(node) !== url || view.destroyed || node.destroyed || this.destroyed) return;
      // Hide any pre-existing PrefabView sprite on index 0 if present
      const existingPrefabImg = node.children.find(
        (ch) => (ch instanceof Sprite || ch instanceof NineSlicePlane) && ch !== this.nodeCustomSprites.get(node) && ch !== node.mask,
      );
      if (existingPrefabImg) existingPrefabImg.visible = false;

      let sp = this.nodeCustomSprites.get(node);
      if (!sp || sp.destroyed) {
        sp = new Sprite(tex);
        sp.eventMode = 'none';
        node.addChildAt(sp, 0);
        this.nodeCustomSprites.set(node, sp);
      } else {
        sp.texture = tex;
        sp.visible = true;
      }
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      const tw = Math.max(1, tex.width);
      const th = Math.max(1, tex.height);
      if (fit === 'stretch') {
        sp.position.set(0, 0);
        sp.width = w;
        sp.height = h;
      } else {
        const s = fit === 'cover' ? Math.max(w / tw, h / th) : Math.min(w / tw, h / th);
        const dw = tw * s;
        const dh = th * s;
        sp.width = dw;
        sp.height = dh;
        sp.position.set((w - dw) / 2, (h - dh) / 2);
      }
    } catch {
      // Ignore load error gracefully
    }
  }

  /** Set single-line centered text on a PrefabView text node without unintended vertical wrapping. */
  private setSingleLineText(
    view: PrefabView,
    path: string,
    text: string,
    opts?: {fontSize?: number; fill?: number; align?: 'left' | 'center' | 'right'; stroke?: number; strokeThickness?: number; offsetX?: number; offsetY?: number},
  ): void {
    const node = view.getNode(path);
    const rect = view.getRect(path);
    if (!node) return;
    const pixiText = node.children.find((ch): ch is Text => ch instanceof Text);
    if (!pixiText) {
      view.setText(path, text);
      return;
    }
    pixiText.style.wordWrap = false;
    if (opts?.fontSize !== undefined) pixiText.style.fontSize = opts.fontSize;
    if (opts?.fill !== undefined) pixiText.style.fill = opts.fill;
    if (opts?.stroke !== undefined) {
      pixiText.style.stroke = opts.stroke;
      pixiText.style.strokeThickness = opts.strokeThickness ?? 6;
      pixiText.style.lineJoin = 'round';
    }
    pixiText.text = text;
    pixiText.scale.set(1);
    if (rect && rect.width > 60 && pixiText.width > rect.width) {
      pixiText.scale.set(rect.width / pixiText.width);
    }
    if (rect) {
      const align = opts?.align ?? 'center';
      const x = align === 'center' ? (rect.width - pixiText.width) / 2 : align === 'right' ? rect.width - pixiText.width : 0;
      const y = (rect.height - pixiText.height) / 2;
      pixiText.position.set(x + (opts?.offsetX ?? 0), y + (opts?.offsetY ?? 0));
    }
  }

  /** Apply TMP text material outlines/shadows, CanvasGroup alpha, solid-color backdrops, and Unity Masks. */
  private async enhancePrefab(view: PrefabView, layout: UILayout): Promise<void> {
    const mats = this.ctx.prefabs.textMaterials ?? {};

    // 1. Style every Pixi Text with game font + TMP material outline & shadow
    for (const t of layout.texts) {
      const node = view.getNode(t.path);
      if (!node) continue;
      const pixiText = node.children.find((ch): ch is Text => ch instanceof Text);
      if (!pixiText) continue;
      const mat = t.materialKey ? mats[t.materialKey] : undefined;
      const style = pixiText.style;
      style.fontFamily = FONT_STACK;
      style.fontWeight = 'normal';
      style.letterSpacing = 0;
      if (mat?.name === 'SystemFont_Z_StoryMenu_BtnName' || mat?.name === 'SystemFont_Z_StoryMenu_BackBtnTitle_2') {
        style.fill = 0xffea8e;
        style.stroke = 0xc75b14;
        style.strokeThickness = 5;
        style.lineJoin = 'round';
        style.dropShadow = true;
        style.dropShadowColor = 0xff6724;
        style.dropShadowDistance = 0;
        style.dropShadowBlur = 9;
        style.padding = 12;
        continue;
      }
      if (t.style.m_text && !pixiText.text) {
        pixiText.text = String(t.style.m_text);
      }
      if (mat?.outlineOn && mat.outlineColor && (mat.outlineWidth ?? 0) > 0.001) {
        const fontSize = Number(t.style.m_fontSize ?? 36);
        style.stroke = rgbaToHex(mat.outlineColor);
        style.strokeThickness = Math.max(2, Math.min(12, Math.round(fontSize * (mat.outlineWidth ?? 0.12) * 0.62)));
        style.lineJoin = 'round';
      }
      if (mat?.underlayOn && mat.underlayColor && (mat.underlayColor.a ?? 0) > 0.05) {
        style.dropShadow = true;
        style.dropShadowColor = rgbaToCss(mat.underlayColor);
        style.dropShadowAlpha = mat.underlayColor.a ?? 0.65;
        style.dropShadowBlur = 4;
        style.dropShadowDistance = Math.max(2, Math.round(Math.hypot(mat.underlayOffsetX ?? 0, mat.underlayOffsetY ?? -0.5) * 4));
      }
    }

    // 2. Apply CanvasGroup alpha & fill ONLY known dark/solid backdrop quads (never runtime image slots!)
    const solidBackdrops = new Set(['BaseBlack', 'Deco_Btm', 'OutOfResolution', 'Black']);
    const imagePaths = new Set(layout.images.map((i) => i.path));
    for (const c of layout.components ?? []) {
      const node = view.getNode(c.path);
      if (!node) continue;
      if (c.className === 'CanvasGroup' && c.data.m_Enabled !== 0 && typeof c.data.m_Alpha === 'number') {
        node.alpha = c.data.m_Alpha;
      }
      const leafName = c.path.slice(c.path.lastIndexOf('/') + 1);
      if (
        c.className === 'Image' &&
        c.data.m_Enabled !== 0 &&
        !imagePaths.has(c.path) &&
        solidBackdrops.has(leafName) &&
        (c.data.m_Color?.a ?? 0) > 0.01
      ) {
        const rect = view.getRect(c.path);
        if (rect && rect.width > 0 && rect.height > 0) {
          const quad = new Sprite(Texture.WHITE);
          quad.tint = rgbaToHex(c.data.m_Color);
          quad.alpha = c.data.m_Color?.a ?? 1;
          quad.width = rect.width;
          quad.height = rect.height;
          quad.eventMode = 'none';
          node.addChildAt(quad, 0);
        }
      }
    }

    // Rotated decoration strips extend outside the print area. Their
    // RectMask2D is independent of the texture mask on the animation.
    for (const c of layout.components ?? []) {
      if (c.className !== 'RectMask2D' || !c.path.startsWith('ChapterImage_')) continue;
      const node = view.getNode(c.path), rect = view.getRect(c.path);
      if (node && rect && rect.width > 0 && rect.height > 0) {
        const clip = new Graphics().beginFill(0xffffff).drawRect(0, 0, rect.width, rect.height).endFill();
        node.addChild(clip);
        node.mask = clip;
      }
    }

    // 3. Apply Unity Mask / SoftMask alpha clipping using white-RGB mask textures
    const imageByPath = new Map(layout.images.map((i) => [i.path, i]));
    for (const c of layout.components ?? []) {
      if ((c.className !== 'Mask' && c.className !== 'SoftMask') || c.data.m_Enabled === 0) continue;
      if (c.path.endsWith('/Viewport')) continue;
      const node = view.getNode(c.path);
      const imgEntry = imageByPath.get(c.path);
      if (!node || !imgEntry) continue;
      const meta = this.manifest.ui[imgEntry.spriteKey] as (UISprite & {maskUrl?: string}) | undefined;
      if (!meta?.maskUrl) continue;
      try {
        const tex = await Assets.load<Texture>(meta.maskUrl);
        if (view.destroyed || this.destroyed) return;
        const border = meta.border ?? [0, 0, 0, 0];
        const isSliced = imgEntry.image?.m_Type === 1 && border.some((b) => b > 0);
        const maskObj = isSliced
          ? new NineSlicePlane(tex, border[0], border[3], border[2], border[1])
          : new Sprite(tex);
        maskObj.eventMode = 'none';
        const rect = view.getRect(c.path);
        if (rect) {
          maskObj.width = Math.max(1, rect.width);
          maskObj.height = Math.max(1, rect.height);
        }
        node.addChild(maskObj);
        node.mask = maskObj;
        this.maskEntries.push({view, path: c.path, sprite: maskObj, isSliced});
      } catch {
        // Ignore mask load error cleanly
      }
    }
  }

  private syncMasks(): void {
    this.maskEntries = this.maskEntries.filter((m) => !m.view.destroyed && !m.sprite.destroyed);
    for (const m of this.maskEntries) {
      const rect = m.view.getRect(m.path);
      if (rect) {
        m.sprite.width = Math.max(1, rect.width);
        m.sprite.height = Math.max(1, rect.height);
      }
    }
  }

  private attachScroller(
    viewport: Container,
    content: Container,
    axis: 'x' | 'y',
    viewportW: number,
    viewportH: number,
    contentSize: number,
    onScroll?: (offset: number) => void,
  ): ScrollState {
    const mask = new Graphics();
    mask.beginFill(0xffffff).drawRect(0, 0, viewportW, viewportH).endFill();
    viewport.addChild(mask);
    viewport.mask = mask;
    viewport.eventMode = 'static';
    viewport.hitArea = new Rectangle(0, 0, viewportW, viewportH);

    const maxOffset = Math.max(0, contentSize - (axis === 'x' ? viewportW : viewportH));
    const sc: ScrollState = {
      viewport,
      content,
      mask,
      axis,
      offset: 0,
      velocity: 0,
      maxOffset,
      viewportW,
      viewportH,
      dragging: false,
      moved: false,
      lastPos: 0,
      startPos: 0,
      onScroll,
    };
    viewport.on('pointerdown', (e: FederatedPointerEvent) => {
      const pos = axis === 'x' ? e.global.x / this.stageRoot.scale.x : e.global.y / this.stageRoot.scale.y;
      sc.dragging = true;
      sc.moved = false;
      sc.startPos = pos;
      sc.lastPos = pos;
      sc.velocity = 0;
      this.activeDragScroller = sc;
    });
    this.activeScrollers.push(sc);
    this.setScrollOffset(sc, this.scrollMemory.get(this.scrollKey()) ?? 0);
    const start = viewport.x;
    const slide = this.route.view === 'main-chapters' || this.route.view === 'replay' || this.route.view === 'dimension';
    if (slide) {
      const appeared = this.sceneTime;
      const entry = this.lobbyLoopClips.find(c => c.name === 'StoryMenu_ChapterPanel::Entry');
      if (entry) {
        // The original clip ends at its authored panel offset. Keep the
        // responsive booth reservation, applying just the relative travel.
        const x = entry.scalarChannels.find(c => c.property === 'm_AnchoredPosition.x');
        const alpha = entry.scalarChannels.find(c => c.property === 'm_Alpha');
        const move = (time: number) => {
          const t = Math.min(entry.duration, time - appeared);
          if (x) viewport.x = start + evaluateCurve(x.curve, t) - evaluateCurve(x.curve, entry.duration);
          if (alpha) viewport.alpha = evaluateCurve(alpha.curve, t);
        };
        move(appeared);
        this.sceneEffects.push(move);
      }
    }
    return sc;
  }

  // ==================== TOP MENU HUD (Native Trickcal Style) ====================

  private async buildTopHud(): Promise<void> {
    this.hudLayer.removeChildren();
    const loadNamed = async (name: string): Promise<Texture> => {
      const key = this.namedSpriteKey(name);
      const url = key ? this.manifest.ui[key]?.url : undefined;
      return url ? Assets.load<Texture>(url) : Texture.WHITE;
    };

    const [prevBaseTex, prevIconTex, btnBaseTex, homeIconTex] = await Promise.all([
      loadNamed('TopMenu_PrevBase'),
      loadNamed('TopMenu_IconPrev'),
      loadNamed('TopMenu_ButtonBase'),
      loadNamed('TopMenu_IconHome'),
    ]);
    if (this.destroyed) return;

    // Back button (exact green rounded TopMenu_PrevBase + TopMenu_IconPrev)
    const backBtn = new Container();
    backBtn.position.set(84, 72);
    const backBg = new Sprite(prevBaseTex);
    backBg.anchor.set(0.5);
    backBg.width = 96;
    backBg.height = 96;
    const backIc = new Sprite(prevIconTex);
    backIc.anchor.set(0.5);
    backIc.width = 40;
    backIc.height = 46;
    backIc.position.set(-4, 0);
    backBtn.addChild(backBg, backIc);
    this.bindButton(backBtn, () => this.goBack());
    this.hudBackBtn = backBtn;
    this.hudLayer.addChild(backBtn);

    // Screen Title (bold white with thick dark outline matching Android screenshot)
    const titleText = new Text(
      '',
      new TextStyle({
        fontFamily: FONT_STACK,
        fontSize: 68,
        fontWeight: 'normal',
        fill: 0x28262b,
        stroke: 0xfffaf4,
        strokeThickness: 12,
        lineJoin: 'round',
        dropShadow: true,
        dropShadowColor: 'rgba(0,0,0,0.45)',
        dropShadowDistance: 4,
        dropShadowBlur: 4,
      }),
    );
    titleText.anchor.set(0, 0.5);
    titleText.position.set(152, 72);
    this.hudTitleText = titleText;
    this.hudLayer.addChild(titleText);

    // Right utility group (Exact Trickcal cream-green currency pill aesthetic + circular green buttons)
    const rightGroup = new Container();
    this.hudRightGroup = rightGroup;
    this.hudLayer.addChild(rightGroup);

    const makePill = (width: number, label: string, onClick: () => void): {root: Container; text: Text} => {
      const root = new Container();
      const shadow = new Graphics();
      shadow.beginFill(0x1f3615, 0.35).drawRoundedRect(-width / 2, -31, width, 68, 34).endFill();
      const bg = new Graphics();
      bg.lineStyle(4, 0x6ebf44, 1)
        .beginFill(0xf5fae6, 0.96)
        .drawRoundedRect(-width / 2, -34, width, 66, 33)
        .endFill();
      const txt = new Text(
        label,
        new TextStyle({
          fontFamily: FONT_STACK,
          fontSize: 30,
          fontWeight: '800',
          fill: 0x2a3b1e,
        }),
      );
      txt.anchor.set(0.5);
      txt.position.set(0, -1);
      root.addChild(shadow, bg, txt);
      this.bindButton(root, onClick);
      return {root, text: txt};
    };

    const makeCircle = (icon: Sprite | Text, onClick: () => void): Container => {
      const root = new Container();
      const bg = new Sprite(btnBaseTex);
      bg.anchor.set(0.5);
      bg.width = 84;
      bg.height = 84;
      root.addChild(bg, icon);
      this.bindButton(root, onClick);
      return root;
    };

    const namePill = makePill(240, this.ctx.playerName, () => this.ctx.onOpenNameModal());
    this.hudNameText = namePill.text;

    const searchPill = makePill(160, localizeLabel(this.ctx.prefs.ui, '搜索', '搜尋', 'Search', '検索'), () =>
      this.ctx.onOpenSearch(),
    );

    const langPill = makePill(185, this.formatLangBadge(), () => this.ctx.onOpenSettings());
    this.hudLangText = langPill.text;

    const muteTxt = new Text(
      this.ctx.audio.isMuted() ? '🔇' : '🔊',
      new TextStyle({fontFamily: FONT_STACK, fontSize: 34, fill: 0x233818}),
    );
    muteTxt.anchor.set(0.5);
    this.hudMuteText = muteTxt;
    const muteBtn = makeCircle(muteTxt, () => {
      this.ctx.onToggleMute();
      this.syncHudLabels();
    });

    const homeIc = new Sprite(homeIconTex);
    homeIc.anchor.set(0.5);
    homeIc.width = 48;
    homeIc.height = 46;
    const homeBtn = makeCircle(homeIc, () => {
      void this.navigate({view: 'lobby'});
    });
    this.hudHomeBtn = homeBtn;

    // Layout right group from right to left (origin at right edge)
    homeBtn.position.set(-76, 72);
    muteBtn.position.set(-178, 72);
    langPill.root.position.set(-330, 72);
    searchPill.root.position.set(-518, 72);
    namePill.root.position.set(-734, 72);

    rightGroup.addChild(namePill.root, searchPill.root, langPill.root, muteBtn, homeBtn);
    this.layoutTopHud();
    this.syncHudLabels();
  }

  private layoutTopHud(): void {
    if (this.hudRightGroup) {
      this.hudRightGroup.position.set(this.logicalW, 0);
    }
  }

  private formatLangBadge(): string {
    const tMap: Record<TextLanguage, string> = {'zh-CN': '简中', 'zh-TW': '繁中', en: 'EN', ja: '日文'};
    const vMap = {kor: '韩配', jpn: '日配'};
    return `${tMap[this.ctx.prefs.story] ?? '简中'}·${vMap[this.ctx.prefs.voice] ?? '韩配'}`;
  }

  private syncHudLabels(): void {
    const lang = this.ctx.prefs.ui;
    if (this.hudNameText) {
      const n = this.ctx.playerName || '教主';
      this.hudNameText.text = n.length > 7 ? n.slice(0, 6) + '…' : n;
    }
    if (this.hudLangText) this.hudLangText.text = this.formatLangBadge();
    if (this.hudMuteText) this.hudMuteText.text = this.ctx.audio.isMuted() ? '🔇' : '🔊';
    if (this.hudBackBtn) this.hudBackBtn.visible = this.route.view !== 'lobby';
    if (this.hudHomeBtn) this.hudHomeBtn.visible = this.route.view !== 'lobby';

    if (this.hudTitleText) {
      let title = localizeLabel(lang, '剧院', '劇院', 'Theater', 'シアター');
      if (this.route.view === 'main-seasons' || this.route.view === 'main-chapters') {
        title = localizeLabel(lang, '主线剧情', '主線劇情', 'Main Story', 'メインストーリー');
      } else if (this.route.view === 'heroes') {
        title = localizeLabel(lang, '使徒剧情', '使徒劇情', 'Apostle Story', '使徒ストーリー');
      } else if (this.route.view === 'dimension') {
        title = localizeLabel(lang, '次元剧情', '次元劇情', 'Dimension Story', '次元ストーリー');
      } else if (this.route.view === 'replay') {
        title = localizeLabel(lang, '再次查看', '再次查看', 'Replay', 'もう一度見る');
      } else if (this.route.view === 'rerun' || this.route.view === 'rerun-seasons') {
        title = localizeLabel(lang, '重映馆', '重映館', 'Rerun Cinema', '再上映館');
      } else if (this.route.view === 'rerun-entry') {
        title = this.findChapterByKey(this.route.rerunChapterKey)?.title ?? '';
      } else if (this.route.view === 'episodes' && this.route.backView === 'rerun') {
        title = localizeLabel(lang, '活动剧情', '活動劇情', 'Event Story', 'イベントストーリー');
      } else if (this.route.view === 'episodes') {
        const ch = this.findChapterByKey(this.route.chapterKey);
        const label = localizeLabel(lang, '章节', '章節', 'Chapter ', 'チャプター');
        const numbered = ch?.category === 101 || this.route.backView === 'dimension';
        title = ch && numbered ? label + (this.siblingChaptersFor(ch).indexOf(ch) + 1) : ch ? this.displayChapterTitle(ch) : label;
      }
      this.hudTitleText.text = title;
      this.hudTitleText.scale.set(1);
      this.hudTitleText.scale.set(Math.min(1, (this.logicalW - 1080) / Math.max(1, this.hudTitleText.width)));
      this.hudTitleText.position.x = this.route.view === 'lobby' ? 56 : 152;
    }
  }

  private goBack(): void {
    const v = this.route.view;
    if (v === 'rerun-entry') {
      void this.navigate({view: 'rerun', rerunTab: this.route.rerunTab, rerunChapterKey: this.route.rerunChapterKey});
      return;
    }
    if (v === 'rerun' && this.ctx.prefabs.layouts.windowstoryrerunselect) {
      void this.navigate({view: 'rerun-seasons'});
      return;
    }
    if (v === 'episodes') {
      const back = this.route.backView ?? 'lobby';
      if (back === 'main-chapters') {
        void this.navigate({view: 'main-chapters', season: this.route.season ?? 1});
      } else if (back === 'rerun') {
        void this.navigate({
          view: this.route.rerunTab === 'archive' ? 'rerun' : 'rerun-entry',
          rerunTab: this.route.rerunTab ?? 'theme',
          rerunChapterKey: this.route.chapterKey,
        });
      } else if (back === 'replay') {
        void this.navigate({view: 'replay', replayTab: this.route.replayTab ?? 0});
      } else {
        void this.navigate({view: back});
      }
      return;
    }
    if (v === 'main-chapters') {
      void this.navigate({view: 'main-seasons'});
      return;
    }
    void this.navigate({view: 'lobby'});
  }

  // ==================== NAVIGATION & VIEW SWITCHING ====================

  private syncLoading() {
    const busy = this.pending || this.fetchingCards;
    this.host.setAttribute('aria-busy', String(busy));
    if (!busy) {
      window.clearTimeout(this.statusTimer);
      this.statusTimer = 0;
      this.status.hidden = true;
      return;
    }
    if (this.statusTimer || !this.status.hidden) return;
    // A fast switch only needs the press response. Keep slow loads visible
    // without blocking the HUD or relying on the WebGL render loop.
    this.statusTimer = window.setTimeout(() => {
      this.statusTimer = 0;
      this.status.textContent = localizeLabel(this.ctx.prefs.ui, '正在加载…', '正在載入…', 'Loading…', '読み込み中…');
      this.status.hidden = false;
    }, 85);
  }

  async navigate(next: PixiTheaterRoute, silent = false): Promise<void> {
    if (this.destroyed) return;
    const token = ++this.viewToken;
    this.pending = true;
    this.fetchingCards = false;
    this.syncLoading();
    try {
      await this.showRoute(next, silent, token);
    } finally {
      if (token === this.viewToken && !this.destroyed) {
        this.pending = false;
        this.syncLoading();
      }
    }
  }

  private async showRoute(next: PixiTheaterRoute, silent: boolean, token: number): Promise<void> {
    const previous = this.route;
    const scroller = this.activeScrollers[0];
    if (scroller) this.scrollMemory.set(this.scrollKey(), scroller.offset);
    if (next.view === 'lobby') {
      this.scrollMemory.clear();
      this.rerunSelection.clear();
      this.rerunSortAsc = true;
      this.recommendationOpen = true;
    }
    this.episodeClip = 'Start';
    if (next.view === 'episodes' && previous.view === 'episodes') {
      const before = this.findChapterByKey(previous.chapterKey);
      const after = this.findChapterByKey(next.chapterKey);
      if (before && after) {
        const siblings = this.siblingChaptersFor(before);
        this.episodeClip = siblings.indexOf(before) > siblings.indexOf(after) ? 'Move_Prev' : 'Move_Next';
      }
    }
    this.route = {...next};
    this.sceneTime = 0;
    if (!silent && next.view === 'lobby') this.lobbyAnimClock = 0;
    if (this.rerunSelectView) this.rerunSelectView.visible = false;
    this.clearActiveSlots();
    this.syncHudLabels();
    if (!silent) this.ctx.onRouteChange(this.route);

    // Sync theater BGM
    if (next.view === 'episodes' || next.view === 'rerun-entry') {
      const chapter = this.findChapterByKey(next.view === 'episodes' ? next.chapterKey : next.rerunChapterKey);
      this.playChapterMusic(chapter);
    } else if (next.view !== 'rerun') {
      this.ctx.audio.setBgm('bgmTheater');
    }

    if (next.view === 'rerun-entry') {
      if (this.storyMenuView) this.storyMenuView.visible = false;
      if (this.episodeListView) this.episodeListView.visible = false;
      if (this.rerunView) this.rerunView.visible = false;
      await this.renderRerunEntry(token);
      return;
    }
    if (next.view === 'rerun-seasons') {
      if (this.storyMenuView) this.storyMenuView.visible = false;
      if (this.episodeListView) this.episodeListView.visible = false;
      if (this.rerunView) this.rerunView.visible = false;
      await this.renderRerunSeasons(token);
      return;
    }
    if (next.view === 'episodes') {
      if (this.storyMenuView) this.storyMenuView.visible = false;
      if (this.rerunView) this.rerunView.visible = false;
      await this.renderEpisodeList(token);
      return;
    }
    if (next.view === 'rerun') {
      if (this.storyMenuView) this.storyMenuView.visible = false;
      if (this.episodeListView) this.episodeListView.visible = false;
      await this.renderRerunWindow(token);
      return;
    }

    // All other views live inside WindowStoryMenu
    if (this.episodeListView) this.episodeListView.visible = false;
    if (this.rerunView) this.rerunView.visible = false;
    await this.renderStoryMenuWindow(token);
  }

  // ==================== WINDOW 1: WindowStoryMenu ====================

  private async ensureStoryMenu(): Promise<PrefabView> {
    if (this.storyMenuView && !this.storyMenuView.destroyed) {
      this.storyMenuView.visible = true;
      return this.storyMenuView;
    }
    const layout = this.ctx.prefabs.layouts.windowstorymenu;
    const view = await PrefabView.create(layout, this.manifest, 'WindowStoryMenu', this.logicalW, this.logicalH);
    if (this.destroyed) {
      view.destroy({children: true});
      return view;
    }
    view.applySourceStrings();
    await this.enhancePrefab(view, layout);

    // Assign runtime background & hero shelf backgrounds via setNodeImage
    await Promise.all([
      this.setNodeImage(view, 'WindowStoryMenu/Panel/Background', 'StoryMenu_Bg', 'stretch', true),
      this.setNodeImage(view, 'WindowStoryMenu/Panel/HeroListPanel/Base', 'WindowStoryMenu_HeroListPanel_Background', 'stretch', true),
      this.setNodeImage(view, 'WindowStoryMenu/Panel/HeroListPanel/Base/Base_L', 'WindowStoryMenu_HeroListPanel_Background', 'stretch', true),
      this.setNodeImage(view, 'WindowStoryMenu/Panel/HeroListPanel/Base/Base_R', 'WindowStoryMenu_HeroListPanel_Background', 'stretch', true),
    ]);

    // Hide glitch/away/promo/reddot chrome that isn't active in archive mode
    const hidePaths = [
      'WindowStoryMenu/Panel/Background/Background_Glitch2',
      'WindowStoryMenu/Panel/MainPanel/Mask/Axis/Booth/Away',
      'WindowStoryMenu/Panel/MainPanel/Mask/Axis/Deco_SoloEndEnter',
      'WindowStoryMenu/Panel/MainPanel/ChroniclePanel',
      'WindowStoryMenu/Panel/ContentsPanel/RerunContents/RedDot',
      'WindowStoryMenu/Panel/ContentsPanel/SoloEndContents/RedDot',
      'WindowStoryMenu/Panel/ContentsPanel/SoloEndContents/Chain',

      'WindowStoryMenu/Panel/ContentsPanel/SoloEndContents/Info/Mask/Deco',
      'WindowStoryMenu/Panel/ContentsPanel/SoloEndContents/Info/Mask/Time',
      'WindowStoryMenu/Panel/ContentsPanel/SoloEndContents/Info/Mask/Time_2',
      'WindowStoryMenu/Panel/ButtonGroup/MainStoryBtn/Btn/UIRoot/New',
      'WindowStoryMenu/Panel/ButtonGroup/HeroStoryBtn/Btn/UIRoot/New',
      'WindowStoryMenu/Panel/ButtonGroup/SoloEndContentsStoryBtn/Btn/UIRoot/New',
      'WindowStoryMenu/Panel/ButtonGroup/StoryReplayBtn/Btn/UIRoot/New',
      'WindowStoryMenu/Panel/ButtonGroup/MainStoryBtn/Btn/UIRoot/Btm/Text_Glitch',
      'WindowStoryMenu/Panel/ButtonGroup/HeroStoryBtn/Btn/UIRoot/Btm/Text_Glitch',
      'WindowStoryMenu/Panel/ButtonGroup/SoloEndContentsStoryBtn/Btn/UIRoot/Btm/Text_Glitch',
      'WindowStoryMenu/Panel/ButtonGroup/StoryReplayBtn/Btn/UIRoot/Btm/Text_Glitch',
      'WindowStoryMenu/Panel/SeasonPanel/Scroll View',
      'WindowStoryMenu/Panel/ChapterPanel/Scroll View',
      'WindowStoryMenu/Panel/HeroListPanel/RecycleList',
    ];
    view.batchUpdate(() => {for (const p of hidePaths) view.setActive(p, false);});

    // Door lamps use an emissive material in Unity. Tinting alone can
    // only darken the baked red sprite, so lift the RGB channels first.
    for (const door of ['RerunContentsBase', 'SoloEndContentsBase']) {
      const icon = view.getNode('WindowStoryMenu/Panel/ContentsPanel/' + door + '/Icon');
      const bulb = icon?.children.find((child): child is Sprite => child instanceof Sprite);
      if (!bulb || !icon) continue;
      const lamp = new ColorMatrixFilter();
      lamp.matrix = [0,0,0,1,0, 0,0,0,0.76,0, 0,0,0,0.39,0, 0,0,0,1,0];
      bulb.filters = [lamp];
      const glow = new Sprite(bulb.texture);
      glow.width = bulb.width;
      glow.height = bulb.height;
      glow.position.copyFrom(bulb.position);
      glow.filters = [lamp, new BlurFilter(9, 2)];
      glow.blendMode = BLEND_MODES.ADD;
      icon.addChildAt(glow, 0);
    }

    // Load live Renewa Spine inside MainPanel/Mask/Axis/HeroPos (behind Booth, in front of BoothBack!)
    await this.mountRenewaSpine(view);

    // Compile native Unity Animator Loop clips for lobby doors & bottom 4 entry buttons
    this.lobbyLoopClips = this.compileLoopAnimations(layout);
    this.reelClips = this.compileLoopAnimations(this.ctx.prefabs.layouts.storymenuherolistslot);
    this.seasonClips = this.compileLoopAnimations(this.ctx.prefabs.layouts.storyseasonslot);
    this.lobbyAnimClock = 0;

    // Wire Lobby Doors & 4 Bottom Buttons with explicit Unity RectTransform hitAreas
    this.bindPrefabButton(
      view,
      'WindowStoryMenu/Panel/ContentsPanel/RerunContents',
      () => void this.navigate({view: 'rerun-seasons'}),
      {sfx: 'sfxDoorOpen'},
    );
    this.bindPrefabButton(
      view,
      'WindowStoryMenu/Panel/ContentsPanel/SoloEndContents',
      () => void this.navigate({view: 'dimension'}),
      {sfx: 'sfxDoorOpen'},
    );
    this.bindPrefabButton(
      view,
      'WindowStoryMenu/Panel/ButtonGroup/MainStoryBtn',
      () => void this.navigate({view: 'main-seasons'}),
    );
    this.bindPrefabButton(
      view,
      'WindowStoryMenu/Panel/ButtonGroup/HeroStoryBtn',
      () => void this.navigate({view: 'heroes'}),
    );
    this.bindPrefabButton(
      view,
      'WindowStoryMenu/Panel/ButtonGroup/SoloEndContentsStoryBtn',
      () => void this.navigate({view: 'dimension'}),
    );
    this.bindPrefabButton(
      view,
      'WindowStoryMenu/Panel/ButtonGroup/StoryReplayBtn',
      () => void this.navigate({view: 'replay', replayTab: 0}),
    );
    this.bindPrefabButton(
      view,
      'WindowStoryMenu/Panel/MainPanel/InteractionBtn',
      () => this.interactWithRenewa(view),
      {sfx: 'none', elastic: false},
    );

    // Wire HeroList Filter / Sort / UpDown buttons
    this.bindPrefabButton(view, 'WindowStoryMenu/Panel/HeroListPanel/FilterAndSort/FilterBtn', () => {
      const idx = PERSONALITY_CYCLE.indexOf(this.heroFilter);
      this.heroFilter = PERSONALITY_CYCLE[(idx + 1) % PERSONALITY_CYCLE.length];
      void this.navigate(this.route, true);
    });
    this.bindPrefabButton(view, 'WindowStoryMenu/Panel/HeroListPanel/FilterAndSort/Sort', () => {
      this.heroSort = this.heroSort === 'name' ? 'episodes' : 'name';
      void this.navigate(this.route, true);
    });
    this.bindPrefabButton(view, 'WindowStoryMenu/Panel/HeroListPanel/FilterAndSort/UpDown', () => {
      this.heroAsc = !this.heroAsc;
      void this.navigate(this.route, true);
    });

    view.resize(this.logicalW, this.logicalH);
    this.windowLayer.addChild(view);
    this.storyMenuView = view;
    this.syncMasks();
    this.syncButtonHitAreas();
    return view;
  }

  private async mountRenewaSpine(view: PrefabView): Promise<void> {
    const renewaInfo = this.ctx.storyUi?.spines?.renewa;
    const heroPos = view.getNode('WindowStoryMenu/Panel/MainPanel/Mask/Axis/HeroPos');
    if (!renewaInfo || !heroPos) return;
    try {
      const skelUrl = this.ctx.mediaUrl(renewaInfo.skeletonUrl);
      const atlasUrl = this.ctx.mediaUrl(renewaInfo.atlasUrl);
      await Assets.load([skelUrl, atlasUrl]);
      if (this.destroyed || view.destroyed) return;
      useAtlasDimensions(Assets.get(atlasUrl));
      const spine = Spine.from(skelUrl, atlasUrl);
      spine.autoUpdate = false;
      const skin =
        spine.skeleton.data.findSkin('Normal') ??
        spine.skeleton.data.findSkin('default') ??
        spine.skeleton.data.skins[0];
      if (skin) {
        spine.skeleton.setSkin(skin);
        spine.skeleton.setSlotsToSetupPose();
      }
      const anims = spine.skeleton.data.animations.map((a) => a.name);
      const idle = anims.find((a) => /^idle/i.test(a)) ?? anims[0];
      if (idle) spine.state.setAnimation(0, idle, true);
      spine.skeleton.updateWorldTransform();
      // Unity HeroPos is at y=-627.65 (scale=1.5) inside Axis; fit beret + ahoge + chest cleanly inside booth window
      spine.position.set(20, 31);
      spine.scale.set(0.72);
      heroPos.addChild(spine);
      this.renewaSpine = spine;
    } catch {
      // Fallback gracefully if spine fails
    }
  }

  private interactWithRenewa(view: PrefabView): void {
    const lang = this.ctx.prefs.ui;
    const interactions = this.ctx.storyUi?.receptionist?.interactions ?? [];
    if (interactions.length > 0) {
      const item = interactions[this.renewaVoiceIndex % interactions.length];
      this.renewaVoiceIndex++;
      const text =
        item.texts[lang] ??
        item.texts['zh-CN'] ??
        Object.values(item.texts).find((t) => typeof t === 'string' && t.length > 0) ??
        '';
      if (text) this.speak(view, sanitizeDisplayText(text));

      const voiceRel = this.ctx.prefs.voice === 'jpn' ? (item.voiceJpn ?? item.voiceKor) : (item.voiceKor ?? item.voiceJpn);
      if (voiceRel) {
        this.ctx.audio.playVoice(this.ctx.mediaUrl(voiceRel));
      }
      if (this.renewaSpine) {
        const anims = this.renewaSpine.skeleton.data.animations.map((a) => a.name);
        const talk = anims.find((a) => a === item.anim) ?? anims.find((a) => /talk|happy|smile|touch/i.test(a));
        const idle = anims.find((a) => /^idle/i.test(a)) ?? anims[0];
        if (talk && idle) {
          this.renewaSpine.state.setAnimation(0, talk, false);
          this.renewaSpine.state.addAnimation(0, idle, true, 0);
        }
      }
      return;
    }

    const fallback = localizeLabel(
      lang,
      '欢迎光临！这里是艾利亚斯剧场。',
      '歡迎光臨！這裡是艾利亞斯劇場。',
      'Welcome to Elias Theater!',
      'いらっしゃいませ！エリアスシアターへようこそ。',
    );
    view.setText('WindowStoryMenu/Panel/MainPanel/TextBox/Text', fallback);
  }

  private speak(view: PrefabView, text: string) {
    this.greeting = {text, elapsed: 0, count: 0};
    view.setText('WindowStoryMenu/Panel/MainPanel/TextBox/Text', '');
  }

  private localizeStoryMenuTexts(view: PrefabView): void {
    const lang = this.ctx.prefs.ui;
    const rerunText = localizeLabel(lang, '重映馆', '重映館', 'Rerun Cinema', '再上映館');
    const rerunSub = localizeLabel(lang, '正在上映', '正在上映', 'Now Showing', '上映中');
    const frontierText = localizeLabel(lang, '艾利亚斯边境', '艾利亞斯邊境', 'Elias Frontier', 'エリアスフロンティア');
    const frontierSub = localizeLabel(lang, '次元剧场开放', '次元劇場開放', 'Dimension Open', '次元劇場開放');
    view.setText('WindowStoryMenu/Panel/ContentsPanel/RerunContents/Info/Name/Text', rerunText);
    view.setText('WindowStoryMenu/Panel/ContentsPanel/RerunContents/Info/Name/Text_Base', rerunText);
    view.setText('WindowStoryMenu/Panel/ContentsPanel/RerunContents/Mask/DescText', rerunSub);
    view.setText('WindowStoryMenu/Panel/ContentsPanel/SoloEndContents/Info/Name/Text', frontierText);
    view.setText('WindowStoryMenu/Panel/ContentsPanel/SoloEndContents/Info/Name/Text_Base', frontierText);
    view.setText('WindowStoryMenu/Panel/ContentsPanel/SoloEndContents/Info/Name/Shadow', frontierText);
    view.setText('WindowStoryMenu/Panel/ContentsPanel/SoloEndContents/Info/Mask/DescText', frontierSub);
    view.setText('WindowStoryMenu/Panel/ContentsPanel/SoloEndContents/Base/Text', localizeLabel(lang, '点击进入\n次元剧情', '點擊進入\n次元劇情', 'Enter\nDimension', '次元ストーリーへ'));

    view.setText('WindowStoryMenu/Panel/ButtonGroup/MainStoryBtn/Btn/UIRoot/Btm/Text', localizeLabel(lang, '主线剧情', '主線劇情', 'Main Story', 'メインストーリー'));
    view.setText('WindowStoryMenu/Panel/ButtonGroup/HeroStoryBtn/Btn/UIRoot/Btm/Text', localizeLabel(lang, '使徒剧情', '使徒劇情', 'Apostle Story', '使徒ストーリー'));
    view.setText('WindowStoryMenu/Panel/ButtonGroup/SoloEndContentsStoryBtn/Btn/UIRoot/Btm/Text', localizeLabel(lang, '次元剧情', '次元劇情', 'Dimension', '次元ストーリー'));
    view.setText('WindowStoryMenu/Panel/ButtonGroup/StoryReplayBtn/Btn/UIRoot/Btm/Text', localizeLabel(lang, '再次查看', '再次查看', 'Replay', 'もう一度見る'));

    const greeting =
      this.route.view === 'lobby'
        ? localizeLabel(lang, '欢迎光临！这里是艾利亚斯剧场。', '歡迎光臨！這裡是艾利亞斯劇場。', 'Welcome to Elias Theater!', 'いらっしゃいませ！エリアスシアターへようこそ。')
        : localizeLabel(lang, '紧急出口是天花板，座椅上安装了火箭。', '緊急出口是天花板，座椅上安裝了火箭。', 'Emergency exit is the ceiling. Seats have rockets.', '非常口は天井です。座席にはロケットが付いています。');
    for (const door of ['RerunContents', 'SoloEndContents']) {
      const name = 'WindowStoryMenu/Panel/ContentsPanel/' + door + '/Info/Name/';
      view.setActive(name + 'Text_Base', false);
      view.setActive(name + 'Shadow', false);
      const face = view.getNode(name + 'Text');
      if (face) {
        face.alpha = 1;
        const label = face.children.find((ch): ch is Text => ch instanceof Text);
        if (label) {
          label.alpha = 1;
          face.parent.setChildIndex(face, face.parent.children.length - 1);
          label.style.fill = 0xffefad;
          label.style.stroke = 0xc15915;
          label.style.strokeThickness = 6;
        }
      }
    }
    if (this.route.view !== 'main-chapters' && this.route.view !== 'heroes') this.speak(view, greeting);
  }

  private async renderStoryMenuWindow(token: number): Promise<void> {
    const view = await this.ensureStoryMenu();
    if (token !== this.viewToken || this.destroyed) return;

    const v = this.route.view;

    const showLobby = v === 'lobby';
    const showSeasons = v === 'main-seasons';
    const showChapters = v === 'main-chapters' || v === 'dimension' || v === 'replay';
    const showHeroes = v === 'heroes';
    const showReplayTabs = v === 'replay';
    const showBooth = showLobby || showSeasons || v === 'dimension' || v === 'replay';

    view.batchUpdate(() => {
      this.localizeStoryMenuTexts(view);
      view.setActive('WindowStoryMenu/Panel/ContentsPanel', showLobby);
      view.setActive('WindowStoryMenu/Panel/ButtonGroup', showLobby);
      view.setActive('WindowStoryMenu/Panel/SeasonPanel', showSeasons);
      view.setActive('WindowStoryMenu/Panel/ChapterPanel', showChapters);
      view.setActive('WindowStoryMenu/Panel/HeroListPanel', showHeroes);
      view.setActive('WindowStoryMenu/Panel/StoryChapterTabGroup', showReplayTabs);
      view.setActive('WindowStoryMenu/Panel/MainPanel', showBooth);

      // The centered ticket booth and the side carousels share one safe area.
      // Derive their edges together so a narrower viewport cannot cover a poster.
      const side = v === 'replay' ? 335 : 0;
      const boothX = showLobby ? 0 : showSeasons ? this.logicalW / 2 - 512 : -this.logicalW / 2 + 521 + side;
      view.setRect('WindowStoryMenu/Panel/MainPanel', {m_AnchoredPosition: {x: boothX, y: 0}});
      view.setRect('WindowStoryMenu/Panel/MainPanel/TextBox', {
        m_AnchoredPosition: showLobby ? {x: 365, y: 385} : {x: 0, y: -465},
      });
      if (showChapters) {
        const reserved = v === 'main-chapters' ? 0 : 1010 + side;
        view.setRect('WindowStoryMenu/Panel/ChapterPanel', {
          m_AnchoredPosition: {x: reserved / 2, y: 0},
          m_SizeDelta: {x: -reserved, y: 0},
        });
      }
      if (showHeroes) {
        view.setRect('WindowStoryMenu/Panel/HeroListPanel/FilterAndSort', {m_AnchoredPosition: {x: -70, y: -160}});
      }

      view.resize(this.logicalW, this.logicalH);
    });
    this.syncMasks();

    if (showSeasons) {
      await this.populateSeasons(view, token);
    } else if (showChapters) {
      await this.populateChapters(view, token);
    } else if (showHeroes) {
      await this.populateHeroes(view, token);
    }
  }

  // ---- Main Story Seasons (StorySeasonSlot) ----
  private getMainSeasons(): {season: number; chapters: ChapterGroup[]; coverUrl?: string}[] {
    const mainCat = this.ctx.categories.find((c) => c.category === 101);
    const chapters = mainCat?.chapters ?? [];
    const bySeason = new Map<number, ChapterGroup[]>();
    for (const ch of chapters) {
      const meta = this.chapterMeta(ch);
      const s = meta?.seasonUid && meta.seasonUid > 0 ? meta.seasonUid : 1;
      const list = bySeason.get(s) ?? [];
      list.push(ch);
      bySeason.set(s, list);
    }
    return [...bySeason.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([season, list]) => {
        const seasonMetaCover = this.ctx.storyUi?.seasons?.[String(season)]?.coverUrl;
        const cover =
          (seasonMetaCover ? this.ctx.mediaUrl(seasonMetaCover) : undefined) ??
          this.chapterCoverUrl(list[list.length - 1]) ??
          this.chapterCoverUrl(list[0]);
        return {season, chapters: list, coverUrl: cover};
      });
  }

  private createCarousel(parent: Container, x: number, y: number): {viewport: Container; content: Container} {
    const viewport = new Container();
    viewport.position.set(x, y);
    viewport.eventMode = 'static';
    const content = new Container();
    content.eventMode = 'passive';
    viewport.addChild(content);
    parent.addChild(viewport);
    this.activeCarousels.push(viewport);
    return {viewport, content};
  }

  private async populateSeasons(view: PrefabView, token: number): Promise<void> {
    const panel = view.getNode('WindowStoryMenu/Panel/SeasonPanel');
    if (!panel) return;

    const seasons = this.getMainSeasons();
    const layout = this.ctx.prefabs.layouts.storyseasonslot;
    const nativeW = 1200;
    const nativeH = 1200;
    const slotScale = 0.88;
    const cardW = Math.round(nativeW * slotScale);
    const vpW = this.logicalW - 1110;
    const padX = Math.max(70, Math.floor((vpW - cardW) / 2) + 78);
    const gap = vpW - cardW;
    const vpH = 1160;
    const {viewport, content} = this.createCarousel(panel, 0, (this.logicalH - cardW) / 2 + 12);
    viewport.visible = false;

    for (let i = 0; i < seasons.length; i++) {
      if (token !== this.viewToken || this.destroyed) return;
      const s = seasons[i];
      const slot = await PrefabView.create(layout, this.manifest, 'StorySeasonSlot', nativeW, nativeH);
      if (token !== this.viewToken || this.destroyed) {
        slot.destroy({children: true});
        return;
      }
      await this.enhancePrefab(slot, layout);
      slot.batchUpdate(() => {
        slot.setActive('StorySeasonSlot/Panel/Lock', false);
        slot.setActive('StorySeasonSlot/Panel/New', false);
        slot.setActive('StorySeasonSlot/Panel/Alarm_FameLv', false);
        slot.setActive('StorySeasonSlot/Panel/ScreenMask/ChapterImageSlot/Lock', false);
        slot.setActive('StorySeasonSlot/Panel/ScreenMask/ChapterImageSlot/Update', false);
      });
      this.setTwoDigitSprites(
        slot,
        'StorySeasonSlot/Panel/Default/SeasonTitle/NumberLayout',
        s.season,
        false,
      );
      this.setSingleLineText(
        slot,
        'StorySeasonSlot/Panel/Default/SeasonTitle/SeasonHeaderLayOut/Text',
        localizeLabel(this.ctx.prefs.ui, '赛季', '賽季', 'Season', 'シーズン'),
        {fontSize: 58, fill: 0xffe4a0, stroke: 0x5c2212, strokeThickness: 8, align: 'left', offsetX: 10, offsetY: 16},
      );
      this.setSingleLineText(
        slot,
        'StorySeasonSlot/Panel/Default/TextCinema',
        localizeLabel(this.ctx.prefs.ui, '影院', '影院', 'CINEMA', 'シアター'),
        {fontSize: 28, fill: 0xffeaac, offsetX: 185},
      );
      this.setSingleLineText(
        slot,
        'StorySeasonSlot/Panel/Default/ChapterName/Text',
        `${localizeLabel(this.ctx.prefs.ui, '共', '共', '', '全')}${s.chapters.length}${localizeLabel(this.ctx.prefs.ui, '章', '章', ' Chapters', '章')}`,
      );
      slot.setActive('StorySeasonSlot/Panel/Default/TextCinema', true);
      const slides = s.chapters.map(ch => this.chapterCoverUrl(ch)).filter((url): url is string => !!url);
      const path = 'StorySeasonSlot/Panel/ScreenMask/ChapterImageSlot/ChapterImage/Image';
      if (slides.length) {
        await this.setNodeImage(slot, path, slides[0], 'cover');
        const layer = slot.getNode(path);
        const frame = slot.getNode('StorySeasonSlot/Panel/ScreenMask/ChapterImageSlot');
        if (frame && layer && !slot.destroyed) {
          // Keep the original mask hidden when replacing its nine-slice with a stencil.
          if (frame.mask instanceof Container) frame.mask.visible = false;
          const shape = new Graphics().beginFill(0xffffff).drawRoundedRect(0, 0, 865, 865, 190).endFill();
          frame.addChild(shape);
          frame.mask = shape;
          let current = 0;
          this.sceneEffects.push(time => {
            if (slot.destroyed || !slot.visible) return;
            this.sampleClips(slot, this.seasonClips, time, '', 0.1);
            const frame = Math.floor(time) % slides.length;
            const phase = time % 1;
            if (frame !== current) {
              current = frame;
              void this.setNodeImage(slot, path, slides[frame], 'cover');
            }
            layer.alpha = 0.76 + 0.24 * Math.min(1, phase * 8, (1 - phase) * 8);
          });
        }
      }
      if (token !== this.viewToken || this.destroyed) { slot.destroy({children: true}); return; }

      slot.scale.set(slotScale);
      slot.position.set(padX + i * (cardW + gap), 40);
      this.bindButton(slot, () => void this.navigate({view: 'main-chapters', season: s.season}), {
        hitRect: {width: nativeW, height: nativeH},
      });
      content.addChild(slot);
      this.activeSlotViews.push(slot);
    }

    const step = cardW + gap;
    viewport.visible = true;
    const sc = this.attachScroller(viewport, content, 'x', vpW, vpH, vpW + (seasons.length - 1) * step, offset => {
      for (const card of content.children) card.visible = card.x + cardW >= offset && card.x <= offset + vpW;
    });
    // Prepare the next screen one card per idle turn while the season is on screen.
    const warm = async () => {
      for (let i = 0; i < 4; i++) {
        await this.nextFrame();
        if (token !== this.viewToken || this.destroyed || this.paused) return;
        const ch = seasons[Math.round(sc.offset / step)]?.chapters[i];
        if (!ch) return;
        await this.chapterCard(ch, i, true);
      }
    };
    void warm().catch(error => console.warn('Poster prefetch failed', error));
    if (seasons.length > 1) {
      const key = this.namedSpriteKey('HeroDetail_Button_Next');
      if (!key) return;
      const texture = await Assets.load<Texture>(this.manifest.ui[key].url);
      if (token !== this.viewToken || this.destroyed) return;
      for (const direction of [-1, 1]) {
        const arrow = new Sprite(texture);
        arrow.anchor.set(0.5);
        arrow.scale.set(direction * 0.78, 0.78);
        arrow.position.set(direction < 0 ? 92 : vpW - 78, this.logicalH / 2);
        panel.addChild(arrow);
        this.activeCarousels.push(arrow);
        this.bindButton(arrow, () => {
          sc.velocity = 0;
          this.setScrollOffset(sc, (Math.round(sc.offset / step) + direction) * step);
        }, {elastic: false, hitRect: {x: -110, y: -165, width: 220, height: 330}});
        this.sceneEffects.push(() => { arrow.visible = direction < 0 ? sc.offset > 2 : sc.offset < sc.maxOffset - 2; });
      }
    }
  }

  // ---- Main / Dimension / Replay Chapters (MainStoryChapterSlot + ReplayStoryTabSlot) ----
  private async addPoster(slot: PrefabView, parentPath: string, chapter: ChapterGroup): Promise<boolean> {
    const stem = this.chapterMeta(chapter)?.coverUrl?.split('/').pop()?.split('.')[0];
    const layout = stem && this.ctx.prefabs.layouts[stem];
    if (!layout) return false;
    const root = layout.nodes.find(n => !n.path.includes('/'))?.path;
    const parent = slot.getNode(parentPath);
    if (!root || !parent) return false;
    const poster = await PrefabView.create(layout, this.manifest, root, 812, 1137);
    const asset = this.manifest.uiSpines?.[root + '/Panel/Mask/SpinePos/Spine'];
    if (asset) await this.prepareAtlas(asset.atlasUrl);
    await this.enhancePrefab(poster, layout);
    if (slot.destroyed || this.destroyed) {poster.destroy({children: true}); return false;}
    const spine = poster.getSpine(root + '/Panel/Mask/SpinePos/Spine');
    if (spine?.state.getCurrent(0)) {
      slot.setActive(parentPath + '/ChapterImage', false);
      this.cardSpines.set(slot, spine);
    }
    let hasTitle = false;
    const strings = this.ctx.prefabs.strings;
    for (const t of layout.texts) {
      const key = layout.bindings?.[t.path];
      const title = t.path.includes('Text_ChapterName') || t.path.endsWith('/TitleText/TitleHeader');
      const copy = title ? chapter.title : key && strings[key];
      const text = copy ? copy.replace(/<[^>]+>/g, '').replace(/\\n/g, '\n').trim() : '';
      if (title && text) hasTitle = true;
      const auto = t.path.match(/^(.*\/(?:ChapterNameLayout|TextLayout))\/Layout\//);
      if (auto) {
        // The nested horizontal fitter has a zero-size authoring rect.
        // Center its line in the resolved parent, preserving the native rotation.
        const host = poster.getNode(auto[1]);
        const box = poster.getRect(auto[1]);
        if (host && box && text) {
          const gold = title && stem === 'chapterimage_s1_1';
          const ruled = title && stem === 'chapterimage_s1_2';
          const dialogue = !title && stem === 'chapterimage_s1_1';
          const label = new Text(dialogue ? '“' + text + '”' : text, {
            fontFamily: FONT_STACK, fontSize: ruled ? 74 : t.style.m_fontSize,
            fill: gold ? 0x110b04 : title ? 0xfff4d5 : 0xe5ebff,
            stroke: gold ? 0xffda14 : title ? 0x1b1013 : 0x354778, strokeThickness: gold ? 9 : ruled ? 4 : title ? 12 : 3,
            lineJoin: 'round', dropShadow: true, dropShadowColor: gold ? 0xb8460d : title ? 0x11070b : 0x559aff,
            dropShadowDistance: title ? 4 : 0, dropShadowBlur: title ? 2 : 14, padding: 14,
          });
          label.anchor.set(0.5);
          label.scale.set(Math.min(1, box.width / Math.max(1, label.width)));
          label.position.set(box.width / 2, box.height / 2 + (gold ? 31 : ruled ? -15 : 0));
          if (ruled) {
            for (const [suffix, offset] of [['DecoT', -55], ['DecoB', 55]] as const) {
              const path = auto[1] + '/Layout/' + suffix;
              const rule = layout.images.find(i => i.path === path);
              const sprite = rule && this.manifest.ui[rule.spriteKey];
              const texture = sprite && Assets.get<Texture>(sprite.url);
              if (!texture || !rule) continue;
              const line = new Sprite(texture);
              const tint = rule.image?.m_Color;
              if (tint) {line.tint = rgbaToHex(tint); line.alpha = tint.a;}
              host.addChild(line);
              line.width = label.width;
              line.height = 5;
              line.position.set(label.x - label.width / 2, label.y + offset);
            }
          }
          host.addChild(label);
        }
        poster.setText(t.path, '');
      } else {
        poster.setText(t.path, text);
      }
    }
    poster.resize(812, 1137);
    if (stem === 'chapterimage_s1_3') {
      const path = root + '/Variant/Text_SubText';
      const tagline = poster.getNode(path)?.children.find((child): child is Text => child instanceof Text);
      const rect = poster.getRect(path);
      if (tagline && rect) {
        tagline.style.letterSpacing = 6;
        tagline.style.fill = 0x475056;
        tagline.style.stroke = 0xfff9e8;
        tagline.style.strokeThickness = 5;
        tagline.position.set((rect.width - tagline.width) / 2, (rect.height - tagline.height) / 2);
      }
    }
    parent.addChild(poster);
    return hasTitle;
  }

  private getReplayTabs(): {category: number; label: string; chapters: ChapterGroup[]}[] {
    const lang = this.ctx.prefs.ui;
    const chapters = this.ctx.categories.filter(c => REPLAY_SECTION_CATEGORIES.includes(c.category)
      && c.category !== 108).flatMap(c => c.chapters);
    const group = (ch: ChapterGroup) => this.chapterMeta(ch)?.replayTabUid || 1004;
    return [
      {category: 1001, label: localizeLabel(lang, '便装剧情', '便裝劇情', 'Costumes', '衣装物語')},
      {category: 1003, label: localizeLabel(lang, '开场剧情', '開場劇情', 'Introductions', 'オープニング')},
      {category: 1004, label: localizeLabel(lang, '其他', '其他', 'Other', 'その他')},
    ].map(tab => ({...tab, chapters: chapters.filter(ch => group(ch) === tab.category)
      .sort((a,b) => Number(!!this.chapterMeta(b)?.replayTabUid) - Number(!!this.chapterMeta(a)?.replayTabUid)
        || (this.chapterMeta(a)?.chapterOrder || 1) - (this.chapterMeta(b)?.chapterOrder || 1))}))
      .filter(tab => tab.chapters.length);
  }

  private async populateChapters(view: PrefabView, token: number): Promise<void> {
    const v = this.route.view;
    let chapters: ChapterGroup[] = [];

    if (v === 'main-chapters') {
      const seasons = this.getMainSeasons();
      const target = seasons.find((s) => s.season === (this.route.season ?? 1)) ?? seasons[0];
      chapters = target?.chapters ?? [];
    } else if (v === 'dimension') {
      const frontierCats = this.ctx.categories.filter((c) => FRONTIER_SECTION_CATEGORIES.includes(c.category));
      chapters = frontierCats.flatMap((c) => c.chapters);
    } else if (v === 'replay') {
      const tabs = this.getReplayTabs();
      const tabIdx = Math.max(0, Math.min(tabs.length - 1, this.route.replayTab ?? 0));
      chapters = tabs[tabIdx]?.chapters ?? [];
      await this.populateReplayTabs(view, tabs, tabIdx, token);
      if (token !== this.viewToken || this.destroyed) return;
    }

    this.directoryItems = chapters;
    const panel = view.getNode('WindowStoryMenu/Panel/ChapterPanel');
    if (!panel) return;

    view.setActive('WindowStoryMenu/Panel/ChapterPanel/Empty', chapters.length === 0);
    if (chapters.length === 0) {
      view.setText(
        'WindowStoryMenu/Panel/ChapterPanel/Empty',
        localizeLabel(this.ctx.prefs.ui, '暂无可观看的剧情', '暫無可觀看的劇情', 'No stories available', '視聴できるストーリーがありません'),
      );
      return;
    }

    const nativeW = 922;
    const nativeH = 1555;
    const slotScale = 0.76;
    const cardW = Math.round(nativeW * slotScale);
    const gap = 98;
    const padX = v === 'main-chapters' ? 140 : 24;
    const vpRect = view.getRect('WindowStoryMenu/Panel/ChapterPanel');
    const vpW = Math.max(820, vpRect?.width ?? this.logicalW);
    const vpH = 1310;
    const {viewport, content} = this.createCarousel(panel, 0, (this.logicalH - vpH) / 2 + 84);

    const step = cardW + gap;
    const totalW = padX * 2 + chapters.length * step - gap;
    const cards = new Map<number, PrefabView>();
    const remaining = new Set(chapters.map((_, i) => i));
    const current = () => token === this.viewToken && !this.destroyed;
    const inView = (i: number, offset: number) => {
      const left = padX + i * step - offset;
      return left + cardW > 0 && left < vpW;
    };
    const update = (offset: number) => {
      for (const [i, slot] of cards) slot.visible = inView(i, offset);
      const waiting = [...remaining].some(i => inView(i, offset));
      if (waiting !== this.fetchingCards) {
        this.fetchingCards = waiting;
        this.syncLoading();
      }
    };
    const mount = async (i: number) => {
      const ch = chapters[i];
      const slot = await this.chapterCard(ch, i, v === 'main-chapters');
      if (!current()) {
        if (!this.reusable.has(slot)) slot.destroy({children: true});
        return;
      }
      const spine = this.cardSpines.get(slot);
      if (spine) this.posters.set(ch.id, spine);
      remaining.delete(i);
      cards.set(i, slot);
      slot.scale.set(slotScale, slotScale * 1.015);
      slot.position.set(padX + i * (cardW + gap), 24);
      this.bindButton(
        slot,
        () => {
          void this.navigate({
            view: 'episodes',
            chapterKey: ch.id,
            season: this.route.season,
            replayTab: this.route.replayTab,
            backView: v,
          });
        },
        {sfx: 'sfxEnterEpisodeList', hitRect: {width: nativeW, height: nativeH}},
      );
      content.addChild(slot);
      this.activeSlotViews.push(slot);
    };

    // Start the entrance only when its visible cards are ready. On return,
    // prioritize the saved scroll position, even if it is near the last card.
    viewport.visible = false;
    const offset = Math.min(Math.max(0, totalW - vpW), this.scrollMemory.get(this.scrollKey()) ?? 0);
    await Promise.all([...remaining].filter(i => inView(i, offset)).map(mount));
    if (!current()) return;
    viewport.visible = true;
    const sc = this.attachScroller(viewport, content, 'x', vpW, vpH, totalW, update);
    if (v === 'main-chapters') {
      void this.warmLayout(this.ctx.prefabs.layouts.episodeslot);
      // Let the poster entrance finish first. A tap during prefetch shares
      // the same request and only the current route can reveal the window.
      if (!this.episodeListView) {
        this.episodeWarmTimer = window.setTimeout(() => {
          if (!current() || this.paused || this.activeDragScroller) return;
          void this.ensureEpisodeList().catch(error => console.warn('Episode prefetch failed', error));
        }, 450);
      }
    }
    const fill = async () => {
      while (remaining.size) {
        await this.nextFrame();
        if (!current()) return;
        const center = (sc.offset + vpW / 2 - padX - cardW / 2) / step;
        const nearest = [...remaining].sort((a,b) => Math.abs(a-center) - Math.abs(b-center))[0];
        try {
          await mount(nearest);
        } catch (error) {
          remaining.delete(nearest);
          console.warn('Chapter card unavailable', error);
        }
        if (!current()) return;
        update(sc.offset);
      }
    };
    void fill();
  }

  private nextFrame() {
    return new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  }

  private chapterCard(ch: ChapterGroup, index: number, main: boolean): Promise<PrefabView> {
    const watched = ch.episodes.filter(ep => this.ctx.watched.has(ep.uid)).length;
    if (!main) return this.buildChapterCard(ch, index, false, watched);
    // Only the two main-story seasons are retained. Other tabs can contain
    // hundreds of chapters, so their views stay scoped to the current page.
    const stamp = JSON.stringify([index, ch.title, ch.episodes.length, watched, this.ctx.prefs.ui]);
    const old = this.mainCards.get(ch.id);
    if (old?.stamp === stamp) return old.ready;
    if (old) void old.ready.then(slot => slot.destroy({children:true}), () => {});
    const ready = this.buildChapterCard(ch, index, true, watched).then(slot => {
      this.reusable.add(slot);
      return slot;
    });
    this.mainCards.set(ch.id, {stamp, ready});
    void ready.catch(() => {
      if (this.mainCards.get(ch.id)?.ready === ready) this.mainCards.delete(ch.id);
    });
    return ready;
  }

  private async buildChapterCard(ch: ChapterGroup, i: number, main: boolean, watchedCount: number) {
    const layout = this.ctx.prefabs.layouts.mainstorychapterslot;
    const nativeW = 922, nativeH = 1555;
    const slot = await PrefabView.create(layout, this.manifest, 'MainStoryChapterSlot', nativeW, nativeH);
    try {
      await this.enhancePrefab(slot, layout);
      slot.batchUpdate(() => {
        slot.setActive('MainStoryChapterSlot/Panel/New', false);
        slot.setActive('MainStoryChapterSlot/Panel/ChapterText', false);
        slot.setActive('MainStoryChapterSlot/Panel/ChapterUpdateDeco', false);
        slot.setActive('MainStoryChapterSlot/Panel/Alarm_FameLv', false);
        slot.setActive('MainStoryChapterSlot/Panel/Pos/NewStoryUpdate', false);
        slot.setActive('MainStoryChapterSlot/Panel/Pos/ChapterStoryUpdate', false);
        slot.setActive('MainStoryChapterSlot/LightPos/UpdateLight', false);
        slot.setActive('MainStoryChapterSlot/Panel/Slider_EpisodeCountGauge/Fill Area/Fill', watchedCount > 0);
      });
      this.setTwoDigitSprites(slot, 'MainStoryChapterSlot/Panel/NumberLayout', i + 1, true);
      const base = 'MainStoryChapterSlot/Panel';
      const gauge = base + '/Slider_EpisodeCountGauge/Fill Area/Fill';
      if (watchedCount) {
        const w = 922 * watchedCount / ch.episodes.length;
        slot.setRect(gauge, {m_SizeDelta: {x: w + 136, y: 190}, m_AnchoredPosition: {x: w / 2, y: 0}});
        this.syncMasks();
      }
      for (const [key, value] of [['Now', String(watchedCount)], ['Slash', '/'], ['Max', String(ch.episodes.length)]]) {
        this.setSingleLineText(slot, base + '/EpisodeCount/' + key, value,
          {fontSize: key === 'Slash' ? 52 : 63, fill: key === 'Slash' ? 0x80b3a4 : 0xffe997, stroke: 0x392413, strokeThickness: 5});
      }
      const art = base + '/Pos/BasicStory';
      const coverUrl = this.chapterCoverUrl(ch);
      const poster = main && await this.addPoster(slot, art, ch);
      if (coverUrl && !this.cardSpines.has(slot)) {
        const path = art + '/ChapterImage';
        await this.setNodeImage(slot, path, coverUrl, 'cover');
        const frame = slot.getNode(path);
        const rect = slot.getRect(path);
        if (frame && rect && !slot.destroyed) {
          const mask = new Graphics().beginFill(0xffffff).drawRoundedRect(0, 0, rect.width, rect.height, 16).endFill();
          frame.addChild(mask);
          frame.mask = mask;
        }
      }
      slot.setActive(art + '/ChapterName', !poster);
      if (!poster) this.setSingleLineText(slot, art + '/ChapterName/Text', this.displayChapterTitle(ch), {
        fontSize: 61, fill: 0x2d2420, stroke: 0xffffff, strokeThickness: 3, offsetY: 6,
      });


      return slot;
    } catch (error) {
      slot.destroy({children:true});
      throw error;
    }
  }

  private async populateReplayTabs(
    view: PrefabView,
    tabs: {category: number; label: string; chapters: ChapterGroup[]}[],
    activeIndex: number,
    token: number,
  ): Promise<void> {
    const group = view.getNode('WindowStoryMenu/Panel/StoryChapterTabGroup/TabGroup');
    if (!group) return;
    group.removeChildren();
    const layout = this.ctx.prefabs.layouts.replaystorytabslot;
    const tabW = 420;
    const tabH = 128;
    const gap = 22;

    for (let i = 0; i < tabs.length; i++) {
      if (token !== this.viewToken || this.destroyed) return;
      const tab = await PrefabView.create(layout, this.manifest, 'ReplayStoryTabSlot', tabW, tabH);
      if (token !== this.viewToken || this.destroyed) {
        tab.destroy({children: true});
        return;
      }
      await this.enhancePrefab(tab, layout);
      if (token !== this.viewToken || this.destroyed) {tab.destroy({children: true}); return;}
      const selected = i === activeIndex;
      tab.setActive('ReplayStoryTabSlot/Select', selected);
      tab.setActive('ReplayStoryTabSlot/Dim', !selected);
      tab.setActive('ReplayStoryTabSlot/New', false);
      tab.setText('ReplayStoryTabSlot/Select/Text', tabs[i].label);
      tab.setText('ReplayStoryTabSlot/Select/TextGlow', tabs[i].label);
      tab.setText('ReplayStoryTabSlot/Dim/Text', tabs[i].label);
      tab.setText('ReplayStoryTabSlot/Dim/TextGlow', tabs[i].label);
      tab.position.set(0, i * (tabH + gap));
      this.bindButton(tab, () => void this.navigate({view: 'replay', replayTab: i}), {
        hitRect: {width: tabW, height: tabH},
      });
      group.addChild(tab);
      this.activeSlotViews.push(tab);
    }
  }

  // ---- Apostle Stories (StoryMenuHeroListSlot — Virtualized 2-Row Horizontal Film Reel Shelf!) ----
  private getHeroChapters(): ChapterGroup[] {
    const cats = this.ctx.categories.filter((c) => HERO_SECTION_CATEGORIES.includes(c.category));
    let chapters = cats.flatMap((c) => c.chapters);
    if (this.heroFilter !== 'ALL') {
      chapters = chapters.filter((ch) => this.chapterMeta(ch)?.personality === this.heroFilter);
    }
    const dir = this.heroAsc ? 1 : -1;
    chapters = [...chapters].sort((a, b) => {
      if (this.heroSort === 'episodes') {
        const diff = a.episodes.length - b.episodes.length;
        if (diff !== 0) return diff * dir;
      }
      return a.title.localeCompare(b.title, 'zh-CN') * dir;
    });
    return chapters;
  }

  private async populateHeroes(view: PrefabView, token: number): Promise<void> {
    const lang = this.ctx.prefs.ui;
    view.setText(
      'WindowStoryMenu/Panel/HeroListPanel/FilterAndSort/FilterBtn/Filter/FilterText',
      personalityLabel(this.heroFilter, lang),
    );
    view.setText(
      'WindowStoryMenu/Panel/HeroListPanel/FilterAndSort/Sort/SortFilterText',
      this.heroSort === 'name'
        ? localizeLabel(lang, '按字母', '按名稱', 'By Name', '名前順')
        : localizeLabel(lang, '按话数', '按話數', 'By Episodes', '話数順'),
    );
    const arrow = view.getNode('WindowStoryMenu/Panel/HeroListPanel/FilterAndSort/UpDown/Icon');
    if (arrow) arrow.rotation = this.heroAsc ? 0 : Math.PI;

    const panel = view.getNode('WindowStoryMenu/Panel/HeroListPanel');
    if (!panel) return;

    const panelEntry = this.lobbyLoopClips.filter(c => c.name === 'WindowStoryMenu_HeroListPanel::Entry');
    this.sceneEffects.push(t => this.sampleClips(view, panelEntry, t, 'Entry', 0.1));
    const heroes = this.getHeroChapters();
    this.directoryItems = heroes;
    view.setActive('WindowStoryMenu/Panel/HeroListPanel/Empty', heroes.length === 0);
    if (heroes.length === 0) return;

    // 2-row horizontal grid matching Android 08_hero_list.png (cell 448x482, spacing 72x78)
    const cellW = 448;
    const cellH = 482;
    const gapX = 102;
    const gapY = 111;
    const padX = 140;
    const padY = 60;
    const rows = 2;
    const cols = Math.ceil(heroes.length / rows);
    const totalW = padX * 2 + cols * cellW + Math.max(0, cols - 1) * gapX;
    const vpW = this.logicalW;
    const vpH = 1190;
    const {viewport, content} = this.createCarousel(panel, 0, this.logicalH / 2 - 476);
    // Keep FilterAndSort & ShadowVignette cleanly layered
    const filterNode = view.getNode('WindowStoryMenu/Panel/HeroListPanel/FilterAndSort');


    const pool = {
      container: content,
      items: heroes,
      built: new Map<number, PrefabView>(),
      token,
    };
    this.heroSlotPool = pool;

    // Recompute the front of the queue after every swipe so a fast scroll
    // never waits for the entire skipped section to materialize.
    const current = () => this.heroSlotPool === pool && token === this.viewToken && !this.destroyed;
    const colStep = cellW + gapX;
    const failed = new Set<number>();
    let queue: number[] = [];
    let offset = 0;
    let running = false;
    const materializeVisible = (scrollOffset: number) => {
      if (!current()) return;
      offset = scrollOffset;
      const first = Math.max(0, Math.floor((offset - padX - cellW) / colStep) + 1);
      const last = Math.min(cols - 1, Math.ceil((offset + vpW - padX) / colStep) - 1);
      queue = [];
      const addColumn = (col: number) => {
        for (let row = 0; row < rows; row++) {
          const idx = col * rows + row;
          if (idx >= 0 && idx < heroes.length && !pool.built.has(idx) && !failed.has(idx)) queue.push(idx);
        }
      };
      for (let col = first; col <= last; col++) addColumn(col);
      const waiting = queue.length > 0;
      if (waiting !== this.fetchingCards) {
        this.fetchingCards = waiting;
        this.syncLoading();
      }
      addColumn(last + 1);
      addColumn(first - 1);
      if (queue.length && !running) void fill();
    };
    const fill = async () => {
      running = true;
      while (current() && queue.length) {
        await Promise.all(queue.slice(0, 4).map(async idx => {
          const x = padX + Math.floor(idx / rows) * colStep;
          const y = padY + (idx % rows) * (cellH + gapY);
          try {
            await this.createHeroReelSlot(heroes[idx], x, y, cellW, cellH, pool, idx);
          } catch (error) {
            failed.add(idx);
            console.warn('Hero reel unavailable', error);
          }
        }));
        materializeVisible(offset);
        if (queue.length && current()) await this.nextFrame();
      }
      running = false;
    };

    const shade = view.getNode('WindowStoryMenu/Panel/HeroListPanel/ShadowVignette');
    if (shade) { shade.eventMode = 'none'; panel.setChildIndex(shade, panel.children.length - 1); }
    if (filterNode) panel.setChildIndex(filterNode, panel.children.length - 1);
    this.attachScroller(viewport, content, 'x', vpW, vpH, totalW, materializeVisible);

  }

  private async createHeroReelSlot(
    ch: ChapterGroup,
    x: number,
    y: number,
    w: number,
    h: number,
    pool: NonNullable<PixiStoryTheater['heroSlotPool']>,
    idx: number,
  ): Promise<void> {
    const layout = this.ctx.prefabs.layouts.storymenuherolistslot;
    const slot = await PrefabView.create(layout, this.manifest, 'StoryMenuHeroListSlot', w, h);
    if (this.heroSlotPool !== pool || pool.token !== this.viewToken || this.destroyed) {
      slot.destroy({children: true});
      return;
    }
    await this.enhancePrefab(slot, layout);

    // Use real pink film case sprite (StoryMenuHeroListSlot_FilmCase_1) matching 08_hero_list.png!
    const pinkReelKey = this.namedSpriteKey('StoryMenuHeroListSlot_FilmCase_1');
    if (pinkReelKey) {
      await slot.setSprite('StoryMenuHeroListSlot/Axis/FilmCase/FilmCase_Front/CaseFront', pinkReelKey);
    }
    const holes = slot.getNode('StoryMenuHeroListSlot/Axis/FilmCase/FilmCase_Front/FilmHole');
    if (holes) holes.alpha = 0.2;
    slot.setActive('StoryMenuHeroListSlot/Axis/FilmCase/HeroSlot', false);
    slot.batchUpdate(() => {
      slot.setActive('StoryMenuHeroListSlot/Axis/UI/New', false);
      slot.setActive('StoryMenuHeroListSlot/Axis/UI/NameArea/NameAreaSize/NameAreaLayOut/RedDot', false);
      slot.setActive('StoryMenuHeroListSlot/Axis/UI/HeroIcon/TribeIcon', false);
      slot.setActive('StoryMenuHeroListSlot/Axis/UI/HeroIcon/Hero/Icon/ImageColor', false);
      slot.setActive('StoryMenuHeroListSlot/Axis/UI/HeroIcon/HeroAffinityState', false);
      slot.setActive('StoryMenuHeroListSlot/Axis/UI/HeroIcon/Hero/HeroAffinityStateGra', false);
      slot.setActive('StoryMenuHeroListSlot/Axis/UI/HeroIcon/Hero/TopGra', false);
    });
    const portrait = slot.getNode('StoryMenuHeroListSlot/Axis/UI/HeroIcon');
    if (portrait) {
      const ring = new Graphics().beginFill(0xcbbfb3).drawCircle(125,125,139)
        .beginFill(0xf3dfcd).drawCircle(125,125,127).endFill();
      portrait.addChildAt(ring, 0);
    }
    const watchedCount = ch.episodes.filter((ep) => this.ctx.watched.has(ep.uid)).length;
    this.setSingleLineText(
      slot,
      'StoryMenuHeroListSlot/Axis/UI/HeroIcon/Affinity/Text_AffinityLV',
      `${watchedCount}/${ch.episodes.length}`,
      {fontSize: 30, fill: 0xffffff, align: 'center'},
    );
    const shortName = this.displayChapterTitle(ch).replace(/的故事$/, '');
    this.setSingleLineText(
      slot,
      'StoryMenuHeroListSlot/Axis/UI/NameArea/NameAreaSize/NameAreaLayOut/Name',
      shortName,
      {fontSize: 61, fill: 0xf5f4eb, stroke: 0x161820, strokeThickness: 9, align: 'center', offsetY: 14},
    );

    const namePath = 'StoryMenuHeroListSlot/Axis/UI/NameArea/NameAreaSize/NameAreaLayOut/Name';
    const heroName = slot.getNode(namePath)
      ?.children.find((c): c is Text => c instanceof Text);
    if (heroName) {
      heroName.scale.set(1);
      heroName.scale.set(Math.min(1, 415 / heroName.width));
      const rect = slot.getRect(namePath);
      if (rect) heroName.position.set((rect.width - heroName.width) / 2, (rect.height - heroName.height) / 2 + 14);
    }
    const iconUrl = this.heroIconUrl(ch);
    if (iconUrl) {
      await this.setNodeImage(slot, 'StoryMenuHeroListSlot/Axis/UI/HeroIcon/Hero/Icon', iconUrl, 'cover');
    }

    if (this.heroSlotPool !== pool || this.destroyed) {slot.destroy({children: true}); return;}
    slot.position.set(x, y);
    this.bindButton(
      slot,
      () => {
        void this.navigate({view: 'episodes', chapterKey: ch.id, backView: 'heroes'});
      },
      {sfx: 'sfxEnterEpisodeList', hitRect: {width: w, height: h}},
    );
    pool.container.addChild(slot);
    const entry = this.reelClips.filter(c => c.name.endsWith('::Entry'));
    const loops = this.reelClips.filter(c => c.name.includes('::Loop_'));
    const duration = entry[0]?.duration ?? 0;
    let startTime: number | undefined;
    let entered = false;
    const light = slot.getNode('StoryMenuHeroListSlot/Axis/UI/NameArea/NameArea_Film/FilmLight');
    const animate = (time: number) => {
      if (slot.destroyed) return;
      const left = slot.x + pool.container.x;
      slot.visible = left + w + 100 > 0 && left < this.logicalW + 100;
      if (!slot.visible) return;
      startTime ??= time;
      const elapsed = time - startTime;
      if (!entered) {
        this.sampleClips(slot, entry, Math.min(elapsed, duration), 'Entry', 0);
        entered = elapsed >= duration;
      }
      if (entered) this.sampleClips(slot, loops, elapsed - duration, '', 0);
      if (light) light.alpha = 0.55 + 0.45 * Math.cos(time * 2 + idx);
    };
    animate(this.sceneTime);
    this.sceneEffects.push(animate);
    pool.built.set(idx, slot);
    this.activeSlotViews.push(slot);
  }

  // ==================== WINDOW 2: WindowEpisodeList (Cinema Screening Room) ====================

  private ensureEpisodeList(): Promise<PrefabView> {
    if (this.episodeListView && !this.episodeListView.destroyed) return Promise.resolve(this.episodeListView);
    return this.episodeLoad ??= this.buildEpisodeList().finally(() => {
      this.episodeLoad = undefined;
    });
  }

  private async buildEpisodeList(): Promise<PrefabView> {
    const layout = this.ctx.prefabs.layouts.windowepisodelist;
    const view = await PrefabView.create(layout, this.manifest, 'WindowEpisodeList', this.logicalW, this.logicalH);
    await Promise.all(['Back', 'Front'].map(side => {
      const asset = this.manifest.uiSpines?.['WindowEpisodeList/Panel/BGPanel/BGSpine_' + side];
      return asset && this.prepareAtlas(asset.atlasUrl);
    }));
    if (this.destroyed) {
      view.destroy({children: true});
      return view;
    }
    view.applySourceStrings();
    await this.enhancePrefab(view, layout);

    // Hide the game-only controls. StartAniGroup is activated by the entrance clip.
    const hidePaths = [
      'WindowEpisodeList/StartAniGroup',
      'WindowEpisodeList/Panel/ContentPanel/TabGroup',
      'WindowEpisodeList/Panel/ContentPanel/StoryReadBtn',
      'WindowEpisodeList/Panel/ContentPanel/Subtitle_List_Layout/AffinityLevel',
      'WindowEpisodeList/Panel/StoryRerunRecommendButtonPopup',
      'WindowEpisodeList/Panel/BGPanel/Center/TitleNumber',
      'WindowEpisodeList/Panel/BGPanel/Center/CGGroup/Mask/Spine',
      'WindowEpisodeList/Panel/ContentPanel/Scroll View',
    ];
    view.batchUpdate(() => {for (const p of hidePaths) view.setActive(p, false);});

    view.resize(this.logicalW, this.logicalH);
    view.visible = false;
    this.windowLayer.addChild(view);
    this.episodeListView = view;
    this.episodeClips = this.compileLoopAnimations(layout);
    this.syncMasks();
    return view;
  }

  private async renderEpisodeList(token: number): Promise<void> {
    const view = await this.ensureEpisodeList();
    if (token !== this.viewToken || this.destroyed) return;
    view.visible = true;

    const ch = this.findChapterByKey(this.route.chapterKey);
    if (!ch) {
      void this.navigate({view: 'lobby'});
      return;
    }

    const lang = this.ctx.prefs.ui;
    const siblings = this.siblingChaptersFor(ch);
    const chIdx = Math.max(0, siblings.findIndex((c) => c.id === ch.id));
    const displayNum = chIdx + 1;
    const scene = 'Idle_' + (1 + (Math.max(chIdx, 0) % 4));
    for (const plane of ['Back', 'Front']) {
      const audience = view.getSpine('WindowEpisodeList/Panel/BGPanel/BGSpine_' + plane);
      if (audience?.skeleton.data.findAnimation(scene)) audience.state.setAnimation(0, scene, true);
    }

    // Start the transition after the window and its textures have loaded.
    this.sceneTime = 0;
    this.sampleClips(view, this.episodeClips, 0, this.episodeClip, 0);
    // Compose a single neon title with a shared outline and glow.
    this.setTwoDigitSprites(view, 'WindowEpisodeList/Panel/BGPanel/Center/NumberLayout', displayNum, false);
    this.setTwoDigitSprites(view, 'WindowEpisodeList/Panel/BGPanel/Center/NumberLayout_Shadow', displayNum, false, true);
    const chTitle = this.displayChapterTitle(ch);
    const titleBase = 'WindowEpisodeList/Panel/BGPanel/Center/TitleGroup/Text_Title_Base';
    const neon = view.getNode(titleBase)?.children.find((c): c is Text => c instanceof Text);
    if (neon) {
      neon.alpha = 1;
      Object.assign(neon.style, {dropShadow: true, dropShadowColor: 0xff3155, dropShadowBlur: 8, dropShadowDistance: 0, padding: 12});
    }
    view.setActive('WindowEpisodeList/Panel/BGPanel/Center/TitleGroup/Text_Title_Glow', false);
    const line = 'WindowEpisodeList/Panel/BGPanel/Center/TitleGroup/Text_Title_Line';
    const highlight = view.getNode(line);
    if (highlight?.parent) {
      highlight.parent.setChildIndex(highlight, highlight.parent.children.length - 1);
      highlight.alpha = 1;
    }
    this.setSingleLineText(view, line, chTitle, {fontSize: 55, fill: 0xfff9ec, stroke: 0xff3356, strokeThickness: 4});
    view.setActive('WindowEpisodeList/Panel/BGPanel/Center/TitleGroup/Text_Title_Shadow', false);
    this.setSingleLineText(view, 'WindowEpisodeList/Panel/BGPanel/Center/TitleGroup/Text_Title_Base', chTitle, {
      fontSize: 56,
      fill: 0xfff5f8,
      stroke: 0xeb3656,
      strokeThickness: 5,
      align: 'center',
    });

    // Screening list header + count
    const watchedCount = ch.episodes.filter((e) => this.ctx.watched.has(e.uid)).length;
    this.setSingleLineText(
      view,
      'WindowEpisodeList/Panel/ContentPanel/Subtitle_List_Layout/Text_Subtitle_List',
      localizeLabel(lang, '上映列表', '上映列表', 'Screening List', '上映リスト'),
      {fontSize: 46, fill: 0xffffff, stroke: 0x1b1526, strokeThickness: 7, align: 'left'},
    );
    this.setSingleLineText(
      view,
      'WindowEpisodeList/Panel/ContentPanel/Subtitle_List_Layout/EpisodeCount/Value',
      `${watchedCount} / ${ch.episodes.length}`,
      {fontSize: 34, fill: 0xffffff, align: 'center'},
    );

    // Projection screen cover image (cropped cleanly behind CRT scanline & noise overlays)
    const coverUrl = this.chapterCoverUrl(ch) ?? this.heroIconUrl(ch) ?? this.rerunArt(ch)?.background;
    this.clearNodeImage(view, 'WindowEpisodeList/Panel/BGPanel/Center/CGGroup/Mask/CGImage');
    if (coverUrl) {
      const path = 'WindowEpisodeList/Panel/BGPanel/Center/CGGroup/Mask/CGImage';
      await this.setNodeImage(view, path, coverUrl, 'cover');
      if (token !== this.viewToken || this.destroyed) return;
      const node = view.getNode(path);
      const image = node && this.nodeCustomSprites.get(node);
      if (image) {
        const projection = new ColorMatrixFilter();
        projection.brightness(1.32, false);
        image.filters = [projection];
        const screens = this.episodeClips.filter(c => c.name.startsWith('StoryList_Screen::'))
          .sort((a,b) => a.name.localeCompare(b.name));
        // Use the six authored projection moves in sequence. The camera is
        // applied to CGImage, leaving the grille, frame and tickets stationary.
        const cycle = screens.reduce((sum, clip) => sum + clip.duration, 0);
        const pan = (time: number) => {
          if (!cycle) return;
          let t = Math.max(0, time - 0.3) % cycle;
          for (const clip of screens) {
            if (t >= clip.duration) {t -= clip.duration; continue;}
            const samples = clip.scalarChannels.map(channel => ({
              path: channel.path, property: channel.property, value: evaluateCurve(channel.curve, t),
            }));
            node.rotation = 0;
            view.applyAnimation(samples, time);
            const tint = samples.find(c => c.property === 'm_Color.r')?.value ?? 1;
            image.tint = Math.min(255, Math.max(0, Math.round(tint * 255))) * 0x010101;
            break;
          }
        };
        pan(0);
        this.sceneEffects.push(pan);
      }
    }

    // Prev / Next chapter arrows
    const hasPrev = chIdx > 0;
    const hasNext = chIdx < siblings.length - 1;
    view.setActive('WindowEpisodeList/Panel/Btn_Prev', hasPrev);
    view.setActive('WindowEpisodeList/Panel/Btn_Next', hasNext);
    if (hasPrev) {
      this.bindPrefabButton(view, 'WindowEpisodeList/Panel/Btn_Prev', () => {
        void this.navigate({...this.route, chapterKey: siblings[chIdx - 1].id});
      });
    }
    if (hasNext) {
      this.bindPrefabButton(view, 'WindowEpisodeList/Panel/Btn_Next', () => {
        void this.navigate({...this.route, chapterKey: siblings[chIdx + 1].id});
      });
    }

    // Populate EpisodeSlot pink movie tickets horizontally along the bottom dock (matching 07_episode_list.png!)
    const contentPanel = view.getNode('WindowEpisodeList/Panel/ContentPanel');
    if (!contentPanel) return;

    const slotLayout = this.ctx.prefabs.layouts.episodeslot;
    const nativeW = 640;
    const nativeH = 370;
    const slotScale = 1;
    const ticketW = Math.round(nativeW * slotScale);
    const gap = 74;
    const padX = 150;
    const vpW = this.logicalW;
    const vpH = 380;
    const {viewport, content} = this.createCarousel(contentPanel, 0, this.logicalH - 460);

    for (let i = 0; i < ch.episodes.length; i++) {
      if (i && i % 2 === 0) await this.nextFrame();
      if (token !== this.viewToken || this.destroyed) return;
      const ep = ch.episodes[i];
      const slot = await PrefabView.create(slotLayout, this.manifest, 'EpisodeSlot', nativeW, nativeH);
      if (token !== this.viewToken || this.destroyed) {
        slot.destroy({children: true});
        return;
      }
      await this.enhancePrefab(slot, slotLayout);

      const isWatched = this.ctx.watched.has(ep.uid);
      const bm = this.ctx.bookmarks.get(ep.uid);
      slot.batchUpdate(() => {
        slot.setActive('EpisodeSlot/Axis/New', !isWatched && Boolean(bm));
        this.setTwoDigitSprites(slot, 'EpisodeSlot/Axis/NumberLayout', i + 1, false);
        slot.setActive('EpisodeSlot/Axis', true);
        slot.setActive('EpisodeSlot/Axis_Question', false);
        slot.setActive('EpisodeSlot/Axis/Lock', false);
        slot.setActive('EpisodeSlot/Axis/Unlock', false);
        slot.setActive('EpisodeSlot/Axis/Reward', false);
        slot.setActive('EpisodeSlot/Axis/Battle', false);
        slot.setActive('EpisodeSlot/Axis/Promotion', false);
        slot.setActive('EpisodeSlot/Axis/AnotherStory', false);
        slot.setActive('EpisodeSlot/Axis/Deco_UsePopup', false);
      });
      if (token !== this.viewToken || this.destroyed) {slot.destroy({children: true}); return;}
      const pct = bm ? Math.round(bm.progress * 100) : 0;
      const subLabel = bm && !isWatched
        ? `${localizeLabel(lang, '看到', '看到', 'At', '進行')} ${pct}%`
        : isWatched
          ? localizeLabel(lang, '已观影', '已觀影', 'Watched', '視聴済')
          : localizeLabel(lang, '片段', '片段', 'Episode', 'エピソード');
      this.setSingleLineText(slot, 'EpisodeSlot/Axis/Text_Subtitle', subLabel, {
        fill: 0xac475b, fontSize: 36, stroke: 0xfff3eb, strokeThickness: 4,
      });
      slot.setText('EpisodeSlot/Axis/Text_Name', sanitizeDisplayText(episodeTitle(ep, this.ctx.prefs.story)));

      slot.scale.set(slotScale);
      slot.position.set(padX + i * (ticketW + gap), 16);
      if (i < 6) {
        const start = Math.max(0.22, this.sceneTime) + i * 0.05;
        const reveal = (time: number) => {
          if (slot.destroyed) return;
          const t = Math.min(1, Math.max(0, (time - start) / 0.26));
          slot.y = 16 + 305 * (1 - t) ** 3;
          slot.alpha = Math.min(1, t * 3);
        };
        reveal(this.sceneTime);
        this.sceneEffects.push(reveal);
      }
      this.bindButton(slot, () => this.ctx.onOpenEpisode(ep), {
        sfx: 'sfxClick',
        hitRect: {width: nativeW, height: nativeH},
      });
      content.addChild(slot);
      this.activeSlotViews.push(slot);
    }

    const totalW = padX * 2 + ch.episodes.length * ticketW + Math.max(0, ch.episodes.length - 1) * gap;
    this.attachScroller(viewport, content, 'x', vpW, vpH, totalW, offset => {
      for (const ticket of content.children) ticket.visible = ticket.x + ticketW >= offset && ticket.x <= offset + vpW;
    });
  }

  // ==================== WINDOW 3: WindowStoryRerun (Rerun Cinema) ====================

  private async ensureRerunWindow(): Promise<PrefabView> {
    if (this.rerunView && !this.rerunView.destroyed) {
      this.rerunView.visible = true;
      return this.rerunView;
    }
    const layout = this.ctx.prefabs.layouts.windowstoryrerun;
    const view = await PrefabView.create(layout, this.manifest, 'WindowStoryRerun', this.logicalW, this.logicalH);
    if (this.destroyed) {
      view.destroy({children: true});
      return view;
    }
    view.applySourceStrings();
    await this.enhancePrefab(view, layout);

    await Promise.all([
      this.setNodeImage(view, 'WindowStoryRerun/Background', 'WindowStoryRerun_Background', 'stretch', true),
      this.setNodeImage(view, 'WindowStoryRerun/StoryRerunEntry/EnterBtn', 'WindowStoryRerun_Btn_1', 'stretch', true),
    ]);

    view.setActive('WindowStoryRerun/Recommend', false);
    view.setActive('WindowStoryRerun/Btn_Prev', false);
    view.setActive('WindowStoryRerun/Btn_Next', false);
    view.setActive('WindowStoryRerun/BannerList', false);
    // Hide black entry fade-in curtain so the full cinema hall and big movie screen shine!
    view.setActive('WindowStoryRerun/SoftMask', false);
    view.setActive('WindowStoryRerun/SoftMaskSource', false);
    view.setActive('WindowStoryRerun/Black', false);
    view.setActive('WindowStoryRerun/StoryRerunEntry/EnterBtn/Text/TextLayOut/LockIcon', false);
    view.setActive('WindowStoryRerun/StoryRerunEntry/EnterBtn/Text/TextLayOut/PlayIcon', true);
    view.setActive('WindowStoryRerun/StoryRerunEntry/EnterBtn/Text/TextLayOut/TextShadow/MainText', false);
    view.setActive('WindowStoryRerun/Background/StoryRerunSlot/EventMovie', true);
    view.setActive('WindowStoryRerun/Background/StoryRerunSlot/EventMovie/Spine', false);

    view.setActive('WindowStoryRerun/SubTabList', false);
    view.setActive('WindowStoryRerun/FilterAndSort', false);
    view.resize(this.logicalW, this.logicalH);
    this.windowLayer.addChild(view);
    this.rerunClips = this.compileLoopAnimations(layout);
    view.visible = this.route.view === 'rerun';
    this.rerunView = view;
    this.syncMasks();
    this.syncButtonHitAreas();
    return view;
  }

  private playChapterMusic(ch?: ChapterGroup) {
    const bgm = ch && this.rerunPresentation(ch)?.bgm;
    this.ctx.audio.setBgm('bgmEpisodeList', bgm ? this.ctx.mediaUrl(bgm) : undefined);
  }

  private rerunArt(ch: ChapterGroup) {
    const events = this.ctx.prefabs.reruns;
    return ch.chapterUids.map(id => events?.[String(id)]).find(Boolean);
  }

  private rerunPresentation(ch: ChapterGroup) {
    const art = this.rerunArt(ch);
    if (!art?.season || (!art.opening && !art.openingMovie) ||
        ch.episodes.every(ep => this.ctx.watched.has(ep.uid))) return art;
    return {...art, background: art.opening ?? art.background, movie: art.openingMovie,
      bgm: art.openingBgm ?? art.bgm};
  }

  private animateProjection(image: Sprite, width: number, height: number, mini: boolean) {
    const clip = this.rerunClips.find(c => c.name.endsWith('::ImageScreen'));
    if (!clip?.duration) return;
    const suffix = mini ? '/ImageEventBg' : '/Image';
    const channels = clip.scalarChannels.filter(c => c.path.endsWith(suffix));
    const curve = (property: string) => channels.find(c => c.property === property)?.curve;
    const scale = curve('scale.x'), x = curve('m_AnchoredPosition.x'), y = curve('m_AnchoredPosition.y');
    if (!scale || !x || !y) return;
    const base = Math.max(width / 1474, height / (mini ? 983 : 768));
    const start = this.sceneTime;
    const update = (now: number) => {
      const t = (now - start) % clip.duration;
      const size = Math.max(width / image.texture.width, height / image.texture.height,
        evaluateCurve(scale, t) * base * 2050 / image.texture.width);
      image.scale.set(size);
      const dx = Math.max(0, (image.width - width) / 2);
      const dy = Math.max(0, (image.height - height) / 2);
      image.position.set(-dx + Math.max(-dx, Math.min(dx, evaluateCurve(x,t) * base)),
        -dy - Math.max(-dy, Math.min(dy, evaluateCurve(y,t) * base)));
    };
    update(start);
    this.sceneEffects.push(update);
  }

  private async setPerformer(host: PrefabView, skinName: string | undefined, token: number) {
    const info = this.ctx.storyUi?.spines?.minimi;
    if (!skinName || !info) return;
    if (!this.performer) {
      const skel = this.ctx.mediaUrl(info.skeletonUrl), atlas = this.ctx.mediaUrl(info.atlasUrl);
      await Assets.load([skel, atlas]);
      if (token !== this.viewToken || this.destroyed) return;
      useAtlasDimensions(Assets.get(atlas));
      this.performer = Spine.from(skel, atlas);
      this.performer.autoUpdate = false;
      this.performer.eventMode = 'none';
      host.addChild(this.performer);
    }
    const actor = this.performer;
    const skin = actor.skeleton.data.findSkin(skinName);
    if (!skin) return;
    actor.visible = true;
    actor.skeleton.setSkin(skin);
    actor.skeleton.setToSetupPose();
    actor.state.setAnimation(0, 'Idle', true);
    actor.update(0);
    const gestures = ['Jump6', 'Idle3_6', 'Act5_1', 'Act3_1', 'Idle2_2'].filter(a => actor.skeleton.data.findAnimation(a));
    let last = 0;
    this.sceneEffects.push(time => {
      const n = Math.floor(time / 5);
      if (gestures.length && n > last) {
        last = n;
        actor.state.setAnimation(0, gestures[(n - 1) % gestures.length], false);
        actor.state.addAnimation(0, 'Idle', true, 0);
      }
    });
    actor.scale.set(1);
    const bounds = actor.getLocalBounds();
    const scale = 320 / Math.max(1, bounds.height);
    actor.scale.set(scale);
    actor.position.set(this.logicalW / 2 + 410 - (bounds.x + bounds.width / 2) * scale,
      this.logicalH / 2 + 255 - (bounds.y + bounds.height) * scale);
  }

  private async renderRerunSeasons(token: number) {
    const {windowstoryrerunselect: background, storyrerunselectslot: layout} = this.ctx.prefabs.layouts;
    if (!background || !layout) {
      await this.navigate({view: 'rerun', rerunTab: 'theme'});
      return;
    }
    const root = 'WindowStoryRerunSelect';
    let view = this.rerunSelectView;
    if (!view) {
      view = await PrefabView.create(background, this.manifest, root, this.logicalW, this.logicalH);
      await this.enhancePrefab(view, background);
      if (this.destroyed || token !== this.viewToken) {view.destroy({children: true}); return;}
      view.applySourceStrings();
      view.setActive(root + '/Pos/Black', false);
      view.setActive(root + '/Pos/Contents/Scroll View', false);
      this.windowLayer.addChild(view);
      this.rerunSelectView = view;
    }
    view.visible = true;
    const name = 'StoryRerunSelectSlot';
    const slot = await PrefabView.create(layout, this.manifest, name, 670, 1080);
    await this.enhancePrefab(slot, layout);
    const ready = name + '/ChapterImage/Ready';
    const mask = ready + '/Mask';
    slot.setActive(name + '/ChapterImage/Lock', false);
    slot.setActive(ready + '/RedDot', false);
    slot.applySourceStrings();
    const chapters = this.getRerunChapters('theme');
    const showcase = chapters.find(ch => ch.chapterUids.includes(107016)) ?? chapters[0];
    if (showcase) slot.setActive(ready + '/Tag', !showcase.episodes.some(ep => this.ctx.watched.has(ep.uid)));
    const cover = showcase && this.chapterCoverUrl(showcase);
    if (cover) await this.setNodeImage(slot, mask + '/ChapterPos/ChapterImage', cover, 'cover');
    if (token !== this.viewToken || this.destroyed) {slot.destroy({children: true}); return;}
    const face = slot.getNode(ready);
    if (face) {
      slot.setActive(mask + '/RerunTextPos', false);
      slot.setActive(mask + '/SeasonTextPos', false);
      slot.setActive(ready + '/ThemeTitleArea', false);
      const caption = (text: string, y: number, size: number, glow = true) => {
        const label = new Text(text, {
          fontFamily: FONT_STACK, fontSize: size, fill: glow ? 0xc7f8ff : 0x00314e,
          stroke: glow ? 0x2277bc : 0x00deff, strokeThickness: 3,
          dropShadow: glow, dropShadowColor: 0x238dff, dropShadowBlur: 10, dropShadowDistance: 0,
          lineJoin: 'round', padding: 10,
        });
        label.anchor.set(0.5);
        label.position.set(335, y);
        label.scale.set(Math.min(1, (glow ? 520 : 285) / label.width));
        face.addChild(label);
      };
      caption(localizeLabel(this.ctx.prefs.ui, '重  映  馆', '重  映  館', 'Rerun', '再上映館'), 695, 42);
      caption(localizeLabel(this.ctx.prefs.ui, '1 赛季', '1 賽季', 'Season 1', 'シーズン1'), 802, 72);
      const badge = new Graphics().beginFill(0x04dafa).drawRoundedRect(155, 890, 360, 50, 25).endFill();
      face.addChild(badge);
      caption(showcase?.title ?? '', 915, 32, false);
    }
    const tiny = this.ctx.storyUi?.spines?.minimi;
    const skin = showcase && this.rerunArt(showcase)?.skin;
    if (tiny && skin && face) {
      const skel = this.ctx.mediaUrl(tiny.skeletonUrl);
      const atlas = this.ctx.mediaUrl(tiny.atlasUrl);
      await Assets.load([skel, atlas]);
      if (token !== this.viewToken || this.destroyed) {slot.destroy({children:true}); return;}
      useAtlasDimensions(Assets.get(atlas));
      const actor = Spine.from(skel, atlas, {autoUpdate:false});
      const costume = actor.skeleton.data.findSkin(skin);
      if (costume) {
        actor.skeleton.setSkin(costume);
        actor.skeleton.setToSetupPose();
        actor.state.setAnimation(0, 'Idle', true);
        actor.update(0);
        const box = actor.getLocalBounds();
        const scale = 115 / Math.max(1, box.height);
        actor.scale.set(scale);
        actor.position.set(82 - (box.x + box.width / 2) * scale, 925 - (box.y + box.height) * scale);
        face.addChild(actor);
        let last = this.sceneTime;
        this.sceneEffects.push(time => { actor.update(Math.min(0.1, time - last)); last = time; });
      } else actor.destroy({children:true});
    }
    const frame = slot.getNode(name);
    // This root uses a lower-left anchor instead of a centered one.
    if (frame) {
      frame.position.set(335, 540);
      for (const layer of frame.children) if (layer instanceof Sprite || layer instanceof NineSlicePlane) layer.visible = false;
    }
    slot.position.set(this.logicalW / 2 - 300, this.logicalH / 2 - 475);
    this.bindButton(slot, () => void this.navigate({view: 'rerun', rerunTab: 'theme'}),
      {hitRect: {width: 670, height: 1080}, sfx: 'sfxEnterEpisodeList'});
    view.addChild(slot);
    this.activeSlotViews.push(slot);
    const glow = slot.getNode(name + '/Light');
    this.sceneEffects.push(t => {
      if (glow) glow.alpha = 0.8 + 0.2 * Math.sin(t * 4);
      slot.alpha = Math.min(1, 4 * t);
    });
  }

  private getRerunChapters(tab: NonNullable<PixiTheaterRoute['rerunTab']>): ChapterGroup[] {
    // Same-title event prologues have separate chapter IDs. Keep them available
    // alongside other archive extras without changing the original ticket counts.
    const chapters: ChapterGroup[] = [];
    for (const category of this.ctx.categories) {
      if (category.category !== 107 && category.category !== 108) continue;
      for (const ch of category.chapters) {
        for (const uid of ch.chapterUids) {
          const art = this.ctx.prefabs.reruns?.[String(uid)];
          const group = art?.season ? art.tab : 'archive';
          if (group !== tab) continue;
          const episodes = ch.episodes.filter(ep => ep.chapterUid === uid);
          if (episodes.length) chapters.push({...ch, id: ch.category + ':' + uid, chapterUid: uid, chapterUids: [uid], episodes});
        }
      }
    }
    chapters.sort((a,b) => (this.rerunArt(a)?.order ?? Infinity) - (this.rerunArt(b)?.order ?? Infinity));
    return this.rerunSortAsc ? chapters : chapters.reverse();
  }

  private async playHighlight(parent: Container, art: RerunArt, token: number, width: number, height: number, full: boolean) {
    if (!art.movie) return;
    const skel = this.ctx.mediaUrl(art.movie.skeletonUrl);
    const atlas = this.ctx.mediaUrl(art.movie.atlasUrl);
    try {
      await Assets.load([skel, atlas]);
      if (token === this.viewToken) await this.prepareAtlas(atlas);
      if (token !== this.viewToken || parent.destroyed || this.destroyed) return;
      useAtlasDimensions(Assets.get(atlas));
      const movie = Spine.from(skel, atlas);
      movie.autoUpdate = false;
      movie.eventMode = 'none';
      const cue = art.movie.cue
        ? sharedCGAnimation(art.movie.cue, undefined, movie.skeleton.data.animations.map(a => a.name))
        : {enter: movie.skeleton.data.findAnimation('Enter')?.name, loop: 'Idle'};
      if (cue.enter) {
        movie.state.setAnimation(0, cue.enter, false);
        movie.state.addAnimation(0, cue.loop, true, 0);
      } else {
        movie.state.setAnimation(0, cue.loop, true);
      }
      movie.position.set(width / 2, height / 2);
      movie.scale.set(art.movie.cue ? Math.max(width / 2048, height / 1024)
        : full ? Math.max(width / 3200, height / 1710) : 0.52);
      movie.update(0);
      parent.addChild(movie);
      this.highlight = movie;
      this.highlightAtlas = atlas;
    } catch (error) {
      console.warn('Rerun highlight unavailable', skel, error);
    }
  }

  private async renderRerunEntry(token: number) {
    const chapter = this.findChapterByKey(this.route.rerunChapterKey);
    if (!chapter) return this.navigate({view: 'rerun', rerunTab: this.route.rerunTab});
    const art = this.rerunPresentation(chapter);
    const stage = new Container();
    this.windowLayer.addChild(stage);
    this.activeCarousels.push(stage);
    const w = this.logicalW, h = this.logicalH;
    stage.addChild(new Graphics().beginFill(0x17182b).drawRect(0, 0, w, h).endFill());
    const backdrop = new Container();
    stage.addChild(backdrop);
    const background = art?.background || this.chapterCoverUrl(chapter);
    if (background) {
      const texture = await Assets.load<Texture>(this.ctx.mediaUrl(background));
      if (token !== this.viewToken || stage.destroyed) return;
      const image = new Sprite(texture);
      image.anchor.set(0.5);
      image.position.set(w / 2, h / 2);
      image.scale.set(Math.max(w / texture.width, h / texture.height) * (this.route.rerunTab === 'mini' ? 1.15 : 1));
      backdrop.addChild(image);
      if (art?.opening && !art.movie) {
        this.openingKey = art.openingKey;
        image.anchor.set(0);
        this.animateProjection(image, w, h, false);
      }
    }
    const projection = art && this.playHighlight(backdrop, art, token, w, h, true);
    const logo = art?.title ?? art?.logo;
    if (logo) {
      const tex = await Assets.load<Texture>(this.ctx.mediaUrl(logo));
      if (token !== this.viewToken || stage.destroyed) return;
      const title = new Sprite(tex);
      title.scale.set(Math.min(830 / tex.width, 390 / tex.height));
      title.anchor.set(0.5);
      title.position.set(440, h - 440);
      stage.addChild(title);
    }
    const key = this.namedSpriteKey('StoryButton_Rerun') ?? this.namedSpriteKey('StoryRerun_Button_Story');
    const button = new Container();
    button.position.set(w - 184, h - 184);
    if (key) {
      const tex = await Assets.load<Texture>(this.manifest.ui[key].url);
      if (token !== this.viewToken || stage.destroyed) return;
      const sprite = new Sprite(tex);
      sprite.anchor.set(0.5);
      sprite.scale.set(335 / tex.height);
      button.addChild(sprite);
    }
    const label = new Text(localizeLabel(this.ctx.prefs.ui, '剧情', '劇情', 'Story', 'ストーリー'), {
      fontFamily: FONT_STACK, fontSize: 48, fill: 0xfff8d6, stroke: 0x361a1c, strokeThickness: 10, lineJoin: 'round',
    });
    label.anchor.set(0.5);
    label.y = 127;
    button.addChild(label);
    stage.addChild(button);
    this.bindButton(button, () => void this.navigate({
      view: 'episodes', chapterKey: chapter.id, rerunTab: this.route.rerunTab, backView: 'rerun',
    }), {sfx: 'sfxEnterEpisodeList', hitRect: {x: -155, y: -165, width: 310, height: 330}});
    this.sceneEffects.push(t => {button.alpha = Math.min(1, t * 4);});
    await projection;
  }

  private wallGradient?: Texture;
  private rerunGradient(): Texture {
    if (!this.wallGradient) {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 1;
      const ctx = canvas.getContext('2d')!;
      const gradient = ctx.createLinearGradient(0, 0, 256, 0);
      gradient.addColorStop(0, '#02050b');
      gradient.addColorStop(0.6, '#02050bb0');
      gradient.addColorStop(1, '#02050b00');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 256, 1);
      this.wallGradient = Texture.from(canvas);
    }
    return this.wallGradient;
  }

  private async renderRerunWindow(token: number): Promise<void> {
    const view = await this.ensureRerunWindow();
    if (token !== this.viewToken || this.destroyed) return;

    const lang = this.ctx.prefs.ui;
    const activeTab = this.route.rerunTab ?? 'theme';
    const chapters = this.getRerunChapters(activeTab);
    const selectedId = this.route.rerunChapterKey ?? this.rerunSelection.get(activeTab);
    const selected = chapters.find(c => c.id === selectedId) ?? chapters[0];
    this.playChapterMusic(selected);
    if (selected) {
      this.route.rerunChapterKey = selected.id;
      this.rerunSelection.set(activeTab, selected.id);
    }
    const rerunRoot = view.getNode('WindowStoryRerun');
    if (!rerunRoot) return;
    const controls = new Container();
    rerunRoot.addChild(controls);
    this.activeCarousels.push(controls);
    const shade = new Sprite(this.rerunGradient());
    // Keep the left wall and the film strip dark without tinting the projection.
    const screenLeft = this.logicalW / 2 - 327;
    shade.width = screenLeft;
    shade.height = this.logicalH;
    shade.alpha = 0.62;
    const bg = view.getNode('WindowStoryRerun/Background');
    if (bg) {
      rerunRoot.addChildAt(shade, rerunRoot.getChildIndex(bg) + 1);
      this.activeCarousels.push(shade);
    }
    const foot = new Sprite(this.rerunGradient());
    foot.position.set(0, this.logicalH - 268);
    foot.rotation = -Math.PI / 2;
    foot.width = Math.min(300, this.logicalH - 1340);
    foot.height = this.logicalW;
    foot.alpha = 0.75;
    foot.eventMode = 'none';
    shade.eventMode = 'none';
    if (bg) {
      rerunRoot.addChildAt(foot, rerunRoot.getChildIndex(bg) + 1);
      this.activeCarousels.push(foot);
    }
    view.setActive('WindowStoryRerun/StoryRerunEntry', Boolean(selected));
    view.setActive('WindowStoryRerun/Background/StoryRerunSlot', Boolean(selected));
    const tabDefs = [
      ['theme', localizeLabel(lang, '主题剧院', '主題劇院', 'Theme Theater', 'テーマ劇場')],
      ['mini', localizeLabel(lang, '迷你活动', '迷你活動', 'Mini Events', 'ミニイベント')],
      ['eternal', localizeLabel(lang, '永生', '永生', 'Eternal', '永遠')],
      ['archive', localizeLabel(lang, '其他活动', '其他活動', 'Other Events', 'その他')],
    ] as const;
    const texture = (name: string) => Assets.load<Texture>(this.manifest.ui[this.namedSpriteKey(name)!].url);
    const [on, off, enter, sortBg, sortArrow] = await Promise.all([
      ...[3,4,1,5].map(i => texture('WindowStoryRerun_Btn_' + i)), texture('Align_IconUp'),
    ]);
    if (token !== this.viewToken || controls.destroyed) return;
    const sort = new Container();
    sort.position.set(this.logicalW - 118, this.logicalH - 367);
    const circle = new Sprite(sortBg);
    circle.anchor.set(0.5);
    circle.y = 16;
    const arrow = new Sprite(sortArrow);
    arrow.anchor.set(0.5);
    arrow.rotation = this.rerunSortAsc ? Math.PI : 0;
    sort.addChild(circle, arrow);
    this.bindButton(sort, () => {
      this.rerunSortAsc = !this.rerunSortAsc;
      this.rerunSelection.clear();
      if (this.activeScrollers[0]) this.setScrollOffset(this.activeScrollers[0], 0);
      void this.navigate({view: 'rerun', rerunTab: activeTab}, true);
    }, {hitRect:{x:-72,y:-72,width:144,height:144}});
    controls.addChild(sort);
    let tabX = 55;
    for (const [id, label] of tabDefs) {
      if (!this.getRerunChapters(id).length) continue;
      const active = id === activeTab;
      const button = new Container();
      const width = id === 'archive' ? 392 : 512;
      button.position.set(tabX + width / 2, this.logicalH - 367);
      tabX += width - 18;
      const bg = new NineSlicePlane(active ? on : off, 84, 0, 84, 0);
      bg.width = width;
      bg.height = 134;
      bg.position.set(-width / 2, -49);
      const text = new Text(label, {fontFamily: FONT_STACK, fontSize: 43, fill: active ? 0xf5ffff : 0x16e0df,
        stroke: active ? 0x008080 : 0x00424f, strokeThickness: 4, lineJoin: 'round'});
      text.anchor.set(0.5);
      text.scale.set(Math.min(1, (width - 65) / text.width));
      button.addChild(bg, text);
      this.bindButton(button, () => {
        if (!active) void this.navigate({view:'rerun', rerunTab:id});
      }, {hitRect:{x:-width/2,y:-50,width,height:100}});
      controls.addChild(button);
    }
    // Restore the original nine-slice border instead of stretching the whole button.
    const enterNode = view.getNode('WindowStoryRerun/StoryRerunEntry/EnterBtn');
    const base = this.nodeCustomSprites.get(enterNode!);
    if (base && enterNode) {
      base.visible = false;
      const frame = new NineSlicePlane(enter, 124, 0, 122, 0);
      frame.eventMode = 'none';
      frame.width = 574;
      frame.height = 216;
      enterNode.addChildAt(frame, 0);
      this.activeCarousels.push(frame);
    }

    let projection: Promise<void> | undefined;
    // Update selected event stage preview + Enter button
    if (selected) {
      const titleStr = sanitizeDisplayText(selected.title);
      const watchedCount = selected.episodes.filter((e) => this.ctx.watched.has(e.uid)).length;
      const firstEpTitle = selected.episodes[0] ? sanitizeDisplayText(episodeTitle(selected.episodes[0], this.ctx.prefs.story)) : '';
      const art = this.rerunPresentation(selected);
      const offset = Math.max(0, (this.logicalW - 2560) / 4);
      const info = 'WindowStoryRerun/StoryRerunEntry/';
      view.setRect(info + 'TitleThemeEvent', {m_AnchoredPosition: {x: 20 + offset, y: 146}});
      view.setRect(info + 'TitleDesc', {m_AnchoredPosition: {x: 8 + offset, y: -40}});
      await this.setPerformer(view, art?.skin, token);
      if (token !== this.viewToken || this.destroyed) return;
      const summary = `${art?.title || art?.logo ? titleStr : ''}${firstEpTitle && firstEpTitle !== titleStr ? `\n${firstEpTitle}` : ''}\n${localizeLabel(lang, '共', '共', '', '全')} ${selected.episodes.length} ${localizeLabel(lang, '话', '話', 'Episodes', '話')} · ${localizeLabel(lang, '已看', '已看', 'Watched', '視聴済')} ${watchedCount}/${selected.episodes.length}`;

      const description = lang === 'zh-CN' && art?.description;
      const titleNode = view.getNode(info + 'TitleThemeEvent');
      if (titleNode) titleNode.visible = Boolean(art?.title || art?.logo);
      if (!titleNode?.visible) {
        const label = new Text(titleStr, {fontFamily: FONT_STACK, fontSize: 66, fill: 0xfff7d3,
          stroke: 0x293054, strokeThickness: 8, lineJoin: 'round', align: 'center',
          wordWrap: true, breakWords: true, wordWrapWidth: 680});
        label.anchor.set(0.5);
        label.position.set(540 + offset, this.logicalH / 2 - 306);
        controls.addChild(label);
      }
      view.setText('WindowStoryRerun/StoryRerunEntry/TitleDesc',
        description ? description.replace(/\\n/g, '\n').replace(/<[^>]+>/g, '') : summary.trim());
      const desc = view.getNode(info + 'TitleDesc')?.children.find((child): child is Text => child instanceof Text);
      if (desc) {
        desc.style.fontSize = 40;
        desc.style.lineHeight = 46;
        desc.style.wordWrap = true;
        desc.style.wordWrapWidth = 680;
        desc.style.breakWords = true;
        desc.scale.set(1);
        desc.scale.set(Math.min(1, 310 / desc.height, 680 / desc.width));
        desc.position.set(0, 0);
      }
      const enterLabel = localizeLabel(lang, '入场', '入場', 'Enter', '入場');
      this.setSingleLineText(view, 'WindowStoryRerun/StoryRerunEntry/EnterBtn/Text/TextLayOut/TextShadow', enterLabel, {
        fontSize: 54,
        fill: 0xffffff,
        stroke: 0x388447,
        strokeThickness: 4,
        offsetX: 44,
      });

      this.clearNodeImage(view, 'WindowStoryRerun/Background/StoryRerunSlot');
      this.clearNodeImage(view, 'WindowStoryRerun/StoryRerunEntry/TitleThemeEvent');
      const coverUrl = art?.background || art?.banner || this.chapterCoverUrl(selected);
      if (coverUrl) {
        await Promise.all([
          this.setNodeImage(view, 'WindowStoryRerun/Background/StoryRerunSlot', coverUrl, 'cover'),
          this.setNodeImage(view, 'WindowStoryRerun/StoryRerunEntry/TitleThemeEvent', art?.title || art?.logo || coverUrl, 'contain'),
        ]);
        if (token !== this.viewToken || this.destroyed) return;
        const screenNode = view.getNode('WindowStoryRerun/Background/StoryRerunSlot');
        const screenRect = view.getRect('WindowStoryRerun/Background/StoryRerunSlot');
        const poster = screenNode && this.nodeCustomSprites.get(screenNode);
        if (poster && screenRect && !art?.movie && (art?.opening || activeTab === 'mini')) {
          this.openingKey = art?.openingKey;
          this.animateProjection(poster, screenRect.width, screenRect.height, activeTab === 'mini');
        }
        const reload = this.rerunClips.filter(c => c.name.endsWith('::Reload'));
        const start = this.sceneTime;
        this.sceneEffects.push(time => this.sampleClips(view, reload, time - start, 'Reload', 0.1));
        if (screenNode && screenRect && art?.movie) {
          projection = this.playHighlight(screenNode, art, token, screenRect.width, screenRect.height, false);
        }
        if (screenNode && screenRect && !screenNode.mask) {
          const g = new Graphics();
          g.beginFill(0xffffff).drawRect(0, 0, screenRect.width, screenRect.height).endFill();
          screenNode.addChild(g);
          screenNode.mask = g;
        }
      }

      this.bindPrefabButton(
        view,
        'WindowStoryRerun/StoryRerunEntry/EnterBtn',
        () => {
          void this.navigate(activeTab === 'archive'
            ? {view: 'episodes', chapterKey: selected.id, rerunTab: activeTab, backView: 'rerun'}
            : {view: 'rerun-entry', rerunChapterKey: selected.id, rerunTab: activeTab});
        },
        {sfx: 'sfxDoorOpen'},
      );
    }

    if (activeTab === 'eternal') {
      const panel = new Container();
      controls.addChild(panel);
      const open = this.recommendationOpen;
      panel.position.set(this.logicalW - (open ? 1240 : 117), 164);
      const plate = new Graphics().beginFill(0x033254, 0.9).lineStyle(4, 0x037a93)
        .drawRoundedRect(0, 0, 1190, 245, 36).endFill();
      panel.addChild(plate);
      const toggle = new Text(open ? '▶' : '◀', {fontFamily: 'Arial', fontSize: 44, fill: 0x55eeff});
      toggle.anchor.set(0.5);
      toggle.position.set(36, 123);
      panel.addChild(toggle);
      const renderOpen = () => {
        panel.x = this.logicalW - (this.recommendationOpen ? 1240 : 117);
        toggle.text = this.recommendationOpen ? '▶' : '◀';
      };
      this.bindButton(toggle, () => {
        this.recommendationOpen = !this.recommendationOpen;
        renderOpen();
      }, {elastic:false, hitRect: {x:-36,y:-116,width:72,height:232}});
      const heading = new Text(localizeLabel(lang, '推荐剧情', '推薦劇情', 'Recommended stories', 'おすすめストーリー'),
        {fontFamily: FONT_STACK, fontSize: 36, fill: 0x9eeeff});
      heading.position.set(76, 8);
      panel.addChild(heading);
      const choices = chapters.slice().sort((a, b) => this.rerunArt(a)!.order - this.rerunArt(b)!.order);
      const list = new Container();
      list.position.set(74, 67);
      panel.addChild(list);
      const mask = new Graphics().beginFill(0xffffff).drawRect(0, 0, 1100, 160).endFill();
      list.addChild(mask);
      list.mask = mask;
      const row = new Container();
      list.addChild(row);
      for (const [index, item] of choices.entries()) {
        const art = this.rerunArt(item);
        if (!art?.banner || !art.logo) continue;
        const card = new Container();
        card.position.set(index * 432, 0);
        row.addChild(card);
        for (const url of [art.banner, art.logo]) {
          const sprite = Sprite.from(await Assets.load<Texture>(this.ctx.mediaUrl(url)));
          if (token !== this.viewToken || controls.destroyed) return;
          sprite.width = 420; sprite.height = 154;
          card.addChild(sprite);
        }
        this.bindButton(card, () => void this.navigate({view:'rerun', rerunTab:'eternal',rerunChapterKey:item.id}),
          {hitRect:{width:420,height:154}});
      }
      this.sceneEffects.push(t => {if (this.recommendationOpen) row.x = -(choices.length * 432 - 1112) * (1 - Math.cos(Math.max(0, t - 2) * 0.38)) / 2;});
    }

    // Horizontal event banner strip.
    const nativeW = 518;
    const nativeH = 190;
    const cardW = nativeW;
    const gap = -15;
    const padX = 30;
    const vpW = this.logicalW;
    const vpH = 281;
    const {viewport, content} = this.createCarousel(rerunRoot, 0, this.logicalH - vpH);

    viewport.visible = false;
    await Promise.all(chapters.map(async (ch, i) => {
      const slot = new Container();
      const isSel = selected?.id === ch.id;
      const watched = ch.episodes.filter(ep => this.ctx.watched.has(ep.uid)).length;
      const art = this.rerunArt(ch);
      const bannerUrl = art?.banner || this.chapterCoverUrl(ch);
      const [picture, title, check] = await Promise.all([
        bannerUrl ? Assets.load<Texture>(this.ctx.mediaUrl(bannerUrl)) : null,
        art?.logo ? Assets.load<Texture>(this.ctx.mediaUrl(art.logo)) : null,
        isSel ? texture('WindowStoryRerun_Icon_Check_1') : null,
      ]);
      if (token !== this.viewToken || this.destroyed) return;
      const thumb = new Container();
      thumb.position.set(nativeW / 2, nativeH);
      thumb.pivot.set(nativeW / 2, nativeH);
      slot.addChild(thumb);
      const crop = new Graphics().beginFill(0xffffff).drawRoundedRect(0, 0, nativeW, nativeH, 10).endFill();
      thumb.addChild(crop);
      thumb.mask = crop;
      if (picture) {
        const image = new Sprite(picture);
        image.anchor.set(0.5);
        image.position.set(nativeW / 2, nativeH / 2);
        image.scale.set(Math.max(nativeW / picture.width, nativeH / picture.height));
        thumb.addChild(image);
      }
      if (title) {
        const logo = new Sprite(title);
        logo.anchor.set(0.5);
        logo.position.set(nativeW / 2, nativeH / 2);
        logo.scale.set(Math.min(nativeW / title.width, nativeH / title.height));
        thumb.addChild(logo);
      } else {
        thumb.addChild(new Graphics().beginFill(0x091733, 0.45).drawRect(0,0,nativeW,nativeH).endFill());
        const caption = new Text(this.displayChapterTitle(ch), {
          fontFamily: FONT_STACK, fontSize: 44, fill: 0xffffff, stroke: 0x231c32, strokeThickness: 8,
          wordWrap: true, breakWords: true, wordWrapWidth: 464, align: 'center', lineJoin: 'round',
        });
        caption.anchor.set(0.5);
        caption.position.set(259, 95);
        thumb.addChild(caption);
      }
      if (check) {
        thumb.addChild(new Graphics().beginFill(0x00162d, 0.57).drawRect(0,0,nativeW,nativeH).endFill());
        const mark = new Sprite(check);
        mark.anchor.set(0.5);
        mark.position.set(259, 95);
        thumb.addChild(mark);
        const start = this.sceneTime;
        this.sceneEffects.push(time => {
          const t = Math.min(1, Math.max(0, (time - start) / 0.19));
          thumb.scale.set(1 - 0.12 * (1 - t) ** 3);
        });
      } else thumb.scale.set(0.88);
      const color = isSel ? 0x00dbff : 0xbfd8ce;
      const progress = new Graphics();
      progress.beginFill(0x434343).drawRoundedRect(30, 208, 458, 10, 5).endFill();
      const filled = 458 * watched / Math.max(1, ch.episodes.length);
      if (filled) progress.beginFill(color).drawRoundedRect(30, 208, filled, 10, 5).endFill();
      slot.addChild(progress);
      const count = new Text(watched + ' / ' + ch.episodes.length, {fontFamily: FONT_STACK, fontSize: 36, fill: color});
      count.anchor.set(0.5);
      count.position.set(259, 248);
      slot.addChild(count);
      slot.position.set(padX + i * (cardW + gap), 5);
      this.bindButton(
        slot,
        () => {
          void this.navigate({view: 'rerun', rerunTab: activeTab, rerunChapterKey: ch.id});
        },
        {hitRect: {width: nativeW, height: nativeH}},
      );
      content.addChild(slot);
      this.activeSlotViews.push(slot);
    }));
    if (token !== this.viewToken || this.destroyed) return;
    viewport.visible = true;
    const totalW = padX * 2 + chapters.length * cardW + Math.max(0, chapters.length - 1) * gap;
    const sc = this.attachScroller(viewport, content, 'x', vpW, vpH, totalW, offset => {
      for (const card of content.children) card.visible = card.x + cardW >= offset && card.x <= offset + vpW;
    });
    if (selected) {
      const x = padX + chapters.indexOf(selected) * (cardW + gap);
      this.setScrollOffset(sc, Math.max(x + cardW - vpW, Math.min(Math.max(0, x - padX), sc.offset)));
    }
    await projection;
  }

  // ==================== HELPERS ====================

  private setTwoDigitSprites(
    view: PrefabView,
    layoutPath: string,
    num: number,
    padZero: boolean,
    shadowOnly = false,
  ): void {
    const n = Math.max(0, Math.min(99, Math.floor(num)));
    const digits = padZero || n >= 10 ? [Math.floor(n / 10), n % 10] : [n];
    const applyDigit = (slotIndex: number, digit: number | null) => {
      const basePath = `${layoutPath}/Number_Base${slotIndex}`;
      const whitePath = `${basePath}/Number_White`;
      if (digit === null) {
        view.setActive(basePath, false);
        return;
      }
      view.setActive(basePath, true);
      const baseKey = this.namedSpriteKey(`Story_NumberFont_Base_${digit}`);
      if (baseKey) void view.setSprite(basePath, baseKey);
      if (!shadowOnly) {
        const whiteKey = this.namedSpriteKey(`Story_NumberFont_White_${digit}`);
        if (whiteKey) void view.setSprite(whitePath, whiteKey).then(() => {
          const face = view.getNode(whitePath)?.children.find((child): child is Sprite => child instanceof Sprite);
          if (face && !face.destroyed) {
            face.blendMode = BLEND_MODES.ADD;
            face.tint = 0xffffff;
          }
        });
      }
    };
    if (digits.length === 1) {
      applyDigit(0, digits[0]);
      applyDigit(1, null);
    } else {
      applyDigit(0, digits[0]);
      applyDigit(1, digits[1]);
    }
  }

  private displayChapterTitle(ch: ChapterGroup) {
    const title = /^原键代号\s/.test(ch.title) ? ch.episodes[0]?.title || ch.title : ch.title;
    return sanitizeDisplayText(title);
  }

  private chapterMeta(ch: ChapterGroup) {
    const map = this.ctx.storyUi?.chapters;
    if (!map) return undefined;
    for (const uid of ch.chapterUids) {
      const m = map[String(uid)];
      if (m) return m;
    }
    return undefined;
  }

  private chapterCoverUrl(ch: ChapterGroup): string | undefined {
    const meta = this.chapterMeta(ch);
    const art = this.rerunArt(ch);
    const rel = meta?.coverUrl ?? art?.cover ?? art?.background ?? art?.banner;
    return rel ? this.ctx.mediaUrl(rel) : undefined;
  }

  private heroIconUrl(ch: ChapterGroup): string | undefined {
    const meta = this.chapterMeta(ch);
    if (meta?.portraitUrl) return this.ctx.mediaUrl(meta.portraitUrl);
    if (meta?.heroUid) {
      const h = this.ctx.storyUi?.heroes?.[String(meta.heroUid)];
      if (h?.portraitUrl) return this.ctx.mediaUrl(h.portraitUrl);
    }
    return this.chapterCoverUrl(ch);
  }

  private findChapterByKey(key: string | undefined): ChapterGroup | undefined {
    if (!key) return undefined;
    if (this.route.view === 'rerun-entry' || this.route.backView === 'rerun') {
      const event = this.getRerunChapters(this.route.rerunTab ?? 'theme').find(c => c.id === key);
      if (event) return event;
    }
    for (const cat of this.ctx.categories) {
      const found = cat.chapters.find((c) => c.id === key);
      if (found) return found;
    }
    return undefined;
  }

  private siblingChaptersFor(ch: ChapterGroup): ChapterGroup[] {
    if (this.route.backView === 'main-chapters') {
      const s = this.getMainSeasons().find((x) => x.season === (this.route.season ?? 1));
      if (s) return s.chapters;
    }
    if (this.route.backView === 'rerun') {
      return [ch];
    }
    if (this.route.backView === 'heroes') {
      return this.getHeroChapters();
    }
    if (this.route.backView === 'replay') return this.getReplayTabs()[this.route.replayTab ?? 0]?.chapters ?? [ch];
    if (this.route.backView === 'dimension') return this.ctx.categories.filter(c => FRONTIER_SECTION_CATEGORIES.includes(c.category)).flatMap(c => c.chapters);
    const cat = this.ctx.categories.find((c) => c.category === ch.category);
    return cat?.chapters ?? [ch];
  }

  destroy(): void {
    this.destroyed = true;
    this.clearActiveSlots();
    for (const card of this.mainCards.values()) {
      void card.ready.then(v => v.destroy({children:true}), () => {});
    }
    this.mainCards.clear();
    window.clearTimeout(this.statusTimer);
    this.status.remove();
    this.host.removeAttribute('aria-busy');
    window.clearTimeout(this.resizeTimer);
    this.resizeObserver?.disconnect();
    const canvas = this.app.view as HTMLCanvasElement;
    if (this.wheelHandler) canvas.removeEventListener('wheel', this.wheelHandler);
    this.wallGradient?.destroy(true);
    this.app.destroy(true, {children: true});
  }
}
