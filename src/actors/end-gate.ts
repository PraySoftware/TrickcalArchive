/** Audio may defer a release, but never retain authority over a newer gesture. */
export class DeferredInteractionEnd {
  private revision=0;
  pending=false;
  request(apply:()=>void,schedule?:(resume:()=>void)=>boolean): void {
    const revision=++this.revision;
    this.pending=true;
    const resume=()=>{
      if(!this.pending || this.revision!==revision)return;
      this.pending=false;
      apply();
    };
    if(!schedule?.(resume))resume();
  }
  invalidate():void {this.revision++;this.pending=false;}
}
