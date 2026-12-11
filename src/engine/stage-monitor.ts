import type {Application} from 'pixi.js';
import type {StoryScene} from '../render/scene.ts';
import type {StoryPlayer, StoryEpisode} from './story.ts';
import type {GameManifest} from '../types.ts';
import {prepareStageTiming} from './stage-timing.ts';
import {monitorHandles} from './monitor-handles.ts';
import {monitorRoute,type MonitorRouteEntry} from './monitor-route.ts';

type Display = Parameters<StoryScene['setMonitorDisplay']>[0];
type Patch = {
  episode: Pick<StoryEpisode,'events'|'characters'>;
  texts: StoryEpisode['texts'];
  clips: Record<string, NonNullable<GameManifest['actors'][string]['authoredClips']>>;
};
type RunPatch = Pick<Patch,'episode'|'clips'>;
// A run patch temporarily replaces the rows and bindings. Null restores their original references.
type Seek = {event:number;time:number;route?:MonitorRouteEntry[];patch?:Patch;revision?:number;runPreview?:RunPatch|null};
interface MonitorOptions {
  app:Application;scene:StoryScene;player:StoryPlayer;manifest:GameManifest;
  setManual:(manual:boolean)=>void;closePopup:()=>void;
}

export function monitorParent(params:URLSearchParams):string|undefined {
  const candidate=params.get('stageParent');
  return window.parent!==window&&candidate&&/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(candidate)?candidate:undefined;
}

