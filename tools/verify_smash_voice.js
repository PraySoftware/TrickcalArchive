// Headless Playwright CLI: real pointer input, real HTMLAudio, original scene callbacks.
async(page)=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.setViewportSize({width:1704,height:1000});
 const results=[];
 for(const affinity of [null,1]){
  await page.goto('http://127.0.0.1:5174/?episode=101001001&manual'+(affinity?'&affinity='+affinity:''));
  await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);
  for(const slot of affinity?[3]:[1,3]){
   const point=await page.evaluate(async slot=>{
    const s=storyteller;await s.seek(100);await s.scene.whenReady();s.app.ticker.stop();
    const l=s.scene.actors,pose={...l.actors.get(slot).pose};l.clear();await l.apply([pose]);
    s.scene.world.scale.set(1);s.app.render();
    const a=l.actors.get(slot),b=a.spine.skeleton.findBone('Character_Pat');
    const screenPoint=()=>{const g=a.spine.toGlobal({x:b.worldX,y:b.worldY}),c=s.app.view.getBoundingClientRect();return{x:c.x+g.x*c.width/s.app.screen.width,y:c.y+g.y*c.height/s.app.screen.height};};
    const p=screenPoint(),parent=s.scene.world.parent.worldTransform;
    s.scene.world.position.x+=(s.app.screen.width*.5-p.x)/parent.a;
    s.scene.world.position.y+=(s.app.screen.height*.45-p.y)/parent.d;s.app.render();
    window.smashVoiceProbe={prior:s.scene.audio.voice,sounds:[],events:[]};
    const original=s.scene.audio.__probeFactory??s.scene.audio.factory;
    s.scene.audio.__probeFactory=original;
    s.scene.audio.factory=()=>{const audio=original();window.smashVoiceProbe.sounds.push(audio);return audio;};
    return screenPoint();
   },slot);
   await page.mouse.move(point.x,point.y);await page.mouse.down();
   if(!await page.evaluate(()=>!!storyteller.scene.actors.session))throw Error('No gesture session '+slot);
   await page.mouse.up();
   const held=await page.evaluate(slot=>{const s=storyteller,p=window.smashVoiceProbe,a=s.scene.actors.actors.get(slot);return{slot,affinity:s.scene.options.affinityLevel,track:a.spine.state.getCurrent(0).animation.name,duration:a.spine.skeleton.data.findAnimation('Smash_End_1').duration,priorPaused:!p.prior||p.prior.paused,interactions:s.scene.interactions.slice(-4)};},slot);
   if(held.track!=='Smash_End_1'||(affinity===null&&!held.priorPaused))throw Error('Smash/voice interruption failed '+JSON.stringify(held));
   if(affinity===null)await page.waitForFunction(()=>window.smashVoiceProbe.sounds.some(a=>a.src.includes('DutchRubEnd1')&&!a.paused&&a.currentTime>0));
   const first=await page.evaluate(()=>window.smashVoiceProbe.sounds.map(a=>({src:a.src,paused:a.paused,currentTime:a.currentTime,loop:a.loop})));
   await page.evaluate(duration=>{for(let t=0;t<duration+.03;t+=.01)storyteller.tick(.01);},held.duration);
   if(affinity===null)await page.waitForFunction(()=>window.smashVoiceProbe.sounds.some(a=>a.src.includes('DutchRubEnd2')&&!a.paused&&a.currentTime>0));
   const final=await page.evaluate(()=>({sounds:window.smashVoiceProbe.sounds.map(a=>({src:a.src,paused:a.paused,currentTime:a.currentTime,loop:a.loop})),uid:storyteller.snapshot().event.Uid,diagnostics:storyteller.scene.audio.diagnostics}));
   const voices=final.sounds.filter(a=>/Voice_.*DutchRub/.test(a.src));
   if(affinity===null ? voices.length!==2||!voices[0].paused||voices[1].paused||voices.some(a=>a.loop) : voices.length!==0)throw Error('Voice gate or overlap '+JSON.stringify(final));
   if(final.uid!==100||final.diagnostics.some(v=>v.includes('播放受阻')))throw Error('Scene/audio failure '+JSON.stringify(final));
   results.push({held,first,final});
  }
 }
 if(errors.length)throw Error(JSON.stringify(errors));return{results,errors};
}
