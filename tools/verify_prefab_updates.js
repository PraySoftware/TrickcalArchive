async page=>{
 const result=await page.evaluate(async()=>{
  const {PrefabView}=await import('/src/ui/prefab.ts');
  const layout=()=>({nodes:[{path:'Root',active:true,transform:{m_AnchorMin:{x:0,y:0},m_AnchorMax:{x:1,y:1},m_SizeDelta:{x:0,y:0}}},{path:'Root/Child',active:true,transform:{m_AnchorMin:{x:0,y:0},m_AnchorMax:{x:0,y:0},m_SizeDelta:{x:10,y:10}}}],images:[],texts:[],runtimeLayout:true});
  const view=await PrefabView.create(layout(),{ui:{}},'Root',400,300),plain=await PrefabView.create(layout(),{ui:{}},'Root',400,300);
  let passes=0;const place=view.placeEntries;view.placeEntries=function(){passes++;return place.call(this);};
  const update=v=>{v.setRect('Root/Child',{m_SizeDelta:{x:80,y:40}});v.setActive('Root/Child',false);v.setRect('Root/Child',{m_AnchoredPosition:{x:25,y:30}});v.setActive('Root/Child',true);};
  view.batchUpdate(()=>update(view));update(plain);
  if(passes!==5)throw Error('Batched layout ran '+passes+' passes');
  const a=view.getNode('Root/Child'),b=plain.getNode('Root/Child');
  if(JSON.stringify(view.getRect('Root/Child'))!==JSON.stringify(plain.getRect('Root/Child'))||a.x!==b.x||a.y!==b.y)throw Error('Batch changed layout geometry');
  passes=0;let threw=false;
  try{view.batchUpdate(()=>{view.batchUpdate(()=>view.setRect('Root/Child',{m_SizeDelta:{x:90,y:40}}));if(passes)throw Error('Premature flush');throw Error('update failed');});}catch(e){threw=e.message==='update failed';}
  if(!threw||passes!==5||view.getRect('Root/Child').width!==90)throw Error('Nested/error cleanup did not flush');
  view.destroy({children:true});plain.destroy({children:true});return{batchedMatchesPlain:true,oneFlush:true,nestedExceptionFlush:true};
 });return result;
}
