async page=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto('http://127.0.0.1:5174/?episode=101001001&event=100&manual');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible,null,{timeout:60000});
 const click=async path=>{const p=await page.evaluate(path=>{const b=storyteller.popups.current.getNode(path).getBounds();return{x:b.x+b.width/2,y:b.y+b.height/2};},path);await page.mouse.click(p.x,p.y);};
 const root='PopupDialogueSetting/ContentsGroup/CostumeOptionGroup',results=[];
 for(const uid of [115,90]){
  await page.evaluate(async uid=>{storyteller.player.seek(uid);await storyteller.scene.whenReady();for(let t=0;t<(uid===90?2.2:.1)-.001;t+=.1)storyteller.tick(.1);},uid);
  await page.evaluate(()=>storyteller.scene.action('settings'));await page.waitForFunction(()=>storyteller.popups.model.costumes?.status==='ready');await click('PopupDialogueSetting/TabGroup/CostumeOptionButton');
  const target=await page.evaluate(()=>{const m=storyteller.popups.model.costumes,c=m.catalogs.find(c=>c.outfits.some(o=>!o.isDefault)),index=c.outfits.findIndex(o=>!o.isDefault&&o.uid!==m.selected[c.unitUid]);return{unit:c.unitUid,index,uid:c.outfits[index].uid};});
  const person=await page.evaluate(unit=>storyteller.popups.model.costumes.catalogs.findIndex(c=>c.unitUid===unit),target.unit);await click(root+'/Person'+person);
  const before=await page.evaluate(()=>{
   const s=storyteller.scene;window.moveBefore=[...s.actors.actors.values()].map(a=>({slot:a.pose.slot,view:a.view,color:a.spine.skeleton.color,sx:a.view.scale.x,sy:a.view.scale.y,x:a.view.x,y:a.view.y}));
   return {running:s.moves.isRunning(),values:moveBefore.map(({view,color,...v})=>v)};
  });
  await click(root+'/Card'+target.index);await page.waitForFunction(uid=>Object.values(storyteller.popups.model.costumes.selected).includes(uid)&&storyteller.popups.model.costumes.status==='ready',target.uid,{timeout:60000});
  const after=await page.evaluate(()=>{const s=storyteller.scene;return {running:s.moves.isRunning(),actors:moveBefore.map(old=>{const a=s.actors.actors.get(old.slot);return{slot:old.slot,sameView:a.view===old.view,sameColor:a.spine.skeleton.color===old.color,sx:a.view.scale.x,sy:a.view.scale.y,x:a.view.x,y:a.view.y};})};});
  for(const a of after.actors){const old=before.values.find(v=>v.slot===a.slot);if(!a.sameView||!a.sameColor||['x','y','sx','sy'].some(k=>a[k]!==old[k]))throw Error('Costume replaced a live motion target or lost nonuniform scale '+JSON.stringify({uid,before,after}));}
  await click('PopupDialogueSetting/HeaderGroup/CloseButton');
  const advanced=await page.evaluate(()=>{storyteller.tick(.1);return {running:storyteller.scene.moves.isRunning(),values:moveBefore.map(a=>({slot:a.slot,x:a.view.x,y:a.view.y,sx:a.view.scale.x,sy:a.view.scale.y}))};});
  if(uid===115&&before.running&&!advanced.running)throw Error('Costume cancelled ongoing source movement');
  results.push({uid,before,after,advanced});
 }
 // Finishing a reaction has no pointer session, but still owns an End -> story queue.
 await page.evaluate(async()=>{storyteller.player.seek(100);await storyteller.scene.whenReady();const a=storyteller.scene.actors.actors.get(1);a.playback.play('Pat_Idle',true);a.playback.end('Pat_End');window.returnStory=a.pose.animation;});
 await page.evaluate(()=>storyteller.scene.action('settings'));await page.waitForFunction(()=>storyteller.popups.model.costumes?.status==='ready');await click('PopupDialogueSetting/TabGroup/CostumeOptionButton');
 const person=await page.evaluate(()=>storyteller.popups.model.costumes.catalogs.findIndex(c=>c.unitUid===10016));await click(root+'/Person'+person);await click(root+'/Follow');await page.waitForFunction(()=>storyteller.popups.model.costumes.status==='ready');
 const reactionRestored=await page.evaluate(()=>{const a=storyteller.scene.actors.actors.get(1);return{source:returnStory,current:a.spine.state.getCurrent(0)?.animation?.name,queue:a.spine.state.getCurrent(0)?.next?.animation?.name};});
 if(reactionRestored.current!==reactionRestored.source)throw Error('Changing outfits leaves an old reaction stuck '+JSON.stringify(reactionRestored));
 if(errors.length)throw Error(errors.join('\n'));return {results,reactionRestored,errors};
}
