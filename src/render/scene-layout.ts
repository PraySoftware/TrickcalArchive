import type {UILayout} from '../ui/prefab.ts';

/** Unity CanvasScaler ScaleWithScreenSize / Expand, source reference 2560 × 1440. */
export function canvasViewport(screenWidth:number,screenHeight:number){
 const scale=Math.min(screenWidth/2560,screenHeight/1440);
 return {scale,width:screenWidth/scale,height:screenHeight/scale};
}
export interface ActorDepth {slot:number;id:number;depth:number;highlight:number;moving:boolean}
export function nativeTextFontSize(base:number,textSize:number){
 return textSize===0?Math.fround(base*Math.fround(.7)):textSize===2?Math.fround(base*Math.fround(1.3)):base;
}
/** DialogueHero.ResetSpineSetting: silhouette, explicit highlight, otherwise the sender. */
export function actorBaseColor(type:number,highlight:number,id:number,sender:number):[number,number,number,number]{
 const value=[2,3,5,7].includes(type)?0:highlight===1?1:highlight===2?.5:id===sender?1:.5;
 return [value,value,value,1];
}
/** Native DepthSort is front-first; Unity assigns siblings 6 down to 0. Pixi draws back-first. */
export function actorDrawOrder(actors:readonly ActorDepth[],sender:number):number[]{
 const highlight=(n:number)=>n===1?1:n===2?-1:0;
 return [...actors].sort((a,b)=>
  a.depth-b.depth||Number(a.id===sender)-Number(b.id===sender)||Number(a.moving)-Number(b.moving)||
  highlight(a.highlight)-highlight(b.highlight)||b.slot-a.slot).map(a=>a.slot);
}
/** Resolve Unity's authored sibling array, not the export's unordered node list. */
export function sourceLayerOrder(layout:Pick<UILayout,'nodes'>):string[]{
 const root=layout.nodes.find(n=>n.path==='WindowDialogue');
 return (root?.transform.m_Children??[]).flatMap(ref=>{
  const node=layout.nodes.find(n=>n.components?.includes(String(ref.m_PathID)));
  return node?[node.path.slice('WindowDialogue/'.length)]:[];
 });
}
/** DialogueCgLayerBase accepts types 5/6/7 only in its background implementation. */
export function nativeCGPlane(type:number):'background'|'foreground'{return [5,6,7].includes(type)?'background':'foreground';}
