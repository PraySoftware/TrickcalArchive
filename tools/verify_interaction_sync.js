async(page)=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.setViewportSize({width:1704,height:1136});
 await page.goto('http://127.0.0.1:5174/?episode=101001001&manual&event=100&affinity=5');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);
 const point=await page.evaluate(async()=>{
  const s=storyteller;for(let i=0;i<120;i++)s.tick(1/60);s.app.ticker.stop();s.scene.moves.clear();
  const layer=s.scene.actors,pose={...layer.actors.get(3).pose};layer.clear();await layer.apply([pose]);
  const a=layer.actors.get(3);s.app.render();const bone=a.spine.skeleton.findBone('Character_Tickle');
  const g=a.spine.toGlobal({x:bone.worldX,y:bone.worldY}),target=a.view.parent.toLocal({x:s.app.screen.width*.5,y:s.app.screen.height*.5}),current=a.view.parent.toLocal(g);
  a.view.position.x+=target.x-current.x;a.view.position.y+=target.y-current.y;s.app.render();
  const p=a.spine.toGlobal({x:bone.worldX,y:bone.worldY});
  window.__sync={old:s.scene.audio.voice,start:null,during:null};return {x:p.x,y:p.y};
 });
 await page.mouse.move(point.x,point.y);await page.mouse.down();await page.evaluate(()=>storyteller.tick(1/60));
 await page.waitForFunction(()=>storyteller.scene.audio.voice?.currentTime>.02);
 const start=await page.evaluate(()=>{const s=storyteller,a=s.scene.actors.actors.get(3),v=s.scene.audio.voice;window.__sync.start=v;return {track:a.spine.state.getCurrent(0).animation.name,src:v.src,duration:v.duration,oldPaused:window.__sync.old.paused};});
 if(start.track!=='Tickle_Idle_1'||!start.src.includes('TickleStart')||!start.oldPaused)throw Error('Start audio/visual mismatch '+JSON.stringify(start));
 let during;
 for(let i=0;i<60;i++){
  await page.mouse.move(point.x+(i%2?80:-80),point.y);await page.waitForTimeout(35);await page.evaluate(()=>storyteller.tick(.035));
  const state=await page.evaluate(()=>{const s=storyteller,a=s.scene.actors.actors.get(3);return {track:a.spine.state.getCurrent(0).animation.name,src:s.scene.audio.voice?.src};});
  if(state.track==='Tickle_Idle_2'){during=state;break;}
 }
 if(!during||!during.src.includes('TickleDuring'))throw Error('During animation and voice did not switch together '+JSON.stringify(during));
 const atTransition=await page.evaluate(()=>{const s=storyteller;window.__sync.during=s.scene.audio.voice;return {startPaused:window.__sync.start.paused,startTime:window.__sync.start.currentTime,startDuration:window.__sync.start.duration,duringTime:s.scene.audio.voice.currentTime};});
 if(!atTransition.startPaused||atTransition.startTime>=atTransition.startDuration)throw Error('During waited for Start to finish');
 await page.waitForFunction(()=>storyteller.scene.audio.voice?.duration>0&&storyteller.scene.audio.voice.currentTime>.02);
 await page.mouse.up();await page.evaluate(()=>storyteller.tick(1/60));
 const release=await page.evaluate(()=>({track:storyteller.scene.actors.actors.get(3).spine.state.getCurrent(0).animation.name,pointerActive:Boolean(storyteller.scene.actors.session),uid:storyteller.snapshot().event.Uid}));
 if(release.pointerActive||release.track!=='Tickle_Idle_2'||release.uid!==100)throw Error('Release did not defer End1 until voice deadline '+JSON.stringify(release));
 const deadline=Date.now()+12000;
 while(Date.now()<deadline){await page.waitForTimeout(40);await page.evaluate(()=>storyteller.tick(.04));if(await page.evaluate(()=>storyteller.scene.actors.actors.get(3).spine.state.getCurrent(0).animation.name!=='Tickle_Idle_2'))break;}
 const ended=await page.evaluate(()=>{const s=storyteller,a=s.scene.actors.actors.get(3),v=window.__sync.during;return {track:a.spine.state.getCurrent(0).animation.name,voice:s.scene.audio.voice?.src,duringFinished:v.ended,duringTime:v.currentTime,duration:v.duration,now:performance.now()/1000,deadline:s.scene.interactionAudio.deadlines.get(3),uid:s.snapshot().event.Uid,events:s.scene.interactions.filter(e=>e.gesture==='tickle')};});
 if(ended.now<ended.deadline||ended.uid!==100||ended.track==='Tickle_Idle_2')throw Error('Voice deadline failed '+JSON.stringify(ended));
 if(ended.duration-ended.duringTime>.05)throw Error('Audio playback start was not included in the release deadline '+JSON.stringify(ended));
 await page.waitForTimeout(250);await page.evaluate(()=>{for(let i=0;i<100;i++)storyteller.tick(.1);});
 const restored=await page.evaluate(()=>({track:storyteller.scene.actors.actors.get(3).spine.state.getCurrent(0).animation.name,uid:storyteller.snapshot().event.Uid,voiceCount:storyteller.scene.audio.active.size}));
 if(restored.track!=='Surprise_1'||restored.uid!==100)throw Error('Original plot did not restore');
 if(errors.length)throw Error(errors.join('\n'));
 return {start,during,atTransition,release,ended,restored,pageErrors:errors};
}
