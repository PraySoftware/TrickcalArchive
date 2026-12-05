async page=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.setViewportSize({width:1704,height:1136});
 await page.goto('http://127.0.0.1:5174/?episode=101001001&manual&event=100');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);await page.evaluate(()=>storyteller.scene.whenReady());
 const root='PopupDialogueSetting',viewport=root+'/ContentsGroup/SoundOptionPanel/List/Viewport',base=viewport+'/Content/VideoVolume/Grid/Sound';
 const center=path=>page.evaluate(path=>{storyteller.app.render();const p=storyteller.popups,n=p.getNode(path),r=p.current.getRect(path);return n.toGlobal({x:r.width/2,y:r.height/2});},path);
 const click=async path=>{const p=await center(path);await page.mouse.click(p.x,p.y);};
 const open=async()=>{
  await page.evaluate(()=>storyteller.scene.action('settings'));await page.waitForFunction(()=>storyteller.popups.current);
  await page.evaluate(()=>{for(let i=0;i<65;i++)storyteller.tick(.01);});await click(root+'/TabGroup/SoundOptionButton');
  const p=await center(viewport);await page.mouse.move(p.x,p.y);await page.mouse.wheel(0,900);await page.waitForTimeout(150);
 };
 const inspect=stage=>page.evaluate(({base,stage})=>{const s=storyteller,p=s.popups,v=p.current;if(!v)throw Error('Popup unexpectedly closed at '+stage);const scroll=p.scrolls.find(s=>s.path.includes('/SoundOptionPanel/'));if(Math.abs(scroll.content.y-scroll.base-scroll.offset)>.01)throw Error('Sound ScrollRect position reset during layout');return{volumes:p.model.volumes,label:v.entries.get(base+'/Value/Text').rawText,mute:v.getNode(base+'/ToggleMute/On').visible,gains:s.scene.audio.volumes,uiGains:s.uiAudio.volumes,scrollOffset:scroll.offset,uid:s.snapshot().event.Uid};},{base,stage});
 await open();
 const points=await page.evaluate(({base,viewport})=>{const s=storyteller,v=s.popups.current,n=v.getNode(base+'/Slider'),r=v.getRect(base+'/Slider');return{a:n.toGlobal({x:r.width*.8,y:r.height/2}),b:n.toGlobal({x:r.width*.35,y:r.height/2}),clip:v.getNode(viewport).getBounds()};},{base,viewport});
 if(points.a.y<points.clip.y||points.a.y>points.clip.y+points.clip.height||points.a.y<0||points.a.y>1136)throw Error('Video slider outside viewport '+JSON.stringify(points));
 await page.mouse.move(points.a.x,points.a.y);await page.mouse.down();await page.mouse.move(points.b.x,points.b.y,{steps:5});await page.mouse.up();
 const dragged=await inspect('drag');if(Math.abs(dragged.volumes.video-.35)>.01||dragged.label!=='35')throw Error('Video slider not bound '+JSON.stringify(dragged));
 await page.evaluate(()=>{for(let i=0;i<40;i++)storyteller.tick(.5);});
 const idle=await inspect('idle');if(idle.scrollOffset!==dragged.scrollOffset)throw Error('Sound page scrolled during inactive speed preview');
 await click(root+'/HeaderGroup/CloseButton');await open();const retained=await inspect('reopen');
 if(Math.abs(retained.volumes.video-.35)>.01||retained.label!=='35')throw Error('Video volume lost on reopen '+JSON.stringify(retained));
 await click(base+'/ToggleMute');const muted=await inspect('mute');if(muted.volumes.video!==0||muted.label!=='0'||!muted.mute)throw Error('Video mute not bound '+JSON.stringify(muted));
 await click(base+'/ToggleMute');const unmuted=await inspect('unmute');if(unmuted.volumes.video!==1||unmuted.label!=='100'||unmuted.mute)throw Error('Video unmute not bound '+JSON.stringify(unmuted));
 for(const r of [dragged,retained,muted,unmuted])if(r.uid!==100||r.volumes.master!==1||r.gains.bgm!==.25||r.gains.voice!==.5||r.gains.sfx!==.5||r.uiGains.sfx!==.5)throw Error('Video setting leaked into story/UI audio '+JSON.stringify(r));
 if(errors.length)throw Error(errors.join('\n'));return{dragged,idle,retained,muted,unmuted,errors};
}
