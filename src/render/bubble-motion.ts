/** Native bubble shake parameters with an explicit, reproducible web seed. */
export function bubbleOffset(kind:number,time:number,seed:number):{x:number;y:number;alpha:number}{
  const fadeT=Math.min(1,Math.max(0,time/.3));
  const alpha=[1,3,4].includes(kind)?1-(1-fadeT)**2:1;
  if(![3,4].includes(kind))return {x:0,y:0,alpha};
  const duration=kind===3?5:.3;
  if(time<0||kind===4&&time>=duration)return {x:0,y:0,alpha};
  const t=(kind===3?time%duration:time)/duration;
  let state=seed||1;const random=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return(state>>>0)/4294967296;};
  let angle=random()*Math.PI*2;const points:[number,number][]=[[0,0]];
  for(let i=1;i<12;i++){angle+=Math.PI+(random()-.5)*80*Math.PI/180;points.push([Math.cos(angle)*10,Math.sin(angle)*10]);}
  points.push([0,0]);const phase=t*12,i=Math.min(11,Math.floor(phase)),p=phase-i;
  return {x:Math.round(points[i][0]+(points[i+1][0]-points[i][0])*p),y:Math.round(points[i][1]+(points[i+1][1]-points[i][1])*p),alpha};
}
