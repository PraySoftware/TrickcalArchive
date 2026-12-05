async(page)=>{
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.setViewportSize({width:1704,height:1136});
  await page.goto('http://127.0.0.1:5174/?episode=101001001&manual&event=100');
  await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);
  await page.evaluate(()=>{for(let i=0;i<50;i++)storyteller.tick(1/60);});
  const center=async(path,popup=false)=>page.evaluate(({path,popup})=>{
    const v=popup?storyteller.popups:storyteller.scene.controls,node=v.getNode(path);
    if(!node)throw Error('Missing button '+path);
    const b=node.getBounds();return {x:b.x+b.width/2,y:b.y+b.height/2};
  },{path,popup});
  const base='WindowDialogue/UI/DefaultUI';
  const auto=await center(base+'/AutoButton');
  const before=await page.evaluate(()=>storyteller.diagnostics().uiSounds.length);
  await page.mouse.move(auto.x,auto.y);await page.mouse.down();
  const pressed=await page.evaluate(()=>{storyteller.tick(1/60);const n=storyteller.scene.controls.getNode('WindowDialogue/UI/DefaultUI/AutoButton/Base');return {x:n.scale.x,y:n.scale.y};});
  if(Math.abs(pressed.x-.98)>.00001||Math.abs(pressed.y-1.02)>.00001)throw Error('Wrong first native button step');
  await page.mouse.up();
  const sound=await page.evaluate(before=>storyteller.diagnostics().uiSounds.slice(before),before);
  if(sound.map(s=>s.key).join(',')!=='SFX_Common_ButtonDown,SFX_Common_ButtonUp')throw Error('Wrong button cues');
  await page.evaluate(()=>{storyteller.player.setAuto(false);storyteller.scene.action('menu',true);});
  const setting=await center(base+'/MenuButton/ScrollList/SettingBtn');await page.mouse.click(setting.x,setting.y);
  await page.waitForFunction(()=>window.storyteller.popups.current);
  const settings=await page.evaluate(()=>{
    const root=storyteller.popups.current.getNode('PopupDialogueSetting');
    const initial=root.scale.x;storyteller.tick(1/60);const eof=root.scale.x;
    for(let i=0;i<19;i++)storyteller.tick(1/60);
    return {initial,eof,end:root.scale.x,header:storyteller.popups.current.entries.get('PopupDialogueSetting/HeaderGroup/PopupName').rawText,hiddenControls:!storyteller.scene.controls.visible,dim:storyteller.popups.children[0].alpha,audioPaused:storyteller.scene.audio.suspended,uiAudioPaused:storyteller.uiAudio.suspended};
  });
  if(Math.abs(settings.initial-.01)>.000001||settings.eof!==settings.initial||Math.abs(settings.end-1)>.00001)throw Error('Wrong popup Type5');
  if(!settings.hiddenControls||settings.audioPaused||settings.uiAudioPaused)throw Error('Popup paused native clocks/sounds or did not hide controls');
  if(settings.header!=='速度设置')throw Error('Settings header differs from source StringBind');
  const particles=await page.evaluate(async()=>{const p=storyteller.popups.particles;await p.ready;for(let i=0;i<90;i++)storyteller.tick(1/30);return {visible:p.visible,meshes:p.children.filter(x=>x.visible).length,diagnostics:p.getDiagnostics().filter(d=>/failed|missing|unknown/.test(d.code))};});
  if(!particles.visible||particles.meshes===0||particles.diagnostics.length)throw Error('Popup effect failed');
  const close=await center('PopupDialogueSetting/HeaderGroup/CloseButton',true);await page.mouse.click(close.x,close.y);
  if(await page.evaluate(()=>storyteller.popups.isOpen()))throw Error('Popup close failed');
  const cues=await page.evaluate(()=>storyteller.diagnostics().uiSounds.map(s=>s.key));
  if(!cues.includes('SFX_Common_PopupOpen')||!cues.includes('SFX_Common_PopupClose'))throw Error('Missing popup cues');
  await page.evaluate(()=>storyteller.scene.action('skip'));
  await page.waitForFunction(()=>window.storyteller.popups.current);
  const skip=await page.evaluate(()=>{const node=storyteller.popups.current.getNode('PopupDialogueSkip');const start=node.scale.x;for(let i=0;i<31;i++)storyteller.tick(1/60);return {start,end:node.scale.x};});
  if(Math.abs(skip.start)>.00001||Math.abs(skip.end-1)>.00001)throw Error('Wrong source Type10 animator');
  await page.evaluate(()=>{storyteller.popups.close();storyteller.scene.setBlocked(false);});
  if(errors.length)throw Error(errors.join('\n'));
  await page.screenshot({path:'output/playwright/ui-regression-final.png'});
  return {pressed,sound,settings,particles,skip,cues,pageErrors:errors};
}
