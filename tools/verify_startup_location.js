// playwright-cli -s=startup-location-fix run-code --filename tools/verify_startup_location.js
async(page)=>{
  const results=[],errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const assert=(condition,message)=>{if(!condition)throw Error(message);};
  const ready=async()=>{
    await page.waitForFunction(()=>window.storyteller||document.querySelector('.loading')?.textContent?.startsWith('载入失败'),{},{timeout:60000});
    const state=await page.evaluate(()=>({ready:!!window.storyteller,hidden:document.querySelector('.loading').hidden,status:document.querySelector('.loading').textContent,event:window.storyteller?.snapshot().event?.Uid,url:location.href,episode:window.storyteller?.player.episode.uid}));
    assert(state.ready&&state.hidden,'startup failed: '+JSON.stringify(state));
    return state;
  };
  const preserved=state=>{
    const url=new URL(state.url);
    assert(url.searchParams.has('manual')&&url.searchParams.get('name')==='Alice'&&url.hash==='#story','unrelated URL state lost');
    return url;
  };
  await page.goto('http://127.0.0.1:5174/?episode=101001002&event=1170&manual&name=Alice#story');
  let state=await ready(),url=preserved(state);
  assert(!url.searchParams.has('event'),'invalid event was not removed');
  const secondStart=state.event;
  results.push({case:'stale event on valid episode',...state});

  await page.goto('http://127.0.0.1:5174/?episode=101001001&event=1170&manual&name=Alice#story');
  state=await ready();url=preserved(state);
  assert(state.event===1170&&url.searchParams.get('event')==='1170','valid deep link lost');
  results.push({case:'valid deep link',...state});

  await page.evaluate(async()=>{await storyteller.loadEpisode(101001002);});
  state=await ready();url=preserved(state);
  assert(state.episode===101001002&&state.event===secondStart&&!url.searchParams.has('event'),'episode switch retained stale event');
  results.push({case:'switch episode',...state});
  await page.reload();state=await ready();
  assert(state.episode===101001002&&state.event===secondStart,'refresh after switch failed');
  results.push({case:'refresh after switch',...state});

  await page.goto('http://127.0.0.1:5174/?episode=101001001&event=1170&manual&name=Alice#story');
  await ready();
  await page.evaluate(async()=>{await storyteller.loadEpisode(storyteller.player.episode.uid);});
  state=await ready();url=preserved(state);
  assert(state.event!==1170&&!url.searchParams.has('event'),'restart retained deep link');
  const firstStart=state.event;
  results.push({case:'restart',...state});
  await page.reload();state=await ready();
  assert(state.event===firstStart,'refresh after restart returned to deep link');
  results.push({case:'refresh after restart',...state});
  assert(errors.length===0,'page errors: '+JSON.stringify(errors));
  return {results,pageErrors:errors};
}
