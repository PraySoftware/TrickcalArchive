/** Browser acceptance for a running test-site build. No game/device interaction. */
import fs from 'node:fs';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {chromium} from 'playwright';
const {values}=parseArgs({options:{url:{type:'string'},report:{type:'string',default:'output/playwright/site-smoke.json'},channel:{type:'string',default:'chrome'},pack:{type:'string'},'ready-timeout-ms':{type:'string'}}});
if(!values.url)throw Error('Required: --url <site-base-url>');
const readyTimeout=Number(values['ready-timeout-ms']??90000);if(!Number.isInteger(readyTimeout)||readyTimeout<1000||readyTimeout>600000)throw Error('Invalid readiness deadline');
async function waitReady(frame){try{await frame.waitForFunction(()=>window.storyteller?.diagnostics().ready,null,{timeout:readyTimeout})}catch(error){console.error('Readiness failure',JSON.stringify(await frame.evaluate(()=>({loading:window.storyLoading?.snapshot(),text:document.body.innerText.slice(0,500)}))));throw error}}
const base=new URL(values.url.endsWith('/')?values.url:values.url+'/'),catalog=await (await fetch(new URL('data/test-catalog.json',base))).json();
if(values.pack&&JSON.stringify(JSON.parse(fs.readFileSync(path.join(values.pack,'data/test-catalog.json'),'utf8')))!==JSON.stringify(catalog))throw Error('Verified selection pack differs from deployed catalog');
const browser=await chromium.launch({channel:values.channel,headless:true,args:['--autoplay-policy=no-user-gesture-required']});
const errors=[],results=[],mediaRequestTimes=[],startedAt=Date.now();
const watch=page=>{page.on('request',request=>{if(new URL(request.url()).pathname.startsWith(base.pathname+'media/'))mediaRequestTimes.push(Date.now());});page.on('pageerror',e=>errors.push(String(e)));page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());if(/\/(?:media|data)\//.test(new URL(r.url()).pathname)&&!new URL(r.url()).pathname.startsWith(base.pathname))errors.push('Outside base: '+r.url())})};
try{
 for(const [locale,expected] of [['ja-JP','ja'],['zh-TW','zh-TW'],['en-GB','en'],['zh-CN','zh-CN']]){
  console.log('Checking locale',locale);
  const context=await browser.newContext({locale,viewport:{width:1440,height:900}}),page=await context.newPage();watch(page);
  await page.goto(base.href);await page.locator('.story-card').first().waitFor();
  if(await page.locator('html').getAttribute('lang')!==expected)throw Error('Browser locale mismatch: '+locale);
  const tabTotal=await page.locator('.cat-tab-count').evaluateAll(els=>els.reduce((sum,el)=>sum+Number(el.textContent||0),0));
  if(tabTotal!==catalog.episodes.length||await page.locator('.story-card').count()===0)throw Error('Catalog omitted entries');
  await page.locator('input[type=search]').fill(String(catalog.episodes[0].uid));if(await page.locator('.story-card').count()!==1)throw Error('Search does not select exact UID');
  await page.locator('select[data-kind=ui]').selectOption('en');await page.reload();if(await page.locator('select[data-kind=ui]').inputValue()!=='en')throw Error('Manual choice not retained');
  if(locale==='ja-JP'){
   const [frame]=await Promise.all([page.waitForEvent('framenavigated',{predicate:f=>f.url().includes('player.html')}),page.locator('.story-card').first().click()]);await waitReady(frame);
   if(await frame.evaluate(()=>storyteller.diagnostics().languages.ui)!=='en')throw Error('Wrapper preference did not reach player');
   if(!(await page.evaluate(()=>Boolean(document.fullscreenElement))))await page.locator('.replay-toolbar button[data-action=fullscreen]').click();
   if(await page.evaluate(()=>document.fullscreenEnabled))await page.waitForFunction(()=>Boolean(document.fullscreenElement));
   if(await page.evaluate(()=>Boolean(document.fullscreenElement)))await page.evaluate(()=>document.exitFullscreen());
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
  if(!chapters.has(entry.chapterUid))chapters.set(entry.chapterUid,values.pack?JSON.parse(fs.readFileSync(path.join(values.pack,'data/chapters/'+entry.chapterUid+'.json'),'utf8')):await (await fetch(new URL('data/chapters/'+entry.chapterUid+'.json',base))).json());
  const ep=chapters.get(entry.chapterUid).episodes[entry.uid];
  if(!ep)throw Error('Admitted episode is absent from its chapter: '+entry.uid);
  const kinds=new Set(Object.values(ep.events).flatMap(e=>[e.CG?'cg':null,(e.Branchs??[]).some(v=>v>0)?'branch':null,e.HiddenEvent?'mind':null,e.TextType===6?'info':null].filter(Boolean)));
  if(!selected.has('category:'+entry.category)){selected.set('category:'+entry.category,{entry,ep});}
  for(const kind of kinds)if(!features.has(kind)){features.add(kind);selected.set(kind,{entry,ep});}
  if(selected.size>=16)break;
 }
 const unique=[...new Map([...selected.values()].map(v=>[v.entry.uid,v])).values()];
 for(const {entry,ep} of unique){
  console.log('Checking episode',entry.uid);
  const context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage();watch(page);const pair=entry.languages[0];
  const query=new URLSearchParams({episode:String(entry.uid),ui:pair.story,...pair,catalog:entry.catalog,manifest:entry.manifest,manual:''});
  await page.goto(new URL('player.html?'+query,base).href);await waitReady(page);
  const eventIds=new Set([Math.min(...Object.keys(ep.events).map(Number)),Math.max(...Object.keys(ep.events).map(Number))]);
  const seen=new Set();for(const e of Object.values(ep.events)){const f=ep.characters[e.Uid],signature=JSON.stringify([e.CGType,e.CG,e.TextType,(e.Branchs??[]).some(v=>v>0),Boolean(e.HiddenEvent),f?.Characters,f?.Motions,f?.Skins]);if(!seen.has(signature)){seen.add(signature);eventIds.add(e.Uid)}}
  for(const uid of eventIds){console.log('Checking state',entry.uid,uid);await page.evaluate(async ({uid,timeout})=>{storyteller.seek(uid);let timer;try{await Promise.race([storyteller.scene.whenReady(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Scene readiness deadline: '+uid+' '+JSON.stringify(window.storyLoading?.snapshot()))),timeout)})]);}finally{clearTimeout(timer)}for(let i=0;i<6;i++)storyteller.tick(1/30)},{uid,timeout:readyTimeout});}
  const diagnostics=await page.evaluate(()=>storyteller.diagnostics());
  const serialized=JSON.stringify(diagnostics);if(/缺少|missing[^"\s]*(?:animation|row|skin|texture|asset)|load-failed|texture-missing|animation-missing|加载失败|NaN/.test(serialized))throw Error('Runtime diagnostics '+entry.uid+': '+serialized);
  results.push({uid:entry.uid,category:entry.category,eventsChecked:eventIds.size});await context.close();console.log('Checked',entry.uid,eventIds.size,'states');
 }
 if(errors.length)throw Error([...new Set(errors)].join('\n'));
 let maxMediaRequestsPerMinute=0,left=0;for(let right=0;right<mediaRequestTimes.length;right++){while(mediaRequestTimes[right]-mediaRequestTimes[left]>=60000)left++;maxMediaRequestsPerMinute=Math.max(maxMediaRequestsPerMinute,right-left+1);}
 const report={readyTimeoutMs:readyTimeout,selectionSource:values.pack?'verified-pack-matching-deployed-catalog':'deployed-chapters',durationSeconds:(Date.now()-startedAt)/1000,mediaRequests:mediaRequestTimes.length,maxMediaRequestsPerMinute,generatedAt:new Date().toISOString(),base:base.href,episodesListed:catalog.episodes.length,results,errors};fs.mkdirSync(path.dirname(values.report),{recursive:true});fs.writeFileSync(values.report,JSON.stringify(report,null,2));console.log('PASS',JSON.stringify({listed:catalog.episodes.length,sampled:unique.length,checks:results.length,mediaRequests:mediaRequestTimes.length,maxMediaRequestsPerMinute}));
}finally{await browser.close()}
