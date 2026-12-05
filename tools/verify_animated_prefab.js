async page=>{
 return await page.evaluate(async()=>{
  const {PrefabView}=await import('/src/ui/prefab.ts');
  const layout={runtimeLayout:true,nodes:[
   {path:'Root',active:true,components:['1'],transform:{m_SizeDelta:{x:200,y:100},m_Children:[{m_PathID:'2'}]}},
   {path:'Root/Deco',active:true,components:['2'],transform:{m_SizeDelta:{x:20,y:30},m_AnchoredPosition:{x:0,y:0}}},
  ],images:[],texts:[]};
  const view=await PrefabView.create(structuredClone(layout),{ui:{}},'Root',400,300);
  const root=view.getRect('Root');let layouts=0;
  const original=view.resize;view.resize=function(...args){layouts++;return original.apply(this,args);};
  try{
   for(let frame=0;frame<60;frame++)view.applyAnimation([{path:'Root/Deco',property:'m_AnchoredPosition.x',value:frame}],frame/60);
   if(view.getNode('Root/Deco').x!==root.width/2+59||layouts!==0)throw Error('Animated translation needlessly rebuilt geometry '+layouts);
   view.applyAnimation([{path:'Root/Deco',property:'m_SizeDelta.x',value:40}]);
   if(layouts!==1||view.getRect('Root/Deco').width!==40)throw Error('Size animation failed to rebuild geometry');
   view.applyAnimation([{path:'Root/Deco',property:'m_SizeDelta.x',value:40}]);
   if(layouts!==1)throw Error('Unchanged size rebuilt geometry');
  }finally{view.destroy({children:true});}
  const source=structuredClone(layout);
  source.components=[{path:'Root',className:'HorizontalLayoutGroup',data:{m_ChildControlWidth:false,m_ChildControlHeight:false,m_ChildForceExpandWidth:false,m_ChildForceExpandHeight:false,m_ChildAlignment:0,m_Spacing:0}}];
  const controlled=await PrefabView.create(source,{ui:{}},'Root',400,300);
  try{
   const before=controlled.getNode('Root/Deco').position.clone();
   controlled.applyAnimation([{path:'Root/Deco',property:'m_AnchoredPosition.x',value:80}]);
   const after=controlled.getNode('Root/Deco').position;
   if(after.x!==before.x||after.y!==before.y)throw Error('LayoutGroup-driven position was bypassed');
  }finally{controlled.destroy({children:true});}
  return {animatedTranslation:true,changedSize:true,unchangedSize:true,layoutControlledPosition:true};
 });
}
