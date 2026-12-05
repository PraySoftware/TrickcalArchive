async page=>{
 await page.setViewportSize({width:1280,height:720});
 const errors=[],requests=[];page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>requests.push(new URL(r.url()).pathname));
 await page.goto('http://127.0.0.1:5174/?episode=101001006&event=230');await page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible,null,{timeout:60000});
 const cdp=await page.context().newCDPSession(page);await cdp.send('Profiler.enable');await cdp.send('Profiler.start');
 const runs=[];
 for(let run=0;run<3;run++){
  const startRequests=requests.length;
  const metrics=await page.evaluate(async()=>{
   let last=performance.now(),maxGap=0,frames=0,finished=false;const gaps=[];
   const frame=now=>{const gap=now-last;if(frames&&gap>25)gaps.push(gap);maxGap=Math.max(maxGap,frames?gap:0);last=now;frames++;if(!finished)requestAnimationFrame(frame);};requestAnimationFrame(frame);
   await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
   const start=performance.now();storyteller.scene.action('settings');const synchronous=performance.now()-start;
   while(!storyteller.popups.current)await new Promise(r=>setTimeout(r,0));
   await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const firstPaint=performance.now()-start;
   while(storyteller.popups.model.costumes?.status!=='ready')await new Promise(r=>setTimeout(r,10));
   await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));finished=true;
   for(const scroll of storyteller.popups.scrolls){const rect=storyteller.popups.current.getRect(scroll.path+'/Content');if(rect&&Math.abs(scroll.contentHeight-rect.height)>.01)throw Error('Scroll measured before final settings layout');}
   return {synchronous,firstPaint,ready:performance.now()-start,maxGap,gaps,frames};
  });
  runs.push({run,...metrics,requests:requests.slice(startRequests)});
  await page.evaluate(()=>{storyteller.popups.requestEscape();});await page.waitForTimeout(80);
 }
 const {profile}=await cdp.send('Profiler.stop');await cdp.detach();
 const byId=new Map(profile.nodes.map(n=>[n.id,n])),totals=new Map();
 for(let i=0;i<profile.samples.length;i++){const n=byId.get(profile.samples[i]),k=n.callFrame.functionName+' '+n.callFrame.url.split('/').slice(-2).join('/');totals.set(k,(totals.get(k)||0)+profile.timeDeltas[i]/1000);}
 const top=[...totals].sort((a,b)=>b[1]-a[1]).slice(0,18);
 // Use the median for repeatable construction cost, with a separate worst-frame ceiling.
 // One GC/driver spike must not hide a consistent multi-second freeze or make the benchmark flaky.
 const gaps=runs.map(r=>r.maxGap).sort((a,b)=>a-b),medianBlocking=gaps[Math.floor(gaps.length/2)],maxBlocking=gaps.at(-1);
 const result={runs,medianBlocking,maxBlocking,top,errors};
 await page.evaluate(result=>window.settingsPerf=result,result);
 if(medianBlocking>150||maxBlocking>300||errors.length)throw Error('Settings blocks the page '+JSON.stringify(result));
 return result;
}
