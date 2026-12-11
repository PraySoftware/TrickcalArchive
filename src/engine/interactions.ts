import {VOICE_INTERRUPTED_EVENT,type AudioPort} from './audio.ts';
export interface ReactionRow {Uid:number;SkinUid:number;HeroUid:number;ReactionLv:number;Reaction:number;AffinityLv:number;StateType:number;Voice:string;audioKey:string|null;HeroSwapSlotOrder?:number}
interface ReactionGroup {rows:ReactionRow[];costumeAlias?:{unitUid:number;heroUid:number}}
export function costumeReactionGroup(unitUid:number,skinUid:number,rows:ReactionRow[]):ReactionGroup {
 const heroUid=rows[0]?.HeroUid;
 // Some alternate units have a separate skin with reactions all owned by the original hero.
 if(heroUid&&heroUid!==unitUid&&rows.every(row=>row.SkinUid===skinUid&&row.HeroUid===heroUid)){
  return {rows,costumeAlias:{unitUid,heroUid}};
 }
 return {rows};
}
export interface SmashGrade {grade:number;minimumStack:number;maximumStack:number|null;sfxKey:string;effectId:string}
export interface InteractionData {
 reactionTypes:Record<string,number>;stateTypes:Record<string,number>;sfx:Record<string,Record<string,string>>;
 groups:Record<string,ReactionGroup>;characters:Record<string,{defaultSkinUid:number;skinUids:number[]}>;assets:Record<string,{url:string}>;
 audioLocales?:{jpn?:Record<string,string>};
 smash?:{grades:SmashGrade[];effects:Record<string,{dataUrl:string;[key:string]:unknown}>;[key:string]:unknown};
}
export interface ReactionContext {heroUid:number;skinUid?:number;reactionLevel:number;affinityLevel:number;swapSlotOrder?:number}
/** Standalone preview policy, not recovered account state; explicit affinity=1 retains native gates. */
export function previewAffinityLevel(raw:string|null|undefined):number {
 const level=Number(raw);return Number.isFinite(level)&&level>0?level:5;
}
export interface InteractionEvent {slot:number;gesture:string;phase:string}
export interface InteractionAudioOptions {
 clock?:()=>number;
 onEffect?:(event:{slot:number;effectId:string;grade:number;stack:number})=>void;
 onInterrupted?:(slot:number)=>void;
}
/** Native ordinary selector preserves source order. ReactionLv is not an extra ceiling. */
export function reactionAudio(data:InteractionData,context:ReactionContext,gesture:string,phase:string){
 const skinUid=context.skinUid??data.characters[String(context.heroUid)]?.defaultSkinUid;
 const state=phase==='start'?0:phase==='during'?1:phase==='end2'?3:2,reaction=data.reactionTypes[gesture];
 let selected:ReactionRow|undefined;
 const group=data.groups[String(skinUid)];
 const alias=group?.costumeAlias;
 const heroUid=alias?.heroUid??context.heroUid;
 const rows=alias&&alias.unitUid!==context.heroUid?[]:group?.rows??[];
 for(const row of rows){
  if(row.SkinUid!==skinUid||row.HeroUid!==heroUid||row.Reaction!==reaction||row.StateType!==state||(row.HeroSwapSlotOrder??0)!==(context.swapSlotOrder??0))continue;
  if(row.AffinityLv>context.affinityLevel)break;selected=row;
 }
 const voice=selected?.audioKey&&data.assets[selected.audioKey]?selected.audioKey:undefined;
 return {sfx:phase==='cancel'?undefined:data.sfx[gesture]?.[phase],voice:phase==='cancel'?undefined:voice,skinUid,state};
}
type Active={gesture:string;phase:string;version:number;context:ReactionContext};
/** One native state entry starts one voice. Animation and audio share the same request. */
export class InteractionAudio {
 private active=new Map<number,Active>();private version=0;
 private voices=new Map<number,AudioPort>();private deadlines=new Map<number,number>();
 private waiting=new Map<number,{version:number;apply:()=>void}>();private silentEnds=new Set<number>();
 private stacks=new Map<number,{count:number;last:number}>();
 private data:InteractionData;private play:(key:string,channel:'sfx'|'voice')=>AudioPort|null;private stop:(sound:AudioPort)=>void;
 private options:InteractionAudioOptions;private clock:()=>number;
 constructor(data:InteractionData,play:(key:string,channel:'sfx'|'voice')=>AudioPort|null,stop:(sound:AudioPort)=>void=s=>s.pause(),options:InteractionAudioOptions={}){this.data=data;this.play=play;this.stop=stop;this.options=options;this.clock=options.clock??(()=>performance.now()/1000);}
 enter(event:InteractionEvent,context:ReactionContext){
  const {slot,gesture,phase}=event;
  if(this.silentEnds.has(slot)){this.active.delete(slot);this.waiting.delete(slot);return;}
  if(phase==='during'&&gesture!=='tickle')return;
  if(phase==='during'&&this.active.get(slot)?.phase==='during')return;
  this.waiting.delete(slot);
  if(phase==='cancel'){
   this.active.delete(slot);this.stacks.delete(slot);this.deadlines.delete(slot);
   const old=this.voices.get(slot);this.voices.delete(slot);if(old)this.stop(old);return;
  }
  const version=++this.version;
  if(phase==='start'||phase==='during')this.active.set(slot,{gesture,phase,version,context});else this.active.delete(slot);
  if(phase==='start')this.stacks.delete(slot);
  const state=reactionAudio(this.data,context,gesture,phase);
  let sfx=state.sfx;
  let effect:{slot:number;effectId:string;grade:number;stack:number}|undefined;
  if(gesture==='smash'&&phase==='end'){
   const now=this.clock(),previous=this.stacks.get(slot),count=previous&&now-previous.last<1?previous.count+1:1;
   this.stacks.set(slot,{count,last:now});
   const grade=this.data.smash?.grades.find(g=>count>=g.minimumStack&&(g.maximumStack===null||count<=g.maximumStack));
   if(grade){sfx=grade.sfxKey;effect={slot,effectId:grade.effectId,grade:grade.grade,stack:count};}
  }
  if(sfx)this.play(sfx,'sfx');
  // A state with no selected voice does not replace the fixed AudioSource.
  if(state.voice)this.playVoice(slot,state.voice);
  if(effect)this.options.onEffect?.(effect);
 }
 private playVoice(slot:number,key:string){
  const old=this.voices.get(slot);this.voices.delete(slot);if(old)this.stop(old);
  const sound=this.play(key,'voice');if(!sound)return;
  this.voices.set(slot,sound);this.deadlines.delete(slot);
  const metadata=()=>{if(this.voices.get(slot)!==sound)return;if(Number.isFinite(sound.duration)&&sound.duration>0)this.deadlines.set(slot,this.clock()+Math.max(0,sound.duration-sound.currentTime));};
  if(sound.readyState===undefined)metadata();
  sound.addEventListener('playing',metadata);
  sound.addEventListener('loadedmetadata',()=>{if(sound.readyState===undefined)metadata();},{once:true});
  sound.addEventListener('error',()=>{if(this.voices.get(slot)===sound)this.deadlines.set(slot,this.clock());},{once:true});
  sound.addEventListener(VOICE_INTERRUPTED_EVENT,()=>{
   if(this.voices.get(slot)!==sound)return;this.voices.delete(slot);this.deadlines.delete(slot);
   const pending=this.waiting.get(slot);this.waiting.delete(slot);
   if(pending){if(this.options.onInterrupted)this.options.onInterrupted(slot);else{this.silentEnds.add(slot);try{pending.apply();}finally{this.silentEnds.delete(slot);}}}
   this.active.delete(slot);
  },{once:true});
 }
 /** Tickle End1.WaitPrevVoice: poll the native clip deadline, never launch During from ended. */
 deferEnd(slot:number,apply:()=>void):boolean {
  const active=this.active.get(slot),voice=this.voices.get(slot);
  if(active?.gesture!=='tickle'||!voice||voice.ended||(this.deadlines.get(slot)??Infinity)<=this.clock())return false;
  this.waiting.set(slot,{version:active.version,apply});return true;
 }
 tick(){
  const now=this.clock();
  for(const [slot,pending] of this.waiting){
   if(this.active.get(slot)?.version!==pending.version){this.waiting.delete(slot);continue;}
   if((this.deadlines.get(slot)??Infinity)>now)continue;
   this.waiting.delete(slot);pending.apply();
  }
 }
 clear(){this.version++;this.active.clear();this.waiting.clear();this.stacks.clear();this.deadlines.clear();const old=[...this.voices.values()];this.voices.clear();for(const sound of old)this.stop(sound);}
}