export function installStageMonitor(origin:string, {app,scene,player,manifest,setManual,closePopup}:MonitorOptions) {
  let wanted:Seek|undefined, working=false, play=false, lastReport=0;
  let planning:AbortController|undefined,prepared=false,readerAuto=true;
  let planRevision=-1,lastSettings='',lastTexts=player.episode.texts;
  let lastSeekRoute='';
  let committedRun:RunPatch|undefined, reportingPreview=false;
  const settingsKey=()=>[player.timingSettings.speed,player.timingSettings.autoDelay,scene.monitorVoiceLanguage].join('/');
  const durations=new Map<string,number>();
  let display:Display={actors:'all',slots:Array(7).fill(true),effects:true,text:true};
  const post=(message:object)=>window.parent.postMessage({channel:'story-stage',...message},origin);
  const handles=monitorHandles(app,scene,player,(token,values)=>post({type:'transform',token,values}));
  const report=(force=false)=>{
    const now=performance.now();
    if(!force&&now-lastReport<32)return;
    lastReport=now;
    const snapshot=player.snapshot();
    post({type:'state',event:snapshot.event?.Uid??null,time:scene.eventTime,phase:snapshot.phase,playing:play,display,runPreview:reportingPreview});
  };

  function prepare(revision:number){
    planning?.abort();
    planRevision=revision;lastSettings=settingsKey();lastTexts=player.episode.texts;
    const task=new AbortController();planning=task;prepared=false;
    void prepareStageTiming({...player.episode},player.timingSettings,{
      ...scene.timingResources,manifest,voiceURL:key=>scene.audio.resolveVoiceUrl(key),cache:durations,signal:task.signal,
    }).then(({phases,voices})=>{
      if(task.signal.aborted)return;
      scene.setMonitorTiming(voices,phases);prepared=true;
      post({type:'timing',revision,phases});
    },error=>{
      if(!task.signal.aborted)post({type:'timing-error',revision,message:error instanceof Error?error.message:String(error)});
    });
  }
  function transport(){
    const advancing=play&&!working;
    handles.enable(!play&&!working&&!committedRun);
    setManual(!advancing);
    scene.setMonitorPaused(!advancing);
    player.setAuto(advancing&&readerAuto);
    if(advancing){scene.audio.resume();scene.audio.unlock();}
    else scene.audio.pause();
  }
  function patchRows(data:RunPatch){
    player.replaceRows(data.episode);
    for(const [id,actor] of Object.entries(manifest.actors))actor.authoredClips=data.clips[id];
  }
  function currentRows():RunPatch {
    const {events,characters}=player.episode;
    const clips:RunPatch['clips']={};
    for(const [id,actor] of Object.entries(manifest.actors))if(actor.authoredClips)clips[id]=actor.authoredClips;
    return {episode:{events,characters},clips};
  }
  async function seek(){
    if(working)return;
    working=true;transport();
    try{
      while(wanted){
        const request=wanted;wanted=undefined;
        if(request.patch){
          committedRun=undefined;
          patchRows(request.patch);
          player.setTexts(request.patch.texts);
          if(request.revision!==undefined)prepare(request.revision);
        }
        if(request.runPreview){
          committedRun??=currentRows();
          patchRows(request.runPreview);
          reportingPreview=true;
        }else if(request.runPreview===null&&committedRun){
          patchRows(committedRun);
          committedRun=undefined;
        }
        if(!Object.hasOwn(player.episode.events,String(request.event)))continue;
        const route=monitorRoute(player.episode,request.event,request.route,scene.monitorVoiceLanguage);
        const routeKey=route?JSON.stringify(request.route):'';
        const reset=request.patch||request.runPreview!==undefined||routeKey!==lastSeekRoute||player.snapshot().event?.Uid!==request.event||request.time<scene.eventTime-1e-5;
        const musicBase=route?.musicBase??(reset?0:scene.audio.monitorMusicTime-scene.eventTime);
        lastSeekRoute=routeKey;
        if(reset){
          closePopup();scene.prepareMonitorSeek(route);player.seek(request.event,route?.prior.at(-1)?.event.Uid);
          await scene.whenReady();
          if(wanted)continue;
        }
        let remaining=request.time-scene.eventTime;
        let steps=0;
        while(remaining>1e-6){
          const dt=Math.min(remaining,1/60);
          scene.tick(dt,true);scene.tickUI(dt);
          remaining-=dt;
          // Keep the browser responsive during long forward jumps.
          if(++steps%180===0){
            await new Promise(resolve=>setTimeout(resolve,0));
            if(wanted)break;
          }
        }
        if(wanted)continue;
        scene.audio.seekMonitor(request.time,musicBase+request.time);
        scene.seekMonitorMovie(request.event,request.time);
        scene.setMonitorDisplay(display);
        reportingPreview=Boolean(committedRun);
        app.render();report(true);
      }
    }catch(error){post({type:'error',message:error instanceof Error?error.message:String(error)});}
    finally{working=false;transport();report(true);}
  }

  window.addEventListener('message',event=>{
    if(event.origin!==origin||event.source!==window.parent||event.data?.channel!=='story-stage')return;
    const command=event.data;
    if(command.type==='edit-handles'){
      const value=command.selection;
      if(value===null||value&&['actors','camera'].includes(value.group)&&Number.isSafeInteger(value.event)&&
        Number.isInteger(value.index)&&value.index>=0&&value.index<(value.group==='camera'?5:7)&&value.values&&Number.isSafeInteger(value.token))
        handles.set(value);
    }else if(command.type==='reader-auto'){
      readerAuto=command.value===true;
      if(play&&!working)player.setAuto(readerAuto);
    }else if(command.type==='display'){
      const value=command.display as Display;
      if(!value||!['all','partial','numbers'].includes(value.actors)||!Array.isArray(value.slots))return;
      display={actors:value.actors,slots:value.slots.slice(0,7).map(Boolean),effects:Boolean(value.effects),text:Boolean(value.text)};
      scene.setMonitorDisplay(display);app.render();report(true);
    }else if(command.type==='prepare'&&Number.isSafeInteger(command.revision)){
      prepare(command.revision);
    }else if(command.type==='play'){
      play=prepared&&command.play===true;transport();report(true);
    }else if(command.type==='seek'&&Number.isSafeInteger(command.event)&&Number.isFinite(command.time)){
      play=false;
      const runPreview=command.patch?undefined:Object.hasOwn(command,'runPreview')?command.runPreview:wanted?.runPreview;
      wanted={event:command.event,time:Math.max(0,command.time),route:command.route,patch:command.patch??wanted?.patch,revision:command.revision??wanted?.revision,runPreview};
      void seek();
    }
  });
  app.ticker.add(()=>{
    if(planRevision>=0&&(lastSettings!==settingsKey()||lastTexts!==player.episode.texts)){
      play=false;transport();report(true);post({type:'timing-pending',revision:planRevision});prepare(planRevision);
    }
    handles.draw();
    if(play&&!working){
      if(player.snapshot().phase==='ended'){play=false;transport();report(true);}
      else report();
    }
  });
  scene.setMonitorDisplay(display);transport();
  post({type:'ready'});report(true);
  return {choice(owner:number,slot:number){post({type:'choice',owner,slot,playing:play});report(true);}};
}
