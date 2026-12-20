/** Browser regression for an extracted theater pack. Run against the Vite site. */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const url = process.argv[2] ?? 'http://127.0.0.1:5194/trickcal/';
const output = resolve(process.argv[3] ?? 'output/playwright/theater');
await mkdir(output, {recursive: true});
const browser = await chromium.launch({channel: process.env.CHROME_CHANNEL || 'chrome'});
const page = await browser.newPage({viewport: {width: 1152, height: 768}, locale: 'zh-CN'});
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('response', r => {if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())});
const route = () => page.evaluate(() => window.__storyTheaterDebug().route);
const wait = async (view, scroller = true) => {
  await page.waitForFunction(([name, list]) => {
    const d = window.__storyTheaterDebug?.();
    return d?.route.view === name && (!list || d.scrollers.length);
  }, [view, scroller], {timeout: 18000});
};
async function shot(name, time = 650) {
  await page.waitForTimeout(time);
  await page.screenshot({path: resolve(output, name + '.png')});
  console.log(name, JSON.stringify(await route()));
}
async function click(x, y, view, scroller = true) {
  await page.mouse.click(x, y);
  await wait(view, scroller);
}
async function home() {
  await click(1110, 34, 'lobby', false);
  await page.waitForTimeout(1300);
}

try {
  await page.goto(url);
  await page.getByRole('button', {name: /暂用/}).click();
  await wait('lobby', false);
  await shot('lobby', 1700);
  const assetCheck = await page.evaluate(async () => {
    const p = await (await fetch('data/story-prefabs.json')).json();
    return {version:p.version, title:p.strings.Main_Ch01_Title,
      font: [...document.fonts].some(f => f.family === 'KN Bobohei' && f.status === 'loaded'),
      motion: p.layouts.windowepisodelist.animations?.map(a => a.clipName)};
  });
  assert.equal(assetCheck.version, 2);
  assert.equal(assetCheck.title, '抹上最少的果酱');
  assert(assetCheck.font);
  assert(assetCheck.motion.includes('Move_Next'));
  await click(173, 687, 'main-seasons');
  await shot('main-seasons', 550);
  await page.mouse.click(618, 383);
  await page.waitForFunction(() => window.__storyTheaterDebug().scrollers[0]?.offset > 1200, null, {timeout: 4000});
  await page.waitForTimeout(400);
  await click(371, 382, 'main-chapters');
  assert.equal((await route()).season, 2);
  await shot('season2');
  await click(41, 34, 'main-seasons');
  await page.waitForTimeout(600);
  await page.mouse.click(42, 380);
  await page.waitForFunction(() => window.__storyTheaterDebug().scrollers[0]?.offset === 0, null, {timeout:4000});
  await page.waitForTimeout(400);
  await click(370, 370, 'main-chapters');
  assert.equal((await route()).season, 1);
  await shot('main-chapters');
  await click(203, 362, 'episodes');
  await shot('episodes', 1450);
  assert.equal((await route()).chapterKey, '101:101001');
  await page.mouse.click(1105, 365);
  await page.waitForFunction(() => window.__storyTheaterDebug().route.chapterKey === '101:101002');
  await wait('episodes');
  await shot('next', 1050);
  await page.mouse.click(195, 662);
  const player = page.locator('iframe.player-frame');
  await player.waitFor({state: 'visible', timeout: 7000});
  assert(new URL(page.url()).searchParams.get('episode'));
  await page.frameLocator('iframe.player-frame').locator('canvas').first().waitFor({timeout:18000});
  await page.locator('.replay-bar .back').click({force:true});
  await wait('episodes');
  assert.equal((await route()).chapterKey, '101:101002');
  await home();
  await click(432, 674, 'heroes');
  await shot('heroes', 1400);
  await page.mouse.wheel(0, 490);
  await page.waitForFunction(() => window.__storyTheaterDebug().scrollers[0]?.offset > 300);
  await home();
  await click(692, 662, 'dimension');
  await shot('dimension', 1100);
  await home();
  await click(965, 650, 'replay');
  await shot('replay', 1200);
  await home();
  await click(167, 349, 'rerun-seasons', false);
  await shot('rerun-seasons', 1300);
  await click(586, 335, 'rerun');
  await shot('rerun');
  for (const asc of [false,true]) {
    await page.mouse.click(1098,600);
    await page.waitForFunction(a => {
      const d=window.__storyTheaterDebug();
      return d.rerun.ascending === a && d.route.rerunChapterKey === d.rerun.items[0] && d.scrollers.length > 0;
    },asc);
  }
  await page.mouse.click(352, 600);
  await page.waitForFunction(() => window.__storyTheaterDebug().route.rerunTab === 'mini');
  await wait('rerun');
  await shot('mini');
  await click(1007, 530, 'rerun-entry', false);
  await shot('mini-entry');
  await click(1070,695,'episodes');
  assert.match((await route()).chapterKey, /^108:/);
  await click(42, 33, 'rerun-entry', false);
  await page.waitForTimeout(480);
  await click(42, 33, 'rerun');
  await home();
  for (const [width,height] of [[960,720],[1280,720],[1600,720]]) {
    await page.setViewportSize({width, height});
    await shot('lobby-' + width, 1550);
    const state = await page.evaluate(() => {
      const d=window.__storyTheaterDebug();
      return [d.logicalW,d.logicalH];
    });
    assert(state[0] >= 2560 && state[1] >= 1600);
  }
  assert.deepEqual(errors, []);
  console.log('Theater checks passed');
} catch (error) {
  console.error(await route().catch(()=>null), errors);
  await page.screenshot({path:resolve(output,'failure.png')});
  throw error;
} finally {
  await browser.close();
}
