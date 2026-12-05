async page=>{
 await page.goto('http://127.0.0.1:5174/?episode=101001008&event=310&manual');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible,null,{timeout:90000});
 const result=await page.evaluate(async()=>{
  const st=storyteller,scene=st.scene,row=st.player.episode.events['310'],original={...row},cases=[];
  for(const type of [1,2,3,5,6,7,0]){
   row.CGType=type;row.CG=type===0?'':[3,7].includes(type)?'Highlight_Chapter01_1':'CG_Chap01_05';
   st.seek(310);await scene.whenReady();st.tick(.1);
   const background=[5,6,7].includes(type),plane=background?scene.backgroundCG:scene.foregroundCG;
   const record={type,plane:background?'background':'foreground',parentCorrect:scene.cg.parent===plane,
    black:scene.cgBackground.visible,image:scene.cg.visible,spine:scene.cgSpine.visible};
   if(!record.parentCorrect||record.black!==(type!==0&&![2,6].includes(type))||record.image!==([1,2,5,6].includes(type))||record.spine!==[3,7].includes(type))throw Error('CG plane lifecycle failed '+JSON.stringify(record));
   cases.push(record);
  }
  Object.assign(row,original);st.seek(310);await scene.whenReady();st.tick(.4);st.player.advance();
  const actor=scene.actors.getDiagnostics().find(d=>d.kind==='actor-state'&&d.slot===2);
  const point=actor.hitRegions.find(r=>r.gesture==='pinch');
  return {cases,point:{x:point.globalX,y:point.globalY},interactions:scene.interactions.length};
 });
 await page.mouse.click(result.point.x,result.point.y);
 await page.waitForFunction(()=>storyteller.snapshot().event.Uid===320);
 const after=await page.evaluate(()=>storyteller.scene.interactions.length);
 if(after!==result.interactions)throw Error('Opaque foreground CG allowed covered actor gesture');
 return {...result,coveredActorBlocked:true,storyTapAdvanced:true};
}
