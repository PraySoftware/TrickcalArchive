async page=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.addInitScript(()=>{localStorage.removeItem('storyteller.languages.v1');Math.random=()=>.01;});
 await page.goto('http://127.0.0.1:5174/?episode=101001001&manual&event=100');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible,null,{timeout:60000});
 const pool=await page.evaluate(async()=>(await (await fetch('/data/loading-screen.json')).json()).heroes);
 const initial=await page.evaluate(()=>storyLoading.snapshot());
 if(initial.heroUid!==pool[0].uid||initial.heroCount!==85)throw Error('First page did not use ordinary random pool '+JSON.stringify(initial));
 const samples=[];
 for(const index of [5,15,46,pool.findIndex(h=>h.uid===10064),72,84]){
  await page.evaluate(index=>{Math.random=()=>(index+.5)/85;window.heroLoad=storyteller.loadEpisode(101001001);},index);
  await page.waitForFunction(uid=>storyLoading.snapshot().visible&&storyLoading.snapshot().heroUid===uid,pool[index].uid);
  const state=await page.evaluate(()=>{
   const root=storyteller.app.stage.children.find(n=>n.name==='native-stage-loading'),view=root.children[0];
   const path='Transition/Loading/LoadingHero/Mask/Spine',holder=view.getNode(path),spine=holder.children[0];
   storyteller.app.render();
   return {snapshot:storyLoading.snapshot(),skin:spine.skeleton.skin?.name,meshes:[...spine.meshesCache.values()].filter(m=>m.visible).length,quote:view.entries.get('Transition/Loading/TextBox/Text').rawText,offset:view.entries.get(path).rect.m_AnchoredPosition,scale:{x:holder.scale.x,y:holder.scale.y},clip:spine.state.getCurrent(0).animation.name,masked:Boolean(holder.mask),finite:spine.skeleton.bones.every(b=>[b.a,b.b,b.c,b.d,b.worldX,b.worldY].every(Number.isFinite))};
  });
  const hero=pool[index];
  const expected=state.snapshot.phase==='complete'?hero.completeAnimation:hero.loadingAnimation;
  if(state.snapshot.diagnostics.length||!state.finite||!state.masked||state.clip!==expected||state.skin!==hero.skin||!state.meshes||/\\n/.test(state.quote))throw Error('Wrong source hero '+JSON.stringify(state));
  if(Math.abs(state.offset.x-hero.position[0])>.01||Math.abs(state.offset.y-hero.position[1])>.01)throw Error('Wrong source offset');
  await page.waitForTimeout(1000);
  await page.screenshot({path:'output/playwright/loading-hero-'+hero.uid+'.png'});
  await page.evaluate(()=>window.heroLoad);
  const complete=await page.evaluate(()=>{
   const view=storyteller.app.stage.children.find(n=>n.name==='native-stage-loading').children[0];
   return view.getNode('Transition/Loading/LoadingHero/Mask/Spine').children[0].state.getCurrent(0).animation.name;
  });
  if(complete!==hero.completeAnimation)throw Error('Wrong completion animation '+complete);
  samples.push({uid:hero.uid,loading:state.snapshot.animations.loading,complete,masked:state.masked,finite:state.finite,skin:state.skin,meshes:state.meshes});
 }
 const fallbacks=[];
 for(const uid of [10015,10071]){
  const state=await page.evaluate(async uid=>{await storyLoading.selectHero(uid);return storyLoading.snapshot();},uid);
  const phase=uid===10015?'loading':'complete';
  if(state.heroUid!==uid||state.animations[phase]!=='Angry_1'||state.diagnostics.length)throw Error('Native fallback failed '+JSON.stringify(state));
  fallbacks.push({uid,phase,resolved:state.animations[phase]});
 }
 // A new page picks a hero again and reads its labels from the selected UI language.
 await page.evaluate(async()=>{await storyteller.changeLanguage({kind:'ui',value:'ja'});Math.random=()=>46.5/85;await storyteller.loadEpisode(101001001);});
 const translated=await page.evaluate(()=>{
  const view=storyteller.app.stage.children.find(n=>n.name==='native-stage-loading').children[0];
  return {snapshot:storyLoading.snapshot(),name:view.entries.get('Transition/Loading/HeroName/Text').rawText};
 });
 if(translated.snapshot.heroUid!==10047||translated.snapshot.diagnostics.length||translated.name!==pool[46].locales.ja.name)throw Error('Localized hero failed');
 if(errors.length)throw Error(errors.join('\n'));
 return {poolCount:pool.length,initialUid:initial.heroUid,samples,fallbacks,translated,errors};
}
