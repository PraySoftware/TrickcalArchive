export function verifiedSkeletonScale(scale: number|undefined): number|undefined {
  return scale!==undefined && Number.isFinite(scale) && scale>0 ? scale : undefined;
}
export interface FollowInput {
  gesture: 'pinch'|'pat';
  /** Exported raw Spine pixels, y down, after inverse actor transform. */
  gap: {x:number;y:number};
  origin: {x:number;y:number};
  current: {x:number;y:number};
  /** Pixi y-down world rotation in degrees (opposite Unity's). */
  worldRotation: number;
  unitySkeletonScale: number;
  dt: number;
  magnitude?: number;
}
/** CN1.7 Base.UpdatePress/FollowBone; fixed origin, no inverse parent matrix. */
export function followPosition(input: FollowInput): {x:number;y:number} {
  const {gesture,gap,origin,current,worldRotation,unitySkeletonScale,dt}=input;
  const magnitude=input.magnitude ?? 100;
  const center=gesture==='pinch' ? -.30000001192092896 : 0;
  const baseline=gesture==='pinch' ? .05000000074505806 : -.05000000074505806;
  const radius=gesture==='pinch' ? .5 : .6499999761581421;
  const x=gap.x/magnitude-center, y=-gap.y/magnitude-baseline;
  const length=Math.hypot(x,y), factor=length>radius ? radius/length : 1;
  const qx=x*factor+center, qy=y*factor+baseline;
  const angle=worldRotation*Math.PI/180;
  const tx=origin.x+(qx*Math.cos(angle)-qy*Math.sin(angle))/unitySkeletonScale;
  const ty=origin.y+(qx*Math.sin(angle)+qy*Math.cos(angle))/unitySkeletonScale;
  if(gesture==='pinch') return {x:tx,y:ty};
  const t=Math.max(0,Math.min(1,10*dt));
  return {x:current.x+(tx-current.x)*t,y:current.y+(ty-current.y)*t};
}
