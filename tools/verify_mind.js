async(page)=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.setViewportSize({width:1704,height:1136});
 await page.goto('http://127.0.0.1:5174/?episode=101001003&event=560&manual');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);
 await page.evaluate(()=>storyteller.scene.whenReady());
 const path='WindowDialogue/UI/DefaultUI/';
 const inspect=()=>page.evaluate(()=>{const s=storyteller,b=s.scene.body;return{uid:s.snapshot().event.Uid,auto:s.snapshot().auto,bgm:s.scene.audio.bgm?.src,voice:s.scene.audio.voice?.src,mind:s.player.mind.snapshot().isMind,dim:s.scene.mindBackground.visible,history:s.snapshot().history.map(h=>h.uid),textPath:s.scene.currentBodyPath,color:b.layout?.glyphs[0]?.color,underlay:b.meshes[0]?.shader.uniforms.uUnderlayEnabled};});
 const click=async(name)=>{
  const point=await page.evaluate(name=>{const s=storyteller,n=s.scene.mindControls.getNode('WindowDialogue/UI/DefaultUI/'+name+'/BehindBtnRight');s.app.render();const b=n.getBounds();return{x:b.x+b.width/2,y:b.y+b.height/2,width:b.width,height:b.height,visible:n.worldVisible};},name);
  if(!point.visible||point.width<=0||point.height<=0)throw Error('Mind button unavailable '+JSON.stringify(point));
  await page.mouse.click(point.x,point.y);await page.evaluate(()=>storyteller.scene.whenReady());
 };
 await page.evaluate(()=>{for(let i=0;i<200;i++)storyteller.tick(.01);storyteller.player.completeText();storyteller.player.setAuto(true);});
 const before=await inspect();await page.screenshot({path:'output/playwright/mind-surface.png'});
 await click('MindButton');const inner=await inspect();
 if(inner.uid!==570||!inner.mind||!inner.dim||inner.auto)throw Error('Mind entry failed '+JSON.stringify(inner));
 if(inner.color!==0xed8bfc||inner.underlay!==1||!inner.textPath.endsWith('/Base/BehindText'))throw Error('Manga Mind source color/material missing '+JSON.stringify(inner));
 await page.evaluate(()=>{for(let i=0;i<100;i++)storyteller.tick(.01);storyteller.player.completeText();});
 await page.screenshot({path:'output/playwright/mind-inner.png'});
 await click('MindRevertButton');const reverted=await inspect();
 if(reverted.uid!==560||reverted.mind||reverted.dim||reverted.auto)throw Error('Mind revert failed '+JSON.stringify(reverted));
 await page.evaluate(()=>{for(let i=0;i<100;i++)storyteller.tick(.01);storyteller.player.completeText();});
 await click('MindButton');
 await page.evaluate(()=>{for(let i=0;i<100;i++)storyteller.tick(.01);storyteller.player.completeText();storyteller.player.advance();});
 await page.evaluate(()=>storyteller.scene.whenReady());const next=await inspect();
 if(next.uid!==580||next.mind||next.dim||next.history.filter(n=>n===560).length!==1||next.history.filter(n=>n===570).length!==1)throw Error('Mind next/history failed '+JSON.stringify(next));
 if(errors.length)throw Error(JSON.stringify(errors));return{before,inner,reverted,next,errors};
}
