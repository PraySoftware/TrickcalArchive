import type {UILayout} from './prefab.ts';
export const SETTINGS_ROOT='PopupDialogueSetting';
export const LANGUAGE_ROOT=SETTINGS_ROOT+'/ContentsGroup/LanguageOptionGroup';
/** Web extension, using source artwork/controls; source IDs remain untouched. */
export function withLanguageSettings(source:UILayout):UILayout{
 const layout=structuredClone(source),r=SETTINGS_ROOT;
 if(layout.nodes.some(n=>n.path===LANGUAGE_ROOT))return layout;
 function clone(from:string,to:string,onlyRoot=false){
  const contains=(path:string)=>path===from||!onlyRoot&&path.startsWith(from+'/');
  const nodes=source.nodes.filter(n=>contains(n.path));const ids=new Map<string,string>();
  for(const n of nodes)for(const id of [n.gameObjectId,...n.components??[]])if(id)ids.set(id,`web-language:${to}:${id}`);
  const remap=(value:any):any=>typeof value==='string'?(ids.get(value)??(value.startsWith(from)?to+value.slice(from.length):value)):Array.isArray(value)?value.map(remap):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,remap(v)])):value;
  const cloned=nodes.map(n=>remap(n));layout.nodes.push(...cloned);
  layout.images.push(...source.images.filter(n=>contains(n.path)).map(remap));
  layout.texts.push(...source.texts.filter(n=>contains(n.path)).map(remap));
  layout.components??=[];
  layout.components.push(...(source.components??[]).filter(c=>contains(c.path)&&c.className!=='StringBind').map(remap));
  const root=cloned.find(n=>n.path===to)!,parent=layout.nodes.find(n=>n.path===to.slice(0,to.lastIndexOf('/')))!;
  root.transform.m_Father={m_FileID:0,m_PathID:parent.components![0]};
  if(onlyRoot)root.transform.m_Children=[];
  parent.transform.m_Children??=[];parent.transform.m_Children.push({m_FileID:0,m_PathID:root.components[0]});
  return root;
 }
 clone(r+'/TabGroup/SpeedOptionButton',r+'/TabGroup/LanguageOptionButton');
 clone(r+'/ContentsGroup/SpeedOptionGroup',LANGUAGE_ROOT,true);
 layout.components=layout.components?.filter(c=>c.path!==LANGUAGE_ROOT);
 for(const [index,kind] of ['ui','story','voice'].entries()){
  const root=clone(r+'/ContentsGroup/SpeedOptionGroup/ChangeSpeed',LANGUAGE_ROOT+'/'+kind);
  Object.assign(root.transform,{m_AnchorMin:{x:0,y:1},m_AnchorMax:{x:1,y:1},m_AnchoredPosition:{x:0,y:-20-index*255},m_SizeDelta:{x:0,y:230},m_Pivot:{x:.5,y:1}});
  for(let i=0;i<5;i++){
   const n=layout.nodes.find(n=>n.path===root.path+'/ChangeBtn'+i)!;const count=kind==='voice'?2:4;
   n.active=i<count;
   Object.assign(n.transform,{m_AnchorMin:{x:(i+.5)/count,y:1},m_AnchorMax:{x:(i+.5)/count,y:1},m_AnchoredPosition:{x:0,y:-128},m_SizeDelta:{x:kind==='voice'?480:370,y:70}});
  }
 }
 const hint=clone(r+'/ContentsGroup/SpeedOptionGroup/SampleText/Desc',LANGUAGE_ROOT+'/Hint');
 Object.assign(hint.transform,{m_AnchorMin:{x:0,y:0},m_AnchorMax:{x:1,y:0},m_AnchoredPosition:{x:0,y:12},m_SizeDelta:{x:-80,y:90},m_Pivot:{x:.5,y:0}});
 const text=layout.texts.find(t=>t.path===hint.path)!;text.style.m_fontSize=30;text.style.m_fontSizeMax=30;
 return layout;
}
