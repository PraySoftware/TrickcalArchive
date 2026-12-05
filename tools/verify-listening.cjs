async (page) => {
 const assert=(v,m)=>{if(!v)throw Error(m);};const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setViewportSize({width:1440,height:900});await page.goto('http://127.0.0.1:5180');
 await page.evaluate(()=>localStorage.clear());await page.reload();
 await page.waitForFunction(()=>window.audioPlayer&&!window.audioPlayer.engine.snapshot().loading);
 assert(await page.locator('.brand').count()===0,'Brand block still visible');
 await page.getByRole('button',{name:'收藏歌单',exact:true}).click();
 await page.getByRole('textbox',{name:'新歌单名称',exact:true}).fill('夜间收藏');
 await page.getByRole('button',{name:'新建歌单',exact:true}).click();
 await page.getByRole('button',{name:'重命名歌单 夜间收藏',exact:true}).click();
 await page.getByRole('textbox',{name:'修改歌单名称',exact:true}).fill('晚安歌单');
 await page.getByRole('button',{name:'保存歌单名称',exact:true}).click();
 await page.getByRole('button',{name:'关闭歌单窗口',exact:true}).click();
 for(const title of ['大厅','深渊 白昼','Arcade']){
  await page.getByRole('button',{name:`加入歌单 ${title}`,exact:true}).click();
  await page.getByRole('button',{name:'晚安歌单',exact:true}).click();
  await page.getByRole('button',{name:'完成',exact:true}).click();
 }
 await page.getByRole('button',{name:'收藏 大厅',exact:true}).click();
 await page.getByRole('button',{name:'循环次数',exact:true}).click();
 await page.getByLabel('播放指定轮数后换曲',{exact:true}).check();
 await page.getByRole('spinbutton',{name:'播放轮数',exact:true}).fill('3');
 await page.getByRole('button',{name:'保存',exact:true}).click();
 assert(await page.evaluate(()=>window.audioPlayer.engine.snapshot().repeatCount===3),'Per-track count not applied');
 await page.getByRole('button',{name:'切换场景',exact:true}).click();
 await page.getByRole('switch',{name:'背景辉光',exact:true}).click();
 await page.getByRole('button',{name:'关闭场景选择',exact:true}).click();
 assert(await page.locator('.background-glow').count()===0,'Bloom did not turn off');
 await page.reload();await page.waitForFunction(()=>window.audioPlayer&&!window.audioPlayer.engine.snapshot().loading);
 assert(await page.evaluate(()=>window.audioPlayer.engine.snapshot().repeatCount===3),'Repeat count lost on reload');
 assert(await page.locator('.background-glow').count()===0,'Bloom off not persisted');
 await page.getByRole('button',{name:'取消收藏 大厅',exact:true}).isVisible();
 await page.getByRole('button',{name:'收藏歌单',exact:true}).click();
 await page.getByRole('button',{name:'播放歌单 晚安歌单',exact:true}).click();
 await page.waitForFunction(()=>window.audioPlayer.engine.snapshot().playing);
 assert(await page.locator('.track-row').count()===3,'Playlist tracks lost on reload');
 await page.getByRole('button',{name:'随机播放',exact:true}).click();
 const ids=[await page.evaluate(()=>window.audioPlayer.engine.snapshot().track.id)];
 for(let i=0;i<2;i++){await page.getByRole('button',{name:'下一首',exact:true}).click();await page.waitForFunction(()=>window.audioPlayer.engine.snapshot().playing&&!window.audioPlayer.engine.snapshot().loading);ids.push(await page.evaluate(()=>window.audioPlayer.engine.snapshot().track.id));}
 assert(new Set(ids).size===3,'Shuffle repeated before all playlist tracks');
 await page.getByRole('button',{name:'上一首',exact:true}).click();
 await page.waitForFunction(id=>window.audioPlayer.engine.snapshot().track.id===id&&!window.audioPlayer.engine.snapshot().loading,ids[1]);
 await page.getByRole('button',{name:'下一首',exact:true}).click();
 await page.waitForFunction(id=>window.audioPlayer.engine.snapshot().track.id===id&&!window.audioPlayer.engine.snapshot().loading,ids[2]);
 await page.screenshot({path:'output/playwright/listening-playlist.png'});
 await page.reload();await page.waitForFunction(()=>window.audioPlayer&&!window.audioPlayer.engine.snapshot().loading);
 assert(await page.getByRole('button',{name:'随机播放',exact:true}).getAttribute('aria-pressed')==='true','Shuffle preference lost');
 assert(await page.locator('.track-row').count()===3,'Active playlist lost');
 await page.getByRole('button',{name:'播放',exact:true}).click();
 // Exact audio-clock deadline for three short AB passes on the real decoded buffer.
 const finite=await page.evaluate(async()=>{
  const e=window.audioPlayer.engine;e.pause();e.setLoop('ab');e.setRange(.2,.4);e.setRepeatCount(3);e.seek(.2);await e.play();
  const player=e.player,source=[...player._activeSources][0];
  const duration=source._stopTime-source._startTime;
  await new Promise(r=>setTimeout(r,260));const same=player===e.player;const round=e.round();
  e.pause();const completed=e.completed;const remaining=(3-completed)*.2-(e.offset-.2);
  await new Promise(r=>setTimeout(r,130));await e.play();const nextSource=[...e.player._activeSources][0];
  return {duration,same,round,completed,remaining,resumeDuration:nextSource._stopTime-nextSource._startTime,before:e.snapshot().track.id};
 });
 assert(Math.abs(finite.duration-.6)<1e-6&&finite.same,'Finite loops recreated source or scheduled wrong duration');
 assert(finite.completed===1&&Math.abs(finite.remaining-finite.resumeDuration)<1e-6,'Pause lost loop budget');
 await page.waitForFunction(id=>window.audioPlayer.engine.snapshot().track.id!==id&&!window.audioPlayer.engine.snapshot().loading,finite.before);
 assert(ids.includes(await page.evaluate(()=>window.audioPlayer.engine.snapshot().track.id)),'Auto-next escaped playlist');
 await page.getByRole('button',{name:'加入歌单 大厅',exact:true}).click();
 await page.getByRole('button',{name:'晚安歌单',exact:true}).click();
 await page.getByRole('button',{name:'完成',exact:true}).click();
 assert(await page.locator('.track-row').count()===2,'Remove from playlist failed');
 await page.getByRole('button',{name:'收藏歌单',exact:true}).click();
 await page.getByRole('button',{name:'删除歌单 晚安歌单',exact:true}).click();
 await page.getByRole('button',{name:'删除',exact:true}).click();
 await page.getByRole('button',{name:'关闭歌单窗口',exact:true}).click();
 assert(await page.locator('.track-row').count()===328,'Deleted active playlist did not return to library');
 await page.getByRole('button',{name:'切换场景',exact:true}).click();await page.getByRole('switch',{name:'背景辉光',exact:true}).click();await page.getByRole('button',{name:'关闭场景选择',exact:true}).click();
 await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'曲库',exact:true}).click();await page.screenshot({path:'output/playwright/listening-mobile.png'});
 assert(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),'Mobile horizontal overflow');
 await page.evaluate(()=>window.audioPlayer.engine.pause());
 assert(!errors.length,errors.join('\n'));
 return {playlistCRUD:'passed',persistence:'passed',shuffle:ids,finite,bloom:'passed',errors};
}
