async(page)=>{
  await page.setViewportSize({width:1704,height:1136});
  await page.goto('http://127.0.0.1:5174/?episode=101001001&manual');
  await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);
  await page.evaluate(()=>{
    const context=new AudioContext(),destination=context.createMediaStreamDestination(),original=window.Audio,seen=new WeakSet();
    const bind=sound=>{if(!sound||seen.has(sound))return;seen.add(sound);const source=context.createMediaElementSource(sound);source.connect(destination);source.connect(context.destination);};
    function ProofAudio(...args){const sound=new original(...args);bind(sound);return sound;}
    ProofAudio.prototype=original.prototype;window.Audio=ProofAudio;
    for(const director of [storyteller.scene.audio,storyteller.uiAudio])for(const sound of [director.bgm,director.voice,...director.effects])bind(sound);
    const unlock=()=>void context.resume();document.addEventListener('keydown',unlock,{once:true});
    const stream=storyteller.app.view.captureStream(0);stream.addTrack(destination.stream.getAudioTracks()[0]);
    const recorder=new MediaRecorder(stream,{mimeType:'video/webm'}),chunks=[];
    recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
    window.motionProof={context,original,recorder,chunks,stream};
  });
  await page.keyboard.press('a');
  await page.evaluate(()=>{motionProof.recorder.start();storyteller.setManual(true);});
  // A background/occluded Chromium tab throttles requestAnimationFrame. Render
  // the same public 60 Hz simulation clock explicitly and capture every other
  // frame, pacing the 30 fps video against the real audio clock.
  const advance=async seconds=>{
    const start=Date.now(),frames=Math.round(seconds*30);
    for(let frame=0;frame<frames;frame++){
      await page.evaluate(async()=>{storyteller.tick(1/60);await storyteller.scene.whenReady();motionProof.stream.getVideoTracks()[0].requestFrame();storyteller.tick(1/60);await storyteller.scene.whenReady();});
      const wait=start+(frame+1)*1000/30-Date.now();if(wait>0)await page.waitForTimeout(wait);
    }
  };
  await advance(6.2);
  if(await page.evaluate(()=>storyteller.snapshot().event?.Uid!==30))throw Error('Recording did not reach the first narration');
  await page.mouse.click(40,1000);
  await advance(1.6);
  if(await page.evaluate(()=>storyteller.snapshot().event?.Uid!==50))throw Error('Recording did not reach the fire scene');
  const point=async path=>page.evaluate(path=>{const n=storyteller.scene.controls.getNode(path),b=n.getBounds();return {x:b.x+b.width/2,y:b.y+b.height/2};},path);
  const menu=await point('WindowDialogue/UI/DefaultUI/MenuButton/MenuBtn');await page.mouse.click(menu.x,menu.y);
  const settings=await point('WindowDialogue/UI/DefaultUI/MenuButton/ScrollList/SettingBtn');await page.mouse.click(settings.x,settings.y);
  await page.waitForFunction(()=>storyteller.popups.current);
  await advance(2.2);
  const close=await page.evaluate(()=>{const n=storyteller.popups.getNode('PopupDialogueSetting/HeaderGroup/CloseButton'),b=n.getBounds();return {x:b.x+b.width/2,y:b.y+b.height/2};});
  await page.mouse.click(close.x,close.y);await advance(.35);
  const download=page.waitForEvent('download');
  const result=await page.evaluate(async()=>{
    const p=motionProof;storyteller.setManual(true);
    const done=new Promise(r=>p.recorder.onstop=r);p.recorder.stop();await done;
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(p.chunks,{type:'video/webm'}));a.download='story-opening-ui-audio.webm';a.click();
    window.Audio=p.original;
    return {videoTracks:p.stream.getVideoTracks().length,audioTracks:p.stream.getAudioTracks().length,cues:storyteller.diagnostics().uiSounds.map(s=>s.key),audioErrors:[...storyteller.scene.audio.diagnostics,...storyteller.uiAudio.diagnostics]};
  });
  await(await download).saveAs('output/playwright/story-opening-ui-audio.webm');
  return result;
}
