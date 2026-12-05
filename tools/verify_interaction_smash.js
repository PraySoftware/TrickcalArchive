async page=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));page.on('console',e=>{if(e.type()==='error')errors.push(e.text());});
 await page.setViewportSize({width:1704,height:1136});await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);await page.evaluate(()=>storyteller.scene.whenReady());
 const point=await page.evaluate(()=>{
  const s=storyteller,a=s.scene.actors.actors.get(3);s.app.ticker.stop();s.player.completeText();for(let i=0;i<60;i++)s.tick(1/60);
  const b=a.spine.skeleton.findBone('Character_Pat');s.app.render();const g=a.spine.toGlobal({x:b.worldX,y:b.worldY}),p=s.scene.world.parent.worldTransform;
  s.scene.world.x+=(s.app.screen.width*.45-g.x)/p.a;s.scene.world.y+=(s.app.screen.height*.4-g.y)/p.d;s.app.render();
  window.smashClock=100;s.scene.interactionAudio.clock=()=>window.smashClock;window.smashSounds=[];
  const play=s.scene.audio.playCue.bind(s.scene.audio);s.scene.audio.playCue=(key,channel)=>{const sound=play(key,channel);window.smashSounds.push({key,channel,sound});return sound;};
  const pos=a.spine.toGlobal({x:b.worldX,y:b.worldY}),canvas=s.app.view.getBoundingClientRect();return{x:canvas.x+pos.x*canvas.width/s.app.screen.width,y:canvas.y+pos.y*canvas.height/s.app.screen.height};
 });
 await page.mouse.move(point.x,point.y);await page.mouse.down();await page.mouse.up();
 await page.waitForFunction(()=>[...storyteller.scene.interactionEffects.instances.values()].some(i=>i.view.children.length));
 const first=await page.evaluate(()=>{
  const s=storyteller,a=s.scene.actors.actors.get(3),track=a.spine.state.getCurrent(0);s.tick(.02);
  window.smashFirstVoice=smashSounds.find(x=>x.channel==='voice')?.sound;
  return{uid:s.snapshot().event.Uid,interactions:s.scene.interactions.slice(-4),sounds:smashSounds.map(x=>({key:x.key,channel:x.channel,paused:x.sound?.paused})),stars:[...s.scene.interactionEffects.instances.values()].map(i=>({id:i.effectId,meshes:i.view.children.length})),animation:track.animation.name,duration:track.animation.duration,delay:track.next?.delay};
 });
 if(first.uid!==100||first.animation!=='Smash_End_1'||!first.stars.some(s=>s.id==='FX_StandingUI_DutchRub_1'&&s.meshes===1)||!first.sounds.some(s=>s.channel==='sfx')||!first.sounds.some(s=>s.channel==='voice'))throw Error('first smash failed '+JSON.stringify(first));
 if(Math.abs(first.delay-first.duration)>1e-5)throw Error('End2 must use positive source End1 duration delay');
 await page.screenshot({path:'output/playwright/interaction-real-smash.png'});
 const end2=await page.evaluate(duration=>{
  const s=storyteller;for(let t=.02;t<duration+.06;t+=1/120)s.tick(1/120);
  const voices=smashSounds.filter(x=>x.channel==='voice');return{uid:s.snapshot().event.Uid,events:s.scene.interactions.filter(e=>e.phase==='end2'),voices:voices.map(x=>({key:x.key,paused:x.sound?.paused})),firstPaused:smashFirstVoice?.paused,currentVoice:s.scene.audio.voice?.src};
 },first.duration);
 if(end2.uid!==100||end2.events.length!==1||end2.voices.length!==2||!end2.firstPaused)throw Error('End2 voice failed '+JSON.stringify(end2));
 for(let i=1;i<11;i++){await page.mouse.down();await page.mouse.up();await page.evaluate(()=>{window.smashClock+=.05;});}
 const grade=await page.evaluate(async()=>{await Promise.resolve();return storyteller.scene.interactions.filter(e=>e.phase==='effect').at(-1);});
 if(grade.grade!==4||grade.stack!==11||grade.effectId!=='FX_StandingUI_DutchRub_4')throw Error('grade4 failed '+JSON.stringify(grade));
 await page.evaluate(()=>{window.smashClock+=1;});await page.mouse.down();await page.mouse.up();
 const reset=await page.evaluate(()=>({last:storyteller.scene.interactions.filter(e=>e.phase==='effect').at(-1),uid:storyteller.snapshot().event.Uid}));
 if(reset.last.grade!==1||reset.last.stack!==1||reset.uid!==100)throw Error('one-second reset failed '+JSON.stringify(reset));
 await page.mouse.click(40,600);await page.evaluate(()=>storyteller.scene.whenReady());
 const after=await page.evaluate(()=>{for(let i=0;i<20;i++)storyteller.tick(1/60);return{uid:storyteller.snapshot().event.Uid,instances:storyteller.scene.interactionEffects.instances.size,diagnostics:storyteller.diagnostics().interactionEffects.filter(d=>/failed|unresolved/.test(d.kind)),gl:storyteller.app.renderer.gl.getError()};});
 if(after.uid===100||after.instances||after.diagnostics.length||after.gl||errors.length)throw Error('advance/clear failed '+JSON.stringify({after,errors}));
 return{first,end2,grade,reset,after,errors};
}
