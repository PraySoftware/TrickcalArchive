/** Admission checks against the real browser Spine decoder and the entire dependency closure.
 * npm run verify:site -- --pack <private-pack> --url http://127.0.0.1:5194/trickcal/
 * The source server must already serve this exact pack. No content is uploaded.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {parseArgs} from 'node:util';
import {chromium} from 'playwright';
import {storyDirectoryEpisodes} from '../src/test-site/model.ts';
import {MoveTimeline} from '../src/render/moves.ts';
import {resolveFrameActor} from '../src/engine/actor-variants.ts';
import {nativeStoryAnimation,nativeBattleStanding} from '../src/actors/native-animation.ts';
import {nativeEmptySlot} from '../src/actors/native-empty-slot.ts';
import {validateParticleDefinition,sampleFilterParticles} from '../src/render/filters.ts';
const {values}=parseArgs({options:{pack:{type:'string'},url:{type:'string'},channel:{type:'string',default:'chrome'}}});
if(!values.pack||!values.url)throw Error('Required: --pack <private-pack> --url <site-base-url>');
const root=path.resolve(values.pack),base=new URL(values.url.endsWith('/')?values.url:values.url+'/');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const write=(p,data)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p+'.tmp',JSON.stringify(data));fs.renameSync(p+'.tmp',p)};
const prepared=read(path.join(root,'audit/candidates.json')),audit=read(path.join(root,'audit/preparation.json'));
// In-place pack changes must fail closed: a previous catalog cannot certify new bytes.
write(path.join(root,'data/test-catalog.json'),{version:1,generatedAt:new Date().toISOString(),episodes:[],status:'checking'});
const publicPath=url=>{const rel=decodeURIComponent(url).replace(/^\//,'');if(!/^(?:data|media)\//.test(rel)||rel.split('/').includes('..'))throw Error('Invalid resource path: '+url);return path.join(root,rel)};
const mounted=url=>new URL(url.replace(/^\//,''),base).href;
const browser=await chromium.launch({channel:values.channel,headless:true,args:['--autoplay-policy=no-user-gesture-required']});
const commonManifest=read(path.join(root,'data/manifest.json'));
const allAssets={...audit.assets,...Object.fromEntries(Object.entries(commonManifest.actors).map(([id,a])=>['helper:'+id,a]))};
const probeResults={},rejected=[...audit.rejected],accepted=[],warnings=[];
let page;
async function probePage(){await page?.close();page=await browser.newPage();await page.goto(new URL('asset-probe.html',base).href);await page.waitForFunction(()=>window.trickcalAssetProbe);}
try{
 await probePage();let index=0;
 for(const [id,asset] of Object.entries(allAssets)){
  try{probeResults[id]=await page.evaluate(async asset=>window.trickcalAssetProbe.inspect(asset),{...asset,skeletonUrl:mounted(asset.skeletonUrl),atlasUrl:mounted(asset.atlasUrl)});}catch(error){probeResults[id]={error:String(error)}}
  if(++index%12===0)await probePage();
 }
 console.log('Decoded',index,'unique Spine assets');
 // Shared paths are traversed once; all episode references still receive their errors.
 const closureCache=new Map(),pending=new Set(),fileDigests=new Map();
 const inspect=url=>{
  if(closureCache.has(url))return closureCache.get(url);
  if(pending.has(url))return [];
  pending.add(url);const errors=[];
  try{
   const file=publicPath(url),bytes=fs.readFileSync(file);if(!bytes.length)throw Error('Empty resource');
   const rel=path.relative(root,file).split(path.sep).join('/');fileDigests.set(rel,{bytes:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex')});
   const children=new Set();
   if(file.endsWith('.json')){
    const visit=v=>{if(typeof v==='string'&&/^\/(?:media|data)\//.test(v))children.add(v);else if(v&&typeof v==='object')Object.values(v).forEach(visit)};
    visit(JSON.parse(bytes));
   }else if(file.endsWith('.atlas')){
    let section=true;for(const raw of bytes.toString('utf8').split(/\r?\n/)){const s=raw.trim();if(section&&s&&!s.includes(':'))children.add(path.posix.join(path.posix.dirname(url),s));section=!s}
   }
   for(const child of children)errors.push(...inspect(child));
  }catch(error){errors.push(url+': '+error.message)}
  pending.delete(url);closureCache.set(url,errors);return errors;
 };
 const common=['loading-screen.json','ui-layout.json','fonts.json','builtin-fonts.json','interactions.json','transitions.json','popups.json','title-animation.json','ui-text-animations.json','info-animation.json','mind-button-animation.json','mind-effects.runtime.json','ui-popup-animations.json','ui-branch-controller.json','ui-popup-chrome.json','filters/PopupCommonEffect.runtime.json','filters/Spotlight_1.runtime.json','filters/Cartoon_Focus_Filter_1.runtime.json','filters/Cartoon_Focus_Filter_2.runtime.json','effects/Cartoon_Boom_1.runtime.json','tables/DialogueCharacterMove.json','tables/DialogueEffect.json','tables/DialogueEmoticon.json',...['zh-CN','zh-TW','en','ja'].map(v=>'locales/'+v+'.json')];
 const commonErrors=common.flatMap(v=>inspect('/data/'+v));
 const emoticons=read(publicPath('/data/tables/DialogueEmoticon.json')),moves=read(publicPath('/data/tables/DialogueCharacterMove.json'));
 const locales=Object.fromEntries(['zh-CN','zh-TW','en','ja'].map(lang=>[lang,read(publicPath('/data/locales/'+lang+'.json'))]));
 for(const entry of prepared.episodes){
  const errors=[...commonErrors],brokenAssets=new Set();
  for(const req of audit.requirements[entry.uid]??[]){const decoded=probeResults[req.asset];if(!decoded||decoded.error){
   // Native CN 1.7.0 SkeletonDataAsset.GetSkeletonData(quiet=true) (0xd71ffb4) catches broken
   // Spine atlas/skeleton mismatches (e.g. shipped draft EisiaFridge.skel referencing missing
   // region BOdy) and returns null; ActorLayer silently skips the slot without crashing the story.
   if(nativeEmptySlot(req.asset,decoded?.error)){
    brokenAssets.add(req.asset);
    warnings.push({uid:entry.uid,kind:'broken-spine-skipped',asset:req.asset,reason:decoded.error});
   }else errors.push('Spine decode: '+req.asset+': '+decoded?.error);
  }else{
   if(req.skin&&![req.skin,...req.skinFallbacks??[]].some(s=>decoded.skins.includes(s)))errors.push('Missing native skin candidates: '+req.asset+'/'+req.skin);
   const animation=req.frameMotion?nativeStoryAnimation(req.animation,nativeBattleStanding(req.characterType),decoded.animations).name:req.animation;
   if(animation&&!decoded.animations.includes(animation))errors.push('Missing animation: '+req.asset+'/'+animation);
  }}
  errors.push(...inspect(entry.manifest),...inspect(entry.catalog),...inspect('/data/chapters/'+entry.chapterUid+'.json'));
  const chapter=read(publicPath('/data/chapters/'+entry.chapterUid+'.json')),ep=chapter.episodes[entry.uid];
  const manifest=read(publicPath(entry.manifest));
  for(const e of Object.values(ep.events))for(const uid of e.EmoticonUid??[])if(uid){const animation=emoticons[uid]?.EmoticonType;if(!animation||!probeResults['helper:emoticon']?.animations?.includes(animation))errors.push('Missing emoticon animation: '+uid+'/'+animation);}
  for(const f of Object.values(ep.characters))for(let slot=0;slot<f.Characters.length;slot++){
   if(!f.Characters[slot])continue;
   let aid;try{aid=resolveFrameActor(manifest,f,slot)?.id;}catch(error){errors.push(String(error));continue;}if(!aid||brokenAssets.has(aid))continue;
   const node={x:0,y:0,rotation:0,alpha:1,scale:{x:1,y:1}},fade={alpha:1};
   const timeline=new MoveTimeline({table:moves,random:()=>.5,actors:{getActorView:()=>node,getActorColor:()=>({r:1,g:1,b:1,a:1}),acquireRenderTextureFade:()=>fade,releaseRenderTextureFade:()=>{},playAnimation:(_slot,name)=>{if(!probeResults[aid]?.animations?.includes(name)){warnings.push({uid:entry.uid,kind:'missing-move-animation',asset:aid,animation:name});return false;}return true;}},coordinateSpace:'unity'});
   timeline.start(slot,Array.from({length:5},(_,channel)=>{const i=slot*5+channel;return{key:f.Moves?.[i]??null,delay:f.MoveDelays?.[i]??0,duration:f.MoveTimes?.[i]??0,loop:false,flip:f.MoveFlips?.[i]??false};}));timeline.tick(0);timeline.tick(60);
   for(const diagnostic of timeline.getDiagnostics()){
    // Native DialogueCharacterMoveModel..ctor (0x799ff1c) + IsValid: keys absent from both
    // Trickcal.Shared.CharacterMove (1..43) and DialogueCharacterMove table (e.g. "HideAppear")
    // evaluate to IsValid() == false and are silently ignored as no-ops.
    if(diagnostic.kind==='unknown-move-key'&&diagnostic.key==='HideAppear'){warnings.push({uid:entry.uid,kind:'native-invalid-move-key',slot,key:diagnostic.key});continue;}
    if(/unknown|unsupported|invalid|nonfinite/.test(diagnostic.kind))errors.push('Move capability: '+diagnostic.kind+'/'+JSON.stringify(diagnostic));
   }
   timeline.clear();
  }
  const definitions=new Set([...Object.values(manifest.effectResources??{}),...Object.values(manifest.filterResources??{})]);
  for(const url of definitions)try{const def=read(publicPath(url));validateParticleDefinition(def);sampleFilterParticles(def,.5);}catch(error){errors.push('Particle capability: '+url+': '+error.message);}
  const keys=Object.values(ep.events).flatMap(e=>[e.TextIndex,...e.BranchTexts??[]]).filter(Boolean);
  for(const {story} of entry.languages)if(keys.some(k=>typeof locales[story][k]!=='string'))errors.push('Missing text: '+story);
  if(errors.length)rejected.push({uid:entry.uid,reason:[...new Set(errors)].join('; ')});else accepted.push(entry);
 }
 // Decode every unique image used by the closure; an existing corrupt PNG is not admitted.
 const imageFailures=[];await probePage();
 for(const [rel] of fileDigests)if(/\.(?:png|jpe?g|webp)$/i.test(rel)){
  try{await page.evaluate(async url=>{const r=await fetch(url);if(!r.ok)throw Error('HTTP '+r.status);const b=await createImageBitmap(await r.blob());if(!b.width||!b.height)throw Error('Empty image');b.close()},mounted('/'+rel));}catch(error){imageFailures.push({file:rel,error:String(error)})}
 }
 if(imageFailures.length)throw Error('Image decode failed; catalog was not replaced: '+JSON.stringify(imageFailures));
 const listed=storyDirectoryEpisodes(accepted);
 const admissionSnapshot=path.join(root,'audit/admitted-replays.json');
 // Preserve the pre-classification accepted list. Refresh it only for a new preparation;
 // a classifier run must not overwrite the snapshot it restores from.
 const previousSnapshot=fs.existsSync(admissionSnapshot)?read(admissionSnapshot):null;
 if(!previousSnapshot||previousSnapshot.generatedAt!==prepared.generatedAt)write(admissionSnapshot,{...prepared,episodes:accepted});
 const listedIds=new Set(listed.map(e=>e.uid));
 const shortRows=accepted.filter(e=>!listedIds.has(e.uid)&&(Number(e.category)===105||e.kind==='interaction-short'));
 if(shortRows.length||!fs.existsSync(path.join(root,'data/short-dialogues.json')))write(path.join(root,'data/short-dialogues.json'),{version:1,generatedAt:new Date().toISOString(),episodes:shortRows,directoryListed:false});
 const report={version:1,generatedAt:new Date().toISOString(),episodes:listed.sort((a,b)=>Number(a.category)-Number(b.category)||a.order-b.order||a.uid-b.uid),audit:{candidates:prepared.audit.candidates,accepted:listed.length,rejected:rejected.length,resourceAccepted:accepted.length,excludedFromStoryDirectory:accepted.length-listed.length}};
 write(path.join(root,'audit/verification.json'),{...report.audit,generatedAt:report.generatedAt,scope:'All candidate dependency closures, full text/voice pairs, Spine binary/atlas/image decoding, skin/motion compatibility. Not a per-line visual fidelity certification.',rejected,warnings,spines:probeResults});
 write(path.join(root,'audit/files-sha256.json'),Object.fromEntries(fileDigests));
 if(!accepted.length)throw Error('No admitted episodes; catalog remains unavailable');
 write(path.join(root,'data/test-catalog.json'),report);
 console.log('ADMITTED',JSON.stringify(report.audit));
}finally{await page?.close();await browser.close()}
