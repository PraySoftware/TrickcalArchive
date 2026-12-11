import {CameraTimeline} from '../render/camera.ts';
import {MoveTimeline,type MoveRow} from '../render/moves.ts';
import {plannedTransitionSeconds,type TransitionData} from '../render/transitions.ts';
import {bools,nums,strings,type GameManifest} from '../types.ts';
import {assetURL} from './asset-mount.ts';
import {dialogueVoiceKey} from './dialogue-voice.ts';
import {preparedAudioURL} from './prepared-media.ts';
import {resolveScriptReaction} from './script-reactions.ts';
import {specialEventKind} from './special-events.ts';
import {StoryPlayer,type StoryEpisode} from './story.ts';

export type StageDuration={seconds:number;wait?:'choice'|'loop'|'interaction'|'media';readerWait?:boolean;manualSeconds?:number;movieStart?:number;missing?:string[];cueSeconds:Record<string,number>};

function readDuration(url:string,video:boolean,signal:AbortSignal):Promise<number|undefined>{
  return new Promise(resolve=>{
    if(signal.aborted){resolve(undefined);return;}
    const media=document.createElement(video?'video':'audio');
    function finish(value?:number){
      clearTimeout(timeout);
      signal.removeEventListener('abort',failed);
      media.removeEventListener('loadedmetadata',loaded);
      media.removeEventListener('error',failed);
      media.removeAttribute('src');media.load();
      resolve(value);
    }
    const failed=()=>finish();
    const loaded=()=>finish(Number.isFinite(media.duration)?media.duration:undefined);
    const timeout=window.setTimeout(failed,8000);
    signal.addEventListener('abort',failed,{once:true});
    media.addEventListener('loadedmetadata',loaded,{once:true});
    media.addEventListener('error',failed,{once:true});
    media.preload='metadata';media.src=preparedAudioURL(url);media.load();
  });
}

