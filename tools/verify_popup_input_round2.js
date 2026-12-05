// Dedicated popup-round2 browser session. Run after verify_popup_round2.js.
async(page)=>{
  await page.routeWebSocket(/127\.0\.0\.1:5174/,()=>{});
  await page.goto('http://127.0.0.1:5174/?manual');
  await page.waitForFunction(()=>!!window.storyteller);
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  const center=async(path)=>page.evaluate(path=>{
    const n=storyteller.popups.getNode(path),r=storyteller.popups.current.getRect(path);
    const p=n.toGlobal({x:r.width/2,y:r.height/2});return{x:p.x,y:p.y};
  },path);
  const click=async(path)=>{const p=await center(path);await page.mouse.click(p.x,p.y);};
  const open=async()=>{
    await page.evaluate(()=>storyteller.scene.action('settings'));
    await page.waitForFunction(()=>storyteller.popups.current?.getNode('PopupDialogueSetting'));
    await page.evaluate(()=>storyteller.tick(1));
  };
  const root='PopupDialogueSetting',speed=root+'/ContentsGroup/SpeedOptionGroup/';
  await page.evaluate(async()=>{storyteller.seek(100);await storyteller.scene.whenReady();storyteller.player.completeText();storyteller.tick(1);});
  const initialUid=await page.evaluate(()=>storyteller.snapshot().event.Uid);
  await open();
  await click(speed+'TalkSpeed/TalkBtn2');
  let preview=await page.evaluate(()=>storyteller.popups.settingsPreview.clock.snapshot());
  if(preview.index!==0||preview.visible!==0)throw Error('Speed change did not restart source sample 1');
  await page.evaluate(()=>storyteller.tick(.12));
  preview=await page.evaluate(()=>storyteller.popups.settingsPreview.clock.snapshot());
  if(preview.visible!==8)throw Error('Source .03 / speed2 preview reveal differs: '+preview.visible);
  await click(speed+'ChangeSpeed/ChangeBtn4');
  const transition=await page.evaluate(()=>{
    const p=storyteller.popups.settingsPreview;const first=p.clock.snapshot();
    storyteller.tick([...first.text].length*.015+.1);
    const second=p.clock.snapshot();
    return{first,second,model:storyteller.popups.model.changeSpeed,raw:p.view.entries.get(p.path).rawText};
  });
  if(transition.model!==.1||transition.second.index!==1||!transition.raw.includes('第二个'))throw Error('Source sample2/change delay failed');
  await page.evaluate(()=>storyteller.tick(.12));
  await page.screenshot({path:'output/playwright/popup-round2-preview-source2.png'});
  await click(root+'/TabGroup/ModeOptionButton');
  await click(root+'/ContentsGroup/ModeOptionGroup/EpisodeAnother/ModeBtn1');
  const selected=await page.evaluate(()=>[0,1].filter(i=>storyteller.popups.getNode('PopupDialogueSetting/ContentsGroup/ModeOptionGroup/EpisodeAnother/ModeBtn'+i+'/Select').visible));
  if(JSON.stringify(selected)!=='[1]')throw Error('Mode true selection failed');
  await click(root+'/HeaderGroup/CloseButton');
  if(await page.evaluate(()=>storyteller.popups.isOpen()))throw Error('Settings did not close');
  await open();
  if(!await page.evaluate(()=>storyteller.popups.model.automaticChoice))throw Error('Mode state did not persist through main');
  await click(root+'/TabGroup/SoundOptionButton');
  const slider=root+'/ContentsGroup/SoundOptionPanel/List/Viewport/Content/StoryVolume/Grid/BGM/Slider';
  const points=await page.evaluate(path=>{
    const v=storyteller.popups.current,n=v.getNode(path),r=v.getRect(path);
    return [.2,.8].map(x=>{const p=n.toGlobal({x:r.width*x,y:r.height/2});return{x:p.x,y:p.y};});
  },slider);
  await page.mouse.move(points[0].x,points[0].y);await page.mouse.down();
  await page.mouse.move(points[1].x,points[1].y,{steps:8});await page.mouse.up();
  const volume=await page.evaluate(()=>storyteller.popups.model.volumes.bgm);
  if(Math.abs(volume-.8)>1e-5)throw Error('Source BGM slider drag failed: '+volume);
  await page.screenshot({path:'output/playwright/popup-round2-sound-input.png'});
  await click(root+'/HeaderGroup/CloseButton');
  const progress=await page.evaluate(()=>{
    const c=storyteller.scene.controls,path='WindowDialogue/UI/DefaultUI/ProgressBar';
    c.setMenuOpen(false);storyteller.app.render();const closed=c.getNode(path).worldVisible;
    c.setMenuOpen(true);storyteller.app.render();const opened=c.getNode(path).worldVisible;
    c.setMenuOpen(false);storyteller.app.render();const closedAgain=c.getNode(path).worldVisible;
    if(closed||!opened||closedAgain)throw Error('Native option-only ProgressBar visibility failed');
    return{closed,opened,closedAgain};
  });
  const uid=await page.evaluate(()=>storyteller.snapshot().event.Uid);
  if(uid!==initialUid||errors.length)throw Error(JSON.stringify({uid,initialUid,errors}));
  return{sourceSamples:transition,modePersisted:true,volume,progress,uid,pageErrors:errors};
}
