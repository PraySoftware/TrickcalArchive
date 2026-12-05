async(page)=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.setViewportSize({width:1704,height:1136});
 await page.goto('http://127.0.0.1:5174/?episode=101001001&manual&event=50');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);
 for(let i=0;i<7;i++){
  await page.evaluate(()=>{for(let n=0;n<90;n++)storyteller.tick(1/60);storyteller.player.completeText();storyteller.player.advance();});
  await page.evaluate(()=>storyteller.scene.whenReady());
 }
 await page.evaluate(()=>storyteller.scene.action('history'));
 await page.waitForFunction(()=>storyteller.popups.extras.length===storyteller.popups.model.history.length&&storyteller.popups.extras.length>0);
 const buttons=await page.evaluate(()=>{
  for(let i=0;i<32;i++)storyteller.tick(1/60);
  const p=storyteller.popups,root='DialogueLogSlot/ButtonGroup/VoiceBtn';
  window.__historyVoiceState={uid:storyteller.snapshot().event.Uid,bgm:storyteller.scene.audio.bgm,voice:storyteller.scene.audio.voice};
  return p.model.history.flatMap((r,i)=>{
   const n=p.extras[i].getNode(root),b=n.getBounds();
   if(n.visible!==Boolean(r.voice))throw Error('Wrong source VoiceBtn visibility '+r.uid);
   return r.voice&&b.y>10&&b.y+b.height<innerHeight-10?[{uid:r.uid,key:r.voice,x:b.x+b.width/2,y:b.y+b.height/2}]:[];
  });
 });
 if(buttons.length<2)throw Error('Need two visible voiced history rows');
 const results=[];
 for(const b of buttons.slice(-2)){
  await page.mouse.click(b.x,b.y);
  await page.waitForFunction(()=>storyteller.scene.audio.voice?.currentTime>.02);
  const result=await page.evaluate(b=>{
   const a=storyteller.scene.audio,v=a.voice,old=window.__historyVoiceState.voice;
   if(storyteller.snapshot().event.Uid!==window.__historyVoiceState.uid)throw Error('Voice replay advanced story');
   if(a.bgm!==window.__historyVoiceState.bgm)throw Error('Voice replay restarted BGM');
   if(old&&!old.paused)throw Error('Previous voice still playing');
   if(v===old||!v.src.endsWith(new URL(a.sources[b.key],location.href).pathname)||v.paused)throw Error('Wrong voice source or no playback');
   window.__historyVoiceState.voice=v;
   return {uid:b.uid,key:b.key,src:v.src,currentTime:v.currentTime,volume:v.volume,paused:v.paused};
  },b);results.push(result);
 }
 const last=buttons.at(-1);await page.mouse.click(last.x,last.y);
 await page.waitForFunction(()=>storyteller.scene.audio.voice!==window.__historyVoiceState.voice&&storyteller.scene.audio.voice.currentTime>.02);
 const repeated=await page.evaluate(()=>{const old=window.__historyVoiceState.voice,current=storyteller.scene.audio.voice;window.__historyVoiceState.voice=current;return {oldPaused:old.paused,currentTime:current.currentTime};});
 if(!repeated.oldPaused)throw Error('Repeating the same line overlapped voices');
 await page.screenshot({path:'output/playwright/history-voice-fixed.png'});
 const close=await page.evaluate(()=>{const b=storyteller.popups.getNode('PopupDialogueLog/HeaderGroup/CloseButton').getBounds();return {x:b.x+b.width/2,y:b.y+b.height/2};});
 await page.mouse.click(close.x,close.y);
 const closed=await page.evaluate(()=>({open:storyteller.popups.isOpen(),same:storyteller.scene.audio.voice===window.__historyVoiceState.voice,paused:window.__historyVoiceState.voice.paused,ended:window.__historyVoiceState.voice.ended}));
 if(closed.open||!closed.same||(closed.paused&&!closed.ended))throw Error('Closing the log stopped its voice '+JSON.stringify(closed));
 if(errors.length)throw Error(errors.join('\n'));
 return {buttons,played:results,repeated,closed,pageErrors:errors};
}
