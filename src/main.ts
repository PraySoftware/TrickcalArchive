import './compat.ts';
import {assetURL,rebaseAssetData} from './engine/asset-mount.ts';
import {launchOptions} from './engine/launch-options.ts';
import {Application,utils,type Container} from 'pixi.js';
import {StoryPlayer,buildEpisode,eventPath,type ChapterData,type StorySnapshot} from './engine/story.ts';
import {progressEndUid,dialogueProgress} from './engine/progress.ts';
import {clearEpisodeBookmark,isCompletedProgress,markEpisodeCompleted,recordRecentEpisode,saveEpisodeBookmark} from './engine/bookmarks.ts';
import {resolvePlayerName} from './engine/player-profile.ts';
import {registerGlobalCache} from './engine/global-cache.ts';
import {PerfPanelController,readPerfPanelEnabled} from './engine/perf-monitor.ts';
import {AudioDirector} from './engine/audio.ts';
import {dialogueVoiceKey} from './engine/dialogue-voice.ts';
import {nativeChannelGains} from './engine/audio-mix.ts';
import {LanguageSettings,LANGUAGE_STORAGE_KEY,uiStrings,languageFontFallback,normalizeLocale,type TextLanguage,type VoiceLanguage} from './engine/languages.ts';
import {BrowserResources} from './engine/browser-resources.ts';
import {collectEpisodeResources,ResourcePreparation,resourceURLs} from './engine/resource-loading.ts';
import {CostumeSettings,usableCostumeCatalogs,type CostumeCatalog,type Costume} from './engine/costumes.ts';
import {ActorLayer} from './actors/ActorLayer.ts';
import {LoadingScreen,type LoadingScreenData} from './ui/loading-screen.ts';
import {resolveHistoryRows} from './engine/history-portraits.ts';
import {startupEvent,episodeLocation} from './engine/startup-location.ts';
import {installStageMonitor,monitorParent} from './engine/stage-monitor.ts';
import {monitorRoute,type MonitorRouteEntry} from './engine/monitor-route.ts';
import {prepareStageTiming} from './engine/stage-timing.ts';
import {replayChapter,type ReplayCatalog as Catalog} from './engine/replay-catalog.ts';
import {StoryScene} from './render/scene.ts';
import {canvasViewport} from './render/scene-layout.ts';
import {StoryPopupLayer,type PopupData,type PopupModel,type PopupName,type PopupAction} from './ui/popups.ts';
import type {GameManifest} from './types.ts';
import type {UILayout} from './ui/prefab.ts';
import type {MoveRow} from './render/moves.ts';
import type {TmpFontFile} from './render/tmp-text.ts';
import type {EmoticonRow,EffectRow} from './render/effects.ts';
import type {TransitionData} from './render/transitions.ts';
import type {InteractionData} from './engine/interactions.ts';
import {costumeReactionGroup,previewAffinityLevel} from './engine/interactions.ts';
import type {MindRevertAnimation} from './ui/mind-button-motion.ts';
import type {MindEffectsDefinition} from './render/mind-effects.ts';
import type {PrefabAnimationData} from './render/prefab-animation.ts';
import type {PopupAnimationFile,BranchControllerFile,PopupChromeFile} from './ui/popup-motion.ts';
import type {PopupParticleDefinition} from './ui/popup-particles.ts';
import './style.css';

