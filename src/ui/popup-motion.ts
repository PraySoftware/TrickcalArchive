import {PrefabAnimation,animationDataFromLayout,type PrefabClip,type AnimationSample} from '../render/prefab-animation.ts';
export type {BranchControllerFile} from './branch-animation.ts';
export type {PopupChromeFile} from './button-model.ts';
export interface PopupAnimationFile {
  controller:Record<string,any>;
  animations:(Omit<PrefabClip,'rootPath'>&{rootPath?:string})[];
  [key:string]:unknown;
}
/** Selection waits .5 seconds, independently of the longer Select/Exit clips. */
export class BranchSelection {
  readonly selected:number;
  time=0;
  alpha=1;
  private emitted=false;
  constructor(selected:number){this.selected=selected;}
  clip(index:number){return index===this.selected?'Dialogue_Branch_Select':'Dialogue_Branch_Exit';}
  tick(dt:number){
    if(!Number.isFinite(dt)||dt<0||this.emitted)return false;
    this.time+=dt;const t=Math.min(1,this.time/.5);
    // CN1.7 DOTween global defaultEaseType=6 (OutQuad), including settings asset.
    this.alpha=(1-t)*(1-t);
    if(this.time>=.5-1e-9){this.emitted=true;return true;}
    return false;
  }
}
/** Default states of the shipped CommonAnim_Popup controller, evaluated unscaled. */
export class PopupAnimator {
  private layers:{animation:PrefabAnimation;name:string;duration:number;speed:number;loop:boolean;offset:number}[]=[];
  private paths:Set<string>;
  constructor(file:PopupAnimationFile,layout:{nodes:{path:string}[]},rootPath:string){
    this.paths=new Set(layout.nodes.map(n=>n.path));
    const controller=file.controller.m_Controller;
    for(const [index,layer] of controller.m_LayerArray.entries()){
      if(index>0&&layer.data.m_DefaultWeight===0)continue;
      const machine=controller.m_StateMachineArray[layer.data.m_StateMachineIndex].data;
      const state=machine.m_StateConstantArray[machine.m_DefaultState].data;
      const clipId=state.m_BlendTreeConstantArray[0].data.m_NodeArray[0].data.m_ClipID;
      const clip={...file.animations[clipId],rootPath};
      if(!clip.name)throw Error(`Popup controller clip ${clipId} missing`);
      const data=animationDataFromLayout({...layout,animations:[clip]});
      // Animator silently ignores bindings absent from this prefab. Keep their
      // channel positions intact so later channels retain the original ordering.
      for(const binding of clip.bindings.genericBindings)
        data.bindingPaths[binding.path]??=`${rootPath}/__absent_binding_${binding.path}`;
      this.layers.push({animation:new PrefabAnimation(data),name:clip.name,duration:clip.duration,speed:state.m_Speed,loop:state.m_Loop,offset:state.m_CycleOffset});
    }
  }
  sample(time:number):AnimationSample[]{
    return this.layers.flatMap(layer=>{
      let t=Math.max(0,time)*layer.speed+layer.offset*layer.duration;
      if(layer.loop&&layer.duration>0)t%=layer.duration;
      return layer.animation.sample(layer.name,t).filter(s=>this.paths.has(s.path));
    });
  }
}
/** PopupBase AppearType 5: one EOF, then DOScale(1,.3), unscaled OutBack. */
export class PopupScaleMotion {
  scale=.01;
  done=false;
  private eof=true;
  private time=0;
  tick(dt:number){
    if(this.done||!Number.isFinite(dt)||dt<0)return;
    if(this.eof){this.eof=false;return;}
    this.time+=dt;
    const t=Math.min(1,this.time/.3),u=t-1;
    this.scale=t===1?1:.01+.99*(1+2.70158*u*u*u+1.70158*u*u);
    this.done=t===1;
  }
  cancel(){this.done=true;}
}
/** Source sets anchoredPosition, then DOLocalMove targets TargetPosition - (anchoredPosition - localPosition). */
export function popupBottomStartY(anchorReferenceY:number,rectHeight:number,screenHeight:number){return anchorReferenceY+rectHeight/2+screenHeight/2;}
export class PopupSlideMotion {
  y:number;
  done=false;
  private eof=true;
  private time=0;
  private start:number;
  private target:number;
  constructor(start:number,target:number){this.y=start;this.start=start;this.target=target;}
  tick(dt:number){
    if(this.done||!Number.isFinite(dt)||dt<0)return;
    if(this.eof){this.eof=false;return;}
    this.time+=dt;const t=Math.min(1,this.time/.5),u=t-1,k=1+2.70158*u*u*u+1.70158*u*u;
    this.y=t===1?this.target:this.start+(this.target-this.start)*k;this.done=t===1;
  }
  cancel(){this.done=true;}
}
