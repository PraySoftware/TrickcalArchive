export interface RGBA {r:number;g:number;b:number;a:number}
export interface ButtonColorBlock {
  m_NormalColor:RGBA;m_HighlightedColor:RGBA;m_PressedColor:RGBA;m_SelectedColor:RGBA;m_DisabledColor:RGBA;
  m_ColorMultiplier:number;m_FadeDuration:number;
}
interface Flags {hover:boolean;pressed:boolean;selected:boolean;interactable:boolean;active:boolean}
const white=():RGBA=>({r:1,g:1,b:1,a:1});
const channels=['r','g','b','a'] as const;
/** Unity UGUI 6000.3 Selectable + Graphic.CrossFadeColor, including the coroutine's first step. */
export class ButtonColor {
  private flags:Flags={hover:false,pressed:false,selected:false,interactable:true,active:true};
  private current:RGBA=white();
  private tween?:{from:RGBA;to:RGBA;time:number};
  private block:ButtonColorBlock;
  private onColor?:(color:RGBA)=>void;
  constructor(block:ButtonColorBlock,onColor?:(color:RGBA)=>void,interactable=true){
    this.block=structuredClone(block);this.onColor=onColor;this.flags.interactable=interactable;this.transition(true,0);
  }
  get value(){return {...this.current};}
  get state(){return !this.flags.interactable?'Disabled':this.flags.pressed?'Pressed':this.flags.selected?'Selected':this.flags.hover?'Highlighted':'Normal';}
  update(flags:Partial<Flags>,frameDelta=0){
    const wasActive=this.flags.active;Object.assign(this.flags,flags);
    if(!this.flags.active){this.flags.hover=false;this.flags.pressed=false;this.flags.selected=false;this.tween=undefined;this.write(white());return;}
    this.transition(!wasActive,frameDelta);
  }
  private write(color:RGBA){this.current={...color};this.onColor?.({...color});}
  private transition(instant:boolean,frameDelta:number){
    const source=this.block[`m_${this.state}Color`],to={...source};
    for(const c of channels)to[c]*=this.block.m_ColorMultiplier;
    this.tween=undefined;
    if(channels.every(c=>to[c]===this.current[c]))return;
    if(instant||this.block.m_FadeDuration<=0){this.write(to);return;}
    this.tween={from:{...this.current},to,time:0};this.tick(frameDelta);
  }
  tick(dt:number){
    const tween=this.tween;if(!tween||!this.flags.active||!Number.isFinite(dt)||dt<0)return;
    tween.time+=dt;const t=Math.min(1,tween.time/this.block.m_FadeDuration),color={...tween.to};
    for(const c of channels)color[c]=t===1?tween.to[c]:tween.from[c]+(tween.to[c]-tween.from[c])*t;
    this.write(color);if(t===1)this.tween=undefined;
  }
}
