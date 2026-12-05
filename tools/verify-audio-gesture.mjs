/** Verify real browser gesture unlock without bypassing autoplay policy. */
import fs from 'node:fs';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {chromium} from 'playwright';
const {values}=parseArgs({options:{url:{type:'string'},pack:{type:'string'},report:{type:'string'}}});
if(!values.url||!values.pack)throw Error('Required --url and --pack');
const read=p=>JSON.parse(fs.readFileSync(path.join(values.pack,p),'utf8'));
const catalog=read('data/test-catalog.json');let selected;
for(const entry of catalog.episodes){const chapter=read('data/chapters/'+entry.chapterUid+'.json');const episode=chapter.episodes[entry.uid];const event=Object.values(episode.events).find(e=>e.Voice);if(event){selected={entry,event};break}}
if(!selected)throw Error('No admitted voiced event');
const {entry,event}=selected,pair=entry.languages[0],query=new URLSearchParams({episode:String(entry.uid),event:String(event.Uid),ui:pair.story,...pair,catalog:entry.catalog,manifest:entry.manifest});
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--autoplay-policy=user-gesture-required']});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.addInitScript(()=>{window.__audioProof={elements:new Set(),resolved:0,rejected:0};const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(...args){window.__audioProof.elements.add(this);const promise=play.apply(this,args);promise.then(()=>window.__audioProof.resolved++,()=>window.__audioProof.rejected++);return promise;};});
 await page.goto(new URL('player.html?'+query,values.url.endsWith('/')?values.url:values.url+'/').href);
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready,null,{timeout:180000});
 await page.locator('canvas').click({position:{x:720,y:450}});
 await page.waitForFunction(()=>[...window.__audioProof.elements].some(a=>!a.paused&&!a.muted&&a.volume>0&&a.currentTime>.15&&a.readyState>=2),null,{timeout:15000});
 const peak=await page.evaluate(async()=>{const sound=[...window.__audioProof.elements].find(a=>!a.paused&&!a.muted&&a.volume>0);const bytes=await (await fetch(sound.src)).arrayBuffer();const decoded=await new OfflineAudioContext(1,1,44100).decodeAudioData(bytes);const samples=decoded.getChannelData(0);let peak=0;for(let i=0;i<samples.length;i+=16)peak=Math.max(peak,Math.abs(samples[i]));return peak;});
 if(!(peak>0.00001))throw Error('Playing audio has no nonzero decoded samples');
 const result=await page.evaluate(()=>({passed:true,autoplayBypass:false,resolvedPlayCalls:window.__audioProof.resolved,rejectedBeforeGesture:window.__audioProof.rejected,playing:[...window.__audioProof.elements].filter(a=>!a.paused&&!a.muted&&a.volume>0&&a.currentTime>.15).map(a=>({time:a.currentTime,volume:a.volume,readyState:a.readyState}))}));
 result.decodedSamplePeak=peak;
 if(errors.length)throw Error(errors.join('\n'));
 if(values.report)fs.writeFileSync(values.report,JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{await browser.close()}
