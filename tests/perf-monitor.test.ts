import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PERF_PANEL_STORAGE_KEY,
  computePerfStats,
  readPerfPanelEnabled,
  savePerfPanelEnabled,
} from '../src/engine/perf-monitor.ts';
import {PERF_OPTION_ROOT, withPerfSettings} from '../src/ui/perf-layout.ts';
import type {UILayout} from '../src/ui/prefab.ts';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

test('performance panel defaults to off and persists toggle cleanly', () => {
  const store = memoryStorage();
  assert.equal(readPerfPanelEnabled(store), false);
  savePerfPanelEnabled(true, store);
  assert.equal(store.getItem(PERF_PANEL_STORAGE_KEY), '1');
  assert.equal(readPerfPanelEnabled(store), true);
  savePerfPanelEnabled(false, store);
  assert.equal(readPerfPanelEnabled(store), false);
});

test('computePerfStats calculates stable FPS, 1% low, and avg frame ms', () => {
  const frames = [...Array(57).fill(16.67), 33.33, 33.33, 50.0];
  const stats = computePerfStats(frames);
  assert.ok(stats.fps >= 52 && stats.fps <= 60, `unexpected fps: ${stats.fps}`);
  assert.ok(stats.low1Fps >= 20 && stats.low1Fps <= 32, `unexpected low1Fps: ${stats.low1Fps}`);
  assert.equal(stats.maxFrameMs, 50);
  assert.equal(stats.samples.length, 60);
});

test('withPerfSettings clones EpisodeAnother inside ModeOptionGroup without mutating source', () => {
  const source: UILayout = {
    source: 'test',
    nodes: [
      {
        path: 'PopupDialogueSetting/ContentsGroup/ModeOptionGroup',
        active: true,
        gameObjectId: 'go-mode',
        components: ['tf-mode'],
        transform: {m_Children: [{m_FileID: 0, m_PathID: 'tf-ep'}]},
      },
      {
        path: 'PopupDialogueSetting/ContentsGroup/ModeOptionGroup/EpisodeAnother',
        active: true,
        gameObjectId: 'go-ep',
        components: ['tf-ep'],
        transform: {m_Father: {m_FileID: 0, m_PathID: 'tf-mode'}, m_Children: []},
      },
      {
        path: 'PopupDialogueSetting/ContentsGroup/ModeOptionGroup/EpisodeAnother/ModeBtn0',
        active: true,
        gameObjectId: 'go-b0',
        components: ['tf-b0'],
        transform: {m_Father: {m_FileID: 0, m_PathID: 'tf-ep'}, m_Children: []},
      },
    ],
    images: [
      {
        path: 'PopupDialogueSetting/ContentsGroup/ModeOptionGroup/EpisodeAnother/ModeBtn0',
        spriteKey: 'btn-sprite',
        image: {m_Color: {r: 1, g: 1, b: 1, a: 1}, m_Type: 1},
      },
    ],
    texts: [
      {
        path: 'PopupDialogueSetting/ContentsGroup/ModeOptionGroup/EpisodeAnother/Header/Text',
        style: {m_text: 'Mode'},
      },
    ],
    components: [],
  };

  const extended = withPerfSettings(source);
  assert.equal(source.nodes.some(n => n.path === PERF_OPTION_ROOT), false);
  assert.equal(extended.nodes.some(n => n.path === PERF_OPTION_ROOT), true);
  assert.equal(extended.nodes.some(n => n.path === PERF_OPTION_ROOT + '/ModeBtn0'), true);
  assert.equal(extended.images.some(i => i.path === PERF_OPTION_ROOT + '/ModeBtn0'), true);
  assert.equal(extended.texts.some(t => t.path === PERF_OPTION_ROOT + '/Header/Text'), true);
});
