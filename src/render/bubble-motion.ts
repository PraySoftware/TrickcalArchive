import {unityRound} from './native-shake.ts';
const VIBRATO=12,STRENGTH=10,RANDOMNESS=40;
let cachedKey='',cachedPoints:[number,number][]=[];
function shakePoints(kind:number,duration:number,seed:number):[number,number][]{
  const key=`${kind}:${seed}`;
  if(key===cachedKey)return cachedPoints;
  const count=Math.max(2,Math.floor(duration*VIBRATO));
  let state=seed||1;
  const random=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return(state>>>0)/4294967296;};
  let angle=random()*360;
  const points:[number,number][]=[[0,0]];
  for(let i=0;i<count-1;i++){
    if(i)angle+=-180+(random()*2-1)*RANDOMNESS;
    const rad=angle*Math.PI/180;
    points.push([Math.cos(rad)*STRENGTH,Math.sin(rad)*STRENGTH]);
  }
  points.push([0,0]);
  cachedKey=key;cachedPoints=points;
  return points;
}
/** Native DOTween DOShakePosition(duration=5|0.3, strength=10, vibrato=12, randomness=40, snapping=true, fadeOut=false) with an explicit, reproducible web seed. */
export function bubbleOffset(kind:number,time:number,seed:number):{x:number;y:number;alpha:number}{
  const fadeT=Math.min(1,Math.max(0,time/.3));
  const alpha=[1,3,4].includes(kind)?1-(1-fadeT)**2:1;
  if(![3,4].includes(kind))return {x:0,y:0,alpha};
  const duration=kind===3?5:.3;
  if(time<0||kind===4&&time>=duration)return {x:0,y:0,alpha};
  const t=(kind===3?time%duration:time)/duration;
  const points=shakePoints(kind,duration,seed);
  const count=points.length-1;
  const phase=t*count,i=Math.min(count-1,Math.floor(phase)),p=phase-i;
  const x=unityRound(points[i][0]+(points[i+1][0]-points[i][0])*p)||0;
  const y=unityRound(points[i][1]+(points[i+1][1]-points[i][1])*p)||0;
  return {x,y,alpha};
}
