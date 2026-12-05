async page=>{
 const errors=[],requests=[];page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>{const path=new URL(r.url()).pathname;if(path.includes('/costumes/')||path.includes('/costume_'))requests.push(path);});
 await page.goto('http://127.0.0.1:5174/?episode=101001001&event=100&manual');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible,null,{timeout:60000});
 await page.evaluate(()=>storyteller.tick(.35));
 const beforeOpen=[...requests];if(beforeOpen.length)throw Error('Costumes eagerly downloaded '+beforeOpen.join(','));
 await page.evaluate(()=>storyteller.scene.action('settings'));
 await page.waitForFunction(()=>storyteller.popups.model.costumes?.status==='ready',null,{timeout:60000});
 const catalogs=await page.evaluate(()=>storyteller.popups.model.costumes.catalogs.map(c=>({uid:c.unitUid,outfits:c.outfits.map(o=>o.uid)})));
 const current=await page.evaluate(()=>storyteller.scene.currentCast());
 if(catalogs.some(c=>!current.includes(c.uid)))throw Error('Unrelated character shown '+JSON.stringify(catalogs));
 const click=async path=>{const p=await page.evaluate(path=>{const n=storyteller.popups.current.getNode(path),b=n.getBounds();return {x:b.x+b.width/2,y:b.y+b.height/2};},path);await page.mouse.click(p.x,p.y);};
 await click('PopupDialogueSetting/TabGroup/CostumeOptionButton');
 await page.screenshot({path:'output/playwright/costume-settings.png'});
 const state=await page.evaluate(()=>({pane:storyteller.popups.current.getNode('PopupDialogueSetting/ContentsGroup/CostumeOptionGroup').visible,model:storyteller.popups.model.costumes,diagnostics:storyteller.popups.getDiagnostics()}));
 if(!state.pane)throw Error('Costume tab did not open');
 const before=await page.evaluate(()=>{window.costumeVoice=storyteller.scene.audio.voice;const s=storyteller.snapshot(),a=storyteller.scene.actors;return {uid:s.event.Uid,epoch:s.epoch,elapsed:s.elapsed,history:s.history,camera:storyteller.scene.camera,
  actors:a.children.map(v=>({slot:[...a.actors.values()].find(a=>a.view===v).pose.slot,x:v.x,y:v.y,sx:v.scale.x,sy:v.scale.y,rotation:v.rotation,alpha:v.alpha,time:v.children.find(c=>c.state).state.getCurrent(0).trackTime}))};});
 const selected=[];
 for(const i of [1,2,3,0,1]){
  const outfit=await page.evaluate(i=>storyteller.popups.model.costumes.catalogs[0].outfits[i],i),start=requests.length;
  await click('PopupDialogueSetting/ContentsGroup/CostumeOptionGroup/Card'+i);
  await page.waitForFunction(uid=>storyteller.popups.model.costumes.selected['10016']===uid&&storyteller.popups.model.costumes.status==='ready',outfit.uid,{timeout:60000});
  const after=await page.evaluate(()=>{const s=storyteller.snapshot(),a=storyteller.scene.actors;return {uid:s.event.Uid,epoch:s.epoch,elapsed:s.elapsed,history:s.history,camera:storyteller.scene.camera,voiceSame:window.costumeVoice===storyteller.scene.audio.voice,
   actors:a.children.map(v=>({slot:[...a.actors.values()].find(a=>a.view===v).pose.slot,x:v.x,y:v.y,sx:v.scale.x,sy:v.scale.y,rotation:v.rotation,alpha:v.alpha,time:v.children.find(c=>c.state).state.getCurrent(0).trackTime})),states:a.getDiagnostics().filter(d=>d.kind==='actor-state'),effects:storyteller.scene.costumeEffects.getDiagnostics()};});
  for(const key of ['uid','epoch','elapsed','history','camera','actors'])if(JSON.stringify(after[key])!==JSON.stringify(before[key]))throw Error('Costume changed playback '+key+' '+JSON.stringify({before:before[key],after:after[key]}));
  if(!after.voiceSame)throw Error('Costume restarted plot voice');
  if(!after.states.some(s=>s.asset===outfit.actor.id))throw Error('Selected costume not rendered '+outfit.uid);
  if(after.effects.some(d=>/failed|unresolved/.test(d.kind)))throw Error('Costume effect failed '+JSON.stringify(after.effects));
  selected.push({uid:outfit.uid,requests:requests.length-start,actorAsset:outfit.actor.id,effects:after.effects.filter(d=>d.kind==='interaction-effect-loaded').map(d=>d.effectId)});
 }
 if(selected.at(-1).requests!==0)throw Error('Cached outfit downloaded again');
 await page.screenshot({path:'output/playwright/costume-selected.png'});
 await click('PopupDialogueSetting/ContentsGroup/CostumeOptionGroup/Follow');
 await page.waitForFunction(()=>!storyteller.popups.model.costumes.selected['10016']&&storyteller.popups.model.costumes.status==='ready');
 const restored=await page.evaluate(()=>storyteller.scene.actors.getDiagnostics().filter(d=>d.kind==='actor-state').map(d=>d.asset));
 if(!restored.includes('erpin'))throw Error('Follow story failed '+JSON.stringify(restored));
 if(errors.length)throw Error(errors.join('\n'));
 return {catalogs,current,requests,selected,restored,errors,diagnostics:state.diagnostics.filter(d=>/failed|missing/.test(d.kind))};
}
