async(page)=>{
 await page.setViewportSize({width:1704,height:818});
 await page.goto('http://127.0.0.1:5174/?episode=101001001&manual');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);
 const out=[];
 for(const uid of [360,370,380,870,880,890,910,1170]){
  await page.evaluate(async uid=>{await storyteller.seek(uid);await storyteller.scene.whenReady();storyteller.player.completeText();for(let i=0;i<90;i++){storyteller.tick(1/30);await storyteller.scene.whenReady();}},uid);
  out.push(await page.evaluate(()=>{
   const s=storyteller.scene,p=storyteller.snapshot(),b=s.body;
   return {uid:p.event.Uid,phase:p.phase,presentation:p.presentation,text:p.text,visibleCharacters:p.visibleCharacters,camera:s.camera,width:s.width,height:s.height,
    active:[...s.views].find(([k,v])=>v===s.activeView)?.[0],view:{visible:s.activeView?.visible,alpha:s.activeView?.alpha,bounds:s.activeView?.getBounds()},
    body:{visible:b.visible,alpha:b.alpha,worldAlpha:b.worldAlpha,position:{x:b.x,y:b.y},bounds:b.getBounds(),parent:b.parent?.name},
    order:s.actorOrder,actors:s.actors.getDiagnostics().filter(d=>d.kind==='actor-state'),diagnostics:s.getDiagnostics?.()};
  }));
  await page.screenshot({path:'output/playwright/round2-'+uid+'.png'});
 }
 await page.evaluate(out=>window.round2Visible=out,out);
 return out.map(({diagnostics,...v})=>v);
}