export async function prepareStageTiming(episode:StoryEpisode,settings:StoryPlayer['timingSettings'],options:{
  manifest:GameManifest;moveTable:Record<string,MoveRow[]>;transitions:TransitionData;
  voiceURL:(key:string)=>string|undefined;cache:Map<string,number>;signal:AbortSignal;
}){
  const {manifest,moveTable,transitions,voiceURL,cache,signal}=options;
  const speakers=manifest.scriptReactionSpeakers??{heroes:{},npcs:[]};
  const rows=Object.values(episode.events).map(event=>{
    const voiceKey=dialogueVoiceKey(event,speakers),reactionKey=resolveScriptReaction(event,speakers)?.key;
    const movie=Number(event.CGType)===8;
    const movieSource=movie?manifest.movies?.[String(event.CG)]?.url:undefined;
    const sfx=strings(event.SFX).map(key=>({key,url:key&&manifest.audio[key]}));
    return {event,voice:voiceKey&&voiceURL(voiceKey),reaction:reactionKey&&voiceURL(reactionKey),sfx,
      movie,movieURL:movieSource&&assetURL(movieSource)};
  });
  const sources=new Map<string,boolean>();
  for(const row of rows){
    for(const url of [row.voice,row.reaction])if(url&&!cache.has(url))sources.set(url,false);
    for(const {url} of row.sfx)if(url&&!cache.has(url))sources.set(url,false);
    if(row.movieURL&&!cache.has(row.movieURL))sources.set(row.movieURL,true);
  }
  const pending=sources.entries();
  await Promise.all(Array.from({length:8},async()=>{
    for(const [url,video] of pending){
      signal.throwIfAborted();
      const duration=await readDuration(url,video,signal);
      if(duration!==undefined)cache.set(url,duration);
    }
  }));
  signal.throwIfAborted();

  const simulator=new StoryPlayer(episode),camera=new CameraTimeline();
  simulator.setSpeed(settings.speed);simulator.setAutoDelay(settings.autoDelay);simulator.setAuto(true);
  let snapshot=simulator.snapshot();simulator.subscribe(value=>{snapshot=value;});
  const nodes=Array.from({length:7},()=>({x:0,y:0,alpha:1,rotation:0,scale:{x:1,y:1}}));
  const moves=new MoveTimeline({table:moveTable,coordinateSpace:'unity',actors:{getActorView:slot=>nodes[slot],playAnimation:()=>{}}});
  const phases:Record<string,StageDuration>={},voices:Record<string,number>={};
  const duration=(url:string|undefined)=>url?cache.get(url)??0:0;
  const dt=1/60;
  for(const row of rows){
    signal.throwIfAborted();
    const {event,voice,reaction,movie,movieURL}=row,id=String(event.Uid);
    const frame=episode.characters[id],moveKeys=strings(frame?.Moves),moveTimes=nums(frame?.MoveTimes);
    const moveDelays=nums(frame?.MoveDelays),moveLoops=bools(frame?.MoveRepeats),moveFlips=bools(frame?.MoveFlips);
    moves.clear();
    for(let slot=0;slot<7;slot++)if(frame?.Characters[slot]){
      moves.start(slot,Array.from({length:5},(_,index)=>{
        const channel=slot*5+index;
        return {key:moveKeys[channel]??null,delay:moveDelays[channel],duration:moveTimes[channel],loop:moveLoops[channel],flip:moveFlips[channel]};
      }));
    }
    camera.reset();camera.enter(event);
    const special=specialEventKind(event.SpecialEvent);
    let wait:StageDuration['wait']=camera.timing.loops||moves.timing.loops?'loop':undefined;
    if(special!=='none'&&special!=='bgm-language')wait='interaction';
    const missing:string[]=[];
    for(const [key,url] of [[event.Voice,voice],[event.Reaction,reaction],[movie&&event.CG,movieURL]]){
      if(key&&(typeof url!=='string'||!cache.has(url)))missing.push(String(key));
    }
    if(missing.length)wait='media';
    let transition=0;
    try{transition=movie?2*await plannedTransitionSeconds({Transition:4},transitions,manifest.actors):
      await plannedTransitionSeconds(event,transitions,manifest.actors);
    }catch{wait='media';missing.push('转场 '+String(event.Transition));}
    const visualEnd=Math.max(moves.timing.seconds,camera.timing.seconds,movie?0:transition);
    const effectsEnd=Math.max(duration(reaction),movie?transition+duration(movieURL):0);
    voices[id]=duration(voice);
    const cueSeconds:Record<string,number>={};
    for(const {index,end} of moves.channelEnds)cueSeconds['moves/'+index]=Math.max(0,end-(moveDelays[index]||0));
    for(const cue of camera.cueDurations)cueSeconds['camera/'+cue.index]=cue.seconds;
    if(voice&&cache.has(voice))cueSeconds['voice/0']=duration(voice);
    if(reaction&&cache.has(reaction))cueSeconds['reaction/0']=duration(reaction);
    if(movieURL&&cache.has(movieURL))cueSeconds['cg/0']=duration(movieURL);
    if(transition)cueSeconds['transition/0']=transition;
    row.sfx.forEach(({key,url},index)=>{
      if(url&&cache.has(url))cueSeconds['sfx/'+index]=duration(url);
      else if(key)missing.push(key);
    });
    simulator.seek(event.Uid);
    const epoch=snapshot.epoch,readerWait=!!snapshot.totalCharacters&&!Number(event.ForceAuto)&&![5,6].includes(event.TextType);
    simulator.setVoiceDuration(voices[id],epoch);
    let tick=0,manualSeconds:number|undefined;
    // The same player resolves typing, native presentation and the auto-delay gate.
    // A loop/interaction has a timed prefix and then waits at its own marker.
    const limit=Math.ceil((Math.max(visualEnd,effectsEnd,voices[id])+Math.max(0,Number(event.AutoDelay)||0)+
      snapshot.totalCharacters*.03/Math.max(.001,settings.speed*(Number(event.TextSpeed)>0?Number(event.TextSpeed):1))+30)*60);
    while(tick<limit&&snapshot.epoch===epoch&&snapshot.phase!=='choice'){
      const seconds=++tick*dt;
      if(seconds+1e-9>=visualEnd)simulator.completeVisual(epoch);
      simulator.setEffectsComplete(seconds+1e-9>=effectsEnd,epoch);
      simulator.tick(dt);
      if(readerWait&&manualSeconds===undefined&&snapshot.phase==='waiting'&&(!snapshot.presentation||snapshot.presentation.phase==='body')&&
        seconds+1e-9>=Math.max(visualEnd,effectsEnd,voices[id]))manualSeconds=seconds;
    }
    if(snapshot.phase==='choice')wait??='choice';
    if(tick===limit&&snapshot.epoch===epoch&&snapshot.phase!=='choice')wait??='interaction';
    phases[id]={seconds:Math.max(dt,tick*dt),cueSeconds,...(movie?{movieStart:transition/2}:{}),...(readerWait?{readerWait,manualSeconds}:{}),...(wait?{wait}:{}),
      ...(missing.length?{missing:[...new Set(missing)]}:{})};
  }
  return {phases,voices};
}
