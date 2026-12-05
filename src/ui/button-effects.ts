export interface ButtonScale {x:number;y:number}
export interface ButtonEffectTarget {scale:ButtonScale}
export interface ButtonExtendSource {
  UseScaled?:number|boolean;UseReleaseAction?:number|boolean;UseButtonSound?:number|boolean;
  BaseScale:ButtonScale;PressedScale:ButtonScale;ReleaseScale:ButtonScale;
  ClickSoundName?:string;PressDownSoundName?:string;PressUpSoundName?:string;
}
export type ButtonSoundPhase='down'|'up'|'click';
export interface ButtonSoundCue {key:string;phase:ButtonSoundPhase;buttonId:string}
export interface UISoundCue {key:string;phase:ButtonSoundPhase|'open'|'close';buttonId:string}
export interface ButtonTiming {steps:number;pressWait:number;releaseWait:number}
/** CN native ButtonExtend coroutine constants, supplied by the static evidence contract. */
export const NATIVE_BUTTON_TIMING:Readonly<ButtonTiming>=Object.freeze({steps:10,pressWait:.009999999776482582,releaseWait:.004999999888241291});
export interface ButtonRegistration {
  target:ButtonEffectTarget;source:ButtonExtendSource;timing?:ButtonTiming;
  isEnabled?:()=>boolean;
}
type Motion={phase:'press'|'releaseOut'|'releaseBack';steps:number;wait:number};
type Button={registration:ButtonRegistration;base:ButtonScale;pointer?:number;released?:number;clicked:boolean;down:boolean;state:'none'|'press'|'release';motion?:Motion;enabled:boolean};
/** One tick is one unscaled LateUpdate; each coroutine resumes at most once per rendered frame. */
export class ButtonEffects {
  private buttons=new Map<string,Button>();private dead=false;
  private diagnostics:{kind:string;buttonId?:string;phase?:string;message?:string}[]=[];
  private options:{onSound?:(cue:ButtonSoundCue)=>void};
  constructor(options:{onSound?:(cue:ButtonSoundCue)=>void}={}){this.options=options;}
  register(id:string,registration:ButtonRegistration):()=>void {
    if(this.dead)return()=>{};this.unregister(id);
    const source={...registration.source,BaseScale:{...registration.source.BaseScale},PressedScale:{...registration.source.PressedScale},ReleaseScale:{...registration.source.ReleaseScale}};
    Object.assign(registration.target.scale,source.BaseScale);
    this.buttons.set(id,{registration:{...registration,source},base:{...source.BaseScale},clicked:false,down:false,state:'none',enabled:true});
    return()=>this.unregister(id);
  }
  private report(kind:string,id:string,phase?:string,message?:string){this.diagnostics.push({kind,buttonId:id,phase,message});if(this.diagnostics.length>128)this.diagnostics.shift();}
  private sound(id:string,b:Button,phase:ButtonSoundPhase){
    const s=b.registration.source;if(phase!=='click'&&!s.UseButtonSound)return;
    // A custom OnClick cue suppresses both default pointer-down/up cues.
    if(phase!=='click'&&s.ClickSoundName)return;
    const key=phase==='click'?s.ClickSoundName:phase==='down'?(s.PressDownSoundName||'SFX_Common_ButtonDown'):(s.PressUpSoundName||'SFX_Common_ButtonUp');
    if(!key)return;
    try{this.options.onSound?.({key,phase,buttonId:id});}catch(error){this.report('button-sound-callback-failed',id,phase,String(error));}
  }
  private current(id:string,b:Button){return !this.dead&&this.buttons.get(id)===b;}
  press(id:string,pointerId:number):boolean {
    const b=this.buttons.get(id);if(!b||this.dead||b.pointer!==undefined||b.registration.isEnabled?.()===false)return false;
    b.pointer=pointerId;b.released=undefined;b.clicked=false;b.down=true;this.sound(id,b,'down');return true;
  }
  release(id:string,pointerId:number,options:{activate:boolean}):boolean {
    const b=this.buttons.get(id);if(!b||this.dead)return false;
    if(b.pointer===pointerId){b.pointer=undefined;b.released=pointerId;b.down=false;this.sound(id,b,'up');}
    else if(b.released!==pointerId)return false;
    if(options.activate&&this.current(id,b))this.click(id,pointerId);return true;
  }
  click(id:string,pointerId:number):boolean {
    const b=this.buttons.get(id);if(!b||this.dead||b.released!==pointerId||b.clicked)return false;
    b.clicked=true;this.sound(id,b,'click');return true;
  }
  private resetMotion(b:Button){b.state='none';b.motion=undefined;Object.assign(b.registration.target.scale,b.base);}
  resetScale(id:string){const b=this.buttons.get(id);if(b)this.resetMotion(b);}
  forceResetScale(id:string){const b=this.buttons.get(id);if(b)Object.assign(b.registration.target.scale,b.base);}
  private reset(b:Button){b.pointer=undefined;b.released=undefined;b.clicked=true;b.down=false;this.resetMotion(b);}
  leave(id:string,pointerId:number){const b=this.buttons.get(id);if(b?.pointer===pointerId)b.down=false;}
  cancel(id?:string){for(const [key,b] of this.buttons)if(id===undefined||key===id)this.reset(b);}
  private start(id:string,b:Button,phase:'press'|'release'){
    b.motion=undefined;if(!b.registration.source.UseScaled)return;
    const timing=b.registration.timing;
    if(!timing){this.report('button-motion-timing-unresolved',id,phase);return;}
    if(!Number.isInteger(timing.steps)||timing.steps<=0||![timing.pressWait,timing.releaseWait].every(v=>Number.isFinite(v)&&v>=0)){
      this.report('button-motion-plan-invalid',id,phase);return;
    }
    if(phase==='release'&&!b.registration.source.UseReleaseAction){Object.assign(b.registration.target.scale,b.base);b.state='none';return;}
    if(phase==='press')Object.assign(b.registration.target.scale,b.base);
    b.motion={phase:phase==='press'?'press':'releaseOut',steps:0,wait:0};this.resume(b);
  }
  private resume(b:Button){
    const m=b.motion,t=b.registration.timing;if(!m||!t)return;
    const s=b.registration.source,scale=b.registration.target.scale;
    if(m.steps===t.steps){
      if(m.phase==='press'){Object.assign(scale,s.PressedScale);b.motion=undefined;return;}
      if(m.phase==='releaseBack'){Object.assign(scale,b.base);b.motion=undefined;b.state='none';return;}
      Object.assign(scale,s.ReleaseScale);m.phase='releaseBack';m.steps=0;
    }
    const from=m.phase==='press'?b.base:m.phase==='releaseOut'?s.PressedScale:s.ReleaseScale;
    const to=m.phase==='press'?s.PressedScale:m.phase==='releaseOut'?s.ReleaseScale:b.base;
    scale.x+=(to.x-from.x)/t.steps;scale.y+=(to.y-from.y)/t.steps;
    m.steps++;m.wait=m.phase==='press'?t.pressWait:t.releaseWait;
  }
  tick(seconds:number){
    if(this.dead||!Number.isFinite(seconds)||seconds<0)return;
    for(const [id,b] of this.buttons){
      const enabled=b.registration.isEnabled?.()!==false;
      if(!enabled){if(b.enabled)this.resetMotion(b);b.enabled=false;continue;}
      if(!b.enabled)this.resetMotion(b);b.enabled=true;
      const phase=b.down&&b.state==='none'?'press':!b.down&&b.state==='press'?'release':undefined;
      if(phase){b.state=phase;this.start(id,b,phase);continue;}
      if(b.motion){b.motion.wait-=seconds;if(b.motion.wait<=1e-12)this.resume(b);}
    }
  }
  private unregister(id:string){const b=this.buttons.get(id);if(!b)return;this.reset(b);this.buttons.delete(id);}
  clear(){for(const id of [...this.buttons.keys()])this.unregister(id);}
  destroy(){this.clear();this.dead=true;}
  getDiagnostics(){return structuredClone(this.diagnostics);}
}
