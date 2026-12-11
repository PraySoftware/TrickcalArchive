import {inheritPresentation,type DialogueEvent,type StoryEpisode} from './story.ts';
import {resolveSpecialBGM} from './special-events.ts';
import {MindController,isHiddenEvent} from './mind.ts';

export interface MonitorRouteEntry {id:number;seconds:number}

/** Reconstruct the authored route to a scrub point, including time on the current song. */
export function monitorRoute(episode:StoryEpisode,target:number,route:MonitorRouteEntry[]|undefined,language:string){
  if(!Array.isArray(route)||!route.length||route.at(-1)?.id!==target||route.length>2*Object.keys(episode.events).length)return;
  let previous:DialogueEvent|undefined,authored:DialogueEvent|undefined,music='',musicBase=0;
  const mind=new MindController(episode.events);
  const seen=new Set<number>(),prior:{event:DialogueEvent;seconds:number}[]=[];
  for(const [index,step] of route.entries()){
    const event=step&&episode.events[String(step.id)];
    if(!event||!Number.isFinite(step.seconds)||step.seconds<0)return;
    const hidden=isHiddenEvent(previous),owner=hidden?mind.snapshot().owner:null;
    const returnToOwner=owner?.Uid===step.id;
    if(seen.has(step.id)&&!returnToOwner)return;
    if(previous){
      const next=hidden?mind.next()?.event?.Uid:previous.NextEvent;
      if(next!==step.id&&!returnToOwner&&previous.HiddenEvent!==step.id&&!previous.Branchs?.includes(step.id))return;
    }
    mind.setCurrent(event);
    seen.add(step.id);
    authored=inheritPresentation(event,authored);
    const track=resolveSpecialBGM(authored,episode.events,language);
    if(track!==music){music=track;musicBase=0;}
    if(index<route.length-1){
      prior.push({event,seconds:step.seconds});
      if(music)musicBase+=step.seconds;
    }
    previous=event;
  }
  return {authored:authored!,prior,musicBase};
}
