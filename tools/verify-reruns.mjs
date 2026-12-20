/** Exercise the whole local rerun catalogue, including story entry and round trips. */
import {chromium} from 'playwright';
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';

const url = process.argv[2] ?? 'http://127.0.0.1:5194/trickcal/';
const out = resolve(process.argv[3] ?? 'output/playwright/reruns');
await mkdir(out, {recursive:true});
const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL || 'chrome'});
const page = await browser.newPage({viewport:{width:1152,height:768}, locale:'zh-CN'});
const errors = [], results = [];
const completed = process.argv.includes('--completed');
await page.addInitScript(() => {
  const Audio = window.Audio;
  window.tracks = [];
  window.Audio = class extends Audio {
    constructor(url) {super(url); window.tracks.push(this);}
  };
});
const music = () => page.evaluate(() => window.tracks.filter(t => t.loop && !t.paused)
  .map(t => ({id:window.tracks.indexOf(t), src:decodeURI(new URL(t.src).pathname)})));
page.on('pageerror', e => errors.push(String(e)));
page.on('response', r => { if (r.status() >= 400) errors.push(r.status()+' '+r.url()); });
page.on('console', m => {if(m.text().includes('highlight unavailable')) errors.push(m.text());});
const state = () => page.evaluate(() => window.__storyTheaterDebug());
const go = async route => page.evaluate(r => window.__storyTheaterDebug().go(r), route);
const shot = async name => page.screenshot({path:resolve(out, name+'.jpg'), quality:87});
const wait = async (view, movie=false) => page.waitForFunction(([v,m]) => {
  const d=window.__storyTheaterDebug();
  return d.route.view === v && (!m || d.rerun?.movie) &&
    (v === 'rerun-entry' || d.scrollers.length > 0);
}, [view,movie], {timeout:16000});
async function click(x,y,view,movie=false) {
  await page.mouse.click(x,y);
  await wait(view,movie);
}
try {
  await page.goto(url);
  if (completed) {
    await page.evaluate(async () => {
      const {episodes}=await (await fetch('data/test-catalog.json')).json();
      localStorage.setItem('trickcal.story-directory.watched.v1',JSON.stringify(episodes.map(e=>e.uid)));
    });
    await page.reload();
  }
  await page.getByRole('button',{name:/暂用/}).click();
  await page.waitForFunction(()=>window.__storyTheaterDebug?.()?.hasStoryMenu);
  await page.waitForTimeout(1000);
  const data = await page.evaluate(async () => {
    const prefabs=await (await fetch('data/story-prefabs.json')).json();
    const list=await (await fetch('data/test-catalog.json')).json();
    const ui=await (await fetch('data/story-ui.json')).json();
    return {ui:ui.chapters,art:prefabs.reruns,rows:list.episodes.filter(e=>[107,108].includes(+e.category))};
  });
  const visited = new Set();
  for (const tab of ['theme','mini','eternal','archive']) {
    const official = tab !== 'archive';
    await go({view:'rerun',rerunTab:tab});
    const items=(await state()).rerun.items;
    const expected=Object.entries(data.art).filter(([,a])=>a.season && a.tab===tab).sort((a,b)=>a[1].order-b[1].order);
    if (official) assert.deepEqual(items.map(k=>k.split(':')[1]),expected.map(([k])=>k));
    for (const key of items) {
      const id=key.split(':')[1];
      const art=data.art[id];
      const opening=official && !completed && !!art.openingKey;
      const animated=Boolean(opening ? art.openingMovie : art.movie);
      const expectedMusic=opening && art.openingBgm || art.bgm;
      const rows=data.rows.filter(e=>e.chapterUid==id);
      assert(rows.length);
      assert(!visited.has(key));
      visited.add(key);
      await go({view:'rerun',rerunTab:tab,rerunChapterKey:key});
      await wait('rerun',animated);
      await page.waitForTimeout(330);
      const d=await state();
      assert.equal(d.route.rerunChapterKey,key);
      if (!official) assert(data.art[id]?.background || data.art[id]?.banner || data.ui[id]?.coverUrl, key + ' missing preview');
      if(official) {
        if (animated) assert(d.rerun.movie);
        else if (opening) assert.equal(d.rerun.opening,art.openingKey);
        else assert(art.background);
        assert(d.rerun.performer);
        assert.equal(d.rerun.performer,data.art[id].skin);
        for (const k of ['title','banner','logo','description']) assert(data.art[id][k],key+' '+k);
      }
      const track=await music();
      assert.equal(track.length,1,key+' playing tracks');
      assert(track[0].src.endsWith(expectedMusic),key+' '+JSON.stringify(track));
      await shot(tab+'-'+id);
      if (id==='107012' && !completed) {
        const clip={x:465,y:160,width:530,height:177};
        const first=await page.screenshot({clip});
        await page.waitForTimeout(920);
        assert(!first.equals(await page.screenshot({clip})),'frozen CG');
        await shot('praise-b');
      }
      if(official) {
        await click(1000,526,'rerun-entry',animated);
        assert.equal((await state()).route.rerunChapterKey,key);
        await page.waitForTimeout(220);
        await shot('entry-'+id);
        await click(1072,696,'episodes');
      } else await click(1000,526,'episodes');
      const tickets=await state();
      assert.deepEqual(await music(),track,key+' music changed');
      assert.equal(tickets.route.chapterKey,key);
      assert.equal(tickets.activeSlots,rows.length);
      if(official){
        await click(40,32,'rerun-entry',animated);
        await page.waitForTimeout(120);
      }
      await click(40,32,'rerun',animated);
      assert.equal((await state()).route.rerunChapterKey,key);
      assert.deepEqual(await music(),track,key+' restarted');
      results.push({key,tab,bgm:expectedMusic,opening:d.rerun.opening,title:rows[0].chapterTitle,tickets:rows.length,movie:d.rerun.movie,skin:d.rerun.performer});
      console.log(key, rows.length);
    }
  }
  assert.equal(visited.size,new Set(data.rows.map(e=>e.chapterUid)).size);
  assert.equal(results.reduce((n,r)=>n+r.tickets,0),data.rows.length);
  await go({view:'rerun',rerunTab:'eternal',rerunChapterKey:'107:107012'});
  await wait('rerun',completed);
  await page.waitForTimeout(250);
  await page.mouse.click(613,130);
  assert.equal((await state()).rerun.recommended,false);
  await page.waitForTimeout(250);
  await page.mouse.click(1115,130);
  assert.equal((await state()).rerun.recommended,true);
  await page.waitForTimeout(250);
  await page.mouse.click(886,130);
  await page.waitForFunction(()=>window.__storyTheaterDebug().route.rerunChapterKey === '107:107008');
  await wait('rerun',completed);
  await page.waitForTimeout(220);
  await page.mouse.click(125,604);
  await page.waitForFunction(()=>window.__storyTheaterDebug().route.rerunTab==='theme');
  await wait('rerun',completed);
  await page.mouse.move(760,692);
  await page.mouse.wheel(0,660);
  await page.waitForFunction(()=>window.__storyTheaterDebug().scrollers[0]?.offset>400);
  await page.setViewportSize({width:2560,height:1232});
  await page.waitForTimeout(1500);
  await wait('rerun',completed);
  await shot('wide');
  await page.mouse.click(2467,949);
  await page.waitForFunction(()=>!window.__storyTheaterDebug().rerun.ascending);
  await wait('rerun',completed);
  assert.equal((await state()).route.rerunChapterKey,'107:107004');
  await page.waitForTimeout(250);
  await page.mouse.click(620,1095);
  await page.waitForFunction(()=>window.__storyTheaterDebug().route.rerunChapterKey==='107:107040');
  await wait('rerun',completed);
  await shot('wide-selected');
  assert.deepEqual(errors,[]);
  console.log('Checked',results.length,'chapters and',data.rows.length,'tickets');
} catch(e) {
  console.log('FAILED',JSON.stringify(await state().then(d=>d.route).catch(()=>null)),errors.slice(0,3));
  await shot('failure').catch(()=>{});
  throw e;
} finally {
  await writeFile(resolve(out,'checks.json'),JSON.stringify({results,errors},null,2));
  await browser.close();
}
