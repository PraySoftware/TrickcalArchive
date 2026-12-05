export interface HistoryEvent {
 TextIndex?:string;TextType?:number;CGType?:number;SpecialEvent?:string;
 ForceAuto?:number;DialogueEventType?:number;
}
/** CN1.7 IsValidDialogueLog / IsValidMoveDialogueLog, shared by Previous and log buttons. */
export function isHistoryEvent(event:HistoryEvent|undefined,fallbackText=''):boolean{
 return !!event&&!!(event.TextIndex??fallbackText)&&![4,8].includes(Number(event.CGType))&&
  ![4,5,6,16].includes(Number(event.TextType))&&event.SpecialEvent!=='QTEEvent';
}
export function canSeekHistory(event:HistoryEvent|undefined,fallbackText=''):boolean{
 return isHistoryEvent(event,fallbackText)&&event?.ForceAuto!==5&&event?.DialogueEventType!==1;
}
