async page=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.addInitScript(()=>localStorage.removeItem('storyteller.languages.v1'));
 const ready=()=>page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible,null,{timeout:60000});
 const model=()=>page.waitForFunction(()=>storyteller.popups.model.costumes?.status==='ready',null,{timeout:60000});
 const click=async path=>{const p=await page.evaluate(path=>{const n=storyteller.popups.current.getNode(path),b=n.getBounds();return {x:b.x+b.width/2,y:b.y+b.height/2};},path);await page.mouse.click(p.x,p.y);};
 const root='PopupDialogueSetting/ContentsGroup/CostumeOptionGroup';
 const open=async()=>{await page.evaluate(()=>storyteller.scene.action('settings'));await model();await click('PopupDialogueSetting/TabGroup/CostumeOptionButton');};
 await page.goto('http://127.0.0.1:5174/?episode=101001001&event=100&manual');await ready();await open();
 // A real header close while the newly pulled Ner outfit is still downloading.
 let release,reached;let hold=new Promise(r=>release=r),held=false,arrival=new Promise(r=>reached=r);
 const pattern='**/media/actors/costume_1000604/*.skel';
 await page.route(pattern,async route=>{held=true;reached();await hold;await route.continue();});
 await click(root+'/Person1');await click(root+'/Card3');await page.waitForFunction(()=>storyteller.popups.model.costumes.status==='loading');
 await Promise.race([arrival,page.waitForTimeout(15000).then(()=>{throw Error('Ner hold not reached');})]);
 await click('PopupDialogueSetting/HeaderGroup/CloseButton');release();await page.waitForLoadState('networkidle');await page.unroute(pattern);
 const cancelled=await page.evaluate(()=>({open:storyteller.popups.isOpen(),assets:storyteller.scene.actors.getDiagnostics().filter(d=>d.kind==='actor-state').map(d=>d.asset),uid:storyteller.snapshot().event.Uid}));
 if(cancelled.open||cancelled.assets.includes('costume_1000604')||cancelled.uid!==100)throw Error('Closed selection committed '+JSON.stringify(cancelled));
 // A newer Follow-story choice owns the panel even when the old request finishes late.
 await open();await click(root+'/Person0');held=false;hold=new Promise(r=>release=r);arrival=new Promise(r=>reached=r);
 const second='**/media/actors/costume_1001604/*.skel';await page.route(second,async route=>{held=true;reached();await hold;await route.continue();});
 await click(root+'/Card2');await Promise.race([arrival,page.waitForTimeout(15000).then(()=>{throw Error('Second hold not reached');})]);
 await click(root+'/Follow');await model();release();await page.waitForLoadState('networkidle');await page.unroute(second);
 const superseded=await page.evaluate(()=>({status:storyteller.popups.model.costumes.status,selected:storyteller.popups.model.costumes.selected,assets:storyteller.scene.actors.getDiagnostics().filter(d=>d.kind==='actor-state').map(d=>d.asset)}));
 if(superseded.status!=='ready'||superseded.selected['10016']||superseded.assets.includes('costume_1001604'))throw Error('Late request changed selection '+JSON.stringify(superseded));
 // The new Ner skeleton from the device can be selected, restored and reused offline.
 await click(root+'/Person1');await click(root+'/Card3');await model();
 const ner=await page.evaluate(()=>({selected:storyteller.popups.model.costumes.selected,states:storyteller.scene.actors.getDiagnostics().filter(d=>d.kind==='actor-state')}));
 if(ner.selected['10006']!==1000604||!ner.states.some(d=>d.asset==='costume_1000604'))throw Error('New native Ner outfit not selected');
 await click(root+'/Follow');await model();await page.context().setOffline(true);await click(root+'/Card3');await model();await page.context().setOffline(false);
 // Metadata failure has an explicit native-style retry button.
 await page.route('**/data/costumes/10006.json',r=>r.abort());await page.reload();await ready();
 await page.evaluate(()=>storyteller.scene.action('settings'));await page.waitForFunction(()=>storyteller.popups.model.costumes?.status==='error');await click('PopupDialogueSetting/TabGroup/CostumeOptionButton');
 const retryVisible=await page.evaluate(()=>storyteller.popups.current.getNode('PopupDialogueSetting/ContentsGroup/CostumeOptionGroup/Retry').visible);
 if(!retryVisible)throw Error('Missing metadata retry');
 await page.unroute('**/data/costumes/10006.json');await click(root+'/Retry');await model();
 // The same pane uses the selected interface locale and stays inside the viewport.
 await page.evaluate(()=>storyteller.changeLanguage({kind:'ui',value:'ja'}));
 const locale=await page.evaluate(()=>storyteller.popups.current.entries.get('PopupDialogueSetting/TabGroup/CostumeOptionButton/Text').rawText);
 if(locale!=='衣装')throw Error('Outfit tab ignored UI locale '+locale);
 const sizes=[];
 for(const size of [{width:1280,height:720},{width:1704,height:1136},{width:1600,height:768}]){
  await page.setViewportSize(size);await page.waitForTimeout(80);
  const bounds=await page.evaluate(()=>{const b=storyteller.popups.current.getNode('PopupDialogueSetting').getBounds();return {x:b.x,y:b.y,width:b.width,height:b.height};});
  if(bounds.x<0||bounds.y<0||bounds.x+bounds.width>size.width+1||bounds.y+bounds.height>size.height+1)throw Error('Costume pane overflows '+JSON.stringify({size,bounds}));
  await page.screenshot({path:'output/playwright/costumes-'+size.width+'.png'});sizes.push({size,bounds});
 }
 // No active cast produces an empty pane, never a full-roster browser.
 await click('PopupDialogueSetting/HeaderGroup/CloseButton');
 const emptyUid=await page.evaluate(()=>Number(Object.entries(storyteller.player.episode.characters).find(([,f])=>!f.Characters.some(Boolean))?.[0]));
 if(!emptyUid)throw Error('No empty source frame fixture');
 await page.evaluate(async uid=>{storyteller.player.seek(uid);await storyteller.scene.whenReady();},emptyUid);await open();
 const empty=await page.evaluate(()=>({cast:storyteller.scene.currentCast(),catalogs:storyteller.popups.model.costumes.catalogs.length,cards:[0,1,2,3].map(i=>storyteller.popups.current.getNode('PopupDialogueSetting/ContentsGroup/CostumeOptionGroup/Card'+i).visible)}));
 if(empty.cast.length||empty.catalogs||empty.cards.some(Boolean))throw Error('Empty scene shows unrelated outfits');
 if(errors.length)throw Error(errors.join('\n'));
 return {cancelled,superseded,nerSkinSelected:true,offlineReuse:true,metadataRetry:true,locale,sizes,empty,errors};
}
