import {dialogueParts} from './dialogue-markup.ts';
import {TextPresentation,textPresentationTiming,type TextPresentationState,type RetiringPresentation} from './text-presentation.ts';
import {getTextMotion,textMotionTiming} from './text-motion.ts';
import {AutoAdvanceClock} from './auto-advance.ts';
import {MindController,appendMindHistory,type MindTransition} from './mind.ts';
import {canSeekHistory} from './history-policy.ts';
import {applyPlayerName} from './player-profile.ts';
export type {TextPresentationState,RetiringPresentation} from './text-presentation.ts';

export interface DialogueEvent {
  Uid:number; EpisodeUid:number; NextEvent:number; TextType:number; TextIndex:string;
  Branchs?:number[]; BranchTexts?:(string|null)[]; AutoDelay?:number; ForceAuto?:number;
  TextSpeed?:number; TextConnect?:number; Sender?:number; SenderName?:string; BubbleMove?:number;
  BG?:(string|null)[];BGM?:string;
  [key:string]:unknown;
}
export interface CharacterFrame {
  Characters:number[]; Moves?:(string|null)[]; [key:string]:unknown;
}
export interface ChapterData {
  ChapterUid:number;
  episodes:Record<string,{events:Record<string,DialogueEvent>;characters:Record<string,CharacterFrame>}>;
}
export interface StoryEpisode {
  uid:number; chapterUid:number; title:string; events:Record<string,DialogueEvent>;
  characters:Record<string,CharacterFrame>; texts:Record<string,string>;
}
export interface Choice { slot:number; target:number; key:string; text:string }
export interface HistoryEntry { uid:number; text:string; sender:string }
export type Phase='idle'|'typing'|'waiting'|'choice'|'ended';
export interface StorySnapshot {
  epoch:number; phase:Phase; event:DialogueEvent|null; characters:CharacterFrame|undefined;
  text:string; plainText:string; visibleCharacters:number; totalCharacters:number;
  choices:Choice[]; history:HistoryEntry[]; elapsed:number; auto:boolean; paused:boolean;
  discontinuous:boolean;
  presentation?:TextPresentationState;
  retiringPresentation?:RetiringPresentation;
  retiringPresentations?:RetiringPresentation[];
}

export function plainText(text:string):string {
  let plain='';
  for(const part of dialogueParts(text))if(typeof part==='string')plain+=part;
  return plain;
}
const GRAPHEME_SEGMENTER = new Intl.Segmenter(undefined, {granularity: 'grapheme'});
export function graphemes(text:string):string[] {
  return [...GRAPHEME_SEGMENTER.segment(text)].map(x=>x.segment);
}
export function buildEpisode(chapter:ChapterData,uid:number,texts:Record<string,string>,title=''):StoryEpisode {
  const ep=chapter.episodes[String(uid)];
  if(!ep)throw new Error(`剧情 ${uid} 不存在`);
  for(const [key,event] of Object.entries(ep.events)) {
    if(Number(key)!==event.Uid||event.EpisodeUid!==uid)throw new Error('剧情事件主键不一致');
  }
  return {uid,chapterUid:chapter.ChapterUid,title,events:ep.events,characters:ep.characters,texts};
}
/** A shortest valid graph path, including branch edges and excluding orphan numeric rows. */
export function eventPath(episode:StoryEpisode,target:number):DialogueEvent[]{
  const start=Math.min(...Object.keys(episode.events).map(Number));
  const parents=new Map<number,number|null>([[start,null]]),queue=[start];
  for(let cursor=0;cursor<queue.length;cursor++){
    const uid=queue[cursor],event=episode.events[String(uid)];if(!event)continue;if(uid===target)break;
    for(const next of [event.NextEvent,...event.Branchs??[],Number(event.HiddenEvent)||0])if(next>0&&episode.events[String(next)]&&!parents.has(next)){parents.set(next,uid);queue.push(next);}
  }
  if(!parents.has(target))return [];
  const path:DialogueEvent[]=[];let uid:number|null=target;
  while(uid!==null){path.push(episode.events[String(uid)]);uid=parents.get(uid)??null;}
  return path.reverse();
}
export function inheritedState(episode:StoryEpisode,uid:number):DialogueEvent{
  const target=episode.events[String(uid)];if(!target)throw Error(`事件 ${uid} 不存在`);
  let state:DialogueEvent|undefined;
  for(const event of eventPath(episode,uid))state=inheritPresentation(event,state);
  return state??inheritPresentation(target);
}

