async page=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.setViewportSize({width:1704,height:1136});
 await page.goto('http://127.0.0.1:5174/?episode=101001001&manual&event=100');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);await page.evaluate(()=>storyteller.scene.whenReady());
 await page.evaluate(()=>localStorage.removeItem('storyteller.languages.v1'));await page.reload();await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);
 const r='PopupDialogueSetting',lang=r+'/ContentsGroup/LanguageOptionGroup';
 const click=async path=>{const p=await page.evaluate(path=>{const s=storyteller;s.app.render();const n=s.popups.getNode(path)??s.scene.controls.getNode(path),rect=s.popups.current?.getRect(path);if(!n)throw Error('Missing '+path);return rect?n.toGlobal({x:rect.width/2,y:rect.height/2}):n.getBounds();},path);await page.mouse.click(p.x,p.y);};
 const open=async()=>{await page.evaluate(()=>storyteller.scene.action('settings'));await page.waitForFunction(()=>storyteller.popups.current);await page.evaluate(()=>{for(let i=0;i<65;i++)storyteller.tick(.01);});await click(r+'/TabGroup/LanguageOptionButton');};
 await open();
 const before=await page.evaluate(()=>({uid:storyteller.snapshot().event.Uid,epoch:storyteller.snapshot().epoch,elapsed:storyteller.snapshot().elapsed}));
 await click(lang+'/ui/ChangeBtn2');await page.waitForFunction(()=>storyteller.diagnostics().languages.ui==='en');
 await click(lang+'/story/ChangeBtn3');await page.waitForFunction(()=>storyteller.diagnostics().languages.story==='ja');
 await click(lang+'/voice/ChangeBtn1');await page.waitForFunction(()=>storyteller.diagnostics().languages.voice==='jpn');
 const mixed=await page.evaluate(({r,lang})=>{const s=storyteller,p=s.popups,v=p.current;return {preferences:s.diagnostics().languages,uid:s.snapshot().event.Uid,epoch:s.snapshot().epoch,elapsed:s.snapshot().elapsed,text:s.snapshot().text,title:v.entries.get(r+'/HeaderGroup/PopupName').rawText,languageVisible:v.getNode(lang).visible,storyFonts:s.scene.body.library.source.fallbackOrder,uiFonts:v.tmpLibrary.source.fallbackOrder,voice:s.scene.audio.voice?.src,diagnostics:p.getDiagnostics()};},{r,lang});
 if(mixed.uid!==before.uid||mixed.epoch!==before.epoch||mixed.elapsed!==before.elapsed||mixed.title!=='Playback settings'||!mixed.languageVisible)throw Error('State changed '+JSON.stringify({before,mixed}));
 await page.screenshot({path:'output/languages-mixed.png'});
 // Reload uses the saved independent preferences and translated resources at boot.
 await page.reload();await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);
 const persisted=await page.evaluate(()=>({preferences:storyteller.diagnostics().languages,text:storyteller.snapshot().text,voice:storyteller.scene.audio.voice?.src}));
 if(JSON.stringify(persisted.preferences)!==JSON.stringify(mixed.preferences)||persisted.text!==mixed.text||!persisted.voice.includes('/jpn/'))throw Error('Persistence failed '+JSON.stringify(persisted));
 await open();
 // Failed language download leaves the existing story intact and exposes a retry hint.
 await page.route('**/data/locales/zh-TW.json',route=>route.abort());await click(lang+'/story/ChangeBtn1');
 await page.waitForFunction(()=>storyteller.popups.current.entries.get('PopupDialogueSetting/ContentsGroup/LanguageOptionGroup/Hint').rawText.includes('Could not load'));
 if(await page.evaluate(()=>storyteller.diagnostics().languages.story)!=='ja')throw Error('Failed selection was committed');
 await page.unroute('**/data/locales/zh-TW.json');await click(lang+'/story/ChangeBtn1');await page.waitForFunction(()=>storyteller.diagnostics().languages.story==='zh-TW');
 // All interface locales preserve the selected language page and fit the source window.
 const variants=[];
 for(const [index,locale]of [[0,'zh-CN'],[1,'zh-TW'],[3,'ja'],[2,'en']]){
   await click(lang+'/ui/ChangeBtn'+index);await page.waitForFunction(locale=>storyteller.diagnostics().languages.ui===locale,locale);
   for(const size of [{width:1704,height:1136},{width:1600,height:768},{width:1280,height:720}]){
     await page.setViewportSize(size);await page.waitForTimeout(80);
     const check=await page.evaluate(({lang,r})=>{const s=storyteller,v=s.popups.current;return{window:v.getNode(r).getBounds(),screen:{width:s.app.screen.width,height:s.app.screen.height},title:v.entries.get(r+'/HeaderGroup/PopupName').rawText,buttons:['ui','story','voice'].map(kind=>{const count=kind==='voice'?2:4;return Array.from({length:count},(_,i)=>v.getNode(lang+'/'+kind+'/ChangeBtn'+i).getBounds());}),diagnostics:v.getDiagnostics()};},{lang,r});
     for(const row of check.buttons){for(const b of row)if(b.x<0||b.y<0||b.x+b.width>check.screen.width+1||b.y+b.height>check.screen.height+1)throw Error('Clipped language option '+JSON.stringify(check));for(let i=1;i<row.length;i++)if(row[i].x<row[i-1].x+row[i-1].width-1)throw Error('Overlapping options');}
     if(check.diagnostics.some(d=>d.code?.includes('missing')||d.kind?.includes('missing')))throw Error('Font/control missing '+JSON.stringify(check.diagnostics));
     variants.push({locale,size,title:check.title});
   }
 }
 // Switching the single voice channel pauses each previous Audio instance, preserves BGM.
 await page.evaluate(()=>{const s=storyteller;window.languageAudioProbe={old:s.scene.audio.voice,bgm:s.scene.audio.bgm};});
 await click(lang+'/voice/ChangeBtn0');await page.waitForFunction(()=>storyteller.diagnostics().languages.voice==='kor');
 const audio=await page.evaluate(()=>{const s=storyteller,old=window.languageAudioProbe;return{oldPaused:old.old.paused,sameBgm:old.bgm===s.scene.audio.bgm,source:s.scene.audio.voice.src};});
 if(!audio.oldPaused||!audio.sameBgm||audio.source.includes('/jpn/'))throw Error('Voice channel overlap '+JSON.stringify(audio));
 await click(lang+'/story/ChangeBtn0');await page.waitForFunction(()=>storyteller.diagnostics().languages.story==='zh-CN');
 await click(lang+'/ui/ChangeBtn0');await page.waitForFunction(()=>storyteller.diagnostics().languages.ui==='zh-CN');
 await page.screenshot({path:'output/languages-chinese.png'});
 // Return to an English story, keep the interface Chinese, and inspect real displayed body/history.
 await click(lang+'/story/ChangeBtn2');await page.waitForFunction(()=>storyteller.diagnostics().languages.story==='en');
 await click(r+'/HeaderGroup/CloseButton');
 const displayed=await page.evaluate(()=>({text:storyteller.snapshot().text,body:storyteller.scene.body.layout?.lines,diagnostics:storyteller.diagnostics().ui}));
 await page.screenshot({path:'output/languages-english-story.png'});
 if(errors.length)throw Error(errors.join('\n'));
 return {before,mixed:{...mixed,diagnostics:undefined},persisted,variants,audio,displayed,errors};
}
