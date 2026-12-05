export interface UnityCurveKey {time:number;value:number;inSlope:number;outSlope:number;weightedMode?:number}
export interface UnityMinMaxCurve {minMaxState:number;scalar:number;minScalar?:number;maxCurve?:{m_Curve:UnityCurveKey[]};minCurve?:{m_Curve:UnityCurveKey[]}}
function hermite(keys:UnityCurveKey[],time:number){
  if(!keys.length)throw new Error('Enabled Unity curve has no keys');
  if(time<=keys[0].time)return keys[0].value;if(time>=keys.at(-1)!.time)return keys.at(-1)!.value;
  const end=keys.findIndex(key=>key.time>time),a=keys[end-1],b=keys[end];
  if((a.weightedMode??0)!==0||(b.weightedMode??0)!==0)throw new Error('Weighted particle curves are not implemented');
  if(!Number.isFinite(a.outSlope)||!Number.isFinite(b.inSlope))return a.value;
  const delta=b.time-a.time,t=(time-a.time)/delta,t2=t*t,t3=t2*t;
  return (2*t3-3*t2+1)*a.value+(t3-2*t2+t)*delta*a.outSlope+(-2*t3+3*t2)*b.value+(t3-t2)*delta*b.inSlope;
}
/** Unity MinMaxCurve modes: constant, curve, two curves, two constants. */
export function evaluateUnityCurve(curve:UnityMinMaxCurve,time:number,random=.5):number {
  const r=Math.max(0,Math.min(1,random));
  if(curve.minMaxState===0)return curve.scalar;
  if(curve.minMaxState===1)return hermite(curve.maxCurve?.m_Curve??[],time)*curve.scalar;
  if(curve.minMaxState===2){const low=hermite(curve.minCurve?.m_Curve??[],time),high=hermite(curve.maxCurve?.m_Curve??[],time);return (low+(high-low)*r)*curve.scalar;}
  if(curve.minMaxState===3)return (curve.minScalar??0)+(curve.scalar-(curve.minScalar??0))*r;
  throw new Error('Unknown Unity curve mode '+curve.minMaxState);
}
