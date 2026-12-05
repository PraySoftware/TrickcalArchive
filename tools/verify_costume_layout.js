async page=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto('http://127.0.0.1:5174/?episode=101001001&event=100&manual');await page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible,null,{timeout:60000});
 await page.evaluate(()=>storyteller.scene.action('settings'));await page.waitForFunction(()=>storyteller.popups.model.costumes?.status==='ready');
 const p=await page.evaluate(()=>{const b=storyteller.popups.current.getNode('PopupDialogueSetting/TabGroup/CostumeOptionButton').getBounds();return{x:b.x+b.width/2,y:b.y+b.height/2};});await page.mouse.click(p.x,p.y);
 const results=[];
 for(const locale of ['zh-CN','zh-TW','en','ja']){
  await page.evaluate(locale=>storyteller.changeLanguage({kind:'ui',value:locale}),locale);
  for(const size of [{width:1280,height:720},{width:1704,height:1136},{width:1600,height:768}]){
   await page.setViewportSize(size);await page.waitForTimeout(60);
   const state=await page.evaluate(()=>{
    const view=storyteller.popups.current,b=view.getNode('PopupDialogueSetting').getBounds();
    return{bounds:{x:b.x,y:b.y,width:b.width,height:b.height},names:[0,1].map(i=>{const e=view.entries.get('PopupDialogueSetting/ContentsGroup/CostumeOptionGroup/Person'+i+'/Text');return{text:e.rawText,height:e.tmpText?.measuredHeight};})};
   });
   if(state.bounds.x<0||state.bounds.y<0||state.bounds.x+state.bounds.width>size.width+1||state.bounds.y+state.bounds.height>size.height+1||state.names.some(n=>n.height>65))throw Error('Outfit names wrap or pane overflows '+JSON.stringify({locale,size,state}));
   if(size.width===1704)await page.screenshot({path:'output/playwright/costumes-'+locale+'.png'});results.push({locale,size,...state});
  }
 }
 if(errors.length)throw Error(errors.join('\n'));return{results,errors};
}
