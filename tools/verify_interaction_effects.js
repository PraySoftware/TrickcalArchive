async page=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));page.on('console',e=>{if(e.type()==='error')errors.push(e.text());});
 await page.setViewportSize({width:1704,height:1136});
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);await page.evaluate(()=>storyteller.scene.whenReady());
 const results=await page.evaluate(async()=>{
  const {InteractionEffects}=await import('/src/render/interaction-effects.ts');
  const manifest=await(await fetch('/data/manifest.json')).json(),s=storyteller,layer=s.scene.actors;s.app.ticker.stop();
  const slot=3,actor=layer.actors.get(slot),bone=actor.spine.skeleton.findBone('Character_Pat');
  const effects=new InteractionEffects({getActorView:slot=>layer.getActorView(slot),getBonePosition:slot=>{const a=layer.actors.get(slot),b=a.spine.skeleton.findBone('Character_Pat');return{x:b.worldX,y:b.worldY}},definitions:Object.fromEntries(Object.entries(manifest.interactionEffects).map(([id,e])=>[id,e.dataUrl]))});
  window.reviewInteractionEffects=effects;
  const rows=[];
  for(const flip of [false,true])for(const zoom of [1,1.6])for(const level of [1,2,3,4]){
   effects.clear();actor.view.scale.x=Math.abs(actor.view.scale.x)*(flip?-1:1);s.scene.world.scale.set(zoom);s.app.render();
   const head=actor.spine.toGlobal({x:bone.worldX,y:bone.worldY}),parent=s.scene.world.parent.worldTransform;
   s.scene.world.x+=(s.app.screen.width*.5-head.x)/parent.a;s.scene.world.y+=(s.app.screen.height*.5-head.y)/parent.d;s.app.render();
   const id='FX_StandingUI_DutchRub_'+level;await effects.play({slot,effectId:id,bone:'Character_Pat'});effects.tick(.02);s.app.render();
   const view=actor.view.children.find(c=>c.name===id),expected=actor.view.toGlobal({x:bone.worldX,y:bone.worldY}),anchor=view.toGlobal({x:0,y:0});
   const pixels=s.app.renderer.extract.pixels(view),alpha=Array.from(pixels).filter((_,i)=>i%4===3),visible=alpha.filter(a=>a>0).length;
   if(view.children.length!==[1,2,4,6][level-1]||!visible||!alpha.some(a=>a===0)||Math.hypot(anchor.x-expected.x,anchor.y-expected.y)>1e-4)throw Error('Original stars/anchor failed '+JSON.stringify({level,flip,zoom,visible}));
   if(view.eventMode!=='none'||view.interactiveChildren!==false)throw Error('FX must not own input');
   if(s.app.renderer.gl.getError())throw Error('WebGL error');
   rows.push({level,flip,zoom,count:view.children.length,visiblePixels:visible,anchor:{x:anchor.x,y:anchor.y}});
   s.app.render();
  }
  effects.clear();await effects.play({slot,effectId:'FX_StandingUI_DutchRub_4',bone:'Character_Pat'});effects.tick(.06);s.app.render();
  window.reviewInteractionResults=rows;return rows;
 });
 await page.screenshot({path:'output/playwright/interaction-original-stars.png'});
 const lifecycle=await page.evaluate(async()=>{
  const e=window.reviewInteractionEffects,s=storyteller;e.clear();s.seek(50);await s.scene.whenReady();e.tick(.2);s.app.render();
  return{remaining:[...e.instances.values()].length,diagnostics:e.getDiagnostics().filter(d=>/failed|unresolved/.test(d.kind)),glError:s.app.renderer.gl.getError()};
 });
 if(errors.length||lifecycle.remaining||lifecycle.diagnostics.length||lifecycle.glError)throw Error(JSON.stringify({errors,lifecycle}));
 return{results,lifecycle,errors};
}
