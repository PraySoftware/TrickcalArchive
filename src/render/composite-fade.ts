import {AlphaFilter,Container} from 'pixi.js';

/** Live offscreen grouping equivalent to SkeletonGraphicRenderTexture + CanvasGroup.
 * AlphaFilter performs the opacity operation on the composed render target,
 * preserving overlapping Spine attachments instead of multiplying each mesh.
 */
export class CompositeFade {
 private slots=new Map<number,{view:Container;filter:AlphaFilter;port:{alpha:number}}>();
 private makeFilter:(alpha:number)=>AlphaFilter;
 constructor(makeFilter:(alpha:number)=>AlphaFilter=alpha=>new AlphaFilter(alpha)){this.makeFilter=makeFilter;}
 acquire(slot:number,view:Container,initialAlpha?:number):{alpha:number} {
  const old=this.slots.get(slot);if(old?.view===view)return old.port;
  if(old)this.release(slot);
  const filter=this.makeFilter(initialAlpha??view.alpha),port={get alpha(){return filter.alpha;},set alpha(v:number){filter.alpha=v;}};
  view.alpha=1;view.filters=[...view.filters??[],filter];this.slots.set(slot,{view,filter,port});return port;
 }
 release(slot:number,finalAlpha=1){const entry=this.slots.get(slot);if(!entry)return;this.slots.delete(slot);entry.view.filters=(entry.view.filters??[]).filter(f=>f!==entry.filter);entry.view.alpha=finalAlpha;entry.filter.destroy();}
 clear(){for(const slot of this.slots.keys())this.release(slot);}
}
