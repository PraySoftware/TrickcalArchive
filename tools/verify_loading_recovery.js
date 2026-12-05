async page=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.addInitScript(()=>localStorage.removeItem('storyteller.languages.v1'));
 await page.route('**/data/loading-screen.json',route=>route.abort());
 await page.goto('http://127.0.0.1:5174/?episode=101001001&event=100&manual');
 await page.waitForFunction(()=>window.storyLoading?.snapshot().phase==='error');
 await page.keyboard.press('Escape');await page.keyboard.press('Enter');
 await page.unroute('**/data/loading-screen.json');await page.getByRole('button',{name:'重试',exact:true}).click();
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible,null,{timeout:60000});
 const recovered=await page.evaluate(()=>({diagnostics:storyLoading.snapshot().diagnostics,geometry:storyLoading.geometry(),event:storyteller.snapshot().event.Uid}));
 if(!recovered.geometry.fill||recovered.diagnostics.length||recovered.event!==100)throw Error('Loader bootstrap retry failed '+JSON.stringify(recovered));
 // A source image failure may be caught by generic PrefabView; the loader must
 // still reject the incomplete native page and retry the image on the next try.
 await page.route('**/media/loading/Loading_Default_Circle.png',route=>route.abort());
 await page.reload();await page.waitForFunction(()=>storyLoading.snapshot().phase==='error',null,{timeout:60000});
 await page.unroute('**/media/loading/Loading_Default_Circle.png');await page.getByRole('button',{name:'重试',exact:true}).click();
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible,null,{timeout:60000});
 // Reach every source event in the first episode; all resource URLs requested
 // during seek must already belong to the prepared inventory.
 const requests=[];const listener=request=>{const p=new URL(request.url()).pathname;if(/^\/(media|data)\//.test(p))requests.push(decodeURI(p));};page.on('request',listener);
 const uids=await page.evaluate(()=>Object.keys(storyteller.player.episode.events).map(Number));
 for(const uid of uids)await page.evaluate(async uid=>{storyteller.player.seek(uid);await storyteller.scene.whenReady();},uid);
 page.off('request',listener);
 const prepared=await page.evaluate(()=>storyLoading.preparedFiles),missing=[...new Set(requests)].filter(url=>!prepared.includes(url));
 if(missing.length)throw Error('Resources absent from prepared inventory: '+missing.join(', '));
 // Cached language switches do not reopen the loader; a newer request still
 // prevents an earlier dictionary promise from committing partially.
 await page.evaluate(async()=>{await Promise.all([storyteller.changeLanguage({kind:'ui',value:'ja'}),storyteller.changeLanguage({kind:'voice',value:'jpn'})]);});
 await page.waitForFunction(()=>!storyLoading.snapshot().visible&&storyteller.diagnostics().languages.voice==='jpn',null,{timeout:60000});
 const transaction=await page.evaluate(()=>({languages:storyteller.diagnostics().languages,settings:storyteller.scene.options.manifest.strings.Dialogue_Setting_Popup}));
 if(transaction.languages.ui!=='zh-CN'||transaction.settings!=='回放设置')throw Error('Partially committed replaced locale '+JSON.stringify(transaction));
 if(errors.length)throw Error(errors.join('\n'));
 return {bootstrapRetry:true,sourceImageRetry:true,recovered,eventCount:uids.length,eventRequests:requests.length,missing,transaction,errors};
}
