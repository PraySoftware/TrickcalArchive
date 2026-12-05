async (page)=>{
 const assert=(v,m)=>{if(!v)throw Error(m)};
 await page.setViewportSize({width:1440,height:1000});await page.goto('http://127.0.0.1:5180');await page.evaluate(()=>{localStorage.setItem('tap.characters',JSON.stringify({version:1,entries:[{id:'test-erpin',unitId:10016,outfitId:1001601,animation:'Idle_1',loop:true}]}));localStorage.setItem('tap.interactions','true');localStorage.removeItem('tap.controllerWidth')});await page.reload();
 await page.waitForFunction(()=>window.audioPlayer.actors?.getDiagnostics().some(d=>d.kind==='actor-state')&&window.audioPlayer.characterSound?.coordinator);
 await page.getByRole('button',{name:'播放',exact:true}).click();await page.getByRole('button',{name:'暂停',exact:true}).click();
 const hit=async(g)=>await page.evaluate(g=>window.audioPlayer.actors.getDiagnostics().find(d=>d.kind==='actor-state').hitRegions.find(h=>h.gesture===g),g);
 let h=await hit('pinch');await page.mouse.move(h.globalX,h.globalY);await page.mouse.down();await page.mouse.move(h.globalX+45,h.globalY+10,{steps:12});await page.waitForTimeout(120);
 let during=await page.evaluate(()=>({events:window.audioPlayer.gestureEvents.slice(),state:window.audioPlayer.actors.getDiagnostics().find(d=>d.kind==='actor-state').animation}));assert(during.events.some(e=>e.gesture==='pinch'&&e.phase==='start'),'Pinch native event missing');assert(during.state==='Touch_Idle','Pinch animation missing '+during.state);
 await page.screenshot({path:'output/playwright/characters-pinch.png'});await page.mouse.up();await page.waitForTimeout(1200);
 h=await hit('tickle');await page.mouse.move(h.globalX,h.globalY);await page.mouse.down();for(let i=0;i<72;i++){await page.mouse.move(h.globalX+(i%2?23:-23),h.globalY,{steps:3});await page.waitForTimeout(40)}
 assert(await page.evaluate(()=>window.audioPlayer.gestureEvents.some(e=>e.gesture==='tickle'&&e.phase==='during')),'Tickle threshold failed');await page.mouse.up();await page.waitForTimeout(3500);
 h=await hit('smash');await page.mouse.click(h.globalX,h.globalY,{delay:30});await page.waitForTimeout(300);
 assert(await page.evaluate(()=>window.audioPlayer.gestureEvents.some(e=>e.gesture==='smash'&&e.phase==='end')),'Head smash failed');
 await page.waitForFunction(()=>window.audioPlayer.interactionEffects.getDiagnostics().some(d=>d.kind==='interaction-effect-loaded'));
 await page.screenshot({path:'output/playwright/characters-smash.png'});
 const audio=await page.evaluate(()=>({active:[...window.audioPlayer.characterSound.active].map(s=>({src:s.src.split('/').pop(),loop:s.loop,paused:s.paused,duration:s.duration})),fx:window.audioPlayer.interactionEffects.getDiagnostics()}));
 assert(audio.active.some(a=>a.src.includes('DutchRub')),'Head smash voice missing');assert(audio.active.every(a=>!a.loop),'Interaction audio looped');
 await page.getByRole('button',{name:'设置',exact:true}).click();await page.getByRole('switch',{name:'人物互动'}).click();await page.getByRole('button',{name:'关闭播放设置'}).click();
 const before=await page.evaluate(()=>window.audioPlayer.gestureEvents.length);h=await hit('pinch');await page.mouse.move(h.globalX,h.globalY);await page.mouse.down();await page.mouse.move(h.globalX+40,h.globalY,{steps:10});await page.mouse.up();assert(await page.evaluate(()=>window.audioPlayer.gestureEvents.length)===before,'Disabled actor accepted gesture');
 const result=await page.evaluate(()=>({events:window.audioPlayer.gestureEvents,diagnostics:window.audioPlayer.interactionEffects.getDiagnostics()}));return {during,audio,result};
}
