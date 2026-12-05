/** Browser acceptance for a running test-site build. No game/device interaction. */
import fs from 'node:fs';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {chromium} from 'playwright';
const {values}=parseArgs({options:{url:{type:'string'},report:{type:'string',default:'output/playwright/site-smoke.json'},channel:{type:'string',default:'chrome'}}});
if(!values.url)throw Error('Required: --url <site-base-url>');
const base=new URL(values.url.endsWith('/')?values.url:values.url+'/'),catalog=await (await fetch(new URL('data/test-catalog.json',base))).json();
const browser=await chromium.launch({channel:values.channel,headless:true,args:['--autoplay-policy=no-user-gesture-required']});
const errors=[],results=[];
const watch=page=>{page.on('pageerror',e=>errors.push(String(e)));page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());if(/\/(?:media|data)\//.test(new URL(r.url()).pathname)&&!new URL(r.url()).pathname.startsWith(base.pathname))errors.push('Outside base: '+r.url())})};
try{
 for(const [locale,expected] of [['ja-JP','ja'],['zh-TW','zh-TW'],['en-GB','en'],['zh-CN','zh-CN']]){
  const context=await browser.newContext({locale,viewport:{width:1440,height:900}}),page=await context.newPage();watch(page);
  await page.goto(base.href);await page.locator('.story-card').first().waitFor();
  if(await page.locator('html').getAttribute('lang')!==expected)throw Error('Browser locale mismatch: '+locale);
  if(await page.locator('.story-card').count()!==catalog.episodes.length)throw Error('Catalog omitted entries');
  await page.locator('input[type=search]').fill(String(catalog.episodes[0].uid));if(await page.locator('.story-card').count()!==1)throw Error('Search does not select exact UID');
  await page.locator('select[data-kind=ui]').selectOption('en');await page.reload();if(await page.locator('select[data-kind=ui]').inputValue()!=='en')throw Error('Manual choice not retained');
  if(locale==='ja-JP'){
   const [frame]=await Promise.all([page.waitForEvent('framenavigated',{predicate:f=>f.url().includes('player.html')}),page.locator('.story-card').first().click()]);await frame.waitForFunction(()=>window.storyteller?.diagnostics().ready,null,{timeout:90000});
   if(await frame.evaluate(()=>storyteller.diagnostics().languages.ui)!=='en')throw Error('Wrapper preference did not reach player');
   await frame.evaluate(()=>storyteller.changeLanguage({kind:'ui',value:'zh-TW'}));
   await page.locator('.replay-toolbar a').click();if(await page.locator('iframe').count())throw Error('Old player not disposed');
   await page.locator('.story-card:focus').waitFor();
   if(await page.locator('html').getAttribute('lang')!=='zh-TW')throw Error('Player manual choice not carried back');
   await page.goBack();await page.locator('iframe').waitFor();await page.goForward();await page.locator('iframe').waitFor({state:'detached'});
  }
  results.push({locale,wrapper:true});await context.close();
 }
 // Every category plus distinct CG/mind/branch presentation paths among admitted episodes.
 const selected=new Map(),features=new Set(),chapters=new Map();
 for(const entry of catalog.episodes){
  if(!chapters.has(entry.chapterUid))chapters.set(entry.chapterUid,await (await fetch(new URL('data/chapters/'+entry.chapterUid+'.json',base))).json());
  const ep=chapters.get(entry.chapterUid).episodes[entry.uid];
  if(!ep)throw Error('Admitted episode is absent from its chapter: '+entry.uid);
  const kinds=new Set(Object.values(ep.events).flatMap(e=>[e.CG?'cg':null,(e.Branchs??[]).some(v=>v>0)?'branch':null,e.HiddenEvent?'mind':null,e.TextType===6?'info':null].filter(Boolean)));
  if(!selected.has('category:'+entry.category)){selected.set('category:'+entry.category,{entry,ep});}
  for(const kind of kinds)if(!features.has(kind)){features.add(kind);selected.set(kind,{entry,ep});}
  if(selected.size>=16)break;
 }
 const unique=[...new Map([...selected.values()].map(v=>[v.entry.uid,v])).values()];
 for(const {entry,ep} of unique){
  const context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage();watch(page);const pair=entry.languages[0];
  const query=new URLSearchParams({episode:String(entry.uid),ui:pair.story,...pair,catalog:entry.catalog,manifest:entry.manifest,manual:''});
  await page.goto(new URL('player.html?'+query,base).href);await page.waitForFunction(()=>window.storyteller?.diagnostics().ready,null,{timeout:90000});
  const eventIds=new Set([Math.min(...Object.keys(ep.events).map(Number)),Math.max(...Object.keys(ep.events).map(Number))]);
  const seen=new Set();for(const e of Object.values(ep.events)){const f=ep.characters[e.Uid],signature=JSON.stringify([e.CGType,e.CG,e.TextType,(e.Branchs??[]).some(v=>v>0),Boolean(e.HiddenEvent),f?.Characters,f?.Motions,f?.Skins]);if(!seen.has(signature)){seen.add(signature);eventIds.add(e.Uid)}}
  for(const uid of eventIds){await page.evaluate(async uid=>{storyteller.seek(uid);await storyteller.scene.whenReady();for(let i=0;i<6;i++)storyteller.tick(1/30)},uid);}
  const diagnostics=await page.evaluate(()=>storyteller.diagnostics());
  const serialized=JSON.stringify(diagnostics);if(/缺少|missing[^"\s]*(?:animation|row|skin|texture|asset)|load-failed|texture-missing|animation-missing|加载失败|NaN/.test(serialized))throw Error('Runtime diagnostics '+entry.uid+': '+serialized);
  results.push({uid:entry.uid,category:entry.category,eventsChecked:eventIds.size});await context.close();console.log('Checked',entry.uid,eventIds.size,'states');
 }
 if(errors.length)throw Error([...new Set(errors)].join('\n'));
 const report={generatedAt:new Date().toISOString(),base:base.href,episodesListed:catalog.episodes.length,results,errors};fs.mkdirSync(path.dirname(values.report),{recursive:true});fs.writeFileSync(values.report,JSON.stringify(report,null,2));console.log('PASS',JSON.stringify({listed:catalog.episodes.length,sampled:unique.length,checks:results.length}));
}finally{await browser.close()}
