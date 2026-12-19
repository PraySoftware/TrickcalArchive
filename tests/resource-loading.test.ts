import test from 'node:test';
import assert from 'node:assert/strict';
import {collectEpisodeResources,collectReplayResources,atlasPages,ResourcePreparation} from '../src/engine/resource-loading.ts';

const input=()=>({episode:{events:{'10':{Voice:'line',BGM:'music',BG:['forest'],CG:'',Filter:['Spotlight_1'],EffectUid:[1]}},characters:{'10':{Characters:[10006]}}},manifest:{images:{forest:'/forest.png',other:'/unused.png'},audio:{line:'/kor.wav',music:'/music.wav',unused:'/unused.wav'},audioLocales:{jpn:{line:'/jpn.wav'}},characters:{'10006':{assetId:'ner'}},actors:{ner:{skeletonUrl:'/ner.skel',atlasUrl:'/ner.atlas'},other:{skeletonUrl:'/other.skel',atlasUrl:'/other.atlas'}},ui:{button:{url:'/button.png'}},uiSpines:{},fonts:{}},voice:'jpn',common:[{url:'/button.png'}],interactions:{groups:{},characters:{},assets:{},sfx:{}}} as any);
test('episode inventory selects the entire episode and requested voice language without unrelated media',()=>{
 const urls=collectEpisodeResources(input());
 for(const url of ['/forest.png','/jpn.wav','/music.wav','/ner.skel','/ner.atlas','/button.png','/data/filters/Spotlight_1.runtime.json','/data/effects/Cartoon_Boom_1.runtime.json'])assert.ok(urls.includes(url),url);
 for(const url of ['/unused.wav','/other.skel','/unused.png','/kor.wav'])assert.ok(!urls.includes(url),url);
 assert.equal(urls.filter(x=>x==='/button.png').length,1);
});
test('default replay preparation includes every text language and both voice languages once',()=>{
 const urls=collectReplayResources(input());
 for(const url of ['/data/locales/zh-CN.json','/data/locales/zh-TW.json','/data/locales/ja.json','/data/locales/en.json','/kor.wav','/jpn.wav'])assert.ok(urls.includes(url),url);
 assert.equal(urls.filter(x=>x==='/music.wav').length,1);assert.ok(!urls.includes('/unused.wav'));
});
test('missing preferred voice preloads the alternate language fallback as in native SoundMgr.LoadClipFallback',()=>{
 const x=input();x.manifest.audioLocales.jpn={};const urls=collectEpisodeResources(x);assert.ok(urls.includes('/kor.wav'));
 const y=input();y.voice='kor';delete y.manifest.audio.line;const urlsKor=collectEpisodeResources(y);assert.ok(urlsKor.includes('/jpn.wav'));
});
test('shared reaction voices prepare the selected language even with a split episode manifest',()=>{
 const x=input();x.episode.characters['10']={Characters:[10006]};
 x.interactions.characters['10006']={defaultSkinUid:1000601,skinUids:[1000601]};
 x.interactions.groups['1000601']={rows:[{audioKey:'touch'}]};
 x.interactions.assets.touch={url:'/shared-kor.mp3'};
 assert.ok(collectEpisodeResources(x).includes('/shared-kor.mp3'));
 x.interactions.audioLocales={jpn:{touch:'/shared-jpn.mp3'}};
 const chosen=collectEpisodeResources(x);
 assert.ok(chosen.includes('/shared-jpn.mp3'));assert.ok(!chosen.includes('/shared-kor.mp3'));
});
test('emoticon animation sound cues are prepared before the source effect begins',()=>{
 const x=input();x.episode.events['10'].EmoticonUid=[7];x.emoticonTable={'7':{EmoticonType:'Idea_2'}};x.manifest.audio.SFX_Emoticon_Idea='/idea.wav';
 assert.ok(collectEpisodeResources(x).includes('/idea.wav'));
});
test('atlas dependencies resolve all source page names relative to the atlas',()=>{
 assert.deepEqual(atlasPages('/media/a/hero.atlas','page.png\nsize: 32,32\nformat: RGBA8888\nregion\n  bounds: 0,0,32,32\n\nsecond.png\nsize: 16,16\nregion2\n  xy: 0,0\n'),['/media/a/page.png','/media/a/second.png']);
});
test('preparation discovers transitive definitions and counts only completed files',async()=>{
 const seen:string[]=[],states:any[]=[];
 const p=new ResourcePreparation(async url=>{seen.push(url);return url==='/fx.json'?{textureUrl:'/tex.png',nested:{url:'/more.json'}}:url==='/more.json'?{url:'/last.png'}:url==='/a.atlas'?'a.png\nsize: 1,1\nregion\n  xy: 0,0':'';});
 await p.run(['/fx.json','/a.atlas','/fx.json'],async()=>{},s=>states.push(s));
 assert.deepEqual(new Set(seen),new Set(['/fx.json','/more.json','/a.atlas']));
 assert.equal(states.at(-1).completed,6);assert.equal(states.at(-1).total,6);assert.equal(states.at(-1).progress,1);
 assert.ok(states.every((s,i)=>!i||s.progress>=states[i-1].progress));
});
test('a failed file rejects with its path and retry retries that file',async()=>{
 let fail=true;const loaded:string[]=[];const p=new ResourcePreparation(async()=>({}));
 const load=async(url:string)=>{loaded.push(url);if(url==='/b.png'&&fail)throw Error('offline');};
 await assert.rejects(p.run(['/a.png','/b.png'],load,()=>{}),/b\.png/);fail=false;
 await p.run(['/a.png','/b.png'],load,()=>{});assert.equal(loaded.filter(x=>x==='/b.png').length,2);
});
test('an aborted preparation cannot announce completion',async()=>{
 const controller=new AbortController(),states:any[]=[];let finish!:()=>void;
 const p=new ResourcePreparation(async()=>({}));const result=p.run(['/a.png'],()=>new Promise<void>(resolve=>{finish=resolve;}),s=>states.push(s),controller.signal);
 await new Promise(resolve=>setTimeout(resolve,0));controller.abort();finish();await assert.rejects(result,{name:'AbortError'});assert.ok(!states.some(s=>s.progress===1));
});
test('warm resource preparation never downloads or labels cached files as active downloads',async()=>{
 const downloaded:string[]=[],states:any[]=[];
 const p=new ResourcePreparation(async()=>({url:'/a.png'}),()=>true);
 await p.run(['/a.json','/a.png'],async url=>{downloaded.push(url);},s=>states.push(s));
 assert.deepEqual(downloaded,[]);assert.ok(states.every(s=>s.current.length===0));assert.equal(states.at(-1).progress,1);
});
test('resource preparation downloads files concurrently up to configured worker pool limit',async()=>{
 let inFlight=0,peak=0;
 const p=new ResourcePreparation(async()=>({}),()=>false,12);
 const urls=Array.from({length:20},(_,i)=>`/img${i}.png`);
 await p.run(urls,async()=>{
  inFlight++;if(inFlight>peak)peak=inFlight;
  await new Promise(r=>setTimeout(r,15));
  inFlight--;
 },()=>{});
 assert.equal(peak,12);
});
