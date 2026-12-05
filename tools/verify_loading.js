async page=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.setViewportSize({width:1704,height:1136});
 await page.addInitScript(()=>localStorage.removeItem('storyteller.languages.v1'));
 let release;const hold=new Promise(resolve=>release=resolve);
 await page.route('**/media/audio/**',async route=>{await hold;await route.continue();});
 await page.goto('http://127.0.0.1:5174/?episode=101001001&event=100&manual');
 await page.waitForFunction(()=>window.storyLoading?.snapshot().phase==='resources'&&storyLoading.snapshot().files.some(p=>p.includes('/audio/')));
 await page.waitForTimeout(1100);
 const loading=await page.evaluate(()=>storyLoading.snapshot());
 if(!loading.visible||loading.progress>=1||!loading.files.length)throw Error('False loading state '+JSON.stringify(loading));
 const geometry=await page.evaluate(()=>storyLoading.geometry());
 if(Math.abs(geometry.fill.width/geometry.trackWidth-loading.progress)>.005||Math.abs(geometry.fill.x-geometry.trackLeft)>2)throw Error('False source slider geometry '+JSON.stringify({loading,geometry}));
 if(geometry.footer.bottom>geometry.percent.y)throw Error('Footer covers native percent '+JSON.stringify(geometry));
 await page.screenshot({path:'output/playwright/native-loading-resources.png'});
 release();await page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible,{timeout:60000});
 await page.unroute('**/media/audio/**');
 const initial=await page.evaluate(()=>({uid:storyteller.snapshot().event.Uid,files:storyLoading.preparedFiles.length,phase:storyLoading.snapshot().phase,diagnostics:storyLoading.snapshot().diagnostics}));
 if(initial.uid!==100||initial.files<100||initial.diagnostics.length)throw Error('Boot incomplete '+JSON.stringify(initial));
 const before=await page.evaluate(()=>{const s=storyteller;window.oldVoice=s.scene.audio.voice;return {uid:s.snapshot().event.Uid,epoch:s.snapshot().epoch,elapsed:s.snapshot().elapsed,bgm:s.scene.audio.bgm?.currentTime};});
 // Even with the server refusing the dictionary, a warm switch uses page cache.
 await page.route('**/data/locales/en.json',route=>route.abort());
 await page.evaluate(()=>{void storyteller.changeLanguage({kind:'story',value:'en'});});
 await page.waitForFunction(()=>storyteller.diagnostics().languages.story==='en'&&!storyLoading.snapshot().visible,{timeout:60000});
 await page.unroute('**/data/locales/en.json');
 const changed=await page.evaluate(()=>({uid:storyteller.snapshot().event.Uid,epoch:storyteller.snapshot().epoch,elapsed:storyteller.snapshot().elapsed,text:storyteller.snapshot().text}));
 if(changed.uid!==before.uid||changed.epoch!==before.epoch||changed.elapsed!==before.elapsed)throw Error('Language advanced replay '+JSON.stringify({before,changed}));
 for(const request of [{kind:'voice',value:'jpn'},{kind:'ui',value:'ja'}]){
  await page.evaluate(request=>{void storyteller.changeLanguage(request);},request);
  await page.waitForFunction(({kind,value})=>storyteller.diagnostics().languages[kind]===value&&!storyLoading.snapshot().visible,request,{timeout:60000});
 }
 const voice=await page.evaluate(()=>({src:storyteller.scene.audio.voice?.src,languages:storyteller.diagnostics().languages,prepared:storyLoading.preparedFiles}));
 if(!voice.src?.startsWith('blob:')||!voice.prepared.some(p=>p.includes('/jpn/')))throw Error('Voice not prepared '+JSON.stringify(voice.languages));
 // The native layout expands the logical canvas without stretching the character.
 const aspects=[];
 for(const size of [{width:1704,height:1136},{width:1280,height:720},{width:1600,height:768}]){
  await page.setViewportSize(size);await page.evaluate(()=>{void storyteller.loadEpisode(101001002);});
  await page.waitForFunction(()=>storyLoading.snapshot().visible);await page.screenshot({path:`output/playwright/native-loading-${size.width}.png`});
  await page.waitForFunction(()=>!storyLoading.snapshot().visible,{timeout:60000});
  aspects.push(await page.evaluate(()=>({size:{width:storyteller.app.screen.width,height:storyteller.app.screen.height},uid:storyteller.player.episode.uid,files:storyLoading.preparedFiles.length})));
 }
 if(errors.length)throw Error(errors.join('\n'));
 return {loading,geometry,initial,before,changed,languages:voice.languages,aspects,errors};
}
