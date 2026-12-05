type XY={x:number;y:number};
/** Exact CN1.7 UICustomExtensions curve; positive sin sign is intentional. */
export function easeInElastic17(t:number):number {
  if(t<=0)return 0;
  if(t>=1)return 1;
  return Math.pow(2,10*t-10)*Math.sin((10*t-10.75)*2.827433388230814);
}
/** Native SetBounce/UpdateBounce: a saved raw local delta, no integration. */
export class PinchBounce {
  remaining=1;
  private origin:XY;
  private delta:XY;
  private ease:(remaining:number)=>number;
  constructor(origin:XY,released:XY,ease:(remaining:number)=>number) {
    this.origin={...origin};
    this.delta={x:released.x-origin.x,y:released.y-origin.y};
    this.ease=ease;
  }
  tick(unscaledDt:number):XY|undefined {
    if(this.remaining<=0 || !Number.isFinite(unscaledDt) || unscaledDt<0)return;
    // The native remaining-time field and subtraction are single precision.
    this.remaining=Math.fround(Math.max(0,this.remaining-Math.fround(unscaledDt)));
    if(this.remaining===0)return {...this.origin};
    const factor=.5*this.ease(this.remaining);
    return {x:this.origin.x+this.delta.x*factor,y:this.origin.y+this.delta.y*factor};
  }
  cancel():void {this.remaining=0;}
}
