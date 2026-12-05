export interface EffectGradient {[key:string]:any}
export function characterEffectProgress(time:number,index:number,count:number,ratio:number){
  const n=Math.max(1,count),r=Math.max(0,Math.min(1,ratio));
  return Math.max(0,Math.min(1,(time-index/n*(1-r))/(1/n+(1-1/n)*r)));
}
/** Source Type5's protected import resolves to cosf after libtprt relocation. Pixi Y points down. */
export function type5OffsetY(pointSize:number,amplitude:number,progress:number){
  const angle=Math.fround(-6.2831854820251465*Math.max(0,Math.min(1,progress)));
  return pointSize*amplitude*0.30000001192092896*Math.fround(Math.cos(angle));
}
export function sampleEffectGradient(g:EffectGradient,time:number):[number,number,number,number]{
  const t=Math.max(0,Math.min(1,time));
  const sample=(alpha:boolean)=>{
    const n=g[alpha?'m_NumAlphaKeys':'m_NumColorKeys']??0;
    const keys=Array.from({length:n},(_,i)=>({time:(g[(alpha?'atime':'ctime')+i]??0)/65535,color:g['key'+i]})).sort((a,b)=>a.time-b.time);
    if(!keys.length)return alpha?{a:1}:{r:1,g:1,b:1};
    let a=keys[0],b=keys.at(-1)!;
    if(t<=a.time)return a.color;if(t>=b.time)return b.color;
    const at=keys.findIndex(k=>k.time>t);a=keys[at-1];b=keys[at];
    const f=g.m_Mode===1?0:(t-a.time)/(b.time-a.time);
    return Object.fromEntries((alpha?['a']:['r','g','b']).map(c=>[c,a.color[c]+(b.color[c]-a.color[c])*f]));
  };
  const rgb=sample(false),a=sample(true);return [rgb.r,rgb.g,rgb.b,a.a];
}
