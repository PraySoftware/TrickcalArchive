import {PrefabAnimation,animationDataFromLayout,type PrefabClip,type AnimationSample} from '../render/prefab-animation.ts';
import type {UILayout} from './prefab.ts';
export interface BranchControllerFile {controller:Record<string,any>;[key:string]:unknown}
const key=(s:AnimationSample)=>s.path+'\0'+s.property;
/** The shipped one-layer Start/Idle/Select/Finish controller, rather than a general Mecanim VM. */
export class BranchAnimator {
  private states:any[];
  private clips:PrefabClip[];
  private animation:PrefabAnimation;
  private machine:any;
  private defaults=new Map<string,AnimationSample>();
  private selection?:{start:number;state:number;duration:number;offset:number};
  private diagnostics:{kind:string;path?:string;property?:string}[]=[];
  private tos:Map<number,string>;
  constructor(file:BranchControllerFile,layout:UILayout){
    const controller=file.controller.m_Controller;
    this.machine=controller.m_StateMachineArray[controller.m_LayerArray[0].data.m_StateMachineIndex].data;
    this.states=this.machine.m_StateConstantArray.map((s:any)=>s.data);
    this.tos=new Map(file.controller.m_TOS);
    this.clips=layout.animations as PrefabClip[];
    this.animation=new PrefabAnimation(animationDataFromLayout({...layout,animations:this.clips}));
    for(const clip of this.clips)for(const sample of this.animation.sample(clip.name,0)){
      const value=this.defaultValue(layout,sample);
      if(value!==undefined)this.defaults.set(key(sample),{...sample,value});
      else this.diagnostics.push({kind:'branch-animation-default-unresolved',path:sample.path,property:sample.property});
    }
  }
  private defaultValue(layout:UILayout,s:AnimationSample):number|undefined {
    const node=layout.nodes.find(n=>n.path===s.path),p=s.property,axis=p.slice(-1);
    if(!node)return;
    if(p.startsWith('scale.'))return (node.transform.m_LocalScale as any)?.[axis]??1;
    if(p.startsWith('quaternion.'))return (node.transform.m_LocalRotation as any)?.[axis]??(axis==='w'?1:0);
    if(p.startsWith('euler.'))return 0;
    if(p.startsWith('m_AnchoredPosition.'))return (node.transform.m_AnchoredPosition as any)?.[axis]??0;
    if(p.startsWith('m_SizeDelta.'))return (node.transform.m_SizeDelta as any)?.[axis]??0;
    if(p==='m_IsActive')return node.active?1:0;
    if(p.startsWith('m_Color.'))return layout.images.find(i=>i.path===s.path)?.image.m_Color?.[axis]??1;
    if(p==='m_fontColor.a')return layout.texts.find(t=>t.path===s.path)?.style.m_fontColor?.a??1;
    const component=layout.components?.find(c=>c.path===s.path&&p in c.data&&c.className==='TextMeshProEffect')??layout.components?.find(c=>c.path===s.path&&p in c.data);
    if(component&&typeof component.data[p]==='number')return component.data[p];
    if(p==='m_Alpha')return 1;
  }
  private clipFor(state:any){return this.clips[state.m_BlendTreeConstantArray[0].data.m_NodeArray[0].data.m_ClipID];}
  stateAt(time:number){
    let index=this.machine.m_DefaultState,remaining=Math.max(0,time);
    for(let guard=0;guard<this.states.length;guard++){
      const state=this.states[index],clip=this.clipFor(state);
      const transition=state.m_TransitionConstantArray.map((v:any)=>v.data).find((v:any)=>v.m_HasExitTime&&v.m_ConditionConstantArray.length===0);
      const exit=transition?transition.m_ExitTime*clip.duration/state.m_Speed:Infinity;
      if(transition&&remaining>=exit){remaining-=exit;index=transition.m_DestinationState;continue;}
      let local=remaining*state.m_Speed+state.m_CycleOffset*clip.duration;
      if(state.m_Loop&&clip.duration>0)local%=clip.duration;
      return {index,clip,time:local};
    }
    throw Error('Cyclic branch controller zero-time transition');
  }
  trigger(selected:boolean,time:number){
    if(this.selection)return;
    const eventName=selected?'Select':'Finish';
    const transition=this.machine.m_AnyStateTransitionConstantArray.map((v:any)=>v.data).find((v:any)=>v.m_ConditionConstantArray.some((c:any)=>this.tos.get(c.data.m_EventID)===eventName));
    if(!transition)throw Error(`Branch trigger ${eventName} not found`);
    this.selection={start:time,state:transition.m_DestinationState,duration:transition.m_TransitionDuration,offset:transition.m_TransitionOffset};
    this.diagnostics.push({kind:'branch-animator-transition-blend-unverified'});
  }
  get transitionDuration(){return this.selection?.duration;}
  get destinationClip(){return this.selection?this.clipFor(this.states[this.selection.state]).name:undefined;}
  private pose(name:string,time:number){const values=new Map(this.defaults);for(const s of this.animation.sample(name,time))values.set(key(s),s);return values;}
  sample(time:number):AnimationSample[]{
    const current=this.stateAt(time),old=this.pose(current.clip.name,current.time),selection=this.selection;
    if(!selection)return [...old.values()];
    const elapsed=Math.max(0,time-selection.start),state=this.states[selection.state],clip=this.clipFor(state);
    const target=this.pose(clip.name,elapsed*state.m_Speed+selection.offset*clip.duration),weight=Math.min(1,elapsed/selection.duration);
    if(weight===0)return [...old.values()];
    if(weight===1)return [...target.values()];
    const result=[...target.values()].map(s=>{
      const from=old.get(key(s))?.value??s.value;
      const discrete=s.property==='m_IsActive'||s.property==='m_Enabled';
      return {...s,value:discrete?(weight<.5?from:s.value):from+(s.value-from)*weight};
    });
    // Normalize quaternion components after mixing. Exact Mecanim rotational and
    // discrete transition evaluation remains explicitly diagnosed for comparison.
    for(const path of new Set(result.filter(s=>s.property.startsWith('quaternion.')).map(s=>s.path))){
      const q=result.filter(s=>s.path===path&&s.property.startsWith('quaternion.')),norm=Math.hypot(...q.map(s=>s.value));
      if(norm>0)for(const s of q)s.value/=norm;
    }
    return result;
  }
  getDiagnostics(){return structuredClone(this.diagnostics);}
}
