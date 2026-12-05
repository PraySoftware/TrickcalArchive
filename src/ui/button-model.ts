interface ButtonLayout {
  nodes:{path:string;components?:string[]}[];
  components?:{path:string;className:string;data:Record<string,any>}[];
  images?:{path:string;image:Record<string,any>}[];
  texts?:{path:string;style:Record<string,any>}[];
}
export function popupEscapePolicy(layout:ButtonLayout):'close'|'skip'|'handled'|'none'{
  const source=layout.components?.find(c=>c.className.startsWith('PopupDialogue')&&!c.path.includes('/'));
  if(!source)return 'none';
  return ({0:'close',1:'skip',2:'handled'} as const)[source.data.CloseType as 0|1|2]??'none';
}
export function popupRaycastPaths(layout:ButtonLayout):string[]{
  return [...new Set([
    ...(layout.images??[]).filter(i=>i.image.m_RaycastTarget&&i.image.m_Enabled!==0).map(i=>i.path),
    ...(layout.texts??[]).filter(t=>t.style.m_RaycastTarget&&t.style.m_Enabled!==0).map(t=>t.path),
  ])];
}
export interface PopupChromeFile {color:{r:number;g:number;b:number;a:number};[key:string]:unknown}
export function resolvePopupDim(layout:ButtonLayout,chrome?:PopupChromeFile){
  const source=layout.components?.find(c=>c.className.startsWith('PopupDialogue')&&!c.path.includes('/'));
  return source?.data.UseDim?chrome?.color:undefined;
}
/** PPtr IDs stay strings: Unity path IDs exceed JS integer precision. */
export function resolveButtonSource(layout:ButtonLayout,path:string){
  const component=layout.components?.find(c=>c.path===path&&c.className==='ButtonExtend');
  if(!component)return;
  const id=String(component.data.m_targetTransform?.m_PathID??'0');
  const targetPath=id==='0'?path:layout.nodes.find(n=>n.components?.includes(id))?.path;
  return {source:component.data,targetPath,targetId:id};
}
export function resolveButtonColorSource(layout:ButtonLayout,path:string){
  const source=layout.components?.find(c=>c.path===path&&c.className==='Button')?.data;
  if(!source||source.m_Transition!==1||!source.m_Colors)return;
  const block=source.m_Colors,normal=block.m_NormalColor;
  if(['Normal','Highlighted','Pressed','Selected','Disabled'].every(state=>['r','g','b','a'].every(c=>block[`m_${state}Color`]?.[c]===normal?.[c])))return;
  const id=String(source.m_TargetGraphic?.m_PathID??'0');
  return {source,targetId:id,targetPath:layout.nodes.find(n=>n.components?.includes(id))?.path};
}
export function resolvePopupSound(layout:ButtonLayout,phase:'open'|'close'){
  const source=layout.components?.find(c=>c.className.startsWith('PopupDialogue')&&!c.path.includes('/'));
  if(!source)return;
  return source.data[phase==='open'?'OpenSound':'CloseSound']||(phase==='open'?'SFX_Common_PopupOpen':'SFX_Common_PopupClose');
}
/** Claims live through the native event dispatch; a new down also retires an old claim. */
export class ButtonTapClaims<T> {
  private claims=new Map<number,{node:T}>();
  newPointer(pointer:number){this.claims.delete(pointer);}
  begin(pointer:number,node:T){this.claims.set(pointer,{node});}
  blocks(pointer:number,target:T|undefined){const source=this.claims.get(pointer);return source!==undefined&&source.node!==target;}
  get(pointer:number){return this.claims.get(pointer)?.node;}
  ticket(pointer:number){return this.claims.get(pointer);}
  retire(pointer:number,ticket:unknown){if(this.claims.get(pointer)===ticket)this.claims.delete(pointer);}
  clear(){this.claims.clear();}
}
