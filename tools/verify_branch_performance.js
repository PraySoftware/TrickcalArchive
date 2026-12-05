async page => {
  const config=await page.evaluate(()=>window.branchCase??{});
  await page.setViewportSize(config.viewport??{width:1280,height:720});
  await page.goto(`http://127.0.0.1:5174/?episode=${config.episode??101001008}&event=${config.event??110}`);
  await page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible,null,{timeout:90000});
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');await cdp.send('Profiler.start');
  const result=await page.evaluate(async()=>{
    const st=storyteller;
    async function sample(ms){
      const start=performance.now(),gaps=[];let last;
      await new Promise(done=>{function frame(now){if(last!==undefined)gaps.push(now-last);last=now;if(performance.now()-start<ms)requestAnimationFrame(frame);else done();}requestAnimationFrame(frame);});
      const sorted=[...gaps].sort((a,b)=>a-b);
      return {frames:gaps.length,mean:gaps.reduce((a,b)=>a+b,0)/gaps.length,p95:sorted[Math.floor(sorted.length*.95)],max:sorted.at(-1)};
    }
    st.player.setPaused(true);
    const baseline=await sample(1200);st.player.setPaused(false);
    const count=st.snapshot().choices.length;
    const start=performance.now();st.player.advance();st.player.advance();
    const synchronous=performance.now()-start;
    while(st.popups.branchViews.length!==count){if(performance.now()-start>10000)throw Error('Choice failed to appear');await new Promise(r=>setTimeout(r,0));}
    const ready=performance.now()-start;
    const choice=await sample(2200),views=st.popups.branchViews.length;
    const ticks=[];
    st.setManual(true);
    for(let i=0;i<12;i++){const t=performance.now();st.popups.tick(1/60);ticks.push(performance.now()-t);}
    st.setManual(false);
    const tickMean=ticks.reduce((a,b)=>a+b,0)/ticks.length;
    return {event:st.snapshot().event.Uid,phase:st.snapshot().phase,baseline,choice,synchronous,ready,tickMean,ticks,views};
  });
  const {profile}=await cdp.send('Profiler.stop');await cdp.detach();
  const nodes=new Map(profile.nodes.map(n=>[n.id,n])),totals=new Map();
  for(let i=0;i<profile.samples.length;i++){const n=nodes.get(profile.samples[i]),key=n.callFrame.functionName+' '+n.callFrame.url.split('/').slice(-2).join('/');totals.set(key,(totals.get(key)||0)+profile.timeDeltas[i]/1000);}
  result.top=[...totals].sort((a,b)=>b[1]-a[1]).slice(0,14);
  await page.evaluate(result=>window.branchPerf=result,result);
  if(result.tickMean>8||result.choice.mean>Math.max(30,result.baseline.mean*1.8)||result.ready>400)throw Error('Branch performance regression '+JSON.stringify(result));
  return result;
}
