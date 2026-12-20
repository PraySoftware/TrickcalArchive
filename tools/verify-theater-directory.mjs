import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const url=process.argv[2] ?? 'http://127.0.0.1:5194/trickcal/';
const out=resolve(process.argv[3] ?? 'output/playwright/directory');
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL || 'chrome'});
const page=await browser.newPage({viewport:{width:1152,height:768},locale:'zh-CN'});
const errors=[], results=[], groups=[];
page.on('pageerror', e=>errors.push(String(e)));
page.on('response', r=>{if(r.status()>=400) errors.push(r.status()+' '+r.url());});
const go=route=>page.evaluate(r=>window.__storyTheaterDebug().go(r),route);
const state=()=>page.evaluate(()=>window.__storyTheaterDebug());
const shot=name=>page.screenshot({path:resolve(out,name+'.jpg'),quality:91});
const routes=[
  {view:'main-chapters',season:1}, {view:'main-chapters',season:2},
  {view:'dimension'}, ...[0,1,2].map(replayTab=>({view:'replay',replayTab})), {view:'heroes'},
];
try {
  await page.goto(url);
  await page.getByRole('button',{name:/暂用/}).click();
  await page.waitForFunction(()=>window.__storyTheaterDebug?.()?.hasStoryMenu);
  const expected=await page.evaluate(async()=> (await (await fetch('data/test-catalog.json')).json())
    .episodes.filter(ep=>![107,108].includes(+ep.category)).map(ep=>ep.uid));
  await page.waitForTimeout(1350);
  await shot('lobby');
  await go({view:'main-seasons'});
  await page.waitForTimeout(1450);
  await shot('seasons');
  for(const route of routes) {
    const {view,season,replayTab}=route;
    const name=view+(season??replayTab??'');
    await go(route);
    await page.waitForTimeout(1750);
    const d=await state();
    assert(d.items.length,name);
    await shot(name);
    if(season) {
      const sample=async()=>Promise.all([0,1,2].map(i=>page.screenshot({
        clip:{x:112+i*368,y:279,width:234,height:211}})));
      const first=season===1 && await sample();
      await page.waitForTimeout(920);
      const second=season===1 && await sample();
      await shot(name+'-b');
      const later=await state();
      for(const [i,poster] of d.posters.entries()) assert(later.posters[i].time>poster.time,poster.id);
      if(first) for(let i=0;i<3;i++) assert(!first[i].equals(second[i]),'frozen image '+i);
      if(season===1) {
        await page.mouse.move(650,405);
        for(let i=0;i<3;i++) {
          await page.mouse.wheel(0,970);
          await page.waitForTimeout(700);
          await shot('scroll'+i);
        }
      }
    }
    groups.push({name,count:d.items.length,posters:d.posters.map(p=>p.id),
      tickets:d.items.reduce((n,x)=>n+x.tickets.length,0)});
    console.log(name,d.items.length,d.posters.length);
    for(const [i,item] of d.items.entries()) {
      if(!item.image) errors.push('missing cover '+item.id);
      await go({view:'episodes',chapterKey:item.id,backView:view,season,replayTab});
      const tickets=await state();
      if(tickets.route.chapterKey!==item.id || tickets.activeSlots!==item.tickets.length)
        errors.push([item.id,tickets.route.chapterKey,tickets.activeSlots,item.tickets.length]);
      if(i===0) {
        await page.waitForTimeout(1180);
        await shot(name+'-tickets');
      }
      results.push({name,...item});
    }
  }
  const found=results.flatMap(r=>r.tickets);
  const missing=expected.filter(x=>!found.includes(x));
  if(missing.length) errors.push({missing});
  assert.deepEqual(errors,[]);
  assert.deepEqual(found.sort(),expected.sort());
  console.log('Checked',results.length,'groups and',found.length,'tickets');
} finally {
  await writeFile(resolve(out,'checks.json'),JSON.stringify({groups,results,errors},null,2));
  await browser.close();
}

