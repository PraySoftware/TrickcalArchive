async (page) => {
  const errors=[];
  page.on('pageerror',error=>errors.push(String(error)));
  await page.setViewportSize({width:1704,height:1136});
  await page.goto('http://127.0.0.1:5174/?episode=101001001&manual');
  await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);
  const result=await page.evaluate(async()=>{
    const api=window.storyteller;
    const assert=(value,message)=>{if(!value)throw Error(message);};
    const seek=async(uid)=>{api.popups.close();api.scene.setControlsSuppressed(false);api.scene.setBlocked(false);api.seek(uid);await api.scene.whenReady();};
    const tick=async(seconds)=>{for(let t=0;t<seconds-1e-9;t+=1/60){api.tick(Math.min(1/60,seconds-t));await api.scene.whenReady();}};
    await seek(10);assert(api.snapshot().visibleCharacters===api.snapshot().totalCharacters,'Title must be whole text');
    await tick(2.4);assert(api.snapshot().event.Uid===10,'Title exit cut short');
    await tick(.1);assert(api.snapshot().event.Uid===30,'Title did not reach narration');
    await tick(.5);assert(api.snapshot().visibleCharacters===0,'Narration typed during fade-in');
    await tick(.6);assert(api.snapshot().visibleCharacters>0,'Narration typing did not start after fade-in');
    api.player.completeText();api.player.advance();await api.scene.whenReady();
    assert(api.snapshot().event.Uid===40&&api.scene.retiredTexts.length>0,'Outgoing card must overlap next event');
    await tick(.22);assert(api.scene.retiredTexts.length===0,'Retired card leaked');
    for(let i=0;i<8;i++){
      await seek(30);api.player.completeText();api.player.advance();api.seek(30);await api.scene.whenReady();
      assert(api.scene.views.has('MangaText/MangaNarrationText'),'Quick seek lost narration view');
    }
    const motion=[];
    for(const [uid,duration] of [[50,.30000001192092896],[60,.30000001192092896],[130,.30000001192092896],[390,.5]]){
      await seek(uid);await tick(duration/2);
      assert(api.snapshot().visibleCharacters===0,`UID ${uid} typed before entry ended`);
      await tick(duration/2+.08);assert(api.snapshot().visibleCharacters>0,`UID ${uid} did not type after entry`);
      motion.push({uid,presentation:api.snapshot().presentation});
    }
    const wipes=[];
    for(const uid of [80,90])for(const t of [0,.1,.4,.8,1]){
      await seek(uid);api.tick(t);await api.scene.whenReady();
      const view=api.scene.transitions.view;
      for(const e of view?.entries.values()??[]){if(!e.image?.geometry)continue;
        const uv=e.image.geometry.getBuffer('aTextureCoord').data;
        assert([...uv].every(v=>v>=0&&v<=1),`RightPush UV overflow at ${uid}/${t}`);
      }
      wipes.push({uid,time:t,visible:view?.visible});
    }
    await seek(100);await tick(.6);
    const spine=api.scene.actors.getActorView(1).children[0],before=spine.state.getCurrent(0).trackTime;
    api.scene.action('menu',true);api.tick(.1);
    assert(spine.state.getCurrent(0).trackTime>before,'Menu froze character animation');
    assert(!api.snapshot().paused&&!api.scene.audio.suspended,'Menu paused story clock or sound');
    api.scene.action('menu',false);
    return {title:true,narration:true,quickSeek:8,motion,wipes,menuClock:true};
  });
  await page.screenshot({path:'output/playwright/motion-regression-final.png'});
  if(errors.length)throw Error(errors.join('\n'));
  return {...result,pageErrors:errors};
}
