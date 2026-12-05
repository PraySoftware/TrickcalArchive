async(page)=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.setViewportSize({width:1704,height:1136});
 await page.goto('http://127.0.0.1:5174/?episode=101001001&manual&event=50');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);
 for(let i=0;i<7;i++){
  await page.evaluate(()=>{for(let n=0;n<90;n++)storyteller.tick(1/60);storyteller.player.completeText();storyteller.player.advance();});
  await page.evaluate(()=>storyteller.scene.whenReady());
 }
 await page.evaluate(()=>storyteller.scene.action('history'));
 await page.waitForFunction(()=>storyteller.popups.extras.length===storyteller.popups.model.history.length&&storyteller.popups.extras.length>0);
 const result=await page.evaluate(()=>{
  for(let i=0;i<32;i++)storyteller.tick(1/60);
  const popup=storyteller.popups;
  return {rows:popup.model.history.map((row,i)=>{
   const v=popup.extras[i],root='DialogueLogSlot',e=v.entries.get(root+'/CharIcon/Icon');
   return {uid:row.uid,name:row.sender,sameSender:row.sameSender,portrait:row.portrait,identityColor:row.identityColor,backgroundTint:v.entries.get(root+'/CharIcon/HeroIconBg')?.image?.tint,nameTint:v.entries.get(root+'/CharName')?.image?.tint,iconVisible:v.getNode(root+'/CharIcon').visible,nameVisible:v.getNode(root+'/CharName').visible,texture:e?.image?.texture?.baseTexture.valid,sourceUrl:e?.meta?.url,rect:v.getRect(root+'/CharIcon/Icon'),tint:e?.image?.tint};
  }),diagnostics:storyteller.diagnostics().history,popupDiagnostics:popup.getDiagnostics().filter(d=>/failed|missing/.test(d.kind))};
 });
 if(result.diagnostics.length||result.popupDiagnostics.length)throw Error(JSON.stringify(result));
 for(const r of result.rows){
  if(r.portrait&&!r.sameSender&&(!r.texture||!r.iconVisible||!r.sourceUrl))throw Error('Missing real portrait '+r.uid);
  if((!r.portrait||r.sameSender)&&r.iconVisible)throw Error('Empty/duplicate identity frame '+r.uid);
  if(r.rect.width!==320||r.rect.height!==320)throw Error('Source portrait rect changed');
  if(r.identityColor){const c=r.identityColor,expected=(Math.round(c.r*255)<<16)|(Math.round(c.g*255)<<8)|Math.round(c.b*255);if(r.backgroundTint!==expected||r.nameTint!==expected)throw Error('Wrong hero background color');}
 }
 if(!result.rows.some(r=>r.iconVisible)||!result.rows.some(r=>r.sameSender))throw Error('Incomplete history coverage');
 await page.screenshot({path:'output/playwright/history-portraits-fixed.png'});
 const close=await page.evaluate(()=>{const n=storyteller.popups.getNode('PopupDialogueLog/HeaderGroup/CloseButton');const b=n.getBounds();return {x:b.x+b.width/2,y:b.y+b.height/2};});
 await page.mouse.click(close.x,close.y);
 if(await page.evaluate(()=>storyteller.popups.isOpen()))throw Error('History close failed');
 if(errors.length)throw Error(errors.join('\n'));
 return {...result,pageErrors:errors};
}
