async page=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.addInitScript(()=>localStorage.removeItem('storyteller.languages.v1'));
 await page.setViewportSize({width:1280,height:720});
 await page.goto('http://127.0.0.1:5174/?episode=101001001&event=100&manual');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible,null,{timeout:60000});
 const click=async path=>{const p=await page.evaluate(path=>{const b=storyteller.popups.current.getNode(path).getBounds();return{x:b.x+b.width/2,y:b.y+b.height/2};},path);await page.mouse.click(p.x,p.y);};
 const root='PopupDialogueSetting/ContentsGroup/CostumeOptionGroup';
 await page.evaluate(()=>storyteller.scene.action('settings'));await page.waitForFunction(()=>storyteller.popups.model.costumes?.status==='ready');
 await click('PopupDialogueSetting/TabGroup/CostumeOptionButton');await click(root+'/Card3');
 await page.waitForFunction(()=>storyteller.popups.model.costumes.status==='ready'&&storyteller.popups.model.costumes.selected['10016']===1001603,null,{timeout:60000});
 const fx=await page.evaluate(()=>{
  const layer=storyteller.scene.costumeEffects;for(let i=0;i<20;i++)layer.tick(.05);storyteller.app.render();
  return [...layer.instances.values()].map(i=>({id:i.effectId,children:i.view.children.length,index:i.actor.getChildIndex(i.view),bodyIndex:i.actor.children.findIndex(c=>!!c.skeleton),finite:[...i.meshes.values()].every(m=>Array.from(m.geometry.getBuffer('aVertexPosition').data).every(Number.isFinite))}));
 });
 if(fx.length!==2||fx.some(i=>!i.children||!i.finite))throw Error('Costume effects not rendering finite particles '+JSON.stringify(fx));
 if(!fx.some(i=>i.id.includes('Front')&&i.index>i.bodyIndex)||!fx.some(i=>!i.id.includes('Front')&&i.index<i.bodyIndex))throw Error('Wrong costume front/back layers '+JSON.stringify(fx));
 await click(root+'/Follow');await page.waitForFunction(()=>storyteller.popups.model.costumes.status==='ready');
 const cleaned=await page.evaluate(()=>storyteller.scene.costumeEffects.instances.size);if(cleaned)throw Error('Old outfit effects survive restore');
 await click(root+'/Person1');await click(root+'/Card3');
 await page.waitForFunction(()=>storyteller.popups.model.costumes.status==='ready'&&storyteller.popups.model.costumes.selected['10006']===1000604,null,{timeout:60000});
 await click('PopupDialogueSetting/HeaderGroup/CloseButton');
 const setup=await page.evaluate(async()=>{
  const s=storyteller,slot=s.snapshot().characters.Characters.indexOf(10006),actor=s.scene.actors.actors.get(slot),bone=actor.spine.skeleton.findBone('Character_Pat');s.app.render();
  const g=actor.spine.toGlobal({x:bone.worldX,y:bone.worldY}),canvas=s.app.view.getBoundingClientRect();
  window.costumePriorVoice=s.scene.audio.voice;
  const {reactionAudio}=await import('/src/engine/interactions.ts'),{preparedAudioURL}=await import('/src/engine/prepared-media.ts');
  const catalog=await (await fetch('/data/costumes/10006.json')).json(),outfit=catalog.outfits.find(o=>o.uid===1000604),context={heroUid:10006,skinUid:1000604,affinityLevel:5,reactionLevel:1};
  const first=reactionAudio(s.scene.options.interactionData,context,'smash','end'),second=reactionAudio(s.scene.options.interactionData,context,'smash','end2');
  return {slot,x:canvas.x+g.x*canvas.width/s.app.screen.width,y:canvas.y+g.y*canvas.height/s.app.screen.height,first:preparedAudioURL(outfit.audio.kor[first.voice]),second:preparedAudioURL(outfit.audio.kor[second.voice]),duration:actor.spine.skeleton.data.findAnimation('Smash_End_1').duration};
 });
 await page.mouse.move(setup.x,setup.y);await page.mouse.down();
 if(!await page.evaluate(()=>!!storyteller.scene.actors.session))throw Error('New outfit head is not interactive at its actual bone');
 await page.mouse.up();
 await page.waitForFunction(src=>storyteller.scene.audio.voice?.src===src&&!storyteller.scene.audio.voice.paused,setup.first);
 const first=await page.evaluate(()=>{window.firstCostumeVoice=storyteller.scene.audio.voice;return{src:firstCostumeVoice.src,loop:firstCostumeVoice.loop,priorPaused:!costumePriorVoice||costumePriorVoice.paused,events:storyteller.scene.interactions.slice(-3)};});
 await page.evaluate(duration=>{for(let t=0;t<duration+.03;t+=.01)storyteller.tick(.01);},setup.duration);
 await page.waitForFunction(src=>storyteller.scene.audio.voice?.src===src&&!storyteller.scene.audio.voice.paused,setup.second);
 const second=await page.evaluate(()=>({src:storyteller.scene.audio.voice.src,firstPaused:firstCostumeVoice.paused,loop:storyteller.scene.audio.voice.loop,uid:storyteller.snapshot().event.Uid,events:storyteller.scene.interactions.slice(-5)}));
 if(!first.priorPaused||first.loop||!second.firstPaused||second.loop||second.uid!==100)throw Error('Outfit voice overlap or advance '+JSON.stringify({first,second}));
 await page.screenshot({path:'output/playwright/costume-ner-head.png'});
 if(errors.length)throw Error(errors.join('\n'));
 return{fx,cleaned,newNerHeadVoice:{first,second},errors};
}
