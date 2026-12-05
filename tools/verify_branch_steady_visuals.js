async page=>{
 await page.goto('http://127.0.0.1:5174/?episode=101001002&event=930&manual');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible,null,{timeout:90000});
 await page.evaluate(()=>{storyteller.player.advance();storyteller.player.advance();});
 await page.waitForFunction(()=>storyteller.popups.branchViews.length===3);
 const geometry=await page.evaluate(()=>{
  const p=storyteller.popups;
  function state(view){return [...view.entries.values()].map(e=>[e.node.path,e.width,e.height,e.view.x,e.view.y,e.view.pivot.x,e.view.pivot.y,e.view.scale.x,e.view.scale.y,e.view.rotation,e.view.alpha,e.view.visible,
   ...[...(e.image?.geometry?.getBuffer('aVertexPosition')?.data??[])]]);}
  let comparisons=0;
  function check(time){
   p.branchAnimators.forEach((m,i)=>{
    const v=p.branchViews[i],samples=m.animation.sample(time);v.applyAnimation(samples,time);const fast=state(v);
    v.resize(v.screenWidth,v.screenHeight);v.applyAnimation(samples,time);const reference=state(v);
    if(JSON.stringify(fast)!==JSON.stringify(reference))throw Error('Animation geometry differs from full layout at '+time+' slot '+i);
    comparisons++;
   });
  }
  for(const t of [0,.016,.1,.25,.5,.9,1.1,1.8,2])check(t);
  p.branchAnimators.forEach((m,i)=>m.animation.trigger(i===0,2));
  for(const t of [2,2.05,2.125,2.25,2.49,2.5])check(t);
  return {comparisons,entryIdleSelectExit:true};
 });
 // Fresh source controller for a real pointer selection, retaining the source .5s gate.
 await page.reload();await page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible);
 await page.evaluate(()=>{storyteller.player.advance();storyteller.player.advance();});
 await page.waitForFunction(()=>storyteller.popups.branchViews.length===3);
 const button=await page.evaluate(()=>{
  storyteller.tick(1.1);const p=storyteller.popups,v=p.branchViews[0],n=v.getNode('DialogueBranchSlotNormal'),r=v.getRect('DialogueBranchSlotNormal'),point=n.toGlobal({x:r.width/2,y:r.height/2});
  return {x:point.x,y:point.y,target:storyteller.snapshot().choices[0].target};
 });
 await page.mouse.click(button.x,button.y);
 await page.evaluate(()=>{if(!storyteller.popups.branchSelection)throw Error('Real pointer did not select');storyteller.tick(.49);if(storyteller.snapshot().event.Uid!==930)throw Error('Choice emitted early');storyteller.tick(.01);});
 await page.waitForFunction(target=>storyteller.snapshot().event.Uid===target,button.target);
 return {...geometry,realPointer:true,delayedChooseTarget:button.target};
}
