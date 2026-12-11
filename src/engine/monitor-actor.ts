import type {CharacterFrame,DialogueEvent} from './story.ts';
import {nativeBattleStanding,nativeStoryAnimation} from '../actors/native-animation.ts';
import {MoveTimeline,type MoveRow} from '../render/moves.ts';
import {nums,strings,bools} from '../types.ts';

export function frameMoves(frame:CharacterFrame,slot:number){
  const keys=strings(frame.Moves),delays=nums(frame.MoveDelays),durations=nums(frame.MoveTimes);
  const loops=bools(frame.MoveRepeats),flips=bools(frame.MoveFlips);
  return Array.from({length:5},(_,channel)=>{
    const i=slot*5+channel;
    return {key:keys[i]||null,delay:delays[i]||0,duration:durations[i]||0,loop:loops[i]||false,flip:flips[i]||false};
  });
}

/** Elapsed time on the target's actual Spine clip at the start of a route event. */
export function monitorActorTime(prior:readonly {event:DialogueEvent;seconds:number}[],frames:Record<string,CharacterFrame>,
  slot:number,available:string[],target:string,sameRig:(frame:CharacterFrame)=>boolean,table:Record<string,readonly MoveRow[]>){
  let begin=prior.length;
  while(begin>0){
    const frame=frames[prior[begin-1].event.Uid];
    if(!frame?.Characters[slot]||!sameRig(frame))break;
    begin--;
  }
  let motion='',start=0,time=0;
  const node={x:0,y:0,alpha:1,rotation:0,scale:{x:1,y:1}};
  const moves=new MoveTimeline({table,coordinateSpace:'unity',actors:{getActorView:()=>node,
    playAnimation:(_slot,name)=>available.includes(name)},
    onAnimationStart:(_slot,name,offset)=>{motion=name;start=time+offset;}});
  for(let i=begin;i<prior.length;i++){
    const {event,seconds}=prior[i],frame=frames[event.Uid];
    const name=nativeStoryAnimation(strings(frame.Motions)[slot]||undefined,nativeBattleStanding(nums(frame.CharacterTypes)[slot]||0),available).name;
    if(available.includes(name)&&motion!==name){motion=name;start=time;}
    const channels=frameMoves(frame,slot);
    if(channels.some(c=>c.key&&table[c.key]?.some(row=>row.MoveType===18))){
      moves.start(slot,channels);moves.tick(seconds);moves.clear();
    }
    time+=seconds;
  }
  return target===motion?Math.max(0,time-start):0;
}
