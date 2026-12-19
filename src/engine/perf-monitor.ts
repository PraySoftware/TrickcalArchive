import type {TextLanguage} from './languages.ts';
import {getGlobalCacheStats} from './global-cache.ts';

export const PERF_PANEL_STORAGE_KEY = 'trickcal-storyteller-perf-panel-v1';

export interface PerfSnapshot {
  fps: number;
  low1Fps: number;
  frameMs: number;
  avgFrameMs: number;
  maxFrameMs: number;
  samples: number[];
}

export interface PerfExtraMetrics {
  mode: 'player' | 'directory';
  sceneObjects?: number;
  textures?: number;
  actors?: number;
  audioActive?: number;
  loadMs?: number;
  locationLabel?: string;
}

export function readPerfPanelEnabled(storage?: Pick<Storage, 'getItem'>): boolean {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    return store?.getItem(PERF_PANEL_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function savePerfPanelEnabled(enabled: boolean, storage?: Pick<Storage, 'setItem'>): void {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    store?.setItem(PERF_PANEL_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

export function computePerfStats(frameDurationsMs: readonly number[]): PerfSnapshot {
  if (!frameDurationsMs.length) {
    return {fps: 0, low1Fps: 0, frameMs: 0, avgFrameMs: 0, maxFrameMs: 0, samples: []};
  }
  const clean = frameDurationsMs.filter(v => Number.isFinite(v) && v > 0 && v < 1000);
  if (!clean.length) {
    return {fps: 0, low1Fps: 0, frameMs: 0, avgFrameMs: 0, maxFrameMs: 0, samples: []};
  }
  const sum = clean.reduce((a, b) => a + b, 0);
  const avg = sum / clean.length;
  const last = clean[clean.length - 1];
  const sortedDesc = [...clean].sort((a, b) => b - a);
  const worstCount = Math.max(1, Math.ceil(sortedDesc.length * 0.05));
  const worstAvg = sortedDesc.slice(0, worstCount).reduce((a, b) => a + b, 0) / worstCount;
  return {
    fps: Math.min(240, Math.round(1000 / Math.max(0.5, avg))),
    low1Fps: Math.min(240, Math.round(1000 / Math.max(0.5, worstAvg))),
    frameMs: Math.round(last * 10) / 10,
    avgFrameMs: Math.round(avg * 10) / 10,
    maxFrameMs: Math.round(sortedDesc[0] * 10) / 10,
    samples: clean.slice(-60),
  };
}

export function perfCopy(lang: TextLanguage) {
  switch (lang) {
    case 'zh-TW':
      return {
        sectionTitle: '效能監控',
        rowName: '效能面板',
        off: '關閉',
        on: '開啟',
        hudTitle: '效能面板',
        fps: '幀率',
        low1: '低位幀率',
        frameTime: '幀耗時',
        render: '渲染節點',
        textures: '貼圖 / 立繪',
        memory: 'JS 記憶體',
        loadTime: '載入耗時',
        cache: '全域快取',
        location: '目前位置',
        collapse: '折疊',
        expand: '展開',
        close: '關閉',
        na: '不可用',
      };
    case 'en':
      return {
        sectionTitle: 'Performance Monitor',
        rowName: 'Perf Panel',
        off: 'Off',
        on: 'On',
        hudTitle: 'Performance',
        fps: 'FPS',
        low1: '1% Low',
        frameTime: 'Frame',
        render: 'Nodes',
        textures: 'Tex / Spine',
        memory: 'JS Heap',
        loadTime: 'Load',
        cache: 'Global Cache',
        location: 'Scene',
        collapse: 'Collapse',
        expand: 'Expand',
        close: 'Hide',
        na: 'N/A',
      };
    case 'ja':
      return {
        sectionTitle: 'パフォーマンス監視',
        rowName: '性能パネル',
        off: 'オフ',
        on: 'オン',
        hudTitle: '性能パネル',
        fps: 'FPS',
        low1: '最低域',
        frameTime: 'フレーム',
        render: '描画ノード',
        textures: 'Tex / Spine',
        memory: 'JS メモリ',
        loadTime: '読込時間',
        cache: 'キャッシュ',
        location: '現在位置',
        collapse: '折りたたみ',
        expand: '展開',
        close: '閉じる',
        na: '非対応',
      };
    default:
      return {
        sectionTitle: '性能监控',
        rowName: '性能面板',
        off: '关闭',
        on: '开启',
        hudTitle: '性能面板',
        fps: '帧率',
        low1: '低位帧率',
        frameTime: '帧耗时',
        render: '渲染节点',
        textures: '贴图 / 立绘',
        memory: 'JS 内存',
        loadTime: '加载耗时',
        cache: '全局缓存',
        location: '当前位置',
        collapse: '折叠',
        expand: '展开',
        close: '关闭',
        na: '不可用',
      };
  }
}

interface ChromeMemory {
  usedJSHeapSize: number;
  jsHeapSizeLimit: number;
}

const STYLE_ID = 'trickcal-perf-panel-style';

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
.tc-perf-hud {
  position: fixed;
  top: 76px;
  right: 16px;
  z-index: 9999;
  width: 268px;
  border-radius: 16px;
  background: rgba(246, 247, 242, 0.97);
  border: 2.5px solid #6bb82d;
  box-shadow: 0 10px 28px rgba(17, 32, 12, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.9);
  color: #2c3525;
  font-family: "ONE Mobile POP", "KN Bobohei", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 12px;
  line-height: 1.35;
  user-select: none;
  pointer-events: auto;
  overflow: hidden;
  transition: width 0.16s ease, box-shadow 0.16s ease;
}
.tc-perf-hud.collapsed {
  width: auto;
  min-width: 152px;
}
.tc-perf-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  background: linear-gradient(180deg, #7bc135 0%, #6bb82d 55%, #5aa322 100%);
  color: #fff;
  cursor: grab;
  text-shadow: 0 1px 2px rgba(26, 61, 8, 0.45);
}
.tc-perf-head:active { cursor: grabbing; }
.tc-perf-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 700;
  font-size: 12.5px;
  letter-spacing: 0.02em;
}
.tc-perf-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: #eaff9e;
  box-shadow: 0 0 6px #eaff9e;
  flex-shrink: 0;
}
.tc-perf-dot.warn { background: #ffd24d; box-shadow: 0 0 6px #ffd24d; }
.tc-perf-dot.bad { background: #ff6b7a; box-shadow: 0 0 6px #ff6b7a; }
.tc-perf-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.tc-perf-btn {
  border: 1.5px solid rgba(255, 255, 255, 0.7);
  background: rgba(31, 86, 15, 0.35);
  color: #fff;
  border-radius: 8px;
  padding: 1px 6px;
  font: inherit;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  line-height: 1.4;
}
.tc-perf-btn:hover { background: rgba(31, 86, 15, 0.58); }
.tc-perf-body {
  padding: 8px 10px 9px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.tc-perf-hud.collapsed .tc-perf-body { display: none; }
.tc-perf-kpis {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 5px;
}
.tc-perf-kpi {
  background: #ecf6d1;
  border: 1.5px solid #cfe49a;
  border-radius: 10px;
  padding: 4px 6px;
  text-align: center;
}
.tc-perf-kpi-val {
  display: block;
  font-size: 15px;
  font-weight: 800;
  color: #2f6c16;
  font-variant-numeric: tabular-nums;
}
.tc-perf-kpi-val.warn { color: #b7770d; }
.tc-perf-kpi-val.bad { color: #c4364a; }
.tc-perf-kpi-lbl {
  display: block;
  font-size: 10px;
  color: #5b6d4a;
}
.tc-perf-graph-wrap {
  background: #ffffff;
  border: 1.5px solid #d5e6ab;
  border-radius: 10px;
  padding: 4px 5px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.tc-perf-graph {
  position: static !important;
  inset: auto !important;
  width: 100% !important;
  height: 36px !important;
  display: block;
}
.tc-perf-rows {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 3px 8px;
  background: #ecf6d1;
  border: 1.5px solid #d5e6ab;
  border-radius: 10px;
  padding: 6px 8px;
  font-variant-numeric: tabular-nums;
}
.tc-perf-k { color: #596b48; font-size: 11px; }
.tc-perf-v { color: #24301c; font-weight: 700; text-align: right; font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`;
  document.head.append(style);
}

export class PerfPanelController {
  private enabled = false;
  private collapsed = false;
  private lang: TextLanguage;
  private provider: () => PerfExtraMetrics;
  private onToggle?: (enabled: boolean) => void;
  private canMount?: () => boolean;
  private root?: HTMLDivElement;
  private dotEl?: HTMLSpanElement;
  private titleEl?: HTMLSpanElement;
  private collapseBtn?: HTMLButtonElement;
  private fpsVal?: HTMLSpanElement;
  private lowVal?: HTMLSpanElement;
  private msVal?: HTMLSpanElement;
  private canvas?: HTMLCanvasElement;
  private rowsEl?: HTMLDivElement;
  private rafId = 0;
  private lastTick = 0;
  private lastPaint = 0;
  private frames: number[] = [];
  private cacheSummary = '—';
  private cachePollTimer = 0;
  private dragState?: {startX: number; startY: number; origLeft: number; origTop: number};
  private storageHandler?: (e: StorageEvent) => void;

  constructor(options: {
    lang?: TextLanguage;
    provider: () => PerfExtraMetrics;
    onToggle?: (enabled: boolean) => void;
    canMount?: () => boolean;
  }) {
    this.lang = options.lang ?? 'zh-CN';
    this.provider = options.provider;
    this.onToggle = options.onToggle;
    this.canMount = options.canMount;
    if (typeof window !== 'undefined') {
      this.storageHandler = (e: StorageEvent) => {
        if (e.key === PERF_PANEL_STORAGE_KEY) {
          const want = e.newValue === '1';
          if (want && this.canMount && !this.canMount()) return;
          this.setEnabled(want, false);
        }
      };
      window.addEventListener('storage', this.storageHandler);
    }
    if (readPerfPanelEnabled() && (!this.canMount || this.canMount())) {
      this.setEnabled(true, false);
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setLanguage(lang: TextLanguage): void {
    this.lang = lang;
    if (this.enabled) this.renderLabels();
  }

  setEnabled(enabled: boolean, persist = true): void {
    if (persist) savePerfPanelEnabled(enabled);
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (enabled) {
      this.mount();
    } else {
      this.unmount();
    }
    this.onToggle?.(enabled);
  }

  destroy(): void {
    this.unmount();
    if (this.storageHandler && typeof window !== 'undefined') {
      window.removeEventListener('storage', this.storageHandler);
    }
  }

  private mount(): void {
    if (typeof document === 'undefined' || this.root) return;
    ensureStyles();
    const c = perfCopy(this.lang);

    const root = document.createElement('div');
    root.className = 'tc-perf-hud';
    root.setAttribute('data-perf-panel', '1');

    const head = document.createElement('div');
    head.className = 'tc-perf-head';
    const titleWrap = document.createElement('span');
    titleWrap.className = 'tc-perf-title';
    const dot = document.createElement('span');
    dot.className = 'tc-perf-dot';
    const title = document.createElement('span');
    title.textContent = c.hudTitle;
    titleWrap.append(dot, title);

    const actions = document.createElement('div');
    actions.className = 'tc-perf-actions';
    const collapseBtn = document.createElement('button');
    collapseBtn.type = 'button';
    collapseBtn.className = 'tc-perf-btn';
    collapseBtn.textContent = '−';
    collapseBtn.title = c.collapse;
    collapseBtn.addEventListener('click', e => {
      e.stopPropagation();
      this.collapsed = !this.collapsed;
      root.classList.toggle('collapsed', this.collapsed);
      collapseBtn.textContent = this.collapsed ? '+' : '−';
      const copy = perfCopy(this.lang);
      collapseBtn.title = this.collapsed ? copy.expand : copy.collapse;
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'tc-perf-btn';
    closeBtn.textContent = '×';
    closeBtn.title = c.close;
    closeBtn.addEventListener('click', e => {
      e.stopPropagation();
      this.setEnabled(false, true);
    });
    actions.append(collapseBtn, closeBtn);
    head.append(titleWrap, actions);

    // Drag to reposition anywhere on viewport
    head.addEventListener('pointerdown', e => {
      if ((e.target as HTMLElement).closest('button')) return;
      const rect = root.getBoundingClientRect();
      root.style.right = 'auto';
      root.style.left = `${rect.left}px`;
      root.style.top = `${rect.top}px`;
      this.dragState = {
        startX: e.clientX,
        startY: e.clientY,
        origLeft: rect.left,
        origTop: rect.top,
      };
      head.setPointerCapture(e.pointerId);
    });
    head.addEventListener('pointermove', e => {
      if (!this.dragState) return;
      const dx = e.clientX - this.dragState.startX;
      const dy = e.clientY - this.dragState.startY;
      const maxX = Math.max(8, window.innerWidth - root.offsetWidth - 8);
      const maxY = Math.max(8, window.innerHeight - root.offsetHeight - 8);
      root.style.left = `${Math.max(8, Math.min(maxX, this.dragState.origLeft + dx))}px`;
      root.style.top = `${Math.max(8, Math.min(maxY, this.dragState.origTop + dy))}px`;
    });
    const endDrag = () => {
      this.dragState = undefined;
    };
    head.addEventListener('pointerup', endDrag);
    head.addEventListener('pointercancel', endDrag);

    const body = document.createElement('div');
    body.className = 'tc-perf-body';

    const kpis = document.createElement('div');
    kpis.className = 'tc-perf-kpis';
    const makeKpi = (labelKey: 'fps' | 'low1' | 'frameTime') => {
      const box = document.createElement('div');
      box.className = 'tc-perf-kpi';
      const val = document.createElement('span');
      val.className = 'tc-perf-kpi-val';
      val.textContent = '--';
      const lbl = document.createElement('span');
      lbl.className = 'tc-perf-kpi-lbl';
      lbl.dataset.lbl = labelKey;
      lbl.textContent = c[labelKey];
      box.append(val, lbl);
      kpis.append(box);
      return val;
    };
    this.fpsVal = makeKpi('fps');
    this.lowVal = makeKpi('low1');
    this.msVal = makeKpi('frameTime');

    const graphWrap = document.createElement('div');
    graphWrap.className = 'tc-perf-graph-wrap';
    const canvas = document.createElement('canvas');
    canvas.className = 'tc-perf-graph';
    canvas.width = 236;
    canvas.height = 36;
    graphWrap.append(canvas);

    const rowsEl = document.createElement('div');
    rowsEl.className = 'tc-perf-rows';

    body.append(kpis, graphWrap, rowsEl);
    root.append(head, body);
    document.body.append(root);

    this.root = root;
    this.dotEl = dot;
    this.titleEl = title;
    this.collapseBtn = collapseBtn;
    this.canvas = canvas;
    this.rowsEl = rowsEl;
    this.frames = [];
    this.lastTick = performance.now();
    this.lastPaint = 0;

    const pollCache = () => {
      void getGlobalCacheStats().then(stats => {
        if (!stats.supported) {
          this.cacheSummary = perfCopy(this.lang).na;
          return;
        }
        const mb = typeof stats.usageBytes === 'number' && stats.usageBytes > 0
          ? ` · ${(stats.usageBytes / (1024 * 1024)).toFixed(1)} MB`
          : '';
        this.cacheSummary = `${stats.entries} 项${mb}`;
      });
    };
    pollCache();
    this.cachePollTimer = window.setInterval(pollCache, 4000);

    const loop = (now: number) => {
      if (!this.enabled) return;
      const dt = now - this.lastTick;
      this.lastTick = now;
      if (dt > 0 && dt < 500) {
        this.frames.push(dt);
        if (this.frames.length > 90) this.frames.shift();
      }
      if (now - this.lastPaint >= 250) {
        this.lastPaint = now;
        this.paint();
      }
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  private unmount(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.cachePollTimer) {
      clearInterval(this.cachePollTimer);
      this.cachePollTimer = 0;
    }
    this.root?.remove();
    this.root = undefined;
    this.frames = [];
  }

  private renderLabels(): void {
    if (!this.root) return;
    const c = perfCopy(this.lang);
    if (this.titleEl && !this.collapsed) this.titleEl.textContent = c.hudTitle;
    if (this.collapseBtn) this.collapseBtn.title = this.collapsed ? c.expand : c.collapse;
    this.root.querySelectorAll<HTMLElement>('[data-lbl]').forEach(el => {
      const k = el.dataset.lbl as 'fps' | 'low1' | 'frameTime';
      if (k in c) el.textContent = c[k];
    });
  }

  private paint(): void {
    if (!this.root || !this.fpsVal || !this.lowVal || !this.msVal || !this.rowsEl || !this.titleEl || !this.dotEl) {
      return;
    }
    const stats = computePerfStats(this.frames);
    const c = perfCopy(this.lang);
    const extra = this.provider();

    const tier = stats.fps >= 50 ? '' : stats.fps >= 30 ? 'warn' : 'bad';
    this.dotEl.className = `tc-perf-dot ${tier}`.trim();
    this.fpsVal.className = `tc-perf-kpi-val ${tier}`.trim();
    this.fpsVal.textContent = stats.fps ? String(stats.fps) : '--';
    this.lowVal.textContent = stats.low1Fps ? String(stats.low1Fps) : '--';
    this.msVal.textContent = stats.avgFrameMs ? `${stats.avgFrameMs}ms` : '--';
    this.titleEl.textContent = this.collapsed
      ? `${stats.fps || '--'} FPS · ${stats.avgFrameMs || '--'}ms`
      : c.hudTitle;

    if (!this.collapsed && this.canvas) {
      this.drawSparkline(this.canvas, stats.samples);
    }

    const mem = (performance as unknown as {memory?: ChromeMemory}).memory;
    const memText = mem
      ? `${Math.round(mem.usedJSHeapSize / (1024 * 1024))} / ${Math.round(mem.jsHeapSizeLimit / (1024 * 1024))} MB`
      : c.na;

    const rows: [string, string][] = [];
    if (extra.mode === 'player') {
      if (typeof extra.sceneObjects === 'number') rows.push([c.render, String(extra.sceneObjects)]);
      if (typeof extra.textures === 'number' || typeof extra.actors === 'number') {
        rows.push([c.textures, `${extra.textures ?? 0} / ${extra.actors ?? 0}`]);
      }
      if (typeof extra.loadMs === 'number' && extra.loadMs > 0) {
        rows.push([c.loadTime, `${(extra.loadMs / 1000).toFixed(2)}s`]);
      }
    }
    rows.push([c.memory, memText]);
    rows.push([c.cache, this.cacheSummary]);
    if (extra.locationLabel) rows.push([c.location, extra.locationLabel]);

    this.rowsEl.replaceChildren();
    for (const [k, v] of rows) {
      const kEl = document.createElement('span');
      kEl.className = 'tc-perf-k';
      kEl.textContent = k;
      const vEl = document.createElement('span');
      vEl.className = 'tc-perf-v';
      vEl.textContent = v;
      this.rowsEl.append(kEl, vEl);
    }
  }

  private drawSparkline(canvas: HTMLCanvasElement, samples: readonly number[]): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // 16.6ms (60fps) and 33.3ms (30fps) guide lines
    const maxScale = 42;
    const y60 = h - (16.67 / maxScale) * h;
    const y30 = h - (33.33 / maxScale) * h;
    ctx.strokeStyle = 'rgba(107, 184, 45, 0.28)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(0, y60);
    ctx.lineTo(w, y60);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(218, 134, 24, 0.25)';
    ctx.beginPath();
    ctx.moveTo(0, y30);
    ctx.lineTo(w, y30);
    ctx.stroke();
    ctx.setLineDash([]);

    if (samples.length < 2) return;
    const step = w / Math.max(1, samples.length - 1);
    ctx.beginPath();
    for (let i = 0; i < samples.length; i++) {
      const x = i * step;
      const clamped = Math.min(maxScale, samples[i]);
      const y = h - (clamped / maxScale) * (h - 4) - 2;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#5da924';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = 'rgba(123, 193, 53, 0.16)';
    ctx.fill();
  }
}
