async page=>{
 await page.goto('http://127.0.0.1:5174/?episode=101001001&manual&event=100');await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);await page.evaluate(()=>storyteller.scene.whenReady());
 await page.evaluate(()=>{for(let i=0;i<10;i++)storyteller.tick(1);storyteller.scene.action('settings');});await page.waitForFunction(()=>storyteller.popups.current);await page.evaluate(()=>{for(let i=0;i<65;i++)storyteller.tick(.01);});
 const r='PopupDialogueSetting',click=async path=>{const p=await page.evaluate(path=>{const v=storyteller.popups.current;storyteller.app.render();const n=v.getNode(path),r=v.getRect(path);return n.toGlobal({x:r.width/2,y:r.height/2});},path);await page.mouse.click(p.x,p.y);};
 await click(r+'/TabGroup/LanguageOptionButton');await click(r+'/ContentsGroup/LanguageOptionGroup/voice/ChangeBtn1');
 await page.waitForFunction(()=>storyteller.scene.audio.voice?.readyState>=1&&storyteller.scene.audio.voice?.src.includes('/jpn/'));
 const before=await page.evaluate(()=>{const s=storyteller;window.localeAutoVoice=s.scene.audio.voice;return{uid:s.snapshot().event.Uid,elapsed:s.snapshot().elapsed,duration:s.scene.audio.voice.duration,deadline:s.player.voiceDuration};});
 if(before.elapsed<10||before.deadline<before.elapsed+before.duration-.1)throw Error('Replay used event origin '+JSON.stringify(before));
 await click(r+'/HeaderGroup/CloseButton');await page.evaluate(()=>{const s=storyteller;s.scene.controls.setMenuOpen(false);s.scene.setBlocked(false);s.player.setAuto(true);s.setManual(false);});
 await page.waitForTimeout(Math.min(500,before.duration*500));
 const during=await page.evaluate(()=>({uid:storyteller.snapshot().event.Uid,paused:window.localeAutoVoice.paused,time:window.localeAutoVoice.currentTime}));
 if(during.uid!==before.uid||during.paused)throw Error('Auto interrupted new voice '+JSON.stringify({before,during}));
 await page.waitForFunction(()=>storyteller.snapshot().event?.Uid!==100,{},{timeout:15000});
 const after=await page.evaluate(()=>({uid:storyteller.snapshot().event?.Uid,ended:window.localeAutoVoice.ended,time:window.localeAutoVoice.currentTime,duration:window.localeAutoVoice.duration}));
 if(!after.ended||after.time<after.duration-.05)throw Error('Auto did not wait for replay completion '+JSON.stringify(after));
 await page.evaluate(()=>{storyteller.setManual(true);storyteller.player.setAuto(false);});
 return {before,during,after};
}
