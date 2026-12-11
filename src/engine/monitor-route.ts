import {inheritPresentation,type DialogueEvent,type StoryEpisode} from './story.ts';
import {resolveSpecialBGM} from './special-events.ts';

export interface MonitorRouteEntry {id:number;seconds:number}

/** Reconstruct the authored route to a scrub point, including time on the current song. */
export function monitorRoute(episode:StoryEpisode,target:number,route:MonitorRouteEntry[]|undefined,language:string){
  if(!Array.isArray(route)||!route.length||route.at(-1)?.id!==target||route.length>Object.keys(episode.events).length)return;
  let previous:DialogueEvent|undefined,authored:DialogueEvent|undefined,music='',musicBase=0;
  const seen=new Set<number>(),prior:{event:DialogueEvent;seconds:number}[]=[];
  for(const step of route){
    const event=step&&episode.events[String(step.id)];
    if(!event||seen.has(step.id)||!Number.isFinite(step.seconds)||step.seconds<0)return;
    if(previous&&previous.NextEvent!==step.id&&previous.HiddenEvent!==step.id&&!previous.Branchs?.includes(step.id))return;
    seen.add(step.id);
    authored=inheritPresentation(event,authored);
    const track=resolveSpecialBGM(authored,episode.events,language);
    if(track!==music){music=track;musicBase=0;}
    if(step.id!==target){
      prior.push({event,seconds:step.seconds});
      if(music)musicBase+=step.seconds;
    }
    previous=event;
  }
  return {authored:authored!,prior,musicBase};
}
