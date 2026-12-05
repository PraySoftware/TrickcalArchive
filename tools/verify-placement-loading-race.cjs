// Run with Playwright CLI in an isolated browser session: this replaces its test storage.
async page => {
 const assert=(v,m)=>{if(!v)throw Error(m)};
 const ready=()=>page.waitForFunction(()=>window.audioPlayer.actors?.getDiagnostics().some(d=>d.kind==='actor-state')&&window.audioPlayer.spatialEditor.items.length===1);
 const layout=async()=>{const button=page.getByRole('button',{name:'布置人物',exact:true});if(await button.getAttribute('aria-pressed')!=='true')await button.click()};
 const seed=async(entry)=>{await page.evaluate(entry=>{localStorage.setItem('tap.characters',JSON.stringify({version:1,entries:[entry]}));localStorage.setItem('tap.interactions','true')},entry);await page.reload()};
 const drag=async(dx,mutate=false)=>{
  await layout();const before=await page.evaluate(()=>window.audioPlayer.actors.getDiagnostics().find(d=>d.kind==='actor-state'));const p=before.hitRegions.find(h=>h.gesture==='tickle');
  await page.mouse.move(p.globalX,p.globalY);await page.mouse.down();
  if(mutate){await page.evaluate(()=>{const node=document.createElement('i');node.id='layout-drag-probe';document.body.appendChild(node)});await page.waitForTimeout(100)}
  await page.mouse.move(p.globalX+dx,p.globalY,{steps:20});await page.mouse.up();
  await page.waitForFunction(({x,dx})=>Math.abs(window.audioPlayer.actors.getActorView(0).x-x-dx)<3,{x:before.x,dx});
  return page.evaluate(()=>({x:window.audioPlayer.actors.getActorView(0).x,entry:JSON.parse(localStorage.getItem('tap.characters')).entries[0]}));
 };
 await page.setViewportSize({width:1440,height:1000});await page.goto('http://127.0.0.1:5180/');
 let release,arrived;let gate=new Promise(r=>release=r),requested=new Promise(r=>arrived=r);
 const youngUrl='**/assets/characters/200021/actor.skel';
 await page.route(youngUrl,async route=>{arrived();await gate;await route.continue()});
 let youngchun;
 try{
  await seed({id:'youngchun-race',unitId:20002,outfitId:200021,animation:'Idle_1',loop:true});await requested;
  await page.waitForFunction(()=>!!window.audioPlayer.spatialEditor);
  await page.evaluate(()=>{const node=document.createElement('i');node.id='layout-load-probe';document.body.appendChild(node)});await page.waitForTimeout(100);
  release();await ready();youngchun=await drag(100);
 }finally{release();await page.unroute(youngUrl)}
 await page.reload();await ready();
 assert(await page.evaluate(x=>Math.abs(window.audioPlayer.actors.getActorView(0).x-x)<3,youngchun.x),'Youngchun position was not restored after reload');
 const youngSaved=await page.evaluate(()=>JSON.parse(localStorage.getItem('tap.characters')).entries[0]);
 assert(Math.abs(youngSaved.position.x-youngchun.entry.position.x)<1e-6,'Youngchun stored position changed');
 // A -> pending B -> A must cancel B and keep A registered for dragging.
 await seed({id:'outfit-race',unitId:10016,outfitId:1001601,animation:'Idle_1',loop:true});await ready();
 gate=new Promise(r=>release=r);requested=new Promise(r=>arrived=r);
 const alternate='**/assets/characters/1001602/actor.skel';
 await page.route(alternate,async route=>{arrived();await gate;await route.continue()});
 let afterRevert;
 try{
  await page.getByRole('button',{name:'角色',exact:true}).click();
  await page.getByRole('button',{name:'努力工作的假期',exact:true}).click();await requested;
  await page.getByRole('button',{name:'基础便装',exact:true}).click();await ready();
  release();await page.waitForTimeout(150);
  const state=await page.evaluate(()=>({actors:window.audioPlayer.actors.getDiagnostics().filter(d=>d.kind==='actor-state').map(d=>d.asset),items:window.audioPlayer.spatialEditor.items.length}));
  assert(state.actors.length===1&&state.actors[0]==='skin_1001601'&&state.items===1,'Stale outfit replaced/revoked reverted actor: '+JSON.stringify(state));
  await page.getByRole('button',{name:'关闭人物设置'}).click();afterRevert=await drag(65,true);
 }finally{release();await page.unroute(alternate)}
 assert(await page.evaluate(()=>window.audioPlayer.gestureEvents.length===0),'Layout triggered character interactions');
 await page.screenshot({path:'output/playwright/placement-loading-race-fixed.png'});
 return {youngchun,youngSaved,afterRevert,cases:['refresh while skeleton pending','native drag +100px','reload restores Youngchun','outfit A -> pending B -> A','DOM refresh during drag','layout emits no gestures']};
}
