async page=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.setViewportSize({width:1704,height:1136});
 await page.goto('http://127.0.0.1:5174/?episode=101001001&manual&event=100');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);
 await page.evaluate(()=>storyteller.scene.whenReady());
 const root='PopupDialogueSetting',sound=root+'/ContentsGroup/SoundOptionPanel/List/Viewport/Content/MasterVolume/Grid/Sound';
 const click=async path=>{
  const p=await page.evaluate(path=>{storyteller.app.render();const n=storyteller.popups.getNode(path),b=n.getBounds();return{x:b.x+b.width/2,y:b.y+b.height/2};},path);
  await page.mouse.click(p.x,p.y);
 };
 const open=async()=>{
  await page.evaluate(()=>storyteller.scene.action('settings'));await page.waitForFunction(()=>storyteller.popups.current);
  await page.evaluate(()=>{for(let i=0;i<65;i++)storyteller.tick(.01);});await click(root+'/TabGroup/SoundOptionButton');
 };
 const inspect=()=>page.evaluate(sound=>{const s=storyteller,p=s.popups,v=p.current;
  const live=[['story',s.scene.audio],['ui',s.uiAudio]].flatMap(([kind,a])=>[...a.active].map(sound=>{const gain=a.gains.get(sound),expected=a.volumes[gain.channel]*gain.gain;if(Math.abs(sound.volume-expected)>1e-6)throw Error('Live Audio element volume not updated');return{kind,channel:gain.channel,volume:sound.volume,expected};}));
  return{model:p.model.volumes,label:v.entries.get(sound+'/Value/Text').rawText,mute:v.getNode(sound+'/ToggleMute/On').visible,gains:s.scene.audio.volumes,uiGains:s.uiAudio.volumes,live,uid:s.snapshot().event.Uid};},sound);
 await open();
 const slider=await page.evaluate(sound=>{const n=storyteller.popups.getNode(sound+'/Slider'),r=storyteller.popups.current.getRect(sound+'/Slider');return{a:n.toGlobal({x:r.width*.8,y:r.height/2}),b:n.toGlobal({x:r.width*.4,y:r.height/2})};},sound);
 await page.mouse.move(slider.a.x,slider.a.y);await page.mouse.down();await page.mouse.move(slider.b.x,slider.b.y,{steps:5});await page.mouse.up();
 const dragged=await inspect();
 if(Math.abs(dragged.model.master-.4)>.01||dragged.label!=='40'||Math.abs(dragged.gains.bgm-.1)>.003||Math.abs(dragged.uiGains.sfx-.2)>.003)throw Error('Master drag not applied '+JSON.stringify(dragged));
 await click(root+'/HeaderGroup/CloseButton');await open();const retained=await inspect();
 if(retained.model.master!==.4||retained.label!=='40'||retained.gains.voice!==.2)throw Error('Non-default master lost on reopen '+JSON.stringify(retained));
 await click(sound+'/ToggleMute');const muted=await inspect();
 if(!muted.mute||muted.label!=='0'||Object.values(muted.gains).some(v=>v!==0)||muted.uiGains.sfx!==0)throw Error('Master mute failed '+JSON.stringify(muted));
 await click(sound+'/ToggleMute');const unmuted=await inspect();
 if(unmuted.mute||unmuted.label!=='100'||unmuted.gains.bgm!==.25||unmuted.uiGains.sfx!==.5)throw Error('Master unmute failed '+JSON.stringify(unmuted));
 await click(root+'/HeaderGroup/CloseButton');await open();const reopened=await inspect();
 if(reopened.model.master!==1||reopened.label!=='100'||reopened.uid!==100)throw Error('Master reopen or input gate failed '+JSON.stringify(reopened));
 if(errors.length)throw Error(errors.join('\n'));
 return{dragged,retained,muted,unmuted,reopened,errors};
}
