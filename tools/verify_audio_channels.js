async(page)=>{
 await page.goto('http://127.0.0.1:5174/?episode=101001001&manual');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);
 await page.mouse.click(20,300);
 const start=await page.evaluate(async()=>{
  await storyteller.seek(1030);await storyteller.scene.whenReady();
  window.channelProbe=storyteller.scene.audio.effects.find(a=>a.src.includes('GunShot'));
  const a=window.channelProbe;if(!a)throw Error('Source GunShot missing');
  return{authoredLoop:storyteller.snapshot().event.SFXLoop,sfxLoop:a.loop,bgmLoop:storyteller.scene.audio.bgm?.loop};
 });
 if(start.sfxLoop||!start.bgmLoop)throw Error('Channel loop policy '+JSON.stringify(start));
 await page.waitForFunction(()=>window.channelProbe.ended,{},{timeout:20000});
 const final=await page.evaluate(()=>{const a=window.channelProbe;storyteller.tick(10);storyteller.scene.audio.pause();storyteller.scene.audio.resume();storyteller.scene.audio.unlock();return{src:a.src,time:a.currentTime,duration:a.duration,ended:a.ended,paused:a.paused,loop:a.loop,active:storyteller.scene.audio.active.has(a),diagnostics:storyteller.scene.audio.diagnostics};});
 if(!final.ended||!final.paused||final.loop||final.active)throw Error('Ended SFX restarted '+JSON.stringify(final));
 return{start,final};
}
