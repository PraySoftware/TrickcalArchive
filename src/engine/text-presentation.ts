import {textMotionTiming,type BubbleMotion,type OrdinaryTextKind} from './text-motion.ts';

/** Native text animation clocks. All times use the caller's paused simulation clock. */
export interface TextPresentationState {
  kind:'title'|'info'|'narration'|OrdinaryTextKind;
  phase:'intro'|'body'|'outro';
  time:number;
  clip?:'Start'|'End';
  /** Ordinary card entry uses this normalized native enum, including independent shake modes. */
  moveType?:number;
  motion?:BubbleMotion;
  duration?:number;
}
export interface RetiringPresentation {
  kind:'narration'|OrdinaryTextKind;phase:'outro';time:number;duration:number;eventUid:number;epoch:number;
  motion?:BubbleMotion;
}
export const textPresentationTiming=Object.freeze({
  titleIntro:2,titleInputProtection:0.5833333134651184,titleOutro:0.4333333373069763,
  infoIntro:1.6666666269302368,infoOutro:0.3499999940395355,
  narrationIntro:1,narrationOutro:.2,
  ...textMotionTiming,
});

/** No renderer, ticker, random source, or wall clock; seek creates a fresh instance. */
export class TextPresentation {
  readonly kind:TextPresentationState['kind'];
  private moveType:number;
  private phase:'intro'|'body'|'outro'='intro';
  private time=0;
  private queuedInput=false;
  private finished=false;
  constructor(kind:TextPresentationState['kind'],moveType=1){this.kind=kind;this.moveType=moveType;}
  private get introDuration(){
    if(this.kind==='info')return textPresentationTiming.infoIntro;
    if(this.kind==='normal')return [1,2,3,4].includes(this.moveType)?textMotionTiming.normalIntro:0;
    if(this.kind==='anime')return textMotionTiming.animeIntro;
    if(this.kind==='clear')return [1,2,3,4].includes(this.moveType)?textMotionTiming.clearIntro:0;
    return this.kind==='narration'?textPresentationTiming.narrationIntro:
      this.queuedInput?textPresentationTiming.titleInputProtection:textPresentationTiming.titleIntro;
  }
  get state():TextPresentationState {
    return {kind:this.kind,phase:this.phase,time:this.time,
      ...(this.kind==='title'||this.kind==='info'?{clip:this.phase==='intro'?'Start' as const:'End' as const}:{}),
      ...(this.kind==='normal'||this.kind==='anime'||this.kind==='clear'?{moveType:this.moveType,motion:this.kind!=='anime'&&this.moveType===2?'bounce' as const:'fade' as const,duration:this.introDuration}:{})};
  }
  get isComplete(){return this.finished;}
  complete(){
    if(this.kind==='info'){
      if(this.phase==='outro'){this.time=textPresentationTiming.infoOutro;this.finished=true;}
      else{this.phase='outro';this.time=0;}
    }else if(this.kind!=='title'){
      if(this.phase==='intro'){this.phase='body';this.time=0;}
    }else if(this.phase==='outro'){
      this.time=textPresentationTiming.titleOutro;this.finished=true;
    }else if(this.time<textPresentationTiming.titleInputProtection){this.queuedInput=true;}
    else{this.phase='outro';this.time=0;}
  }
  tick(dt:number):{bodySeconds:number;finishedSeconds:number}{
    if(!Number.isFinite(dt)||dt<=0)return {bodySeconds:0,finishedSeconds:0};
    let remaining=dt;
    if(this.finished)return {bodySeconds:0,finishedSeconds:dt};
    if(this.phase==='intro'){
      const duration=this.introDuration;
      const step=Math.min(remaining,Math.max(0,duration-this.time));this.time+=step;remaining-=step;
      if(this.time+1e-12<duration)return {bodySeconds:0,finishedSeconds:0};
      this.phase=this.kind==='title'||this.kind==='info'?'outro':'body';this.time=0;
    }
    if(this.phase==='body'){this.time+=remaining;return {bodySeconds:remaining,finishedSeconds:0};}
    const outro=this.kind==='info'?textPresentationTiming.infoOutro:textPresentationTiming.titleOutro;
    const step=Math.min(remaining,Math.max(0,outro-this.time));this.time+=step;remaining-=step;
    if(this.time+1e-12>=outro){this.time=outro;this.finished=true;}
    return {bodySeconds:0,finishedSeconds:this.finished?remaining:0};
  }
}
