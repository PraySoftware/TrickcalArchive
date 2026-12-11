/** Source DialogueEventType.Hidden, not TextType, identifies an inner thought. */
export interface MindEvent {
  Uid:number; EpisodeUid:number; NextEvent:number;
  DialogueEventType?:number; HiddenEvent?:number; ForceAuto?:number;
  Branchs?:readonly number[];
}
export interface MindState<T extends MindEvent> {
  current:T|null; previous:T|null; owner:T|null;
  isMind:boolean; canEnter:boolean; canRevert:boolean;
}
export interface MindTransition<T extends MindEvent> {
  kind:'enter'|'revert'|'next'|'branch'|'end';
  event:T|null; owner:T|null;
  /** The native handlers finish current effects before SetDialogueData(false). */
  completeLayers:true;
  /** Only explicit Mind / Revert handlers force ScenarioManager.SetAuto(false). */
  stopAuto:boolean;
}
export interface MindGate {animationBlocked?:boolean}
export interface MindDiagnostic {kind:'mind-target-missing'|'mind-owner-missing';uid:number;target?:number}
export function isHiddenEvent(event:MindEvent|null|undefined):boolean{return event?.DialogueEventType===1;}
/** DialogueClientExtensions.IsSkipHidden: the two hidden-aware ForceAuto values are 3 and 4. */
export function skipsHidden(forceAuto:number=0):boolean{return forceAuto!==3&&forceAuto!==4;}

/**
 * Plans source event transitions. The caller commits a plan only after its normal
 * event-entry path accepts it, by calling setCurrent(plan.event). No row is mutated.
 * Loading/seeking an event corresponds to native SetDialogueData(data,true): reset.
 */
export class MindController<T extends MindEvent> {
  private events:Record<string,T>;
  private current:T|null=null;
  private previous:T|null=null;
  private diagnostics:MindDiagnostic[]=[];
  constructor(events:Record<string,T>){this.events=events;}
  replaceEvents(events:Record<string,T>){
    this.events=events;
    this.current=this.current?events[this.current.Uid]??null:null;
    this.previous=this.previous?events[this.previous.Uid]??null:null;
  }
  setCurrent(event:T|null,options:{reset?:boolean;previous?:T}={}){
    this.previous=options.reset?(options.previous??null):this.current;this.current=event;
  }
  private findOwner():T|null{
    const current=this.current;if(!current||!isHiddenEvent(current))return null;
    // Native PrevData wins. The fallback is a table predicate, not uid - 10.
    return this.previous??Object.values(this.events).find(e=>e.EpisodeUid===current.EpisodeUid&&e.HiddenEvent===current.Uid)??null;
  }
  snapshot():MindState<T>{
    const isMind=isHiddenEvent(this.current),owner=this.findOwner();
    return {current:this.current,previous:this.previous,owner,isMind,
      canEnter:(this.current?.HiddenEvent??0)>0,
      canRevert:isMind};
  }
  private target(uid:number,source:T):T|null{
    const event=this.events[String(uid)];
    if(event&&event.EpisodeUid===source.EpisodeUid)return event;
    if(!this.diagnostics.some(d=>d.kind==='mind-target-missing'&&d.uid===source.Uid&&d.target===uid))this.diagnostics.push({kind:'mind-target-missing',uid:source.Uid,target:uid});
    return null;
  }
  private plan(kind:MindTransition<T>['kind'],event:T|null,owner:T|null,stopAuto=false):MindTransition<T>{
    return {kind,event,owner,completeLayers:true,stopAuto};
  }
  enter(gate:MindGate={}):MindTransition<T>|undefined{
    const current=this.current;if(gate.animationBlocked||!current||(current.HiddenEvent??0)<=0)return;
    const event=this.target(current.HiddenEvent!,current);if(!event)return;
    return this.plan('enter',event,current,true);
  }
  revert(gate:MindGate={}):MindTransition<T>|undefined{
    if(gate.animationBlocked||!isHiddenEvent(this.current))return;
    const owner=this.findOwner();if(!owner){this.missingOwner();return;}
    return this.plan('revert',owner,owner,true);
  }
  next(options:MindGate&{auto?:boolean}={}):MindTransition<T>|undefined{
    const current=this.current;if(options.animationBlocked||!current)return;
    if(isHiddenEvent(current)){
      const owner=this.findOwner();if(!owner){this.missingOwner();return;}
      // Native hidden completion revisits a branch owner so its branch layer can run.
      if(owner.Branchs?.some(uid=>uid>0))return this.plan('branch',owner,owner);
      return this.nextEvent(owner,owner);
    }
    if((options.auto||!skipsHidden(current.ForceAuto))&&(current.HiddenEvent??0)>0){
      const event=this.target(current.HiddenEvent!,current);if(!event)return;
      return this.plan('enter',event,current);
    }
    return this.nextEvent(current,null);
  }
  private nextEvent(source:T,owner:T|null):MindTransition<T>|undefined{
    if(source.NextEvent<=0)return this.plan('end',null,owner);
    const event=this.target(source.NextEvent,source);if(!event)return;
    return this.plan('next',event,owner);
  }
  private missingOwner(){if(this.current&&!this.diagnostics.some(d=>d.kind==='mind-owner-missing'&&d.uid===this.current!.Uid))this.diagnostics.push({kind:'mind-owner-missing',uid:this.current.Uid});}
  getDiagnostics():MindDiagnostic[]{return this.diagnostics.map(d=>({...d}));}
}

/** ScenarioManager.AddShowDialogueData; use the complete shown list before log filtering. */
export function appendMindHistory<T extends MindEvent>(shown:readonly T[],event:T):T[]{
  const result=[...shown];if(result.some(e=>e.Uid===event.Uid&&e.EpisodeUid===event.EpisodeUid))return result;
  if(isHiddenEvent(event)){
    const owner=result.findIndex(e=>e.EpisodeUid===event.EpisodeUid&&e.HiddenEvent===event.Uid);
    result.splice(owner<0?result.length:owner+1,0,event);return result;
  }
  for(let i=result.length-1;i>=0;i--){
    const previous=result[i];if(previous.EpisodeUid!==event.EpisodeUid)continue;
    if(previous.NextEvent===event.Uid||previous.Branchs?.includes(event.Uid)){
      const keep=i+1+(previous.HiddenEvent===result[i+1]?.Uid?1:0);
      result.splice(keep);break;
    }
  }
  result.push(event);return result;
}
