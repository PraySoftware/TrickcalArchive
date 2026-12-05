async page=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 const root='PopupDialogueSetting/ContentsGroup/CostumeOptionGroup';
 const click=async path=>{const p=await page.evaluate(path=>{const b=storyteller.popups.current.getNode(path).getBounds();return{x:b.x+b.width/2,y:b.y+b.height/2};},path);await page.mouse.click(p.x,p.y);};
 const results=[];
 for(const bad of [{status:404,body:'not found'},{status:200,body:'broken skeleton bytes'}]){
  await page.goto('http://127.0.0.1:5174/?episode=101001001&event=100&manual');
  await page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible,null,{timeout:60000});
  await page.evaluate(()=>storyteller.scene.action('settings'));await page.waitForFunction(()=>storyteller.popups.model.costumes?.status==='ready');await click('PopupDialogueSetting/TabGroup/CostumeOptionButton');
  const pattern='**/media/actors/costume_1001602/*.skel';let requests=0;
  await page.route(pattern,r=>{requests++;return r.fulfill({...bad,contentType:'application/octet-stream'});});
  await page.evaluate(()=>{window.originalCostumeActor=storyteller.scene.actors.getActorView(1);});
  await click(root+'/Card1');await page.waitForFunction(()=>storyteller.popups.model.costumes.status==='error');
  const failed=await page.evaluate(()=>({sameView:storyteller.scene.actors.getActorView(1)===originalCostumeActor,asset:storyteller.scene.actors.actors.get(1)?.pose.asset.id,selected:storyteller.popups.model.costumes.selected,uid:storyteller.snapshot().event.Uid}));
  if(!failed.sameView||failed.asset!=='erpin'||failed.selected['10016']||failed.uid!==100)throw Error('Invalid bytes committed a broken costume '+JSON.stringify(failed));
  await page.unroute(pattern);await page.route(pattern,r=>{requests++;return r.continue();});
  await click(root+'/Card1');await page.waitForFunction(()=>storyteller.popups.model.costumes.status==='ready'&&storyteller.popups.model.costumes.selected['10016']===1001602,null,{timeout:60000});
  const retry=await page.evaluate(()=>({sameView:storyteller.scene.actors.getActorView(1)===originalCostumeActor,asset:storyteller.scene.actors.actors.get(1)?.pose.asset.id}));
  if(requests<2||!retry.sameView||retry.asset!=='costume_1001602')throw Error('Invalid bytes cannot be retried '+JSON.stringify({requests,retry}));
  results.push({badStatus:bad.status,failed,retry,requests});await page.unroute(pattern);
 }
 if(errors.length)throw Error(errors.join('\n'));return{results,errors};
}