export function inheritPresentation(event:DialogueEvent,previous?:DialogueEvent):DialogueEvent{
  const background=[...(previous?.BG??['Black_black_black',null])];
  const prevTypes=Array.isArray(previous?.BGType)?previous!.BGType:[0,0];
  const bgType=[Number(prevTypes[0]??0),Number(prevTypes[1]??0)];
  const rawTypes=Array.isArray(event.BGType)?event.BGType:[];
  for(const [index,value] of (Array.isArray(event.BG)?event.BG:[]).entries()){
    if(typeof value==='string'&&value){
      background[index]=value;
      bgType[index]=Number(rawTypes[index]??0);
    }
  }
  return {...event,BG:background,BGType:bgType,BGM:event.BGM||previous?.BGM||''};
}

export class StoryPlayer {
  readonly episode:StoryEpisode;
  private phase:Phase='idle';
  private event:DialogueEvent|null=null;
  private epoch=0;
  private discontinuous=false;
  private elapsed=0;
  private automatic=new AutoAdvanceClock();
  private revealed=0;
  private auto=false;
  private paused=false;
  private speed=1;
  private autoDelay=1;
  private text='';
  private plain='';
  private letters:string[]=[];
  private history:HistoryEntry[]=[];
  private recorded=new Set<number>();
  private listeners=new Set<(s:StorySnapshot)=>void>();
  private visualComplete=false;
  private effectsComplete=true;
  private voiceDuration=0;
  private voiceReplayVersion=0;
  private presentation?:TextPresentation;
  private retiringPresentations:RetiringPresentation[]=[];
  private playerName='教主';
  readonly mind:MindController<DialogueEvent>;
  constructor(episode:StoryEpisode,playerName='教主'){this.episode=episode;this.playerName=playerName||'教主';this.mind=new MindController(episode.events);}
  private localizeText(raw:string):string{return applyPlayerName(raw,this.playerName);}
  setPlayerName(name:string){
    const next=name||'教主';
    if(next===this.playerName)return;
    this.playerName=next;
    this.setTexts(this.episode.texts);
  }
  replaceRows(rows:Pick<StoryEpisode,'events'|'characters'>){
    this.episode.events=rows.events;this.episode.characters=rows.characters;
    this.mind.replaceEvents(rows.events);
  }
  subscribe(listener:(s:StorySnapshot)=>void):()=>void {this.listeners.add(listener);return()=>this.listeners.delete(listener);}
  private emit(){const snapshot=this.snapshot();for(const listener of this.listeners)listener(snapshot);}
  snapshot():StorySnapshot {
    const latestRetiring=this.retiringPresentations.at(-1);
    return {epoch:this.epoch,phase:this.phase,event:this.event,
      characters:this.event?this.episode.characters[String(this.event.Uid)]:undefined,
      text:this.text,plainText:this.plain,visibleCharacters:Math.min(Math.floor(this.revealed),this.letters.length),
      totalCharacters:this.letters.length,choices:this.choices(),history:[...this.history],
      elapsed:this.elapsed,auto:this.auto,paused:this.paused,discontinuous:this.discontinuous,
      ...(this.presentation?{presentation:this.presentation.state}:{}),
      ...(latestRetiring?{retiringPresentation:{...latestRetiring},retiringPresentations:this.retiringPresentations.map(r=>({...r}))}:{})};
  }
  start(){this.history=[];this.recorded.clear();this.enter(Math.min(...Object.keys(this.episode.events).map(Number)),true);}
  private enter(uid:number,discontinuous=false,previous?:DialogueEvent){
    this.discontinuous=discontinuous;
    this.presentation=undefined;
    if(discontinuous)this.retiringPresentations=[];
    this.epoch++;this.voiceReplayVersion++;this.automatic.clear();this.elapsed=0;this.revealed=0;this.visualComplete=false;this.effectsComplete=true;this.voiceDuration=0;
    this.event=this.episode.events[String(uid)]??null;
    this.mind.setCurrent(this.event,{reset:discontinuous,previous});
    if(!this.event){this.phase='ended';this.text='';this.plain='';this.letters=[];this.emit();return;}
    const key=this.event.TextIndex;
    this.text=key?this.localizeText(this.episode.texts[key]??`[缺少文本：${key}]`):'';
    this.plain=plainText(this.text);this.letters=graphemes(this.plain);
    if(this.event.TextType===5||this.event.TextType===6){this.presentation=new TextPresentation(this.event.TextType===6?'info':'title');this.revealed=this.letters.length;this.phase='waiting';}
    else{
      const motion=getTextMotion(this.event.TextType,Number(this.event.BubbleMove??0));
      if(this.event.TextType===12)this.presentation=new TextPresentation('narration');
      else if(motion)this.presentation=new TextPresentation(motion.kind,motion.moveType);
      this.phase=this.letters.length?'typing':'waiting';
    }
    this.emit();
  }
  isCurrent(epoch:number){return epoch===this.epoch&&this.phase!=='ended';}
  seek(uid:number,from?:number){
    if(!this.episode.events[String(uid)])throw new Error(`事件 ${uid} 不存在`);
    this.history=[];this.recorded.clear();this.enter(uid,true,from===undefined?undefined:this.episode.events[String(from)]);
  }
  /** Resume mid-episode playback while restoring prior dialogue history along the valid path. */
  resume(uid:number){
    if(!this.episode.events[String(uid)])throw new Error(`事件 ${uid} 不存在`);
    const prior=eventPath(this.episode,uid).slice(0,-1);
    const history:HistoryEntry[]=[];
    const recorded=new Set<number>();
    for(const event of prior){
      const text=event.TextIndex?this.localizeText(this.episode.texts[event.TextIndex]??''):'';
      if(plainText(text)&&!recorded.has(event.Uid)){
        history.push({uid:event.Uid,text,sender:event.SenderName??''});
        recorded.add(event.Uid);
      }
    }
    this.history=history;
    this.recorded=recorded;
    this.enter(uid,true,prior.at(-1));
  }
  rewind(uid?:number){
    const index=this.history.findLastIndex(h=>(uid===undefined?h.uid!==this.event?.Uid:h.uid===uid)&&canSeekHistory(this.episode.events[String(h.uid)]));
    if(index<0)return;
    const target=this.history[index].uid;this.history=this.history.slice(0,index);
    this.recorded=new Set(this.history.map(h=>h.uid));this.enter(target,true);
  }
  hasPrevious():boolean{return this.history.some(h=>h.uid!==this.event?.Uid&&canSeekHistory(this.episode.events[String(h.uid)]));}
  setAuto(value:boolean){this.auto=value;this.emit();}
  setPaused(value:boolean){if(this.paused===value)return;this.paused=value;this.emit();}
  setSpeed(value:number){if(Number.isFinite(value)&&value>0)this.speed=value;}
  /** Relocalize in place: no graph entry, camera/audio replay or clock reset. */
  setTexts(texts:Record<string,string>){
    const ratio=this.letters.length?this.revealed/this.letters.length:1;
    this.episode.texts=texts;
    this.text=this.event?.TextIndex?this.localizeText(texts[this.event.TextIndex]??`[${this.event.TextIndex}]`):'';
    this.plain=plainText(this.text);this.letters=graphemes(this.plain);
    this.revealed=this.phase==='typing'?Math.min(1,ratio)*this.letters.length:this.letters.length;
    this.history=this.history.map(h=>({...h,text:this.localizeText(texts[this.episode.events[String(h.uid)]?.TextIndex]??h.text)}));
    this.emit();
  }
  setAutoDelay(seconds:number){if(Number.isFinite(seconds)&&seconds>=0)this.autoDelay=seconds;}
  get timingSettings(){return {speed:this.speed,autoDelay:this.autoDelay};}
  setVoiceDuration(seconds:number,epoch:number){if(this.isCurrent(epoch)&&Number.isFinite(seconds))this.voiceDuration=Math.max(0,seconds);}
  /** An explicit language replay starts a fresh wait, including metadata latency. */
  waitForVoiceReplay(epoch:number){
    if(!this.isCurrent(epoch))return (_seconds:number)=>{};
    const version=++this.voiceReplayVersion;this.automatic.clear();this.voiceDuration=Infinity;
    return (seconds:number)=>{if(this.isCurrent(epoch)&&version===this.voiceReplayVersion&&Number.isFinite(seconds))this.voiceDuration=this.elapsed+Math.max(0,seconds);};
  }
  completeVisual(epoch:number){if(this.isCurrent(epoch))this.visualComplete=true;}
  setEffectsComplete(complete:boolean,epoch:number){if(this.isCurrent(epoch))this.effectsComplete=complete;}
  completeNativeEvent(epoch:number,record=false){
    if(!this.isCurrent(epoch)||!this.event||this.phase==='ended'||this.phase==='choice')return;
    if(!record)this.recorded.add(this.event.Uid);
    this.finishEvent();
  }
  completeText(){
    if(this.presentation?.kind==='title'||this.presentation?.kind==='info')return;
    const intro=this.presentation?.state.phase==='intro';
    if(intro)this.presentation!.complete();
    if(this.phase!=='typing'){if(intro)this.emit();return;}
    this.revealed=this.letters.length;this.phase='waiting';this.emit();
  }
  private choices():Choice[]{
    if(!this.event)return [];
    return (this.event.Branchs??[]).flatMap((target,slot)=>{
      if(target<=0)return [];
      const key=this.event!.BranchTexts?.[slot]??'';
      return [{slot,target,key,text:this.localizeText(this.episode.texts[key]??key)}];
    });
  }
  private record(){
    if(this.event&&this.plain&&!this.recorded.has(this.event.Uid)){
      const shown=appendMindHistory(this.history.map(h=>this.episode.events[String(h.uid)]),this.event);
      this.history=shown.map(e=>({uid:e.Uid,text:e.TextIndex?this.localizeText(this.episode.texts[e.TextIndex]??''):'',sender:e.SenderName??''}));
      this.recorded=new Set(this.history.map(h=>h.uid));
    }
  }
  enterMind():boolean{return this.applyMind(this.mind.enter());}
  revertMind():boolean{return this.applyMind(this.mind.revert());}
  private applyMind(plan:MindTransition<DialogueEvent>|undefined):boolean{
    if(!plan||this.paused||this.phase==='ended')return false;
    this.record();if(plan.stopAuto)this.auto=false;
    this.enter(plan.event?.Uid??0);
    if(plan.kind==='branch'){this.completeText();this.phase='choice';this.emit();}
    return true;
  }
  advance(){
    if(this.paused||!this.event||this.phase==='ended'||this.phase==='choice')return;
    if(this.presentation?.kind==='title'||this.presentation?.kind==='info'){this.presentation.complete();this.emit();return;}
    if(this.phase==='typing'){this.completeText();return;}
    if(this.presentation){
      if(this.presentation.state.phase==='intro'){this.presentation.complete();this.emit();return;}
    }
    if(this.choices().length){this.finishEvent();return;}
    this.retireText();
    this.finishEvent();
  }
  private retireText(){
    const kind=this.presentation?.kind;
    if(kind&&kind!=='title'&&kind!=='info'&&this.event&&this.text){
      this.retiringPresentations.push({kind,phase:'outro',time:0,
        duration:kind==='normal'?textMotionTiming.normalOutro:kind==='clear'?textMotionTiming.clearOutro:kind==='anime'?textMotionTiming.animeOutro:textPresentationTiming.narrationOutro,
        eventUid:this.event.Uid,epoch:this.epoch,...(kind==='narration'?{}:{motion:kind==='anime'?'fade' as const:'bounce' as const})});
      this.presentation=undefined;
    }
  }
  private finishEvent(){
    if(!this.event)return;
    this.automatic.clear();
    this.record();
    const plan=this.mind.next({auto:this.auto});
    if(plan?.kind==='enter'){this.applyMind(plan);return;}
    if(this.choices().length){this.phase='choice';this.emit();return;}
    if(plan)this.applyMind(plan);
  }
  choose(slot:number){
    const choice=this.choices().find(c=>c.slot===slot);
    if(this.phase!=='choice'||!choice)throw new Error('无效的选项槽位');
    this.record();this.retireText();this.enter(choice.target);
  }
  tick(dt:number,holdNavigation=false){
    if(!Number.isFinite(dt)||dt<=0||this.paused)return;
    if(this.retiringPresentations.length){
      const step=Math.min(dt,1);
      for(const item of this.retiringPresentations)item.time=Math.min(item.duration,item.time+step);
      this.retiringPresentations=this.retiringPresentations.filter(item=>item.time+1e-12<item.duration);
      this.emit();
    }
    if(!this.event||this.phase==='ended'||this.phase==='choice')return;
    dt=Math.min(dt,1);this.elapsed+=dt;
    if(this.presentation){this.tickPresentation(dt,holdNavigation);return;}
    let waitingSeconds=dt;
    if(this.phase==='typing'){
      const before=Math.floor(this.revealed);
      const eventSpeed=Number(this.event.TextSpeed??1),rate=1/.03*this.speed*(eventSpeed>0?eventSpeed:1);
      const typingSeconds=Math.min(dt,Math.max(0,(this.letters.length-this.revealed)/rate));
      this.revealed+=typingSeconds*rate;waitingSeconds-=typingSeconds;
      if(this.revealed+1e-9>=this.letters.length){this.revealed=this.letters.length;this.phase='waiting';this.emit();}
      else if(Math.floor(this.revealed)!==before)this.emit();
    }
    const force=Number(this.event.ForceAuto??0);
    const title=this.event.TextType===5;
    const empty=!this.plain;
    const delay=force===5||empty&&Number(this.event.Transition??0)>0?0:
      Math.max(Number(this.event.AutoDelay??0),title?2.5:empty?.04:this.autoDelay);
    const canArm=this.phase==='waiting'&&this.visualComplete&&this.effectsComplete&&this.elapsed>=this.voiceDuration&&(this.auto||force>0||empty||title);
    if(!holdNavigation)this.advanceAutomatically(dt,waitingSeconds,canArm,delay);
  }
  private advanceAutomatically(dt:number,readySeconds:number,canArm:boolean,delay:number,title=false):boolean {
    const armed=this.automatic.isArmed(this.epoch);
    if(!armed&&canArm)this.automatic.arm(this.epoch,delay);
    // An armed wait belongs to this epoch: later Auto/setting changes are not a cancellation.
    const elapsed=armed?dt:Math.min(readySeconds,Math.max(0,this.elapsed-this.voiceDuration));
    if(!this.automatic.tick(this.epoch,elapsed))return false;
    if(title)this.finishEvent();else this.advance();
    return true;
  }
  private tickPresentation(dt:number,holdNavigation=false){
    const presentation=this.presentation!,event=this.event!;
    const prevPhase=presentation.state.phase,prevTextPhase=this.phase,before=Math.floor(this.revealed);
    const step=presentation.tick(dt);
    if(presentation.kind==='title'||presentation.kind==='info'){
      const canArm=presentation.isComplete&&this.visualComplete&&this.effectsComplete&&this.elapsed>=this.voiceDuration;
      if(!holdNavigation&&this.advanceAutomatically(dt,step.finishedSeconds,canArm,Math.max(0,Number(event.AutoDelay)||0),true))return;
      this.emit();return;
    }
    let waitingSeconds=step.bodySeconds;
    if(presentation.state.phase==='body'&&this.phase==='typing'){
      const eventSpeed=Number(event.TextSpeed??1),rate=1/.03*this.speed*(eventSpeed>0?eventSpeed:1);
      const typingSeconds=Math.min(step.bodySeconds,Math.max(0,(this.letters.length-this.revealed)/rate));
      this.revealed+=typingSeconds*rate;waitingSeconds-=typingSeconds;
      if(this.revealed+1e-9>=this.letters.length){this.revealed=this.letters.length;this.phase='waiting';}
    }
    if(presentation.state.phase==='body'&&this.phase==='waiting'){
      const force=Number(event.ForceAuto??0),empty=!this.plain;
      const delay=force===5?0:Math.max(Number(event.AutoDelay)||0,empty?.04:this.autoDelay);
      const canArm=this.visualComplete&&this.effectsComplete&&this.elapsed>=this.voiceDuration&&(this.auto||force>0||empty);
      if(!holdNavigation&&this.advanceAutomatically(dt,waitingSeconds,canArm,delay))return;
    }
    if(prevPhase==='intro'||presentation.state.phase!==prevPhase||this.phase!==prevTextPhase||Math.floor(this.revealed)!==before)this.emit();
  }
  end(){this.record();this.enter(0);}
}
