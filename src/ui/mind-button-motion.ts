import type {AnimationSample} from '../render/prefab-animation.ts';
interface XY {x:number;y:number}
export interface MindElasticSource {X?:number;Y?:number;Frequency?:number;IsUnScaledTime?:number;state?:number}
/** ButtonElastic.EaseInElastic0x6ff8430, including its intentional positive sign. */
export function mindElasticEase(t:number):number{
  return t<=0?0:t>=1?1:Math.pow(2,10*t-10)*Math.sin((10*t-10.75)*2.827433388230814);
}
/** Source state1 / ElasticOneTime. A tick is one WaitForEndOfFrame resume. */
export class MindButtonElastic {
  private base:XY;private source:MindElasticSource;private enabled=false;private phase:'off'|'eof'|'running'='off';private remaining=1;
  constructor(base:XY,source:MindElasticSource){this.base={...base};this.source={...source};}
  setEnabled(enabled:boolean){
    if(enabled===this.enabled)return;this.enabled=enabled;
    this.phase=enabled&&this.source.state===1?'eof':'off';this.remaining=1;
  }
  tick(dt:number):XY|undefined{
    if(!Number.isFinite(dt)||dt<0||this.phase==='off')return;
    if(this.phase==='eof'){this.phase='running';if(this.base.x>=0)return {...this.base};}
    this.remaining=Math.fround(Math.max(0,this.remaining-Math.fround(dt)));
    const factor=Math.fround(mindElasticEase(Math.fround(this.remaining*Math.fround(.7))));
    const dx=Math.fround((this.source.X??0)*factor),dy=Math.fround((this.source.Y??0)*factor);
    const result={x:Math.fround(this.base.x+(this.base.x<0?-dx:dx)),y:Math.fround(this.base.y-dy)};
    if(this.remaining===0)this.phase='off';return result;
  }
}
type Quaternion={x:number;y:number;z:number;w:number};
interface Key<T> {time:number;value:T;inSlope:T;outSlope:T;weightedMode?:number}
interface LegacyCurve<T> {m_Curve:Key<T>[]}
export interface MindRevertAnimation {
  name:string;duration:number;wrapMode:number;rootPath:string;
  rotationCurves:{path:string;curve:LegacyCurve<Quaternion>}[];
  floatCurves:{path:string;attribute:string;curve:LegacyCurve<number>}[];
  [key:string]:unknown;
}
function sample<T>(curve:LegacyCurve<T>,time:number,get:(v:T)=>number):number{
  const keys=curve.m_Curve;if(!keys.length)return 0;
  let before=keys[0],after=keys[keys.length-1];if(time<=before.time)return get(before.value);
  for(let i=1;i<keys.length;i++){after=keys[i];if(after.time>=time)break;before=after;}
  const span=after.time-before.time;if(span<=0||time>=after.time)return get(after.value);
  const t=(time-before.time)/span,t2=t*t,t3=t2*t;
  return (2*t3-3*t2+1)*get(before.value)+(t3-2*t2+t)*span*get(before.outSlope)+(-2*t3+3*t2)*get(after.value)+(t3-t2)*span*get(after.inSlope);
}
/** Legacy clip has unweighted quaternion + anchoredY curves; no synthesized motion. */
export function sampleMindRevert(clip:MindRevertAnimation,elapsed:number):AnimationSample[]{
  const time=clip.wrapMode===2&&clip.duration>0?Math.max(0,elapsed)%clip.duration:Math.max(0,Math.min(clip.duration,elapsed));
  const output:AnimationSample[]=[];
  for(const curve of clip.rotationCurves){
    const q=Object.fromEntries((['x','y','z','w'] as const).map(axis=>[axis,sample(curve.curve,time,v=>v[axis])])) as unknown as Quaternion;
    const norm=Math.hypot(q.x,q.y,q.z,q.w)||1;
    for(const axis of ['x','y','z','w'] as const)output.push({path:clip.rootPath+'/'+curve.path,property:'quaternion.'+axis,value:q[axis]/norm});
  }
  for(const curve of clip.floatCurves)output.push({path:clip.rootPath+'/'+curve.path,property:curve.attribute,value:sample(curve.curve,time,v=>v)});
  return output;
}
