// Real log Prefabs, source Hidden appearance, playback availability and Previous policy.
async page=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.setViewportSize({width:1704,height:1136});
 await page.goto('http://127.0.0.1:5174/?episode=101001006&event=20&manual');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);
 await page.evaluate(()=>storyteller.scene.whenReady());
 await page.evaluate(()=>{for(let i=0;i<100;i++)storyteller.tick(.01);storyteller.player.completeText();storyteller.player.enterMind();});
 await page.evaluate(()=>storyteller.scene.whenReady());
 await page.evaluate(()=>{for(let i=0;i<100;i++)storyteller.tick(.01);storyteller.player.completeText();storyteller.player.advance();});
 await page.evaluate(()=>storyteller.scene.whenReady());
 await page.evaluate(()=>storyteller.scene.action('history'));
 await page.waitForFunction(()=>storyteller.popups.extras.length===storyteller.popups.model.history.length&&storyteller.popups.extras.length>0);
 const result=await page.evaluate(()=>{
  const p=storyteller.popups;for(let i=0;i<65;i++)storyteller.tick(.01);
  return{current:storyteller.snapshot().event.Uid,rows:p.model.history.map((r,i)=>{
   const v=p.extras[i],root='DialogueLogSlot',text=v.entries.get(root+'/Desc').tmpText;
   return{...r,move:v.getNode(root+'/ButtonGroup/MoveBtn').visible,voiceVisible:v.getNode(root+'/ButtonGroup/VoiceBtn').visible,
    sourceSprite:v.entries.get(root+'/TextBox/Base').meta?.objectKey,color:text.layout.glyphs[0]?.color,material:text.options.materialKey,
    buttonGroup:v.getRect(root+'/ButtonGroup'),identity:v.getNode(root+'/CharName').visible,
    icon:v.getNode(root+'/CharIcon').visible};
  }),diagnostics:p.getDiagnostics().filter(d=>/missing|failed/.test(d.kind))};
 });
 const hidden=result.rows.find(r=>r.uid===35);
 if(!hidden||!hidden.isMind||hidden.canSeek||hidden.move||hidden.color!==0xed8bfc||!hidden.sourceSprite.endsWith(':5248885696464195847'))throw Error('Hidden log appearance/gates '+JSON.stringify(result));
 if(hidden.voiceVisible!==!!hidden.voice||!hidden.sameSender||hidden.identity||hidden.icon)throw Error('Hidden identity/audio gate '+JSON.stringify(hidden));
 if(hidden.voice&&Math.abs(hidden.buttonGroup.height-156)>.01)throw Error('Hidden button group retained empty Move slot '+JSON.stringify(hidden.buttonGroup));
 if(result.diagnostics.length||errors.length)throw Error(JSON.stringify({result,errors}));
 await page.screenshot({path:'output/playwright/mind-history-fixed.png'});
 const voicePoint=await page.evaluate(()=>{const p=storyteller.popups,i=p.model.history.findIndex(r=>r.uid===35),b=p.extras[i].getNode('DialogueLogSlot/ButtonGroup/VoiceBtn').getBounds();return{x:b.x+b.width/2,y:b.y+b.height/2};});
 await page.mouse.click(voicePoint.x,voicePoint.y);
 await page.waitForFunction(()=>storyteller.scene.audio.voice?.currentTime>.02);
 const replay=await page.evaluate(()=>{const s=storyteller,a=s.scene.audio;return{uid:s.snapshot().event.Uid,src:a.voice.src,time:a.voice.currentTime,paused:a.voice.paused,loop:a.voice.loop};});
 if(replay.uid!==40||replay.paused||replay.loop||!replay.src.includes('HiddenErpin'))throw Error('Hidden log voice failed '+JSON.stringify(replay));
 const previous=await page.evaluate(()=>{storyteller.popups.close();const p=storyteller.player;p.rewind();return p.snapshot().event.Uid;});
 if(previous!==20)throw Error('Previous entered Hidden '+previous);
 return{...result,replay,previous,errors};
}