const host=document.querySelector<HTMLDivElement>('#app')!;
const status=document.createElement('div');status.className='loading';status.textContent='正在载入剧情资源…';host.append(status);
const params=new URLSearchParams(location.search);
const stageOrigin=monitorParent(params);
const launch=launchOptions(params);
const fontStyle=document.createElement('style');fontStyle.textContent="@font-face{font-family:'KN Bobohei';src:url('"+assetURL('/media/fonts/KNBobohei-Bold.ttf')+"')}";document.head.append(fontStyle);
let app:Application,scene:StoryScene,player:StoryPlayer,popups:StoryPopupLayer;
let perfPanel:PerfPanelController|undefined;
let episodeLoadStartedAt=performance.now();
let episodeLoadMs=0;
let movieSkipRequest:{scene:StoryScene;token:number}|undefined;
let uiAudio:AudioDirector;
let loadingScreen:LoadingScreen;
let loadingUIReady=false;
const resources=new BrowserResources();
const preparation=new ResourcePreparation(url=>resources.read(url),url=>resources.files.has(url));
let retryOperation:()=>Promise<void>;
let languageRevision=0,languageAbort:AbortController|undefined;
let languagePauseState:{paused:boolean}|undefined;
let preparedFiles:string[]=[];
let preparedEpisodeId:number|undefined;
let preparedVoice:VoiceLanguage|undefined;
const costumes=new CostumeSettings(async uid=>{
  const url=assetURL('/data/costumes/'+uid+'.json');
  const res=await fetch(url,{signal:AbortSignal.timeout(45000)});
  if(res.status===404)return {unitUid:uid,names:{'zh-CN':'','zh-TW':'',en:'',ja:''},outfits:[],ui:{}};
  if(!res.ok)throw Error('HTTP '+res.status);
  const raw=await res.json();
  return rebaseAssetData(raw) as CostumeCatalog;
});
let costumeCatalogs:CostumeCatalog[]=[];
let costumePanelRevision=0;
let costumeChangeRevision=0;
const uiSounds:{key:string;phase?:string}[]=[];
let historyDiagnostics:{kind:string;uid:number;sender:number}[]=[];
let data:ChapterData,manifest:GameManifest,layout:UILayout,texts:Record<string,string>,catalog:Catalog;
let moveTable:Record<string,MoveRow[]>,bubbleTable:Record<string,[number,number]>|undefined,tmpFonts:TmpFontFile,popupData:PopupData;
let emoticonTable:Record<string,EmoticonRow>,effectTable:Record<string,EffectRow>;
let transitionData:TransitionData;
let interactionData:InteractionData;
let titleAnimation:PrefabAnimationData;
let clearTextAnimation:PrefabAnimationData;
let infoAnimation:PrefabAnimationData;
let mindRevertAnimation:MindRevertAnimation;
let mindEffects:MindEffectsDefinition;
let popupAnimations:PopupAnimationFile;
let branchController:BranchControllerFile;
let popupChrome:PopupChromeFile;
let popupParticles:PopupParticleDefinition;
let episodeId=Number(params.get('episode'))||101001001;
let progressUnsubscribe:(()=>void)|undefined;
let loading=false,manualClock=params.has('manual'),initialEvent=true,speed=1,changeSpeed=1,automaticChoice=false;
let stageTransport:ReturnType<typeof installStageMonitor>|undefined;
const languages=new LanguageSettings((()=>{try{return localStorage.getItem(LANGUAGE_STORAGE_KEY);}catch{return null;}})());
Object.assign(languages.value,launch.languages);
const currentPlayerName=()=>resolvePlayerName(params.get('name'),undefined,languages.value.ui);
void registerGlobalCache(import.meta.env.BASE_URL);
const uiLocaleCache=new Map<TextLanguage,Promise<Record<string,string>>>();
const chapterLocaleCache=new Map<string,Promise<Record<string,string>>>();
const fullLocaleCache=new Map<TextLanguage,Promise<Record<string,string>>>();
let storyFonts:TmpFontFile;
async function fetchLocaleSlice(url:string):Promise<Record<string,string>|null>{
  const res=await fetch(assetURL(url),{signal:AbortSignal.timeout(45000)});
  if(res.status===404)return null;
  if(!res.ok)throw Error('HTTP '+res.status+' '+url);
  return normalizeLocale(await res.json() as Record<string,string>);
}
function loadFullLocale(locale:TextLanguage){
  let result=fullLocaleCache.get(locale);
  if(!result){
    result=fetchLocaleSlice('/data/locales/'+locale+'.json').then(slice=>{if(!slice)throw Error('Missing locale '+locale);return slice;});
    fullLocaleCache.set(locale,result);
    void result.catch(()=>fullLocaleCache.delete(locale));
  }
  return result;
}
function loadUILocale(locale:TextLanguage){
  let result=uiLocaleCache.get(locale);
  if(!result){
    result=fetchLocaleSlice('/data/locales/ui/'+locale+'.json').then(slice=>slice??loadFullLocale(locale));
    uiLocaleCache.set(locale,result);
    void result.catch(()=>uiLocaleCache.delete(locale));
  }
  return result;
}
function loadStoryLocale(locale:TextLanguage,chapterUid:number){
  const key=`${locale}:${chapterUid}`;
  let result=chapterLocaleCache.get(key);
  if(!result){
    result=Promise.all([
      loadUILocale(locale),
      fetchLocaleSlice('/data/locales/chapters/'+locale+'/'+chapterUid+'.json'),
    ]).then(async([uiDict,chapterDict])=>{
      if(chapterDict)return {...uiDict,...chapterDict};
      const full=await loadFullLocale(locale);
      return {...uiDict,...full};
    });
    chapterLocaleCache.set(key,result);
    void result.catch(()=>chapterLocaleCache.delete(key));
  }
  return result;
}
function persistLanguages(){try{localStorage.setItem(LANGUAGE_STORAGE_KEY,languages.serialize());}catch{/* Playback works with storage disabled. */}}
function replaceStrings(target:Record<string,string>,source:Record<string,string>){for(const key of Object.keys(target))delete target[key];Object.assign(target,source);}
function localizeCatalog(){for(const chapter of catalog.chapters){chapter.title=texts[chapter.titleKey??'']??chapter.title;for(const ep of chapter.episodes){ep.title=texts[ep.titleKey??'']??ep.title;ep.summary=texts[ep.summaryKey??'']??ep.summary;}}}
function voiceSourceMaps(voice:VoiceLanguage):[Record<string,string>|undefined,Record<string,string>|undefined]{
  // Native CN 1.7.0 SoundMgr.LoadClipFallback (0x73d5324, get_isUseClipFallback=true @0x73d4a08):
  // preferred language falls back to the alternate language before returning null.
  return voice==='jpn'?[manifest.audioLocales?.jpn??{},manifest.audio]:[undefined,manifest.audioLocales?.jpn];
}
async function changeLanguage(request:{kind:'ui'|'story'|'voice';value:string}){
  if(!languagePauseState&&loading)return;
  const available=replayChapter(catalog,episodeId).episodes.find(e=>e.uid===episodeId)?.languages;
  if(available&&request.kind!=='ui'&&!available.some(p=>request.kind==='voice'?p.voice===request.value&&p.story===languages.value.story:p.story===request.value&&p.voice===languages.value.voice)){popups.setLanguages(languages.value,true);return;}
  const revision=++languageRevision;languageAbort?.abort();const controller=languageAbort=new AbortController();
  const targetVoice=request.kind==='voice'?request.value as VoiceLanguage:languages.value.voice;
  const warm=preparedEpisodeId===episodeId&&preparedVoice===targetVoice&&preparedFiles.length>0&&preparedFiles.every(url=>resources.files.has(url));
  languagePauseState??={paused:player.snapshot().paused};
  loading=true;retryOperation=()=>changeLanguage(request);
  player.setPaused(true);scene.setBlocked(true);scene.audio.pause();
  const [curVoice,curFallback]=voiceSourceMaps(languages.value.voice);
  scene.setVoiceSources(curVoice,false,curFallback);
  if(warm)loadingScreen.dismiss();
  else loadingScreen.begin(request.kind==='ui'?request.value as TextLanguage:languages.value.ui);
  try{
    const candidate=new LanguageSettings(languages.serialize());let changed:Record<string,string>|undefined;
    if(request.kind==='voice'){
      candidate.setVoice(request.value as VoiceLanguage);
    }else{
      const localeLoader=(locale:TextLanguage)=>request.kind==='ui'?loadUILocale(locale):loadStoryLocale(locale,data.ChapterUid);
      if(!warm)loadingScreen.update(.02,'configuration',['/data/locales/'+(request.kind==='ui'?'ui/':'chapters/')+request.value+'.json']);
      changed=await candidate.selectText(request.kind,request.value as TextLanguage,localeLoader);
    }
    if(revision!==languageRevision)return;
    if(!warm){
      await prepareEpisode(episodeId,candidate.value.voice,controller.signal,()=>revision===languageRevision);
      if(revision!==languageRevision)return;
      loadingScreen.update(.97,'scene');await scene.whenReady();
      if(revision!==languageRevision)return;
      await loadingScreen.finish();
    }
    if(revision!==languageRevision)return;
    // Commit all locale state together; an interrupted outro leaves no partial locale.
    Object.assign(languages.value,candidate.value);
    if(changed){
      if(request.kind==='ui'){
        replaceStrings(manifest.strings!,uiStrings(candidate.value.ui,changed));tmpFonts.fallbackOrder=languageFontFallback(candidate.value.ui);
        scene.relocalize();popups.relocalize();
      }else{
        texts=changed;storyFonts.fallbackOrder=languageFontFallback(candidate.value.story);localizeCatalog();player.episode.title=replayChapter(catalog,episodeId).episodes.find(e=>e.uid===episodeId)?.title??player.episode.title;player.setTexts(texts);scene.relocalize(true);
      }
    }
    const [nextVoice,nextFallback]=voiceSourceMaps(candidate.value.voice);
    scene.setVoiceSources(nextVoice,false,nextFallback);
    persistLanguages();popups.setLanguages(languages.value);
    player.setPaused(languagePauseState!.paused);languagePauseState=undefined;
    scene.setBlocked(popups.isOpen()||scene.controls.isMenuOpen());
    scene.setVoiceSources(nextVoice,true,nextFallback);scene.audio.resume();
  }catch(error){if(revision===languageRevision){console.error(error);if(!loadingScreen.root.visible)loadingScreen.begin(languages.value.ui);loadingScreen.fail(error);popups.setLanguages(languages.value,true);}}
  finally{if(revision===languageRevision)loading=false;}
}
const volumes={master:1,bgm:1,voice:1,sfx:1,video:1};
function applyAudioVolumes(){
  scene?.audio.setVolumes(nativeChannelGains(volumes,volumes.master));
  scene?.movie.setVolume(volumes.video*volumes.master);
  uiAudio?.setVolumes(nativeChannelGains({bgm:1,voice:1,sfx:1},volumes.master));
}
function playUISound(cue:{key:string;phase?:string}){uiSounds.push({...cue});if(uiSounds.length>1000)uiSounds.shift();uiAudio?.unlock();scene?.audio.unlock();uiAudio?.playCue(cue.key,'sfx');}
const fetchJSON=async<T>(url:string):Promise<T>=>{loadingScreen?.update(.01,'configuration',[url]);return resources.json<T>(url);};
async function prepareEpisode(uid:number,voice:VoiceLanguage=languages.value.voice,signal?:AbortSignal,current=()=>true){
  const episode=buildEpisode(data,uid,texts);
  const files=collectEpisodeResources({episode,manifest,voice,common:[layout,popupData,transitionData,mindEffects,popupParticles,tmpFonts,storyFonts,popupChrome],interactions:interactionData,emoticonTable});
  const result=await preparation.run(files,url=>resources.load(url),state=>{if(current())loadingScreen.update(.1+.8*state.progress,state.phase,state.current,state.completed,state.total);},signal);
  if(current()){preparedFiles=result;preparedEpisodeId=uid;preparedVoice=voice;}
}
function closePopup(force=false){if(!force&&player?.snapshot().phase==='choice')return;if(movieSkipRequest){movieSkipRequest.scene.movie.resolveSkip(movieSkipRequest.token,false);movieSkipRequest=undefined;}costumes.cancel();costumePanelRevision++;costumeChangeRevision++;popups?.close();scene?.setBlocked(scene.controls.isMenuOpen());scene?.setControlsSuppressed(false);}
function updateCostumePanel(status:'ready'|'loading'|'error'='ready',file?:string){popups?.setCostumes({catalogs:costumeCatalogs,selected:costumes.selections(),status,file});}
async function loadCurrentCostumes(){
  const revision=++costumePanelRevision,epoch=player.snapshot().epoch;
  costumeCatalogs=[];updateCostumePanel('loading');
  try{
    const catalogs=usableCostumeCatalogs(await costumes.current(scene.currentCast()));
    if(revision!==costumePanelRevision||epoch!==player.snapshot().epoch)return;
    await Promise.all(catalogs.flatMap(c=>Object.values(c.ui).map(s=>resources.load(s.url))));
    if(revision!==costumePanelRevision||epoch!==player.snapshot().epoch)return;
    for(const c of catalogs)Object.assign(manifest.ui,c.ui);
    costumeCatalogs=catalogs;updateCostumePanel();
  }catch(error){if(revision===costumePanelRevision){console.error(error);updateCostumePanel('error');}}
}
async function prepareCostume(outfit:Costume,epoch:number,unitUid:number,current:()=>boolean){
  await preparation.run(resourceURLs([outfit.actor,outfit.audio,outfit.effects]),url=>resources.load(url),state=>{
    if(current())updateCostumePanel('loading',state.current.at(-1)?.split('/').at(-1));
  });
  if(!current())return;
  try { ActorLayer.validateAsset(outfit.actor,outfit.spineSkin); }
  catch(error){await resources.forget(outfit.actor.skeletonUrl);throw error;}
  interactionData.groups[String(outfit.uid)]=costumeReactionGroup(unitUid,outfit.uid,outfit.reactions);
  for(const [key,url] of Object.entries(outfit.audio.kor))interactionData.assets[key]={url};
  Object.assign(manifest.audio,outfit.audio.kor);scene.audio.addSources(outfit.audio.kor);
  manifest.audioLocales??={};manifest.audioLocales.jpn??={};Object.assign(manifest.audioLocales.jpn,outfit.audio.jpn);
  manifest.historyPortraits!.skins[String(outfit.uid)]={sprite:outfit.portrait,skinKey:outfit.skinKey,unitUid};
}
async function changeCostume(request:{unitUid:number;skinUid:number}){
  const epoch=player.snapshot().epoch,revision=++costumeChangeRevision,current=()=>revision===costumeChangeRevision&&epoch===player.snapshot().epoch&&popups.isOpen();updateCostumePanel('loading');
  try{
    const applied=await costumes.choose(request.unitUid,request.skinUid,()=>current()?scene.currentCast():[],outfit=>prepareCostume(outfit,epoch,request.unitUid,current));
    if(!applied)return;
    await scene.refreshCostumes();if(current())updateCostumePanel();
  }catch(error){if(current()){console.error(error);updateCostumePanel('error');}}
}
function nextEpisode(){const episodes=replayChapter(catalog,episodeId).episodes;return episodes[episodes.findIndex(x=>x.uid===episodeId)+1];}
function showPopup(name:PopupName,model:PopupModel={}){
  costumes.cancel();costumePanelRevision++;costumeChangeRevision++;
  scene.setBlocked(true);
  const suppress=name==='history'||name==='settings';scene.setControlsSuppressed(suppress);
  if(suppress)player.setAuto(false);
  const chapter=replayChapter(catalog,episodeId),episode=chapter.episodes.find(e=>e.uid===episodeId)!;
  const chapterLabel=(manifest.strings?.Story_Chapter??'章节{0}').replace('{0}',String(chapter.order??1));
  const episodeLabel=(manifest.strings?.Story_EpisodeOrder??'片段{0}').replace('{0}',String(episode.order??chapter.episodes.indexOf(episode)+1));
  const card=name==='next'?nextEpisode():episode;
  void popups.show(name,{episodeTitle:episode.title,summary:episode.summary,chapterNumber:chapterLabel+' - '+episodeLabel,chapterTitle:chapter.title,chapterLabel,episodeLabel:chapterLabel+' - '+episodeLabel,
    episodeCard:card?{title:card.title,number:card.order??chapter.episodes.indexOf(card)+1,displayState:'opened-no-reward'}:undefined,
    hasNext:Boolean(nextEpisode()),speed,changeSpeed,volumes,automaticChoice,perfPanelEnabled:perfPanel?.isEnabled()??readPerfPanelEnabled(),languages:{...languages.value},availableLanguages:replayChapter(catalog,episodeId).episodes.find(e=>e.uid===episodeId)?.languages,
    speedOptions:[{value:2/3,label:'慢'},{value:1,label:'中'},{value:2,label:'快'}],changeSpeedOptions:[{value:2,label:'很慢'},{value:1.5,label:'慢'},{value:1,label:'中'},{value:.5,label:'快'},{value:.1,label:'很快'}],...model}).then(()=>{if(name==='settings'&&popups.isOpen())void loadCurrentCostumes();}).catch(fail);
}
function popupAction(name:PopupAction,value?:unknown){
  if(name==='close')closePopup();
  else if(name==='voice'){
    const event=player.episode.events[String(Number(value))];
    const voiceKey=event&&dialogueVoiceKey(event,manifest.scriptReactionSpeakers);
    if(voiceKey){scene.audio.unlock();scene.audio.replayVoice(voiceKey,Number(event?.VoiceVolume??1));}
  }
  else if(name==='seek'){closePopup();scene.controls.setMenuOpen(false);scene.setBlocked(false);const uid=Number(value);if(player.snapshot().history.some(h=>h.uid===uid))player.rewind(uid);else player.seek(uid);}
  else if(name==='choose'){
    const owner=player.snapshot().event?.Uid,slot=Number(value);
    closePopup(true);player.choose(slot);
    if(owner!==undefined)stageTransport?.choice(owner,slot);
  }
  else if(name==='speed'){speed=Number(value);player.setSpeed(speed);}
  else if(name==='changeSpeed'){changeSpeed=Number(value);player.setAutoDelay(changeSpeed);}
  else if(name==='mode'){automaticChoice=Boolean(value);}
  else if(name==='perfPanel'){
    const enabled=Boolean(value);
    perfPanel?.setEnabled(enabled,true);
    try{if(window.parent&&window.parent!==window)window.parent.postMessage({type:'trickcal-perf-panel',enabled},location.origin);}catch{/* ignore */}
  }
  else if(name==='volume'){Object.assign(volumes,value);applyAudioVolumes();}
  else if(name==='language')void changeLanguage(value as Parameters<typeof changeLanguage>[0]);
  else if(name==='costume')void changeCostume(value as Parameters<typeof changeCostume>[0]);
  else if(name==='costumeReload')void loadCurrentCostumes();
  else if(name==='skip'){const movie=movieSkipRequest;movieSkipRequest=undefined;closePopup();scene.controls.setMenuOpen(false);scene.setBlocked(false);if(movie)movie.scene.movie.resolveSkip(movie.token,true);else player.end();}
  else if(name==='restart'){closePopup();clearEpisodeBookmark(episodeId);void loadEpisode(episodeId).catch(fail);}
  else if(name==='next'){const next=nextEpisode();if(next){closePopup();void loadEpisode(next.uid).catch(fail);}}
}
function action(name:string,value?:unknown){
  if(name==='movieSkip'){movieSkipRequest={scene,token:Number(value)};showPopup('skip');return;}
  if(name==='previous')player.rewind();
  else if(name==='history'){
    const entries=[...player.snapshot().history],s=player.snapshot();
    if(s.event&&s.text&&!entries.some(x=>x.uid===s.event!.Uid))entries.push({uid:s.event.Uid,text:s.text,sender:s.event.SenderName??''});
    const resolved=resolveHistoryRows(entries,{events:player.episode.events,characters:player.episode.characters,texts,portraits:manifest.historyPortraits,charactersInfo:manifest.characters,playerName:currentPlayerName(),equippedSkins:costumes.selections()});
    historyDiagnostics=resolved.diagnostics;
    showPopup('history',{history:resolved.rows});
  }else if(name==='settings')showPopup('settings');
  else if(name==='skip')showPopup('skip');
  else if(name==='choices')showPopup('choices',{choices:value as PopupModel['choices']});
  else if(name==='ended')showPopup(nextEpisode()?'next':'end');
  else if(name==='error')fail(value);
}
async function loadEpisode(uid:number){
  if(loading)return;loading=true;episodeLoadStartedAt=performance.now();retryOperation=()=>loadEpisode(uid);loadingScreen.begin(languages.value.ui);
  player?.setPaused(true);scene?.setBlocked(true);scene?.audio.stop();
  try{
    const chapter=replayChapter(catalog,uid);
    if(data.ChapterUid!==chapter.uid){
      const [nextChapter,nextTexts]=await Promise.all([
        fetchJSON<ChapterData>('/data/chapters/'+chapter.uid+'.json'),
        loadStoryLocale(languages.value.story,chapter.uid),
      ]);
      data=nextChapter;texts=nextTexts;localizeCatalog();
    }
    if(scene)await loadingScreen.randomizeHero();
    await prepareEpisode(uid);episodeId=uid;
    loadingScreen.update(.92,'scene');
    const activeName=currentPlayerName();
    popups?.destroy({children:true});progressUnsubscribe?.();progressUnsubscribe=undefined;scene?.destroy();player=new StoryPlayer(buildEpisode(data,uid,texts,chapter.episodes.find(e=>e.uid===uid)?.title),activeName);player.setSpeed(speed);player.setAutoDelay(changeSpeed);
    const epMeta=chapter.episodes.find(e=>e.uid===uid);
    scene=new StoryScene({app,manifest,layout,player,onAction:action,playerName:activeName,moveTable,bubbleTable,tmpFonts:storyFonts,emoticonTable,effectTable,transitionData,interactionData,titleAnimation,clearTextAnimation,infoAnimation,mindRevertAnimation,mindEffects,costumes,episodeOrder:epMeta?.order??(chapter.episodes.findIndex(e=>e.uid===uid)+1),onUISound:playUISound,affinityLevel:previewAffinityLevel(params.get('affinity')),reactionLevel:Number(params.get('reaction'))||1});
    scene.audio.pause();scene.setBlocked(true);app.stage.addChild(loadingScreen.root);
    const [initVoice,initFallback]=voiceSourceMaps(languages.value.voice);
    scene.setVoiceSources(initVoice,false,initFallback);
    const viewport=canvasViewport(app.screen.width,app.screen.height);
    popups=new StoryPopupLayer({data:popupData,manifest,sourceLayout:layout,width:viewport.width,height:viewport.height,onAction:popupAction,onSound:playUISound,popupAnimations,branchController,chrome:popupChrome,particles:popupParticles,screenHeight:app.renderer.height});
    await scene.load();scene.root.addChild(popups);applyAudioVolumes();
    const isInitialLoad=initialEvent;
    const eventUid=isInitialLoad?startupEvent(params,player.episode.events):undefined;
    const isResume=isInitialLoad&&params.get('resume')==='1'&&eventUid!==undefined;
    let startRoute:ReturnType<typeof monitorRoute>;
    if(eventUid!==undefined&&params.get('editorRoute')==='1'){
      let path=await fetchJSON<MonitorRouteEntry[]>('/data/editor-start-route.json');
      const timing=params.get('editorTiming');
      if(path.length>1&&(timing==='manual'||timing==='auto')){
        const {phases}=await prepareStageTiming(player.episode,player.timingSettings,{
          ...scene.timingResources,manifest,voiceURL:key=>scene.audio.resolveVoiceUrl(key),cache:new Map(),signal:new AbortController().signal});
        path=path.map(step=>({id:step.id,seconds:(timing==='manual'?phases[step.id]?.manualSeconds:undefined)??phases[step.id]?.seconds??0}));
      }
      startRoute=monitorRoute(player.episode,eventUid,path,languages.value.voice);
    }
    initialEvent=false;
    if(startRoute)scene.prepareMonitorSeek(startRoute);
    if(eventUid!==undefined){
      if(isResume&&!startRoute)player.resume(eventUid);
      else player.seek(eventUid,startRoute?.prior.at(-1)?.event.Uid);
    }
    await scene.whenReady();
    episodeLoadMs=Math.round(performance.now()-episodeLoadStartedAt);
    if(startRoute)scene.audio.seekMonitor(0,startRoute.musicBase);
    if(!stageOrigin&&!manualClock){
      recordRecentEpisode(uid);
      const notifyParent=(payload:Record<string,unknown>)=>{try{if(window.parent&&window.parent!==window)window.parent.postMessage(payload,location.origin);}catch{/* Ignore cross-origin embedder. */}};
      if(!isInitialLoad)notifyParent({type:'trickcal-episode-change',episodeUid:uid});
      const endUid=progressEndUid(player.episode.events);
      const startUid=Math.min(...Object.keys(player.episode.events).map(Number));
      const isDialogueEvent=(snap:StorySnapshot)=>Boolean(snap.event&&snap.event.TextType!==5&&snap.event.TextType!==6&&(snap.plainText.trim()||snap.choices.length>0));
      const initialSnap=player.snapshot();
      let lastTrackedEpoch=initialSnap.epoch;
      let dialogueSteps=isDialogueEvent(initialSnap)?1:0;
      let completedRecorded=false;
      const trackProgress=(snap:StorySnapshot)=>{
        if(snap.phase==='ended'){
          if(!completedRecorded){
            completedRecorded=true;
            markEpisodeCompleted(uid);
            notifyParent({type:'trickcal-episode-state',episodeUid:uid,completed:true});
          }
          return;
        }
        if(!snap.event||snap.epoch===lastTrackedEpoch)return;
        lastTrackedEpoch=snap.epoch;
        const e=snap.event;
        const progress=dialogueProgress(e.Uid,endUid);
        const transition=Number(e.Transition??0);
        if(isCompletedProgress(progress)||transition===17||transition===18){
          if(!completedRecorded){
            completedRecorded=true;
            markEpisodeCompleted(uid);
            notifyParent({type:'trickcal-episode-state',episodeUid:uid,completed:true});
          }
          return;
        }
        if(isDialogueEvent(snap))dialogueSteps++;
        if(dialogueSteps<2||e.Uid===startUid)return;
        if(!eventPath(player.episode,e.Uid).length)return;
        const nameKey=manifest.historyPortraits?.units[String(e.Sender)]?.nameKey;
        const speaker=e.SenderName==='Player'?currentPlayerName():(texts[String(e.SenderName)]??texts[String(nameKey)]??manifest.characters[String(e.Sender)]?.displayName??'');
        const snippet=snap.plainText.replace(/\s+/g,' ').trim().slice(0,40);
        saveEpisodeBookmark(uid,{eventUid:e.Uid,progress,...(snippet?{snippet}:{}),...(speaker?{speaker}:{})});
        notifyParent({type:'trickcal-episode-state',episodeUid:uid,completed:false});
      };
      progressUnsubscribe=player.subscribe(trackProgress);
    }
    loadingScreen.update(.98,'scene');await loadingScreen.finish();
    scene.setBlocked(false);if(!stageOrigin)scene.audio.resume();
    status.hidden=true;
    history.replaceState(null,'',episodeLocation(new URL(location.href),uid,eventUid));
  }finally{loading=false;}
}
async function boot(){
  app=new Application({backgroundColor:0x94df8d,resizeTo:host,resolution:Math.min(window.devicePixelRatio||1,2),autoDensity:true,antialias:true});host.prepend(app.view as HTMLCanvasElement);
  loadingScreen=new LoadingScreen(app,host,()=>{void retryOperation?.().catch(fail);});loadingScreen.begin(languages.value.ui);
  Object.assign(window,{storyLoading:{snapshot:()=>loadingScreen.snapshot(),geometry:()=>loadingScreen.geometry(),selectHero:(uid?:number)=>loadingScreen.randomizeHero(uid),get preparedFiles(){return [...preparedFiles];}}});
  app.ticker.add(()=>{const dt=Math.min(.1,app.ticker.deltaMS/1000);loadingScreen.tick(dt);if(!loading&&!loadingScreen.root.visible&&!manualClock){scene?.tick(dt);scene?.tickUI(dt);scene?.controls.tick(dt);popups?.tick(dt);}});
  new ResizeObserver(()=>{app.resize();loadingScreen.resize();scene?.resize();const v=canvasViewport(app.screen.width,app.screen.height);popups?.resize(v.width,v.height,app.renderer.height);}).observe(host);
  const prepare=async()=>{
    const loadingTask=!loadingUIReady
      ? fetchJSON<LoadingScreenData>('/data/loading-screen.json').then(async d=>{await loadingScreen.load(d);loadingUIReady=true;status.hidden=true;})
      : Promise.resolve();
    await bootData(loadingTask);
  };
  retryOperation=prepare;await prepare();
}
async function bootData(loadingTask:Promise<void>=Promise.resolve()){
  loadingScreen.begin(languages.value.ui);loadingScreen.update(0,'configuration');
  const preparedCatalog=fetchJSON<Catalog>(launch.catalog);
  const preparedManifest=fetchJSON<GameManifest>(launch.manifest);
  const preparedFonts=preparedManifest.then(m=>Promise.all(
    [['ONE Mobile POP',m.fonts.regularUrl],['KN Bobohei',m.fonts.cjkUrl],['DFP-Pop1-W9',m.fonts.japaneseUrl]]
      .map(async([family,url])=>{const face=await new FontFace(family,`url("${url}")`).load();document.fonts.add(face);})
  ));
  let builtinFonts:TmpFontFile,interfaceTexts:Record<string,string>,storyTexts:Record<string,string>;
  [
    data,manifest,layout,catalog,moveTable,bubbleTable,tmpFonts,builtinFonts,popupData,
    emoticonTable,effectTable,transitionData,interactionData,
    titleAnimation,clearTextAnimation,infoAnimation,mindRevertAnimation,mindEffects,
    popupAnimations,branchController,popupChrome,popupParticles,
    interfaceTexts,storyTexts,
  ]=await Promise.all([
    preparedCatalog.then(c=>fetchJSON<ChapterData>('/data/chapters/'+replayChapter(c,episodeId).uid+'.json')),
    preparedManifest,
    fetchJSON<UILayout>('/data/ui-layout.json'),
    preparedCatalog,
    fetchJSON<Record<string,MoveRow[]>>('/data/tables/DialogueCharacterMove.json'),
    fetchJSON<Record<string,[number,number]>>('/data/tables/DialogueBubble.json').catch(()=>undefined),
    fetchJSON<TmpFontFile>('/data/fonts.json'),
    fetchJSON<TmpFontFile>('/data/builtin-fonts.json'),
    fetchJSON<PopupData>('/data/popups.json'),
    fetchJSON<Record<string,EmoticonRow>>('/data/tables/DialogueEmoticon.json'),
    fetchJSON<Record<string,EffectRow>>('/data/tables/DialogueEffect.json'),
    fetchJSON<TransitionData>('/data/transitions.json'),
    fetchJSON<InteractionData>('/data/interactions.json'),
    fetchJSON<PrefabAnimationData>('/data/title-animation.json'),
    fetchJSON<PrefabAnimationData>('/data/ui-text-animations.json'),
    fetchJSON<PrefabAnimationData>('/data/info-animation.json'),
    fetchJSON<MindRevertAnimation>('/data/mind-button-animation.json'),
    fetchJSON<MindEffectsDefinition>('/data/mind-effects.runtime.json'),
    fetchJSON<PopupAnimationFile>('/data/ui-popup-animations.json'),
    fetchJSON<BranchControllerFile>('/data/ui-branch-controller.json'),
    fetchJSON<PopupChromeFile>('/data/ui-popup-chrome.json'),
    fetchJSON<PopupParticleDefinition>('/data/filters/PopupCommonEffect.runtime.json'),
    loadUILocale(languages.value.ui),
    preparedCatalog.then(c=>loadStoryLocale(languages.value.story,replayChapter(c,episodeId).uid)),
    preparedFonts,
    loadingTask,
  ]);
  tmpFonts={...tmpFonts,fonts:{...tmpFonts.fonts,...builtinFonts.fonts},textMaterials:{...tmpFonts.textMaterials,...builtinFonts.textMaterials},fallbackOrder:builtinFonts.fallbackOrder,fontAliases:builtinFonts.fontAliases,materialNameAliases:builtinFonts.materialNameAliases,materialFallbackKey:builtinFonts.materialFallbackKey};
  texts=storyTexts;localizeCatalog();
  tmpFonts={...tmpFonts,fallbackOrder:languageFontFallback(languages.value.ui)};
  storyFonts={...tmpFonts,fallbackOrder:languageFontFallback(languages.value.story)};
  manifest.tmpFonts=tmpFonts;
  manifest.strings=uiStrings(languages.value.ui,interfaceTexts);
  // Split episode manifests omit shared touch voices. Register both languages
  // before inventory and playback so the native alternate-language fallback agrees.
  for(const [key,asset] of Object.entries(interactionData.assets))manifest.audio[key]=asset.url;
  manifest.audioLocales??={};
  manifest.audioLocales.jpn={...interactionData.audioLocales?.jpn,...manifest.audioLocales.jpn};
  uiAudio=new AudioDirector(manifest.audio);applyAudioVolumes();
  const recoverAudio=(forceRestartLoop=false)=>{uiAudio?.recoverPlayback({forceRestartLoop});scene?.audio.recoverPlayback({forceRestartLoop});};
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')recoverAudio(true);});
  window.addEventListener('focus',()=>recoverAudio(false));
  window.addEventListener('pageshow',()=>recoverAudio(true));
  navigator.mediaDevices?.addEventListener?.('devicechange',()=>recoverAudio(true));
  (app.view as HTMLCanvasElement).addEventListener('pointerdown',()=>{uiAudio.unlock();scene?.audio.unlock();recoverAudio(false);},{capture:true});
  document.addEventListener('keydown',e=>{
    if(loading||loadingScreen.root.visible)return;
    uiAudio.unlock();scene?.audio.unlock();recoverAudio(false);
    if(e.code==='Escape'){if(popups?.isOpen())popups.requestEscape();else scene.action('menu',!scene.controls.isMenuOpen());return;}
    if(popups?.isOpen())return;
    if(['Space','Enter','ArrowRight'].includes(e.code)){e.preventDefault();if(!scene.controls.isMenuOpen())player.advance();}
  });
  await loadEpisode(episodeId);
  const countDisplayObjects=(root:Container|undefined):number=>{
    if(!root)return 0;
    let total=0;
    const stack:{node:Container;depth:number}[]=[{node:root,depth:0}];
    while(stack.length){
      const cur=stack.pop()!;total++;
      if(cur.depth>=12||!cur.node.children)continue;
      for(const ch of cur.node.children)stack.push({node:ch as Container,depth:cur.depth+1});
    }
    return total;
  };
  if(!stageOrigin){
    perfPanel=new PerfPanelController({
      lang:languages.value.ui,
      provider:()=>{
        const diag=scene?.getDiagnostics();
        const snap=player?.snapshot();
        return {
          mode:'player',
          sceneObjects:countDisplayObjects(app?.stage),
          textures:Object.keys(utils.TextureCache).length,
          actors:Array.isArray(diag?.actors)?diag.actors.length:0,
          loadMs:episodeLoadMs,
          locationLabel:snap?.event?`EP ${episodeId} · EV ${snap.event.Uid}`:`EP ${episodeId}`,
        };
      },
      onToggle:enabled=>{
        try{if(window.parent&&window.parent!==window)window.parent.postMessage({type:'trickcal-perf-panel',enabled},location.origin);}catch{/* ignore */}
      },
    });
    window.addEventListener('message',ev=>{
      if(ev.origin!==location.origin||!ev.data||typeof ev.data!=='object')return;
      const msg=ev.data as {type?:string;enabled?:boolean};
      if(msg.type==='trickcal-perf-panel'&&typeof msg.enabled==='boolean'){
        perfPanel?.setEnabled(msg.enabled,false);
      }
    });
  }
  Object.assign(window,{storyteller:{get player(){return player;},get scene(){return scene;},get app(){return app;},get uiAudio(){return uiAudio;},get popups(){return popups;},get perfPanel(){return perfPanel;},loadEpisode,changeLanguage,snapshot:()=>player.snapshot(),diagnostics:()=>({...scene.getDiagnostics(),loading:loadingScreen.snapshot(),preparedFiles:[...preparedFiles],languages:{...languages.value},popups:popups.getDiagnostics(),history:historyDiagnostics,uiAudio:uiAudio.diagnostics,uiSounds:[...uiSounds]}),seek:(uid:number)=>{if(!loading)player.seek(uid);},tick:(seconds:number)=>{manualClock=true;if(!loading){scene.tick(seconds);scene.tickUI(seconds);scene.controls.tick(seconds);popups.tick(seconds);}app.render();},setManual:(value:boolean)=>manualClock=value,catalog}});
  if(stageOrigin)stageTransport=installStageMonitor(stageOrigin,{app,scene,player,manifest,setManual:value=>{manualClock=value;},closePopup:()=>closePopup(true)});
}
function fail(error:unknown){console.error(error);if(loadingScreen){status.hidden=true;loadingScreen.fail(error);}else{status.hidden=false;status.textContent=`载入失败：${error instanceof Error?error.message:String(error)}`;}}
void boot().catch(fail);
