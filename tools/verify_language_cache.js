async page=>{
 const errors=[],bootRequests=[];page.on('pageerror',e=>errors.push(String(e)));
 page.on('request',request=>{const path=new URL(request.url()).pathname;if(/^\/(data|media)\//.test(path))bootRequests.push(decodeURI(path));});
 await page.addInitScript(()=>localStorage.removeItem('storyteller.languages.v1'));
 await page.goto('http://127.0.0.1:5174/?episode=101001001&event=100&manual');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible,null,{timeout:60000});
 const initial=await page.evaluate(()=>({files:storyLoading.preparedFiles,languages:storyteller.diagnostics().languages}));
 for(const locale of ['zh-CN','zh-TW','en','ja']){
  const file='/data/locales/'+locale+'.json';
  if(!initial.files.includes(file)||!bootRequests.includes(file))throw Error('Locale not preloaded: '+file);
 }
 if(!initial.files.some(p=>p.includes('/audio/jpn/'))||!initial.files.some(p=>p.startsWith('/media/audio/_selective_')))throw Error('Both voices not prepared');
 if(initial.languages.voice!=='kor'||initial.languages.story!=='zh-CN'||initial.languages.ui!=='zh-CN')throw Error('Preload changed selected languages');
 const before=await page.evaluate(()=>{window.cacheBgm=storyteller.scene.audio.bgm;const s=storyteller.snapshot();return {uid:s.event.Uid,epoch:s.epoch,elapsed:s.elapsed,history:s.history};});
 const requests=[],switches=[];page.on('request',r=>{const p=new URL(r.url()).pathname;if(/^\/(data|media)\//.test(p))requests.push(p);});
 // Offline also excludes an unnoticed dependency on the HTTP/disk cache.
 await page.context().setOffline(true);
 for(const request of [
  {kind:'voice',value:'jpn'},{kind:'voice',value:'kor'},{kind:'voice',value:'jpn'},
  ...['zh-TW','ja','en','zh-CN'].map(value=>({kind:'story',value})),
  ...['zh-TW','ja','en','zh-CN'].map(value=>({kind:'ui',value}))
 ]){
  const result=await page.evaluate(async request=>{
   const oldVoice=storyteller.scene.audio.voice,pending=storyteller.changeLanguage(request);
   const loadingDuring=storyLoading.snapshot().visible;
   await pending;await storyteller.scene.whenReady();
   const s=storyteller.snapshot(),voice=storyteller.scene.audio.voice;
   return {request,loadingDuring,loadingAfter:storyLoading.snapshot().visible,languages:storyteller.diagnostics().languages,
    uid:s.event.Uid,epoch:s.epoch,elapsed:s.elapsed,history:s.history,oldVoicePaused:!oldVoice||oldVoice.paused,
    voiceSrc:voice?.src,bgmSame:cacheBgm===storyteller.scene.audio.bgm};
  },request);
  if(result.loadingDuring||result.loadingAfter||result.languages[request.kind]!==request.value||!result.oldVoicePaused||!result.bgmSame)throw Error('Warm language switch failed '+JSON.stringify(result));
  if(result.uid!==before.uid||result.epoch!==before.epoch||result.elapsed!==before.elapsed||JSON.stringify(result.history)!==JSON.stringify(before.history))throw Error('Switch changed playback position');
  if(!result.voiceSrc?.startsWith('blob:'))throw Error('Voice bypassed page cache '+result.voiceSrc);
  switches.push({...result,history:undefined});
 }
 // Two requests made together retain the existing transaction ownership rule.
 await page.evaluate(async()=>{await Promise.all([storyteller.changeLanguage({kind:'ui',value:'ja'}),storyteller.changeLanguage({kind:'voice',value:'kor'})]);});
 const latest=await page.evaluate(()=>storyteller.diagnostics().languages);
 if(latest.ui!=='zh-CN'||latest.voice!=='kor')throw Error('Superseded request committed '+JSON.stringify(latest));
 await page.context().setOffline(false);
 if(requests.length)throw Error('Warm switches requested files again: '+requests.join(', '));
 if(errors.length)throw Error(errors.join('\n'));
 return {preloadedLocales:4,preloadedFiles:initial.files.length,bothVoices:true,offlineSwitches:switches,latest,requests,errors};
}
