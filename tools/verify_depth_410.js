// Original e410 depth and settled custom motion, matched to a 3408x2272 native capture.
async(page)=>{
 await page.setViewportSize({width:1704,height:1136});
 await page.goto('http://127.0.0.1:5174/?episode=101001004&event=410&manual');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);
 await page.evaluate(()=>storyteller.scene.whenReady());
 const result=await page.evaluate(()=>{
  const s=storyteller;for(let i=0;i<450;i++)s.tick(.01);s.player.completeText();s.app.render();
  return{episode:s.player.episode.uid,event:s.snapshot().event.Uid,time:s.snapshot().elapsed,actors:[...s.scene.actors.actors.entries()].map(([slot,a])=>({slot,x:a.view.x,y:a.view.y,scale:[a.view.scale.x,a.view.scale.y],sibling:a.view.parent.getChildIndex(a.view)})),gl:s.app.renderer.gl.getError()};
 });
 if(result.event!==410||result.gl)throw Error(JSON.stringify(result));
 await page.screenshot({path:'output/playwright/depth-410-web.png'});return result;
}
