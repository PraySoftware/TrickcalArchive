async(page)=>{
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.setViewportSize({width:1704,height:1136});
  await page.goto('http://127.0.0.1:5174/?episode=101001001&manual');
  await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);
  const visited=[],choices=[];
  const tick=async(seconds)=>page.evaluate(async(seconds)=>{for(let t=0;t<seconds-1e-9;t+=1/30){storyteller.tick(Math.min(1/30,seconds-t));await storyteller.scene.whenReady();}},seconds);
  for(let step=0;step<250;step++){
    await page.evaluate(()=>storyteller.scene.whenReady());
    let s=await page.evaluate(()=>({phase:storyteller.snapshot().phase,uid:storyteller.snapshot().event?.Uid,type:storyteller.snapshot().event?.TextType}));
    if(s.phase==='ended')break;
    if(visited.at(-1)!==s.uid)visited.push(s.uid);
    if(s.phase==='choice'){
      await page.waitForFunction(()=>storyteller.popups.extras.length>0);
      await tick(1.2);
      const p=await page.evaluate(()=>{
        const view=storyteller.popups.extras[0],root=view.getNode('DialogueBranchSlotNormal'),rect=view.getRect('DialogueBranchSlotNormal');
        const p=root.toGlobal({x:rect.width/2,y:rect.height/2});return {x:p.x,y:p.y,slot:storyteller.snapshot().choices[0].slot};
      });
      await page.mouse.click(p.x,p.y);await tick(.6);choices.push({uid:s.uid,slot:p.slot});
      if(await page.evaluate(()=>storyteller.snapshot().phase==='choice'))throw Error('Choice failed at '+s.uid);
    }else if(s.type===5)await tick(2.6);
    else{
      await page.evaluate(()=>storyteller.player.completeText());await tick(1.1);
      if(await page.evaluate(uid=>storyteller.snapshot().event?.Uid===uid,s.uid))await page.evaluate(()=>storyteller.player.advance());
    }
  }
  const ended=await page.evaluate(()=>storyteller.snapshot().phase==='ended');
  if(!ended)throw Error('Episode did not finish');
  await page.waitForFunction(()=>storyteller.popups.current);
  await tick(.6);
  const header=await page.evaluate(()=>storyteller.popups.current.entries.get('PopupDialogueNext/HeaderGroup/PopupName').rawText);
  if(header!=='连续播放')throw Error('Next popup header differs from source');
  const next=await page.evaluate(()=>{
    const n=storyteller.popups.getNode('PopupDialogueNext/ButtonGroup/AcceptBtn'),b=n.getBounds();return {x:b.x+b.width/2,y:b.y+b.height/2};
  });
  await page.mouse.click(next.x,next.y);
  await page.waitForFunction(()=>storyteller.player.episode.uid===101001002&&storyteller.diagnostics().ready);
  if(errors.length)throw Error(errors.join('\n'));
  return {visited:visited.length,path:visited,choices,ended,nextEpisode:101001002,pageErrors:errors};
}
