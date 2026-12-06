export interface SpecialEventRow {Uid:number;EpisodeUid:number;NextEvent:number;SpecialEvent?:unknown;BGM?:unknown;[key:string]:unknown}
export interface SpecialEventContext {epoch:number;event:SpecialEventRow;text:string;audioLanguage:'jpn'|'kor'|'original';events:Record<string,SpecialEventRow>}
export interface SpecialEventResult {kind:'ready';text?:string;bgm?:string;skipLine?:boolean;advanceNext?:boolean}
export interface AnniversaryEventResult {visible:boolean;text:string;cutScene:boolean}
export interface SpecialEventPorts {
 quickTimeEvent?:(context:SpecialEventContext,signal:AbortSignal)=>Promise<void>;
 profile?:{getName:()=>string|null;requestName:(context:SpecialEventContext,signal:AbortSignal)=>Promise<void>};
 anniversary?:{resolve:(context:SpecialEventContext,signal:AbortSignal)=>Promise<AnniversaryEventResult>;showCutScene?:(context:SpecialEventContext,result:AnniversaryEventResult,signal:AbortSignal)=>Promise<void>};
 nativeNumericScript?:(context:SpecialEventContext,signal:AbortSignal)=>Promise<SpecialEventResult>;
}
/** Captured tokens; arbitrary similarly prefixed strings never gain an account handler. */
export const anniversarySpecialEvents=new Set([
 '1stAnnivCheckLogin','1stAnnivCheckTotalLogin','1stAnnivSkipIfFullLogin','1stAnnivCheckTotalMacaron',
 '1stAnnivSkipNotUsedMacaron','1stAnnivCheckFirstCharacter','1stAnnivSkipIfNoCharacter','1stAnnivCheckTotalFedFood',
 '1stAnnivSkipIfNotFed','1stAnnivCheckTotalSchedule','1stAnnivSkipIfNotSent','1stAnnivShowTotalPet',
 '1stAnnivShowLeavePet','1stAnnivSkipIfNoPet','1stAnnivCheckTotalThemeEventClear','1stAnnivSkipIfNoClearRecord',
 '1stAnnivCheckTotalSoloRaid','1stAnnivCheckTotalEasyModeClear','1stAnnivSkipIfClearedEasyMode','1stAnnivCheckTotalSoloEnd',
]);
/** DialogueSoundDetail.GetSelectiveBGM 0x798ac5c/GetNextDataBgm 0x798ad24. */
export function resolveSpecialBGM(event:SpecialEventRow,events:Record<string,SpecialEventRow>,audioLanguage:string):string {
 const original=typeof event.BGM==='string'?event.BGM:'';
 if(event.SpecialEvent!=='BGMSelect'||audioLanguage!=='jpn')return original;
 const next=events[String(event.Uid+1)];
 return next?.EpisodeUid===event.EpisodeUid&&typeof next.BGM==='string'&&next.BGM.length>0?next.BGM:original;
}
export type SpecialEventKind='none'|'qte'|'bgm-language'|'tutorial-name'|'anniversary'|'numeric-script'|'unknown';
export function specialEventKind(token:unknown):SpecialEventKind {
 if(token===undefined||token===null||token==='')return 'none';
 if(token==='QTEEvent')return 'qte';if(token==='BGMSelect')return 'bgm-language';if(token==='TutorialNameCheck')return 'tutorial-name';
 if(typeof token!=='string')return 'unknown';
 if(anniversarySpecialEvents.has(token))return 'anniversary';
 return /^\d+$/.test(token)?'numeric-script':'unknown';
}
export class SpecialEventDispatcher {
 private ports:SpecialEventPorts;
 private revision=0;
 private controller=new AbortController();
 private current:{status:'idle'|'waiting'|'ready'|'blocked';token:string;reason:string}={status:'idle',token:'',reason:''};
 constructor(ports:SpecialEventPorts={}){this.ports=ports;}
 get state(){return {...this.current};}
 get isEndEffect(){return this.current.status==='idle'||this.current.status==='ready';}
 async enter(context:SpecialEventContext):Promise<SpecialEventResult|null>{
  this.clear();const revision=this.revision,signal=this.controller.signal;
  const token=String(context.event.SpecialEvent??''),kind=specialEventKind(context.event.SpecialEvent);
  this.current={status:'waiting',token,reason:''};
  let result:SpecialEventResult={kind:'ready'};
  try{
   if(kind==='bgm-language')result={kind:'ready',bgm:resolveSpecialBGM(context.event,context.events,context.audioLanguage)};
   else if(kind==='qte'){
    if(!this.ports.quickTimeEvent)throw Error('QTE scene, input and route executor required');
    await this.ports.quickTimeEvent(context,signal);
   }else if(kind==='tutorial-name'){
    const profile=this.ports.profile;if(!profile)throw Error('Captured profile name or native name-entry port required');
    if(!profile.getName())await profile.requestName(context,signal);
    if(this.revision!==revision)return null;
    if(!profile.getName())throw Error('Profile name is still absent');
    result={kind:'ready',advanceNext:true};
   }else if(kind==='anniversary'){
    const account=this.ports.anniversary;if(!account)throw Error('Recorded anniversary eligibility, text and cutscene context required');
    const native=await account.resolve(context,signal);if(this.revision!==revision)return null;
    if(typeof native?.visible!=='boolean'||typeof native.text!=='string'||typeof native.cutScene!=='boolean')throw Error('Invalid recorded anniversary result');
    if(!native.visible)result={kind:'ready',skipLine:true};
    else{
     if(native.cutScene){if(!account.showCutScene)throw Error('Native anniversary cutscene port required');await account.showCutScene(context,native,signal);}
     result={kind:'ready',text:native.text};
    }
   }else if(kind==='numeric-script'){
    if(!this.ports.nativeNumericScript)throw Error('Numeric Anime SpecialEvent consumer remains unresolved; native script port required');
    // Preserve the exact source token; its numeric value is not evidence of an event jump.
    result=await this.ports.nativeNumericScript(context,signal);
    if(result?.kind!=='ready')throw Error('Invalid native script result');
   }else if(kind==='unknown')throw Error('Unknown exact SpecialEvent token: '+token);
   if(this.revision!==revision)return null;
   this.current={status:'ready',token,reason:''};return result;
  }catch(error){
   if(this.revision!==revision)return null;
   this.current={status:'blocked',token,reason:error instanceof Error?error.message:String(error)};return null;
  }
 }
 clear(){
  this.revision++;this.controller.abort();this.controller=new AbortController();this.current={status:'idle',token:'',reason:''};
 }
}
