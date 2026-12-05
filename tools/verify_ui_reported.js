async page=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 const pool=await page.evaluate(async()=> (await (await fetch('/data/loading-screen.json')).json()).heroes),index=pool.findIndex(h=>h.uid===10064);
 await page.addInitScript(index=>{localStorage.removeItem('storyteller.languages.v1');Math.random=()=> (index+.5)/85;},index);
 let release;const hold=new Promise(r=>release=r);
 await page.route('**/media/audio/**',async r=>{await hold;await r.continue();});
 await page.setViewportSize({width:1359,height:1085});
 await page.goto('http://127.0.0.1:5174/?episode=101001001&manual&event=100');
 await page.waitForFunction(()=>window.storyLoading?.snapshot().heroUid===10064&&storyLoading.snapshot().files.some(f=>f.includes('/audio/')),null,{timeout:60000});
 await page.waitForTimeout(500);
 const loading=await page.evaluate(()=>({snapshot:storyLoading.snapshot(),geometry:storyLoading.geometry()}));
 // Inspect the source loader directly via its existing test accessor, once boot reaches it.
 await page.screenshot({path:'output/playwright/reported-loading.png'});
 release();await page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible,null,{timeout:60000});await page.unroute('**/media/audio/**');
 const loader=await page.evaluate(()=>{
  const view=storyteller.app.stage.children.find(n=>n.name==='native-stage-loading').children[0],s=view.getNode('Transition/Loading/LoadingHero/Mask/Spine').children[0];
  return{quote:view.entries.get('Transition/Loading/TextBox/Text').rawText,skin:s.skeleton.skin?.name,skins:s.skeleton.data.skins.map(s=>s.name),attachments:s.skeleton.slots.filter(s=>s.attachment).length,meshes:[...s.meshesCache.values()].filter(m=>m.visible).length};
 });
 await page.goto('http://127.0.0.1:5174/?episode=101001006&event=230');await page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible,null,{timeout:60000});
 await page.evaluate(()=>storyteller.scene.action('settings'));await page.waitForFunction(()=>storyteller.popups.model.costumes?.status==='ready');
 const click=async path=>{const p=await page.evaluate(path=>{const b=storyteller.popups.current.getNode(path).getBounds();return{x:b.x+b.width/2,y:b.y+b.height/2};},path);await page.mouse.click(p.x,p.y);};
 await click('PopupDialogueSetting/TabGroup/CostumeOptionButton');await page.waitForTimeout(300);
 const erpin=await page.evaluate(()=>storyteller.popups.model.costumes.catalogs.findIndex(c=>c.unitUid===10016));
 await click('PopupDialogueSetting/ContentsGroup/CostumeOptionGroup/Person'+erpin);await page.waitForTimeout(150);
 const scale=()=>page.evaluate(()=>{const view=storyteller.popups.current,root='PopupDialogueSetting/ContentsGroup/CostumeOptionGroup';return [0,1,2,3].map(i=>{const n=view.getNode(root+'/Card'+i),b=n.getBounds();return{i,scale:n.scale.x,bounds:{x:b.x,y:b.y,width:b.width,height:b.height}};});});
 const initial=await scale();await click('PopupDialogueSetting/ContentsGroup/CostumeOptionGroup/Person'+(erpin===0?1:0));await page.waitForTimeout(150);await click('PopupDialogueSetting/ContentsGroup/CostumeOptionGroup/Person'+erpin);await page.waitForTimeout(150);const returned=await scale();
 await page.screenshot({path:'output/playwright/reported-costumes.png'});
 const failures=[];if(/\\n/.test(loader.quote))failures.push('literal newline escape');if(!loader.attachments||!loader.meshes)failures.push('blank loading hero');
 if([...initial,...returned].some(s=>Math.abs(s.scale-.69)>.001))failures.push('outfit button reset changes layout scale');
 if(errors.length)failures.push(...errors);
 if(failures.length)throw Error(JSON.stringify({failures,loader,initial,returned}));return{loading,loader,initial,returned,errors};
}
