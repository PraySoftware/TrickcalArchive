async page=>{
 await page.goto('http://127.0.0.1:5174/?episode=101001002&event=930');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible,null,{timeout:90000});
 await page.evaluate(()=>{storyteller.player.advance();storyteller.player.advance();});
 await page.waitForFunction(()=>storyteller.popups.branchViews.length===3);
 await page.waitForTimeout(1600);
 const result=await page.evaluate(()=>{
  storyteller.setManual(true);
  const popup=storyteller.popups;
  // Freeze only the chosen sample time, using the actual source controller and PrefabView.
  const samples=popup.branchAnimators.map(m=>m.animation.sample(m.time));
  popup.branchViews.forEach((v,i)=>v.applyAnimation(samples[i],1.6));
  let layouts=0;const originals=popup.branchViews.map(v=>v.resize);
  popup.branchViews.forEach(v=>{const original=v.resize;v.resize=function(...a){layouts++;return original.apply(this,a);};});
  const start=performance.now();
  try{for(let frame=0;frame<60;frame++)popup.branchViews.forEach((v,i)=>v.applyAnimation(samples[i],1.6));}
  finally{popup.branchViews.forEach((v,i)=>v.resize=originals[i]);storyteller.setManual(false);}
  const fixedLayouts=layouts;
  // Also drive genuinely changing Idle curves: decoration translation needs no text/sprite rebuild.
  popup.branchViews.forEach(v=>{const original=v.resize;v.resize=function(...a){layouts++;return original.apply(this,a);};});
  try{for(let frame=0;frame<60;frame++)popup.tick(1/60);}
  finally{popup.branchViews.forEach((v,i)=>v.resize=originals[i]);}
  return {slots:3,frames:120,redundantLayouts:layouts,fixedLayouts,elapsed:performance.now()-start};
 });
 if(result.redundantLayouts!==0)throw Error('Identical branch pose rebuilds layout '+JSON.stringify(result));
 return result;
}
