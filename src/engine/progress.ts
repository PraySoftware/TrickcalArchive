interface ProgressEvent {Uid:number;NextEvent:number;HiddenEvent?:unknown;BranchType?:unknown;Branchs?:number[];BranchTexts?:(string|null)[]}
/** DialoguePathBuilder.BuildDialoguePathTo(ep,0,10), not sorted row count or maximum UID. */
export function progressEndUid(events:Record<string,ProgressEvent>):number {
 const visited=new Set<number>();let uid=10,last=0;
 const branches=(e:ProgressEvent)=>Number(e.BranchType)===7||(e.Branchs?.some((n,i)=>n>0&&Boolean(e.BranchTexts?.[i]))??false);
 const loops=(start:number,target:number)=>{
  const seen=new Set<number>();let next=start;
  while(next>0&&!seen.has(next)){
   if(next===target)return true;
   seen.add(next);const e=events[String(next)];if(!e||branches(e))return false;next=e.NextEvent;
  }
  return false;
 };
 while(uid>0&&!visited.has(uid)){
  const e=events[String(uid)];if(!e)break;
  visited.add(uid);last=uid;
  const hidden=Number(e.HiddenEvent??0);if(hidden>0&&!visited.has(hidden)&&events[String(hidden)])last=hidden;
  if(branches(e)){
   const index=(e.Branchs??[]).findIndex((next,i)=>next>0&&Boolean(e.BranchTexts?.[i])&&!loops(next,uid));
   if(index<0)break;uid=e.Branchs![index];
  }else uid=e.NextEvent;
 }
 return last;
}
export function dialogueProgress(currentUid:number,endUid:number){return endUid>0?Math.max(0,Math.min(1,currentUid/endUid)):0;}
