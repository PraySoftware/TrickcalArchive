async page=>{
 await page.goto('http://127.0.0.1:5174/?episode=116003001&manual');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible,null,{timeout:90000});
 const result=await page.evaluate(async()=>{
  const st=storyteller,lines=[];
  for(const uid of [260,270,280,290,300,310]){
   st.seek(uid);await st.scene.whenReady();st.tick(1);
   const s=st.snapshot(),d=st.diagnostics();
   if(d.scene.length||d.moves.length||d.transitions.length)throw Error('Incomplete scene '+JSON.stringify({uid,scene:d.scene,moves:d.moves,transitions:d.transitions}));
   if(uid<=290&&!s.text)throw Error('Missing line '+uid);
   lines.push({uid:s.event.Uid,text:s.text});
  }
  st.player.advance();st.player.advance();st.player.advance();
  if(st.snapshot().phase!=='ended')throw Error('Preview failed to end');
  await st.loadEpisode(101001001);
  if(st.player.episode.chapterUid!==101001)throw Error('Main chapter navigation broke');
  await st.loadEpisode(116003001);
  const expected=st.catalog.chapters.find(c=>c.uid===116003).episodes.find(e=>e.uid===116003001).title;
  if(st.player.episode.chapterUid!==116003||st.player.episode.title!==expected)throw Error('Preview metadata used another chapter');
  st.tick(1);
  return {lines,crossChapterReload:true,ended:true,title:st.player.episode.title};
 });
 await page.screenshot({path:'output/butter-preview-final.png'});
 return result;
}
