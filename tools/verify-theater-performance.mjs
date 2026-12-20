/** Measure real taps in a fresh Chrome profile. Pass a Vite URL and an output directory. */
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const url = process.argv[2] ?? 'http://127.0.0.1:5194/trickcal/';
const out = resolve(process.argv[3] ?? 'output/playwright/theater-perf');
await mkdir(out,{recursive:true});
const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL || 'chrome'});
const results = [], errors = [];
async function open(serviceWorkers = "allow") {
  const page = await browser.newPage({serviceWorkers,viewport:{width:1152,height:768},locale:'zh-CN'});
  page.on('pageerror', e=>errors.push(String(e)));
  page.on('response', r=>{if(r.status()>=400) errors.push([r.status(),r.url()]);});
  await page.goto(url);
  await page.getByRole('button',{name:/暂用/}).click();
  await page.waitForFunction(()=>window.__storyTheaterDebug?.()?.hasStoryMenu);
  await page.waitForTimeout(1350);
  return page;
}
const ready = (page, view) => page.waitForFunction(v=>{
  const d=window.__storyTheaterDebug();
  return d.route.view===v && !d.busy && (v==='lobby' || d.scrollers.length);
},view,{timeout:12000});
const shot = (page,name) => page.screenshot({path:resolve(out,name+'.jpg'),quality:90});
try {
  const page=await open();
  await page.evaluate(()=>{
    window.samples=[];
    document.addEventListener('pointerup',()=>{window.start=performance.now();},true);
  });
  for(const [name,x,y,view] of [
    ['seasons',173,687,'main-seasons'],['chapters',375,364,'main-chapters'],
    ['tickets',203,362,'episodes'],['back',41,34,'main-chapters'],
    ['return',41,34,'main-seasons'],['warm',375,364,'main-chapters'],
    ['lobby',1110,34,'lobby'],['heroes',432,677,'heroes']
  ]) {
    await page.evaluate(target=>{
      window.start=0;
      window.samples=[];
      window.readyMs=null;
      let last=0;
      function tick(){
        const now=performance.now();
        if(window.start){
          const state=window.__storyTheaterDebug();
          window.samples.push(now-(last||window.start));
          if(state.route.view===target && !state.busy && window.readyMs===null) window.readyMs=now-window.start;
          if(now>=window.start+1350)return;
        }
        last=now;
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    },view);
    await page.mouse.click(x,y);
    await ready(page,view);
    await page.waitForTimeout(1400);
    const metrics=await page.evaluate(()=>{
      const values=window.samples.sort((a,b)=>a-b);
      const pct=q=>Math.round(values[Math.ceil(values.length*q)-1]*10)/10;
      return {toFrame:Math.round(window.readyMs),median:pct(.5),p95:pct(.95),max:pct(1),
        over50:values.filter(v=>v>50).length};
    });
    results.push({name,...metrics});
    console.log(name, JSON.stringify(metrics));
    await shot(page,name);
    if(name==='chapters'){
      const posters=await page.evaluate(()=>window.__storyTheaterDebug().posters);
      assert(posters.length>=3 && posters.some(p=>p.visible));
      assert(posters.every(p=>p.time>0));
    }
  }
  await page.close();
  // Hold a poster request, cancel with Back and verify it cannot cover the new page.
  const slow=await open("block");
  let release;
  const held=new Promise(resolve=>{release=resolve;});
  let intercepted=false;
  await slow.route(/\/posters\/chapter_1\//i,async route=>{
    intercepted=true;
    await held;
    await route.continue();
  });
  await slow.mouse.click(173,687);
  await ready(slow,'main-seasons');
  await slow.mouse.click(375,364);
  const indicator=slow.locator('.theater-status');
  await indicator.waitFor({state:'visible',timeout:3000});
  assert.match(await indicator.innerText(),/加载/);
  await slow.waitForTimeout(280);
  assert(intercepted,'Chapter 1 request was not intercepted');
  assert(await indicator.isVisible());
  assert(await slow.evaluate(()=>window.__storyTheaterDebug().busy));
  await shot(slow,'loading');
  await slow.mouse.click(41,34);
  await ready(slow,'main-seasons');
  assert(!await indicator.isVisible());
  release();
  await slow.waitForTimeout(600);
  assert.equal(await slow.evaluate(()=>window.__storyTheaterDebug().route.view),'main-seasons');
  await slow.mouse.click(375,364);
  await ready(slow,'main-chapters');
  await slow.waitForTimeout(700);
  await slow.mouse.move(900,370);
  await slow.mouse.down();
  for(let i=1;i<=12;i++) await slow.mouse.move(900-52*i,370);
  await slow.mouse.up();
  await slow.waitForFunction(()=>window.__storyTheaterDebug().scrollers[0]?.offset>800);
  await slow.waitForTimeout(850);
  const moved=await slow.evaluate(()=>window.__storyTheaterDebug());
  assert.equal(moved.route.view,'main-chapters');
  assert(moved.posters.some(p=>p.visible));
  assert(!await indicator.isVisible());
  await shot(slow,'drag');
  for (let i=0;i<3;i++) {
    await slow.mouse.click(41,34);
    await ready(slow,'main-seasons');
    await slow.mouse.click(375,364);
    await ready(slow,'main-chapters');
    assert(await slow.evaluate(()=>window.__storyTheaterDebug().scrollers[0].offset>800));
  }
  await slow.waitForTimeout(400);
  assert(!await indicator.isVisible());
  assert.deepEqual(errors,[]);
  console.log('Slow request / cancellation / drag / rapid re-entry passed');
} finally {
  await writeFile(resolve(out,'timings.json'),JSON.stringify({results,errors},null,2));
  await browser.close();
}

