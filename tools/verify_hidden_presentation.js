// Source Hidden TMP object/material and exact screen-layer order, not guessed darkness.
async page=>{
 const cases=[],errors=[];page.on('pageerror',e=>errors.push(String(e)));
 for(const [ep,uid,ending]of [[101001006,35,'ClearText/BehindText'],[101001003,570,'MangaNormalText/Base/BehindText']]){
  for(const [width,height]of [[1704,1136],[1704,818],[900,1200]]){
   await page.setViewportSize({width,height});await page.goto(`http://127.0.0.1:5174/?episode=${ep}&event=${uid}&manual`);
   await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);await page.evaluate(()=>storyteller.scene.whenReady());
   const r=await page.evaluate(()=>{
    const s=storyteller;for(let i=0;i<100;i++)s.tick(.01);s.player.completeText();s.app.render();
    const c=s.scene,b=c.body,view=c.activeView,root=c.root,mask=c.mindBackground;
    return{uid:s.snapshot().event.Uid,path:c.currentBodyPath,color:b.layout.glyphs[0].color,material:b.options.materialKey,underlay:b.meshes[0].shader.uniforms.uUnderlayEnabled,
     underlayColor:b.meshes[0].shader.uniforms.uUnderlayColor,maskVisible:mask.visible,fx:{visible:c.mindEffects.visible,meshes:c.mindEffects.children.length,diagnostics:c.mindEffects.getDiagnostics()},order:{text:root.getChildIndex(view),mask:root.getChildIndex(mask),transition:root.getChildIndex(c.transitions),ui:root.getChildIndex(c.controls)},gl:s.app.renderer.gl.getError()};
   });
   if(!r.path.endsWith(ending)||r.color!==0xed8bfc||r.underlay!==1||!r.maskVisible||!(r.order.text<r.order.mask&&r.order.mask<r.order.transition&&r.order.transition<r.order.ui)||r.gl)throw Error('Hidden presentation mismatch '+JSON.stringify(r));
   if(!r.fx.visible||r.fx.meshes!==4||!r.fx.diagnostics.some(d=>d.code==='mind-effects-source-loaded')||r.fx.diagnostics.some(d=>d.code==='mind-effects-load-failed'))throw Error('Original Mind FX missing '+JSON.stringify(r.fx));
   await page.screenshot({path:`output/playwright/hidden-${ep}-${uid}-${width}x${height}.png`});cases.push({ep,width,height,...r});
  }
 }
 // A completed bubble replaces its live Prefab; that replacement must retain the source layer.
 await page.goto('http://127.0.0.1:5174/?episode=101001006&event=20&manual');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);await page.evaluate(()=>storyteller.scene.whenReady());
 await page.evaluate(()=>{for(let i=0;i<100;i++)storyteller.tick(.01);storyteller.player.completeText();storyteller.player.advance();});
 await page.evaluate(()=>storyteller.scene.whenReady());
 const replacement=await page.evaluate(async()=>{await storyteller.seek(35);await storyteller.scene.whenReady();const s=storyteller.scene;return{text:s.root.getChildIndex(s.activeView),mask:s.root.getChildIndex(s.mindBackground),fx:s.root.getChildIndex(s.mindEffects)};});
 if(replacement.text>=replacement.mask)throw Error('Replacement card escaped Mind '+JSON.stringify(replacement));
 if(errors.length)throw Error(JSON.stringify(errors));return{cases,replacement,errors};
}
