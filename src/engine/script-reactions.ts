import type {AudioPort} from './audio.ts';
export interface ScriptReactionSpeakers {heroes:Record<string,string>;npcs:number[]}
export interface ScriptReactionEvent {Sender?:unknown;Reaction?:unknown;VoiceVolume?:unknown}
export interface ScriptReactionRequest {key:string;sender:number;name:string;kind:'hero'|'npc';fromLast:1;gain:number}
/** SoundClientExtensions.PlayDialogueReActionSound 0x67d7fd4: no gesture or skin lookup. */
export function resolveScriptReaction(event:ScriptReactionEvent,speakers:ScriptReactionSpeakers):ScriptReactionRequest|null {
 const sender=Number(event.Sender),name=event.Reaction;
 if(!Number.isInteger(sender)||sender<1||typeof name!=='string'||name.trim().length===0)return null;
 const hero=Object.hasOwn(speakers.heroes,String(sender));
 if(!hero&&!speakers.npcs.includes(sender))return null;
 const key=hero?`Audio/Voice/Hero/${speakers.heroes[String(sender)]}/${name}`:`Audio/Voice/NPC/${name}`;
 const volume=Number(event.VoiceVolume??1),gain=Number.isFinite(volume)?Math.max(0,Math.min(1,volume)):1;
 return {key,sender,name,kind:hero?'hero':'npc',fromLast:1,gain};
}
/**
 * DialogueSoundDetail reaction coroutine (0x798b2a4), separate from manual gestures.
 * The play port must use fixed voice source fromLast=1, never ordinary voice=0.
 * Native LoadAndPlayVoiceFixedSourceAsync waits the clip length after loading.
 */
export class ScriptReactionDirector {
 private generation=0;
 private sound:AudioPort|null=null;
 private waiting=false;
 private remaining:number|null=null;
 private detach?:()=>void;
 private play:(request:ScriptReactionRequest)=>AudioPort|null;
 private stop:(sound:AudioPort)=>void;
 constructor(play:(request:ScriptReactionRequest)=>AudioPort|null,stop:(sound:AudioPort)=>void=s=>s.pause()){
  this.play=play;this.stop=stop;
 }
 enter(event:ScriptReactionEvent,speakers:ScriptReactionSpeakers){
  this.complete();
  const request=resolveScriptReaction(event,speakers);if(!request)return;
  const generation=this.generation,sound=this.play(request);if(!sound)return;
  this.sound=sound;this.waiting=true;
  const start=()=>{
   if(this.generation!==generation||!this.waiting||this.remaining!==null)return;
   // A playing event is the browser boundary corresponding to native PlayVoiceFixedSource.
   if(Number.isFinite(sound.duration)&&sound.duration>=0){this.remaining=sound.duration;if(this.remaining===0)this.finish();}
  };
  const fail=()=>{if(this.generation===generation)this.finish();};
  sound.addEventListener('playing',start);
  sound.addEventListener('error',fail);
  this.detach=()=>{sound.removeEventListener('playing',start);sound.removeEventListener('error',fail);};
  // Non-browser ports already represent loaded clips; HTMLMediaElement waits for playing.
  if(sound.readyState===undefined)start();
 }
 /** Supply the same scaled/unscaled elapsed seconds used for this dialogue's native wait. */
 tick(dt:number){
  if(!this.waiting||this.remaining===null||!Number.isFinite(dt)||dt<0)return;
  this.remaining-=dt;if(this.remaining<=1e-12)this.finish();
 }
 /** Reaction's contribution to DialogueSoundDetail.IsEndEffect 0x798a6f4. */
 isEndEffect(context:{auto:boolean;forceAuto?:number;continueVoice?:boolean}){
  if(context.continueVoice)return false;
  if(!this.waiting)return true;
  const forceAuto=(context.forceAuto??0)>>>0;
  const delayEndEffect=forceAuto>4||(forceAuto&1)!==0;
  return !context.auto&&!(forceAuto!==0&&delayEndEffect);
 }
 private finish(){this.waiting=false;this.remaining=null;this.detach?.();this.detach=undefined;}
 /** Native Complete stops the coroutine, but does not explicitly stop this fixed source. */
 complete(){this.generation++;this.finish();}
 /** Explicit application reset/seek policy; also invalidates late browser media events. */
 clear(){this.complete();const sound=this.sound;this.sound=null;if(sound)this.stop(sound);}
}
