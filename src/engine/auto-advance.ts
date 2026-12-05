/** One native coroutine wait, captured only after IsAuto and all effects are ready. */
export class AutoAdvanceClock {
  private pending?:{epoch:number;remaining:number};
  isArmed(epoch:number){return this.pending?.epoch===epoch;}
  arm(epoch:number,delay:number){
    if(this.isArmed(epoch)||!Number.isFinite(delay))return;
    this.pending={epoch,remaining:Math.max(0,delay)};
  }
  tick(epoch:number,dt:number):boolean {
    if(!this.pending)return false;
    if(this.pending.epoch!==epoch){this.clear();return false;}
    if(!Number.isFinite(dt)||dt<0)return false;
    this.pending.remaining-=dt;
    if(this.pending.remaining>1e-12)return false;
    this.clear();return true;
  }
  clear(){this.pending=undefined;}
}
