export interface TransitionCue {entryIndex:number;idleIndex:number;switchTime:number;idleDuration:number}
/** The shipped StoryEnd/StoryNext controllers have one unconditional, zero-blend Entry -> looping Idle. */
export function sourceTransitionCue(controller:Record<string,any>|undefined,clips:readonly {duration:number}[]):TransitionCue|undefined{
  if(!controller)return;
  const machine=controller.m_Controller?.m_StateMachineArray?.[0]?.data;
  const states=machine?.m_StateConstantArray;
  const entry=states?.[machine.m_DefaultState]?.data;
  const transitions=entry?.m_TransitionConstantArray;
  if(transitions?.length!==1)return;
  const transition=transitions[0].data,idle=states[transition.m_DestinationState]?.data;
  if(!transition.m_HasExitTime||transition.m_TransitionDuration!==0||transition.m_TransitionOffset!==0||transition.m_ConditionConstantArray?.length||!idle?.m_Loop)return;
  const clipIndex=(state:any)=>state.m_BlendTreeConstantArray?.[0]?.data.m_NodeArray?.[0]?.data.m_ClipID;
  const entryIndex=clipIndex(entry),idleIndex=clipIndex(idle);
  if(!clips[entryIndex]||!clips[idleIndex]||!(clips[idleIndex].duration>0)||entry.m_Speed!==1||idle.m_Speed!==1)return;
  return{entryIndex,idleIndex,switchTime:transition.m_ExitTime*clips[entryIndex].duration,idleDuration:clips[idleIndex].duration};
}
export function sampleTransitionCue(cue:TransitionCue,sourceTime:number){
  if(sourceTime<cue.switchTime)return{clipIndex:cue.entryIndex,time:Math.max(0,sourceTime),loop:-1};
  const time=Math.max(0,sourceTime-cue.switchTime),loop=Math.floor(time/cue.idleDuration);
  return{clipIndex:cue.idleIndex,time:time-loop*cue.idleDuration,loop};
}
