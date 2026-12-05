async (page) => {
  // Independent headless playwright-cli session. Run only after the implementer freezes HMR.
  // Native references: output/native-audit/*.png (3408x2272); Web 1704x1136, DPR1.
  const output='output/playwright/native-round2-after';
  const errors=[],consoleErrors=[];
  // Suppress HMR messages only in this independent audit page; retain the live socket.
  await page.routeWebSocket(/127\.0\.0\.1:5174/,ws=>{
    const server=ws.connectToServer();
    server.onMessage(message=>{let type;try{type=JSON.parse(String(message)).type;}catch{}
      if(!['update','full-reload','prune'].includes(type))ws.send(message);
    });
  });
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text());});
  await page.setViewportSize({width:1704,height:1136});
  await page.goto('http://127.0.0.1:5174/?episode=101001001&manual&name='+encodeURIComponent('彼岸之安可'));
  await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);
  const tick=async(seconds)=>page.evaluate(async(seconds)=>{
    const a=window.storyteller;
    for(let t=0;t<seconds-1e-9;t+=1/30){a.tick(Math.min(1/30,seconds-t));await a.scene.whenReady();}
  },seconds);
  const seek=async(uid)=>{
    await page.evaluate(async(uid)=>{
      const a=window.storyteller;a.popups.close();a.scene.controls.setMenuOpen(false);a.scene.setControlsSuppressed(false);a.scene.setBlocked(false);a.player.setAuto(false);a.seek(uid);await a.scene.whenReady();
    },uid);
    // 380 has CameraTime=2. The old 1.25s sample was mid-camera motion.
    // Capture a settled frame for this finite audit set (longest camera duration 2s).
    await tick(3);
    await page.evaluate(()=>{storyteller.player.completeText();storyteller.app.render();});
    await page.waitForTimeout(150);
  };
  const sceneData=()=>page.evaluate(()=>{
    const a=window.storyteller,s=a.snapshot(),scene=a.scene,body=scene.body,view=scene.activeView;
    const bounds=n=>{if(!n)return null;const b=n.getBounds();return {x:b.x,y:b.y,w:b.width,h:b.height};};
    const roots=view?[...view.entries.entries()].filter(([p,e])=>/\/MangaNormalText$|\/ClearText$|\/AnimeText$|\/Base\/Base$|\/Text\/NamePlate$|\/HeroHead\/NamePlate$|\/HeroHead$|\/BaseParent\/(Base|Behind)$/.test(p)).map(([path,e])=>({path,bounds:bounds(e.view),visible:e.view.worldVisible,alpha:e.view.worldAlpha,rect:{width:e.width,height:e.height},scale:{x:e.view.scale.x,y:e.view.scale.y},text:e.rawText})):[];
    return {episode:a.player.episode.uid,event:s.event?.Uid,type:s.event?.TextType,text:s.text,visibleCharacters:s.visibleCharacters,totalCharacters:s.totalCharacters,phase:s.phase,
      body:{bounds:bounds(body),visible:body.worldVisible,alpha:body.worldAlpha,measured:[body.measuredWidth,body.measuredHeight],lines:body.layout?.lines.map(l=>l.text),diagnostics:body.diagnostics},
      viewBounds:bounds(view),roots,camera:scene.getDiagnostics().camera,
      cg:{key:scene.cgKey,bounds:bounds(scene.cg),visible:scene.cg.worldVisible,x:scene.cg.x,y:scene.cg.y,scale:{x:scene.cg.scale.x,y:scene.cg.scale.y}},
      actorOrder:scene.actors.children.map(n=>n.name),actors:scene.actors.getDiagnostics().filter(d=>d.kind==='actor-state'||d.code==='actor-state'),
      canvas:{width:a.app.screen.width,height:a.app.screen.height,resolution:a.app.renderer.resolution},
      sceneDiagnostics:scene.getDiagnostics().scene};
  });
  const cases=[];
  for(const uid of [370,380,870,880,890,1170]){
    await seek(uid);const data=await sceneData();cases.push(data);
    await page.screenshot({path:output+'/event-'+uid+'.png'});
  }
  await page.evaluate(cases=>{window.__nativeComparisonRound2={cases,popups:[]};},cases);
  const popupData=()=>page.evaluate(()=>{
    const a=window.storyteller,p=a.popups;
    const views=[p.current,...p.extras].filter(Boolean),bounds=n=>{if(!n)return null;const b=n.getBounds();return {x:b.x,y:b.y,w:b.width,h:b.height};};
    return {name:p.popupName,open:p.isOpen(),dimVisible:p.dim?.visible,dimAlpha:p.dim?.alpha,controlsVisible:a.scene.controls.visible,menuOpen:a.scene.controls.isMenuOpen(),
      views:views.map(v=>({root:v.subtree,bounds:bounds(v),texts:[...v.entries.entries()].filter(([path,e])=>e.rawText&&e.view.worldVisible).map(([path,e])=>({path,text:e.rawText,bounds:bounds(e.view),lines:e.tmpText?.layout?.lines.map(l=>l.text),alpha:e.view.worldAlpha})),
        nodes:[...v.entries.entries()].filter(([path,e])=>/EpisodeName$|\/Scroll View\/Viewport$|\/HeaderGroup$|\/ButtonGroup$|\/HeroHead$|\/Base$/.test(path)&&e.view.worldVisible).map(([path,e])=>({path,bounds:bounds(e.view),rect:{width:e.width,height:e.height}}))})),diagnostics:p.getDiagnostics()};
  });
  const clickNode=async(path)=>{
    const pos=await page.evaluate(path=>{
      const a=window.storyteller,n=a.popups.getNode(path)??a.scene.controls.getNode(path);if(!n)throw Error('Missing input node '+path);
      const b=n.getBounds();return {x:b.x+b.width/2,y:b.y+b.height/2};
    },path);
    await page.mouse.click(pos.x,pos.y);await page.waitForTimeout(80);
  };
  const waitPopup=async()=>{await page.waitForFunction(()=>storyteller.popups.current||storyteller.popups.extras.length>0);await tick(.85);await page.waitForTimeout(150);};
  const popups=[];
  const capturePopup=async(label)=>{const d=await popupData();popups.push({label,...d});await page.evaluate(popups=>{window.__nativeComparisonRound2.popups=popups;},popups);await page.screenshot({path:output+'/'+label+'.png'});};
  const menu='WindowDialogue/UI/DefaultUI';
  const ensureMenu=async()=>{if(!await page.evaluate(()=>storyteller.scene.controls.isMenuOpen()))await clickNode(menu+'/MenuButton/MenuBtn');};
  await seek(1170);
  await clickNode(menu+'/MenuButton/MenuBtn');
  await clickNode(menu+'/MenuButton/ScrollList/SettingBtn');await waitPopup();await capturePopup('settings-speed');
  await clickNode('PopupDialogueSetting/TabGroup/SoundOptionButton');await tick(.2);await capturePopup('settings-sound');
  await clickNode('PopupDialogueSetting/TabGroup/ModeOptionButton');await tick(.2);await capturePopup('settings-mode');
  await clickNode('PopupDialogueSetting/HeaderGroup/CloseButton');await tick(.2);
  popups.push({label:'settings-close',...(await popupData())});
  await ensureMenu();
  await clickNode(menu+'/MenuButton/ScrollList/LogBtn');await waitPopup();await capturePopup('history');
  await clickNode('PopupDialogueLog/HeaderGroup/CloseButton');await tick(.2);
  await ensureMenu();
  await clickNode(menu+'/MenuButton/ScrollList/SkipBtn');await waitPopup();await capturePopup('skip-prologue');
  await clickNode('PopupDialogueSkip/ButtonGroup/SkipButton');await waitPopup();await capturePopup('end-next');
  await clickNode('PopupDialogueNext/ButtonGroup/AcceptBtn');
  await page.waitForFunction(()=>storyteller.player.episode.uid===101001002&&storyteller.diagnostics().ready);
  await seek(20);
  await clickNode(menu+'/MenuButton/MenuBtn');await clickNode(menu+'/MenuButton/ScrollList/SkipBtn');await waitPopup();await capturePopup('skip-next');
  await clickNode('PopupDialogueSkip/HeaderGroup/CloseButton');
  for(const uid of [260,490,930]){
    await seek(uid);
    await page.evaluate(()=>{storyteller.player.completeText();storyteller.player.advance();});
    await page.waitForFunction(()=>storyteller.popups.extras.length>0);await tick(1.2);await capturePopup('branch-'+uid);
  }
  const result={viewport:[1704,1136],referenceViewport:[3408,2272],cases,popups,pageErrors:errors,consoleErrors};
  await page.evaluate(result=>{window.__nativeComparisonRound2=result;},result);
  return result;
}
