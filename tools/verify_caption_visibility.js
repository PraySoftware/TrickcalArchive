// Real WebGL visibility audit: sequential entry/exit, followed by three source CanvasScaler aspects.
async(page)=>{
 await page.routeWebSocket('**/*',socket=>socket.close());
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 const results=[];
 for(const [width,height] of [[1704,1136],[1704,818],[900,1100]]){
  await page.setViewportSize({width,height});
  await page.goto('http://127.0.0.1:5174/?episode=101001001&manual');
  await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);
  const visited=[],failures=[];
  for(let step=0;step<250;step++){
   await page.evaluate(()=>storyteller.scene.whenReady());
   let snapshot=await page.evaluate(()=>{const s=storyteller.snapshot();return {uid:s.event?.Uid,type:s.event?.TextType,phase:s.phase};});
   if(snapshot.phase==='ended')break;
   if(snapshot.phase==='choice'){
    await page.evaluate(async()=>{storyteller.popups.close();storyteller.player.choose(storyteller.snapshot().choices[0].slot);await storyteller.scene.whenReady();});continue;
   }
   if(snapshot.type===5){await page.evaluate(async()=>{for(let i=0;i<90;i++){storyteller.tick(1/30);await storyteller.scene.whenReady();}});continue;}
   await page.evaluate(async()=>{storyteller.player.completeText();for(let i=0;i<60;i++){storyteller.tick(1/30);await storyteller.scene.whenReady();}});
   const check=await page.evaluate(()=>{
    const p=storyteller.snapshot(),s=storyteller.scene,b=s.body,r=b.getBounds(),screen=storyteller.app.screen;
    if(!p.event)return null;
    const visible=b.meshes.filter(g=>g.mesh.visible&&g.mesh.worldVisible&&g.mesh.worldAlpha>0);
    const bad=p.text&&p.event.TextType!==4&&(!visible.length||r.height<1||r.width<1||r.x+r.width<=0||r.y+r.height<=0||r.x>=screen.width||r.y>=screen.height);
    return {uid:p.event.Uid,text:p.text,type:p.event.TextType,bounds:r,glyphs:visible.length,lines:b.layout?.lines.map(l=>l.text),bad:!!bad};
   });
   if(!check)break;
   // A silent/forced event may enter its successor inside this tick. Its first
   // zero-reveal frame is an intro, so settle that successor on the next pass.
   if(check.uid!==snapshot.uid)continue;
   visited.push(check);
   if(check.bad)failures.push(check);
   await page.evaluate(()=>storyteller.player.advance());
  }
  results.push({width,height,visited:visited.length,failures,frames:visited});
 }
 await page.evaluate(results=>window.captionVisibilityAudit=results,results);
 if(errors.length||results.some(x=>x.failures.length))throw Error(JSON.stringify({errors,results:results.map(({frames,...r})=>r)}));
 return {errors,results:results.map(({frames,...r})=>r)};
}
