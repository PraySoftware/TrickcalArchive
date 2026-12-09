#!/usr/bin/env node
/**
 * Golden Visual & Behavior Fidelity Regression Gate.
 * Usage:
 *   node tools/verify-golden-fidelity.mjs --pack <resource-pack-dir> --url http://127.0.0.1:5194/trickcal/ [--out <screenshots-dir>]
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const arg = (flag, fallback) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const packRoot = arg('--pack', process.env.TRICKCAL_RESOURCE_ROOT || 'E:/Project/TrickcalStoryteller-runtime-resources');
const baseUrl = arg('--url', 'http://127.0.0.1:5194/trickcal/').replace(/\/?$/, '/');
const outDir = arg('--out', '');

const catalogPath = path.join(packRoot, 'data/test-catalog.json');
if (!fs.existsSync(catalogPath)) {
  console.error('Missing test-catalog.json at', catalogPath);
  process.exit(2);
}
const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
if (outDir) fs.mkdirSync(outDir, { recursive: true });

async function openEvent(browser, epUid, eventUid, tickSeconds = 0.5, vp = { width: 1440, height: 810 }) {
  const entry = catalog.episodes.find(e => Number(e.uid) === epUid);
  assert.ok(entry, `Episode ${epUid} must exist in test-catalog.json`);
  const page = await browser.newPage({ viewport: vp });
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
  const query = new URLSearchParams({
    episode: String(epUid),
    event: String(eventUid),
    catalog: entry.catalog,
    manifest: entry.manifest,
    ui: 'zh-CN',
    story: 'zh-CN',
    voice: entry.languages[0].voice,
  });
  await page.goto(`${baseUrl}player.html?${query}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.storyteller?.diagnostics().ready, { timeout: 90000 });
  await page.evaluate(async (sec) => {
    const w = window.storyteller;
    w.setManual(true);
    w.player.setAuto(false);
    await w.scene.whenReady();
    if (sec > 0) {
      const steps = Math.max(1, Math.round(sec / 0.05));
      for (let i = 0; i < steps; i++) w.tick(sec / steps);
    }
    w.app.render();
  }, tickSeconds);
  return { page, errors };
}

async function sampleCanvasRegionLuminance(page, xRatio, yRatio, wRatio, hRatio) {
  return page.evaluate(({ xRatio, yRatio, wRatio, hRatio }) => {
    const wObj = window.storyteller;
    if (wObj?.app) wObj.app.render();
    const src = document.querySelector('canvas');
    if (!src) return { maxLuma: 0, brightRatio: 0, avgLuma: 0 };
    const w = src.width, h = src.height;
    const rx = Math.floor(w * xRatio), ry = Math.floor(h * yRatio);
    const rw = Math.max(1, Math.floor(w * wRatio)), rh = Math.max(1, Math.floor(h * hRatio));
    const tmp = document.createElement('canvas');
    tmp.width = rw; tmp.height = rh;
    const ctx = tmp.getContext('2d');
    ctx.drawImage(src, rx, ry, rw, rh, 0, 0, rw, rh);
    const data = ctx.getImageData(0, 0, rw, rh).data;
    let maxLuma = 0, sum = 0, bright = 0;
    const count = rw * rh;
    for (let i = 0; i < data.length; i += 4) {
      const luma = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      if (luma > maxLuma) maxLuma = luma;
      sum += luma;
      if (luma >= 180) bright++;
    }
    return { maxLuma: Math.round(maxLuma), brightRatio: +(bright / count).toFixed(4), avgLuma: Math.round(sum / count) };
  }, { xRatio, yRatio, wRatio, hRatio });
}

const results = [];
const record = (name, detail) => {
  results.push({ name, pass: true, detail });
  console.log(`PASS [${name}]`, JSON.stringify(detail));
};

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required'],
});

try {
  // 1. Speed lines (Cartoon_Focus_1, Cartoon_Focus_Filter_1, Cartoon_Focus_3 + TextType=3 contrast)
  {
    const { page, errors } = await openEvent(browser, 101007004, 80, 0.15, { width: 1500, height: 1000 });
    const diag = await page.evaluate(() => window.storyteller.diagnostics());
    assert.deepEqual(errors, [], 'Focus_1 console/page errors');
    assert.deepEqual(diag.effects, [], 'Focus_1 effect diagnostics');
    const center = await sampleCanvasRegionLuminance(page, 0.4, 0.4, 0.2, 0.2);
    assert.ok(center.brightRatio < 0.85, `Focus_1 center must stay clear, got brightRatio=${center.brightRatio}`);
    if (outDir) await page.screenshot({ path: path.join(outDir, 'focus1.png') });
    await page.close();
    record('focus-1-stretched-billboard', { center });
  }
  {
    const { page, errors } = await openEvent(browser, 101001002, 520, 3.5);
    const diag = await page.evaluate(() => window.storyteller.diagnostics());
    assert.deepEqual(errors, [], 'Focus_Filter_1 errors');
    assert.deepEqual(diag.filters, [], 'Focus_Filter_1 filter diagnostics');
    if (outDir) await page.screenshot({ path: path.join(outDir, 'focus_filter1.png') });
    await page.close();
    record('focus-filter-1-delayed', { ok: true });
  }
  {
    const { page, errors } = await openEvent(browser, 101006009, 40, 0.8);
    const diag = await page.evaluate(() => window.storyteller.diagnostics());
    assert.deepEqual(errors, [], 'Focus_3 + NarrationText errors');
    assert.deepEqual(diag.effects, [], 'Focus_3 effect diagnostics');
    const box = await sampleCanvasRegionLuminance(page, 0.30, 0.78, 0.40, 0.16);
    assert.ok(box.maxLuma >= 180, `TextType=3 NarrationText must render light #d4d4d4 glyphs on dark bar, got maxLuma=${box.maxLuma}`);
    if (outDir) await page.screenshot({ path: path.join(outDir, 'focus3_narration.png') });
    await page.close();
    record('focus-3-and-narration-contrast', { box });
  }

  // 2. Native TMP text types (AnimeText 13, FullScreenText 15, NormalText 1, Mind)
  for (const [label, ep, uid] of [
    ['text-tt13-anime', 101001001, 130],
    ['text-tt15-fullscreen', 101001002, 230],
    ['text-tt1-normal', 101001003, 40],
    ['text-mind-inner', 101001003, 570],
  ]) {
    const { page, errors } = await openEvent(browser, ep, uid, 1.0);
    const diag = await page.evaluate(() => window.storyteller.diagnostics());
    assert.deepEqual(errors, [], `${label} errors`);
    if (outDir) await page.screenshot({ path: path.join(outDir, `${label}.png`) });
    await page.close();
    record(label, { event: diag.event, activeAudio: diag.activeAudio });
  }

  // 3. Dialogue bubble shake frequency (BubbleMove=3 ~12Hz, BubbleMove=4 0.3s one-shot)
  {
    const { page, errors } = await openEvent(browser, 101001001, 50, 0);
    const bm3 = await page.evaluate(() => {
      const s = window.storyteller, bm = s.scene.bubbleMotion;
      if (!bm) return null;
      const baseX = bm.x, baseY = bm.y;
      let flipsX = 0, prevSign = 0, prevDx = bm.node.x - baseX, maxMag = 0;
      for (let i = 1; i <= 50; i++) {
        s.tick(0.02);
        const dx = bm.node.x - baseX, dy = bm.node.y - baseY;
        const sign = Math.sign(dx - prevDx);
        if (sign !== 0 && prevSign !== 0 && sign !== prevSign) flipsX++;
        if (sign !== 0) prevSign = sign;
        prevDx = dx;
        maxMag = Math.max(maxMag, Math.hypot(dx, dy));
      }
      return { kind: bm.kind, flipsX, maxMag: +maxMag.toFixed(2) };
    });
    assert.deepEqual(errors, []);
    assert.ok(bm3 && bm3.kind === 3 && bm3.flipsX >= 8 && bm3.flipsX <= 16 && bm3.maxMag <= 11, `Bad BubbleMove=3: ${JSON.stringify(bm3)}`);

    const bm4 = await page.evaluate(async () => {
      const s = window.storyteller;
      s.seek(1030);
      await s.scene.whenReady();
      const bm = s.scene.bubbleMotion;
      if (!bm) return null;
      const baseX = bm.x, baseY = bm.y;
      let peak = 0;
      for (let i = 1; i <= 15; i++) { s.tick(0.02); peak = Math.max(peak, Math.hypot(bm.node.x - baseX, bm.node.y - baseY)); }
      s.tick(0.1);
      return { kind: bm.kind, peak: +peak.toFixed(2), endDx: +(bm.node.x - baseX).toFixed(2), endDy: +(bm.node.y - baseY).toFixed(2) };
    });
    assert.ok(bm4 && bm4.kind === 4 && bm4.peak >= 7 && bm4.endDx === 0 && bm4.endDy === 0, `Bad BubbleMove=4: ${JSON.stringify(bm4)}`);
    await page.close();
    record('bubble-shake-frequency', { bm3, bm4 });
  }

  // 4. UI SFX zero-network / zero-blob caching + Popup Type5 scale protection
  {
    const { page, errors } = await openEvent(browser, 101001001, 130, 0.5);
    await page.evaluate(() => window.storyteller.setManual(false));
    await page.waitForTimeout(250);

    const requests = [];
    const onReq = req => requests.push({ url: req.url(), type: req.resourceType() });
    page.on('request', onReq);
    const beforePerf = await page.evaluate(() => performance.getEntriesByType('resource').length);
    for (let i = 0; i < 6; i++) {
      await page.mouse.click(1380, 50);
      await page.waitForTimeout(80);
    }
    await page.evaluate(async () => {
      for (let r = 0; r < 4; r++) {
        for (const k of ['SFX_Common_ButtonDown', 'SFX_Common_ButtonUp', 'SFX_Common_PopupOpen', 'SFX_Common_PopupClose']) {
          window.storyteller.uiAudio.unlock();
          window.storyteller.uiAudio.playCue(k, 'sfx');
        }
      }
      await new Promise(res => setTimeout(res, 200));
    });
    page.off('request', onReq);
    const perfCheck = await page.evaluate((before) => {
      const added = performance.getEntriesByType('resource').slice(before).map(e => e.name);
      return {
        audioOrBlob: added.filter(u => /^blob:|media\/audio|\.(wav|ogg|mp3)/i.test(u)),
        uiAudioDiagnostics: window.storyteller.diagnostics().uiAudio,
      };
    }, beforePerf);
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, [], 'Repeated UI SFX must trigger 0 network requests');
    assert.deepEqual(perfCheck.audioOrBlob, [], 'Repeated UI SFX must trigger 0 blob/audio resource entries');
    assert.deepEqual(perfCheck.uiAudioDiagnostics, [], 'uiAudio must have 0 diagnostics');

    // Verify Popup Type5 scale protection on settings popup
    const popupScale = await page.evaluate(async () => {
      const w = window.storyteller;
      w.setManual(true);
      await w.popups.show('settings', {
        volumes: { master: 1, bgm: 1, voice: 1, sfx: 1, video: 1 },
        speed: 1, changeSpeed: 1, automaticChoice: false,
        languages: { ui: 'zh-CN', story: 'zh-CN', voice: 'kor' },
      });
      const root = w.popups.current?.getNode('PopupDialogueSetting');
      const scaleBeforeResize = root?.scale.x ?? -1;
      w.popups.current?.resize(1440, 810);
      const scaleAfterResize = root?.scale.x ?? -1;
      w.popups.close();
      return { scaleBeforeResize, scaleAfterResize };
    });
    assert.ok(Math.abs(popupScale.scaleBeforeResize - 0.01) < 1e-4, `Settings Type5 must start at 0.01, got ${popupScale.scaleBeforeResize}`);
    assert.ok(Math.abs(popupScale.scaleAfterResize - 0.01) < 1e-4, `Settings Type5 scale must stay 0.01 across async resize, got ${popupScale.scaleAfterResize}`);
    await page.close();
    record('ui-sfx-zero-network-and-popup-scale-guard', { requests: requests.length, popupScale });
  }

  // 5. Representative combat, trail, shader, and sunbeam effects
  for (const [label, ep, uid, tick] of [
    ['fx-rude-roar', 101001004, 525, 0.35],
    ['fx-explosion-1', 101001006, 340, 0.35],
    ['fx-kommy-waterfall', 101005004, 1350, 1.25],
    ['fx-naia-splash', 101006004, 340, 0.35],
    ['fx-augment-29-subemitter', 101005005, 340, 0.45],
    ['filter-oldfilm-1', 101001005, 700, 0.6],
    ['filter-confetti-trail', 101007002, 1160, 1.2],
    ['filter-sunny-2-l', 101006010, 960, 1.0],
  ]) {
    const { page, errors } = await openEvent(browser, ep, uid, tick);
    const diag = await page.evaluate(() => window.storyteller.diagnostics());
    assert.deepEqual(errors, [], `${label} errors`);
    assert.deepEqual(diag.effects, [], `${label} effect diagnostics`);
    assert.deepEqual(diag.filters, [], `${label} filter diagnostics`);
    await page.close();
    record(label, { ok: true });
  }
} finally {
  await browser.close();
}

console.log(`GOLDEN_FIDELITY_PASS (${results.length}/${results.length} checks passed)`);
