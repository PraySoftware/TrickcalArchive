async page=>{
 const assert=(v,m)=>{if(!v)throw Error(m)};
 await page.goto('http://127.0.0.1:5180');await page.setViewportSize({width:1440,height:1000});await page.evaluate(()=>{localStorage.setItem('tap.characters',JSON.stringify({version:1,entries:[{id:'one',unitId:10016,outfitId:1001601,animation:'Idle_1',loop:true}]}));localStorage.setItem('tap.interactions','true');localStorage.removeItem('tap.controllerWidth')});await page.reload();await page.waitForFunction(()=>window.audioPlayer.actors?.getDiagnostics().some(d=>d.kind==='actor-state'));
 await page.getByRole('button',{name:'布置人物',exact:true}).click();
 const p=await page.evaluate(()=>{const a=window.audioPlayer.actors.getDiagnostics().find(d=>d.kind==='actor-state');return a.hitRegions.find(h=>h.gesture==='tickle')});
 await page.mouse.move(p.globalX,p.globalY);await page.mouse.down();await page.mouse.move(p.globalX+135,p.globalY-45,{steps:20});await page.mouse.up();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('tap.characters')).entries[0].position);
 const moved=await page.evaluate(()=>({cast:JSON.parse(localStorage.getItem('tap.characters')),events:window.audioPlayer.gestureEvents}));assert(moved.events.length===0,'Arrangement triggered interaction');
 await page.getByRole('button',{name:'角色',exact:true}).click();const rotation=page.getByRole('slider',{name:'人物旋转'});await rotation.focus();for(let i=0;i<30;i++)await page.keyboard.press('ArrowRight');const size=page.getByRole('slider',{name:'人物大小'});await size.focus();for(let i=0;i<4;i++)await page.keyboard.press('ArrowRight');await page.getByRole('button',{name:'关闭人物设置'}).click();
 await page.reload();await page.waitForFunction(()=>window.audioPlayer.actors?.getDiagnostics().some(d=>d.kind==='actor-state'));
 const restored=await page.evaluate(()=>({entry:JSON.parse(localStorage.getItem('tap.characters')).entries[0],rotation:window.audioPlayer.actors.getActorView(0).rotation}));assert(restored.entry.rotation===30&&Math.abs(restored.entry.size-1.2)<.001&&Math.abs(restored.rotation-Math.PI/6)<.0001,'Transform not restored');assert(Math.abs(restored.entry.position.x-moved.cast.entries[0].position.x)<.00001,'Drag not restored');
 await page.evaluate(()=>{const data=JSON.parse(localStorage.getItem('tap.characters')),e=data.entries[0];data.entries=[{...e,rotation:0,position:{x:.5,y:.9}},{...e,id:'two',rotation:0,position:{x:.5,y:.9}}];localStorage.setItem('tap.characters',JSON.stringify(data))});await page.reload();await page.waitForFunction(()=>window.audioPlayer.actors?.getDiagnostics().filter(d=>d.kind==='actor-state').length===2);
 await page.getByRole('button',{name:'角色',exact:true}).click();await page.getByRole('button',{name:'选择场上人物1',exact:true}).click();await page.getByRole('button',{name:'置于最前',exact:true}).click();await page.getByRole('button',{name:'关闭人物设置'}).click();
 await page.waitForFunction(()=>{const l=window.audioPlayer.actors;return l.getChildIndex(l.getActorView(0))>l.getChildIndex(l.getActorView(1))});
 await page.getByRole('button',{name:'布置人物',exact:true}).click();const hit=await page.evaluate(()=>window.audioPlayer.actors.getDiagnostics().find(d=>d.kind==='actor-state'&&d.slot===0).hitRegions.find(h=>h.gesture==='tickle'));
 await page.mouse.move(hit.globalX,hit.globalY);await page.mouse.down();await page.mouse.move(hit.globalX-110,hit.globalY,{steps:20});await page.mouse.up();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('tap.characters')).entries[0].position.x<.49);
 const layers=await page.evaluate(()=>JSON.parse(localStorage.getItem('tap.characters')).entries);assert(layers[1].position.x===.5,'Dragged covered character instead of frontmost');
 const stable=await page.evaluate(async()=>{const l=window.audioPlayer.actors,a=l.getActorView(0).scale.x,data=JSON.parse(localStorage.getItem('tap.characters'));data.entries.push({...data.entries[1],id:'three'});localStorage.setItem('tap.characters',JSON.stringify(data));return a});
 await page.reload();await page.waitForFunction(()=>window.audioPlayer.actors?.getDiagnostics().filter(d=>d.kind==='actor-state').length===3);
 assert(await page.evaluate(()=>window.audioPlayer.actors.getActorView(0).scale.x)===stable,'Adding another character resized placed actor');
 await page.getByRole('button',{name:'布置人物',exact:true}).click();
 await page.screenshot({path:'output/playwright/characters-placement.png'});
 await page.getByRole('button',{name:'角色',exact:true}).click();await page.screenshot({path:'output/playwright/characters-transform-settings.png'});await page.getByRole('button',{name:'置于最后',exact:true}).click();await page.getByRole('button',{name:'关闭人物设置'}).click();await page.waitForFunction(()=>{const l=window.audioPlayer.actors;return l.getChildIndex(l.getActorView(0))<l.getChildIndex(l.getActorView(1))});
 await page.setViewportSize({width:390,height:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth===390),'Mobile header overflows');
 return {drag:'native pointer capture',restored,layers,occlusion:'frontmost picks and layer commands passed'};
}
