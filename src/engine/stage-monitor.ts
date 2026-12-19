import type {Application} from 'pixi.js';
import type {StoryScene} from '../render/scene.ts';
import type {DialogueEvent, StoryPlayer, StoryEpisode} from './story.ts';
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
type DialoguePreview = {token:number;values:Record<string,unknown>;still?:boolean};
// A run patch temporarily replaces the rows and bindings. Null restores their original references.
type Seek = {event:number;time:number;route?:MonitorRouteEntry[];patch?:Patch;revision?:number;runPreview?:RunPatch|null;dialoguePreview?:DialoguePreview};
interface MonitorOptions {
  app:Application;scene:StoryScene;player:StoryPlayer;manifest:GameManifest;
  setManual:(manual:boolean)=>void;closePopup:()=>void;
}

export function monitorParent(params:URLSearchParams):string|undefined {
  const candidate=params.get('stageParent');
  return window.parent!==window&&candidate&&/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(candidate)?candidate:undefined;
}

// Text styles only. Never run the authored event's side effects while browsing
// styles, or accept navigation, audio or script fields through a form draft.
function dialogueRow(source:DialogueEvent,values:DialoguePreview['values'],localize:(text:string)=>string){
  const row:DialogueEvent={...source,Voice:'',Reaction:'',SFX:[],SpecialEvent:'',Branchs:[],BranchTexts:[],
    ForceAuto:0,Transition:0,TransitionTime:0,TransitionDelay:0};
  for(const key of ['TextType','Sender','TextSize','TextSpeed','TextConnect','TextLinePadding',
    'BubbleUid','BubbleMove','BubbleTail','BubbleTailDirection','BubblePosX','BubblePosY']){
    const raw=values[key];
    if(typeof raw!=='number'&&(typeof raw!=='string'||!raw.trim()))continue;
    const number=Number(raw);
    if(Number.isFinite(number))row[key]=number;
  }
  for(const key of ['TextIndex','SenderName','NameTagAni']){
    if(typeof values[key]==='string')row[key]=values[key];
  }
  if(typeof values.LineText==='string')row.TextIndex=localize(values.LineText);
  if(typeof values.NameplateText==='string')row.SenderName=localize(values.NameplateText);
  return row;
}

