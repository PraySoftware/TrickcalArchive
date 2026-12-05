// Independent Playwright CLI page; normal local player API and actual WebGL only.
async(page)=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.routeWebSocket(/127\.0\.0\.1:5174/,ws=>{const server=ws.connectToServer();server.onMessage(m=>{let type;try{type=JSON.parse(String(m)).type;}catch{}if(!['update','full-reload','prune'].includes(type))ws.send(m);});});
 await page.setViewportSize({width:1704,height:818});
 await page.goto('http://127.0.0.1:5174/?episode=101001001&manual');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);
 const cases=[];
 for(const [uid,seconds,x,y]of [[460,.4,-720,-50],[920,.5,200,-250],[1220,.75,300,-100],[1250,5.1,-250,-100]]){
  const result=await page.evaluate(async({uid,seconds,x,y})=>{
   const s=storyteller.scene,requests=[];
   const original=s.effects.options.onSound;s.effects.options.onSound=key=>{original?.(key);requests.push({key,loop:s.audio.effects.at(-1)?.loop});};
   await storyteller.seek(uid);await storyteller.scene.whenReady();
   if(uid===1250){for(let t=0;t<4.5-1e-9;t+=.05)storyteller.tick(Math.min(.05,4.5-t));if(s.effects.children[0].visible||requests.length)throw Error('Early delayed Idea');}
   const elapsed=uid===1250?4.5:0;for(let t=elapsed;t<seconds-1e-9;t+=.01)storyteller.tick(Math.min(.01,seconds-t));
   storyteller.player.completeText();storyteller.app.render();
   const n=s.effects.children[0];if(!n||n.x!==x||n.y!==y)throw Error('Native offset mismatch '+uid);
   const slots=n.skeleton.slots.filter(slot=>slot.attachment&&slot.color.a>0).map(slot=>slot.data.name);
   if(!slots.length)throw Error('Expected authored visible frame '+uid);
   const b=n.getBounds(),screen=storyteller.app.screen;
   if(![b.x,b.y,b.width,b.height].every(Number.isFinite)||b.x+b.width<=0||b.y+b.height<=0||b.x>=screen.width||b.y>=screen.height)throw Error('Effect outside viewport '+uid);
   const sound=requests;s.effects.options.onSound=original;
   if(sound.length!==1||sound.some(a=>a.loop))throw Error('Implicit SFX must start exactly once '+uid);
   return{uid,time:seconds,position:[n.x,n.y],animation:n.state.getCurrent(0).animation.name,slots,bounds:b,sound,diagnostics:s.effects.getDiagnostics()};
  },{uid,seconds,x,y});
  await page.screenshot({path:'output/playwright/emoticon-fixed-'+uid+'.png'});cases.push(result);
 }
 const audit=await page.evaluate(async()=>{
  const chapter=await fetch('/data/chapters/101001.json').then(r=>r.json());let count=0,events=0;
  const failures=[];
  for(const [ep,data]of Object.entries(chapter.episodes)){
   await storyteller.loadEpisode(Number(ep));await storyteller.scene.whenReady();
   for(const e of Object.values(data.events)){
    const expected=e.EmoticonUid.filter(n=>n>0).length;if(!expected)continue;
    await storyteller.seek(e.Uid);await storyteller.scene.whenReady();storyteller.app.render();
    const layer=storyteller.scene.effects;
    const loaded=layer.children.filter(n=>n.skeleton).length;
    if(loaded!==expected||layer.getDiagnostics().some(d=>/missing|failed/.test(d.code)))failures.push([ep,e.Uid,layer.getDiagnostics()]);
    count+=loaded;events++;
   }
  }
  return{events,count,failures};
 });
 if(audit.failures.length||errors.length)throw Error(JSON.stringify({audit,errors}));
 const result={cases,audit,errors};await page.evaluate(v=>window.emoticonVerification=v,result);return result;
}
