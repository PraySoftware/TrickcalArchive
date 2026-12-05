async page=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto('http://127.0.0.1:5174/?episode=101001006&event=230');await page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible,null,{timeout:60000});
 await page.evaluate(()=>storyteller.scene.action('settings'));await page.waitForFunction(()=>storyteller.popups.model.costumes?.status==='ready');
 const root='PopupDialogueSetting/ContentsGroup/CostumeOptionGroup',tab='PopupDialogueSetting/TabGroup/CostumeOptionButton';
 const click=async path=>{const p=await page.evaluate(path=>{const n=storyteller.popups.current.getNode(path),r=storyteller.popups.current.getRect(path);const g=n.toGlobal({x:r.width/2,y:r.height/2});return{x:g.x,y:g.y};},path);await page.mouse.click(p.x,p.y);};
 const cast=await page.evaluate(()=>storyteller.popups.model.costumes.catalogs.map(c=>c.unitUid));if(cast.length!==5)throw Error('Missing five-person fixture');
 const checks=[];
 for(const locale of ['zh-CN','ja','en']){
  await page.evaluate(locale=>storyteller.changeLanguage({kind:'ui',value:locale}),locale);
  for(const size of [{width:1705,height:1116},{width:1359,height:1085},{width:1280,height:720},{width:1600,height:768}]){
   await page.setViewportSize(size);await page.waitForTimeout(100);await click(tab);
   for(let person=0;person<cast.length;person++){
    await click(root+'/Person'+person);await page.waitForTimeout(80);
    const check=await page.evaluate(root=>{
     const v=storyteller.popups.current,r=v.getNode('PopupDialogueSetting'),rect=v.getRect('PopupDialogueSetting');
     const cards=[0,1,2,3].map(i=>v.getNode(root+'/Card'+i)).filter(n=>n.visible).map(n=>{const b=n.getBounds(),a=r.toLocal({x:b.x,y:b.y}),z=r.toLocal({x:b.x+b.width,y:b.y+b.height});return{scale:n.scale.x,left:a.x,top:a.y,right:z.x,bottom:z.y};});
     return{width:rect.width,height:rect.height,cards};
    },root);
    if(check.cards.some(c=>Math.abs(c.scale-.69)>.0001||c.left<0||c.top<0||c.right>check.width||c.bottom>check.height))throw Error('Cards overflow after real idle frames '+JSON.stringify({locale,size,person,check}));
    if(check.cards.some((c,i)=>check.cards.slice(i+1).some(d=>Math.min(c.right,d.right)>Math.max(c.left,d.left)&&Math.min(c.bottom,d.bottom)>Math.max(c.top,d.top))))throw Error('Cards overlap');
    checks.push({locale,size,unit:cast[person],cardCount:check.cards.length});
   }
   await click(root+'/Person'+cast.indexOf(10016));await page.waitForTimeout(100);
   if(locale==='zh-CN')await page.screenshot({path:'output/playwright/costumes-steady-'+size.width+'.png'});
   await click('PopupDialogueSetting/TabGroup/SpeedOptionButton');await page.waitForTimeout(100);
  }
 }
 // Close and reconstruct the popup as well as switching its tabs and rows.
 await click('PopupDialogueSetting/HeaderGroup/CloseButton');await page.evaluate(()=>storyteller.scene.action('settings'));await page.waitForFunction(()=>storyteller.popups.model.costumes?.status==='ready');await click(tab);await page.waitForTimeout(120);
 const reopened=await page.evaluate(root=>[0,1,2,3].map(i=>storyteller.popups.current.getNode(root+'/Card'+i).scale.x),root);if(reopened.some(s=>s!==.69))throw Error('Reopen resets card scale');
 if(errors.length)throw Error(errors.join('\n'));return{cast,checks,reopened,errors};
}