export function installStageMonitor(origin:string, {app,scene,player,manifest,setManual,closePopup}:MonitorOptions) {
  let wanted:Seek|undefined, working=false, play=false, lastReport=0;
  let planning:AbortController|undefined,prepared=false,readerAuto=true;
  let planRevision=-1,lastSettings='',lastTexts=player.episode.texts;
  let lastSeekRoute='';
  let committedRun:RunPatch|undefined, reportingPreview=false;
  let dialogue:{token:number;type:number;running:boolean;keys:string[];texts:StoryEpisode['texts']}|undefined;
  const settingsKey=()=>[player.timingSettings.speed,player.timingSettings.autoDelay,scene.monitorVoiceLanguage].join('/');
  const durations=new Map<string,number>();
  let display:Display={actors:'all',slots:Array(7).fill(true),effects:true,text:true};
  const post=(message:object)=>window.parent.postMessage({channel:'story-stage',...message},origin);
  const showDisplay=()=>scene.setMonitorDisplay(dialogue?{...display,text:dialogue.type!==4}:display);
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
    void prepareStageTiming({...player.episode,...committedRun?.episode},player.timingSettings,{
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
    const advancing=play&&!working&&!dialogue;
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
  function clearDialogue(){
    if(!dialogue)return;
    for(const key of dialogue.keys)delete dialogue.texts[key];
    dialogue=undefined;
    if(committedRun){patchRows(committedRun);committedRun=undefined;}
    showDisplay();
  }
  function startDialogue(event:number,preview:DialoguePreview){
    const original=committedRun??currentRows();
    const {episode}=original,source=episode.events[event];
    if(!source)throw Error('找不到要预览的台词');
    if(committedRun)patchRows(original);
    committedRun=original;
    const texts=player.episode.texts,keys:string[]=[];
    dialogue={token:preview.token,type:source.TextType,running:false,keys,texts};
    // Preserve dictionary identity: replacing it would retrigger timing for the
    // whole episode and lose concurrent sparse text updates from the editor.
    const row=dialogueRow(source,preview.values,text=>{
      let key='__dialogue_preview_'+keys.length;
      while(Object.hasOwn(texts,key))key+='_';
      Object.defineProperty(texts,key,{value:text,configurable:true});
      keys.push(key);
      return key;
    });
    dialogue.type=row.TextType;
    reportingPreview=true;
    player.replaceRows({...episode,events:{...episode.events,[event]:row}});
  }
  function advanceDialogue(dt:number,still=false){
    if(!dialogue)return;
    const {token,type}=dialogue;
    // Hold the readable frame before the title/info outro. Ordinary lines
    // remain in the body until every grapheme has appeared, even at slow speeds.
    const stop=type===5?1.9:type===6?1.55:type===4?0:undefined;
    const remaining=(stop??Infinity)-scene.eventTime;
    if(still&&stop===undefined)player.completeText();
    const duration=still?(stop??0.6):Math.min(dt,remaining);
    for(let left=duration;left>1e-6;left-=1/60){
      const step=Math.min(left,1/60);
      scene.tick(step,true);scene.tickUI(step);
    }
    const state=player.snapshot();
    const done=still||(stop!==undefined?remaining<=dt+1e-6:
      state.phase!=='typing'&&state.presentation?.phase!=='intro'&&scene.eventTime>=1.1);
    if(done){
      dialogue.running=false;
      post({type:'dialogue-preview',token,phase:'done'});
    }
  }
  function previewError(token:number,error:unknown){
    clearDialogue();
    post({type:'dialogue-preview',token,phase:'error',message:error instanceof Error?error.message:String(error)});
  }
  async function seek(){
    if(working)return;
    working=true;transport();
    let preview:DialoguePreview|undefined;
    try{
      while(wanted){
        const request=wanted;wanted=undefined;
        preview=request.dialoguePreview;
        const wasDialogue=!!dialogue;
        clearDialogue();
        if(request.patch){
          committedRun=undefined;
          patchRows(request.patch);
          player.setTexts(request.patch.texts);
          if(request.revision!==undefined)prepare(request.revision);
        }
        if(preview){
          startDialogue(request.event,preview);
        }else if(request.runPreview){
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
        const reset=preview||wasDialogue||request.patch||request.runPreview!==undefined||routeKey!==lastSeekRoute||player.snapshot().event?.Uid!==request.event||request.time<scene.eventTime-1e-5;
        const musicBase=route?.musicBase??(reset?0:scene.audio.monitorMusicTime-scene.eventTime);
        lastSeekRoute=routeKey;
        if(reset){
          closePopup();
          // Closing a game popup re-enables Auto/Menu. Reapply monitor visibility
          // before the first async frame, including still and choice previews.
          if(preview)showDisplay();
          scene.prepareMonitorSeek(route);player.seek(request.event,route?.prior.at(-1)?.event.Uid);
          try{await scene.whenReady();}
          catch(error){if(!wanted)throw error;}
          if(wanted)continue;
        }
        if(preview&&dialogue){
          if(!scene.getDiagnostics().ready)throw Error('未能载入当前台词');
          dialogue.running=true;
          if(preview.still||dialogue.type===4)advanceDialogue(0,true);
          else post({type:'dialogue-preview',token:preview.token,phase:'playing'});
          app.render();report(true);
          continue;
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
    }catch(error){
      if(preview)previewError(preview.token,error);
      else post({type:'error',message:error instanceof Error?error.message:String(error)});
    }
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
      showDisplay();app.render();report(true);
    }else if(command.type==='prepare'&&Number.isSafeInteger(command.revision)){
      prepare(command.revision);
    }else if(command.type==='play'){
      play=!dialogue&&prepared&&command.play===true;transport();report(true);
    }else if(command.type==='seek'&&Number.isSafeInteger(command.event)&&Number.isFinite(command.time)){
      const dialoguePreview=command.dialoguePreview as DialoguePreview|undefined;
      if(dialoguePreview&&(!Number.isSafeInteger(dialoguePreview.token)||!dialoguePreview.values||typeof dialoguePreview.values!=='object'))return;
      play=false;
      const runPreview=command.patch||dialoguePreview?undefined:Object.hasOwn(command,'runPreview')?command.runPreview:wanted?.runPreview;
      wanted={event:command.event,time:Math.max(0,command.time),route:command.route,patch:command.patch??wanted?.patch,
        revision:command.revision??wanted?.revision,runPreview,dialoguePreview};
      void seek();
    }
  });
  app.ticker.add(()=>{
    if(planRevision>=0&&(lastSettings!==settingsKey()||lastTexts!==player.episode.texts)){
      play=false;transport();report(true);post({type:'timing-pending',revision:planRevision});prepare(planRevision);
    }
    handles.draw();
    if(dialogue?.running&&!working){
      try{advanceDialogue(Math.min(.1,app.ticker.deltaMS/1000));report();}
      catch(error){previewError(dialogue.token,error);}
    }
    if(play&&!working){
      if(player.snapshot().phase==='ended'){play=false;transport();report(true);}
      else report();
    }
  });
  scene.setMonitorDisplay(display);transport();
  post({type:'ready'});report(true);
  return {choice(owner:number,slot:number){if(!dialogue){post({type:'choice',owner,slot,playing:play});report(true);}}};
}
