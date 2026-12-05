async page=>{
 await page.setViewportSize({width:1704,height:1136});
 await page.goto('http://127.0.0.1:5174/?episode=101001001&manual&event=100');await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);
 const click=async(path,kind='popup')=>{const point=await page.evaluate(({path,kind})=>{const s=storyteller,v=kind==='popup'?s.popups.current:s.scene.controls.view;s.app.render();const rect=v.getRect(path),n=v.getNode(path);return n.toGlobal({x:rect.width/2,y:rect.height/2});},{path,kind});await page.mouse.click(point.x,point.y);};
 const r='PopupDialogueSetting',lang=r+'/ContentsGroup/LanguageOptionGroup',menu='WindowDialogue/UI/DefaultUI/MenuButton';
 await click(menu+'/MenuBtn','controls');await click(menu+'/ScrollList/SettingBtn','controls');await page.waitForFunction(()=>storyteller.popups.current);await page.evaluate(()=>{for(let i=0;i<65;i++)storyteller.tick(.01);});await click(r+'/TabGroup/LanguageOptionButton');
 await click(lang+'/story/ChangeBtn2');await page.waitForFunction(()=>storyteller.diagnostics().languages.story==='en');
 await click(lang+'/voice/ChangeBtn1');await page.waitForFunction(()=>storyteller.diagnostics().languages.voice==='jpn');await click(r+'/HeaderGroup/CloseButton');
 await page.evaluate(()=>{const s=storyteller;s.scene.controls.setMenuOpen(false);s.scene.setBlocked(false);s.player.completeText();s.player.advance();});await page.evaluate(()=>storyteller.scene.whenReady());
 await page.evaluate(()=>storyteller.player.completeText());
 await click(menu+'/MenuBtn','controls');await click(menu+'/ScrollList/LogBtn','controls');await page.waitForFunction(()=>storyteller.popups.extras.length>0);await page.evaluate(()=>{for(let i=0;i<65;i++)storyteller.tick(.01);});
 const history=await page.evaluate(()=>{const s=storyteller,p=s.popups;return {rows:p.model.history,rendered:p.extras.map(v=>[...v.entries.values()].filter(e=>e.tmpText&&e.rawText).map(e=>e.rawText)),uid:s.snapshot().event.Uid,preferences:s.diagnostics().languages};});
 if(!history.rows.some(row=>row.text==='Oops, we are discovered!')||!history.rendered.flat().includes('Oops, we are discovered!'))throw Error('History was not translated '+JSON.stringify(history));
 const voicePath=await page.evaluate(()=>{for(const v of storyteller.popups.extras)for(const path of v.entries.keys())if(path.endsWith('/VoiceBtn')&&v.getNode(path).worldVisible)return path;});
 // History rows are separate PrefabViews, so use their actual global raycast center.
 const point=await page.evaluate(path=>{const v=storyteller.popups.extras.find(v=>v.getNode(path)?.worldVisible),n=v.getNode(path),rect=v.getRect(path);return n.toGlobal({x:rect.width/2,y:rect.height/2});},voicePath);await page.mouse.click(point.x,point.y);
 const voice=await page.evaluate(()=>storyteller.scene.audio.voice?.src);if(!voice?.includes('/jpn/'))throw Error('History used the wrong voice locale '+voice);
 await page.screenshot({path:'output/languages-history.png'});
 return {history,voice};
}
