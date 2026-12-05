import type {UILayout} from './prefab.ts';
export const COSTUME_ROOT='PopupDialogueSetting/ContentsGroup/CostumeOptionGroup';
/** Extend the existing settings window with current-cast controls and native HeroSkinSlot cards. */
export function withCostumeSettings(input:UILayout,slot?:UILayout):UILayout {
 if(!slot)return input;
 const layout=structuredClone(input),root='PopupDialogueSetting';
 function clone(source:UILayout,from:string,to:string,onlyRoot=false){
  const contains=(path:string)=>path===from||!onlyRoot&&path.startsWith(from+'/'),ids=new Map<string,string>();
  for(const n of source.nodes.filter(n=>contains(n.path)))for(const id of [n.gameObjectId,...n.components??[]])if(id)ids.set(id,'web-costume:'+to+':'+id);
  const remap=(value:any):any=>typeof value==='string'?(ids.get(value)??(value.startsWith(from)?to+value.slice(from.length):value)):Array.isArray(value)?value.map(remap):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,remap(v)])):value;
  const nodes=source.nodes.filter(n=>contains(n.path)).map(remap);layout.nodes.push(...nodes);
  layout.images.push(...source.images.filter(n=>contains(n.path)).map(remap));layout.texts.push(...source.texts.filter(n=>contains(n.path)).map(remap));
  layout.components??=[];layout.components.push(...(source.components??[]).filter(c=>contains(c.path)&&!['StringBind','SkeletonGraphic'].includes(c.className)).map(remap));
  const node=nodes.find(n=>n.path===to)!,parent=layout.nodes.find(n=>n.path===to.slice(0,to.lastIndexOf('/')))!;
  node.transform.m_Father={m_FileID:0,m_PathID:parent.components![0]};if(onlyRoot)node.transform.m_Children=[];
  parent.transform.m_Children??=[];parent.transform.m_Children.push({m_FileID:0,m_PathID:node.components[0]});return node;
 }
 clone(input,root+'/TabGroup/SpeedOptionButton',root+'/TabGroup/CostumeOptionButton');
 for(const n of layout.nodes.filter(n=>/^PopupDialogueSetting\/TabGroup\/[^/]+$/.test(n.path)))n.transform.m_SizeDelta={...n.transform.m_SizeDelta,x:314,y:95};
 clone(input,root+'/ContentsGroup/SpeedOptionGroup',COSTUME_ROOT,true);
 layout.components=layout.components?.filter(c=>c.path!==COSTUME_ROOT);
 for(let i=0;i<7;i++){
  const path=COSTUME_ROOT+'/Person'+i,n=clone(input,root+'/ContentsGroup/SpeedOptionGroup/TalkSpeed/TalkBtn0',path);
  Object.assign(n.transform,{m_AnchorMin:{x:0,y:1},m_AnchorMax:{x:0,y:1},m_AnchoredPosition:{x:150+i*235,y:-38},m_SizeDelta:{x:220,y:70},m_Pivot:{x:.5,y:.5}});n.active=false;
 }
 const follow=clone(input,root+'/ContentsGroup/SpeedOptionGroup/TalkSpeed/TalkBtn0',COSTUME_ROOT+'/Follow');
 Object.assign(follow.transform,{m_AnchorMin:{x:.5,y:1},m_AnchorMax:{x:.5,y:1},m_AnchoredPosition:{x:0,y:-133},m_SizeDelta:{x:600,y:70},m_Pivot:{x:.5,y:.5}});
 const retry=clone(input,root+'/ContentsGroup/SpeedOptionGroup/TalkSpeed/TalkBtn0',COSTUME_ROOT+'/Retry');
 Object.assign(retry.transform,{m_AnchorMin:{x:.5,y:.5},m_AnchorMax:{x:.5,y:.5},m_AnchoredPosition:{x:0,y:0},m_SizeDelta:{x:500,y:80}});retry.active=false;
 const retrySelect=layout.nodes.find(n=>n.path===COSTUME_ROOT+'/Retry/Select');if(retrySelect)retrySelect.active=false;
 for(let i=0;i<4;i++){
  const path=COSTUME_ROOT+'/Card'+i,n=clone(slot,'HeroSkinSlot',path);
  Object.assign(n.transform,{m_AnchorMin:{x:i%2?.75:.25,y:1},m_AnchorMax:{x:i%2?.75:.25,y:1},m_AnchoredPosition:{x:0,y:-320-Math.floor(i/2)*300},m_SizeDelta:{x:1120,y:398},m_LocalScale:{x:.69,y:.69,z:1},m_LocalRotation:{x:0,y:0,z:0,w:1},m_Pivot:{x:.5,y:.5}});n.active=false;
  // ButtonExtend writes BaseScale on registration and visibility resets, even with UseScaled=0.
  // Its source ratios must use this adapted card's local scale, rather than the original 1.
  const effect=layout.components?.find(c=>c.path===path&&c.className==='ButtonExtend');
  if(effect)for(const key of ['BaseScale','PressedScale','ReleaseScale'])for(const axis of ['x','y'])effect.data[key][axis]*=.69;
  const hero=layout.nodes.find(n=>n.path===path+'/Panel/Hero')!;
  Object.assign(hero.transform,{m_AnchorMin:{x:0,y:.5},m_AnchorMax:{x:0,y:.5},m_AnchoredPosition:{x:200,y:0},m_SizeDelta:{x:310,y:310},m_Pivot:{x:.5,y:.5}});
  const info=layout.nodes.find(n=>n.path===path+'/Panel/InfoGroup')!;
  Object.assign(info.transform,{m_AnchorMin:{x:1,y:.5},m_AnchorMax:{x:1,y:.5},m_AnchoredPosition:{x:-340,y:0},m_SizeDelta:{x:600,y:300}});
  for(const n of layout.nodes)if(n.path.startsWith(path+'/Panel/Hero/')||n.path===path+'/Panel/Button_Popup')n.active=false;
  for(const n of layout.nodes)if(n.path.startsWith(path+'/')&&(/ResonanceTex|InnerGlow|ResonanceAndFacetHandler/.test(n.path)))n.active=false;
  const image=input.images[0];layout.images.push({path:hero.path,spriteKey:image.spriteKey,image:{m_Enabled:1,m_Color:{r:1,g:1,b:1,a:1},m_Type:0,m_PreserveAspect:1,m_RaycastTarget:0}});
 }
 const hint=clone(input,root+'/ContentsGroup/SpeedOptionGroup/SampleText/Desc',COSTUME_ROOT+'/Hint');
 Object.assign(hint.transform,{m_AnchorMin:{x:0,y:0},m_AnchorMax:{x:1,y:0},m_AnchoredPosition:{x:0,y:0},m_SizeDelta:{x:-90,y:62},m_Pivot:{x:.5,y:0}});
 const text=layout.texts.find(t=>t.path===hint.path)!;text.style.m_fontSize=30;text.style.m_fontSizeMax=30;
 return layout;
}
