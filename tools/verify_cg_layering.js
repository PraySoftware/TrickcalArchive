async page=>{
 await page.setViewportSize({width:1280,height:720});
 await page.goto('http://127.0.0.1:5174/?episode=101001008&event=310');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible,null,{timeout:90000});
 await page.evaluate(async()=>{await storyteller.scene.whenReady();storyteller.player.advance();});
 const result=await page.evaluate(()=>{
  const scene=storyteller.scene;
  function front(a,b){const path=n=>{const r=[];for(;n;n=n.parent)r.unshift(n);return r;},p=path(a),q=path(b);let i=0;while(p[i]===q[i])i++;return p[i-1].getChildIndex(p[i])>p[i-1].getChildIndex(q[i]);}
  return {event:storyteller.snapshot().event.Uid,cgType:storyteller.snapshot().event.CGType,
   cgKey:scene.cgSpineKey,spineAboveActors:front(scene.cgSpine,scene.actors),
   backgroundAboveActors:front(scene.cgBackground,scene.actors),backgroundVisible:scene.cgBackground.visible};
 });
 await page.screenshot({path:'output/chapter2-cg-current.png'});
 if(!result.spineAboveActors||!result.backgroundAboveActors||!result.backgroundVisible)throw Error('Foreground native CG is covered by actors '+JSON.stringify(result));
 return result;
}
