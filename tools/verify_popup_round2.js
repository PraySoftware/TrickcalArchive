// Playwright CLI: -s=popup-round2 run-code --filename tools/verify_popup_round2.js
// Uses a separate browser session and the real exported prefabs, sprites and TMP fonts.
async (page) => {
  // Isolate this acceptance run from other agents' Vite HMR reload messages.
  await page.routeWebSocket(/127\.0\.0\.1:5174/, () => {});
  await page.goto('http://127.0.0.1:5174/?manual');
  await page.waitForFunction(() => !!window.storyteller);
  const results = [];
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  for (const [width, height] of [[1280,720],[1280,800],[1024,768]]) {
    await page.setViewportSize({width,height});
    await page.waitForTimeout(100);
    for (const name of ['skip','end','next','settings','settings-sound','settings-mode','history','choices']) {
      const result = await page.evaluate(async ({name,width,height}) => {
        const s = window.storyteller;
        const strings = await fetch('/data/locales/zh-CN.json').then(r=>r.json());
        const model = {
          episodeTitle: strings.Main_Ch01Ep01_Title,
          episodeLabel:'章节1 - 片段2',chapterTitle:strings.Main_Ch01_Title,chapterLabel:'章节1',
          chapterNumber:'1', summary: strings.Main_Ch01Ep01_Summary,
          episodeCard:{title:strings.Main_Ch01Ep01_Title,number:2,displayState:'opened-no-reward'},
          hasNext:name==='next',speed:1,changeSpeed:1,
          speedOptions:[{value:2/3,label:'慢'},{value:1,label:'普通'},{value:2,label:'快'}],
          changeSpeedOptions:[{value:2,label:'很慢'},{value:1.5,label:'慢'},{value:1,label:'普通'},{value:.5,label:'快'},{value:.1,label:'很快'}],
          history:Array.from({length:5},(_,i)=>({uid:100+i,sender:i%2?'尼尔':'埃尔芬',text:'仙灵王国因为食物短缺爆发了动荡。我要帮助她们收复王国。'})),
          choices:[{slot:1,text:'帮助埃尔芬和尼尔收复王国。'},{slot:3,text:'先停下来看看。'}]
        };
        s.setManual(true);
        await s.popups.show(name.startsWith('settings')?'settings':name,model);
        for(let i=0;i<75;i++)s.tick(1/60);
        const texts=[];
        for(const view of [s.popups.current,...s.popups.extras]) {
          if(!view)continue;
          for(const [path,e] of view.entries) {
            if(!e.tmpText||!e.view.worldVisible||!e.rawText)continue;
            const layout=e.tmpText.layout, bounds=e.tmpText.getBounds();
            texts.push({path,text:e.rawText,width:e.width,height:e.height,
              lines:layout.lines.map(l=>l.text),measuredWidth:layout.measuredWidth,measuredHeight:layout.measuredHeight,
              bounds:{x:bounds.x,y:bounds.y,width:bounds.width,height:bounds.height},
              glyphCount:layout.glyphs.length,missing:layout.glyphs.filter(g=>g.missing).map(g=>g.text)});
          }
        }
        const title=texts.find(t=>t.path.endsWith('/EpisodeName/Text'));
        const card=s.popups.extras.find(v=>v.getNode('EpisodeSlot'));
        const digit=card?.entries.get('EpisodeSlot/Axis/NumberLayout/Number_Base0');
        return {name,width,height,texts,titleOneLine:!title||title.lines.length===1,
          cardPresent:!['end','next'].includes(name)||Boolean(card&&digit?.width>0&&digit?.height>0),
          summaryPresent:name!=='skip'||texts.some(t=>t.path.endsWith('/Content/Text')&&t.text===model.summary),
          diagnostics:s.popups.getDiagnostics().filter(d=>/failed|missing|unresolved/.test(d.kind))};
      },{name,width,height});
      if(name==='settings-sound'||name==='settings-mode') {
        const tab=name==='settings-sound'?'SoundOptionButton':'ModeOptionButton';
        const point=await page.evaluate(tab=>{
          const n=storyteller.popups.getNode('PopupDialogueSetting/TabGroup/'+tab), b=n.getBounds();
          return {x:b.x+b.width/2,y:b.y+b.height/2};
        },tab);
        await page.mouse.click(point.x,point.y);
        await page.evaluate(()=>storyteller.tick(.15));
        result.tab = tab;
        result.texts=await page.evaluate(()=>[...storyteller.popups.current.entries].filter(([path,e])=>e.tmpText&&e.view.worldVisible&&e.rawText).map(([path,e])=>{
          const l=e.tmpText.layout,b=e.tmpText.getBounds();return {path,text:e.rawText,width:e.width,height:e.height,lines:l.lines.map(l=>l.text),measuredWidth:l.measuredWidth,measuredHeight:l.measuredHeight,bounds:{x:b.x,y:b.y,width:b.width,height:b.height},glyphCount:l.glyphs.length,missing:l.glyphs.filter(g=>g.missing).map(g=>g.text)};
        }));
        if(name==='settings-mode')result.modeSelected=await page.evaluate(()=>[0,1].filter(i=>storyteller.popups.getNode('PopupDialogueSetting/ContentsGroup/ModeOptionGroup/EpisodeAnother/ModeBtn'+i+'/Select').visible));
        if(name==='settings-sound')result.clippedLabels=await page.evaluate(()=>{
          const view=storyteller.popups.current,path='PopupDialogueSetting/ContentsGroup/SoundOptionPanel/List/Viewport';
          const node=view.getNode(path),rect=view.getRect(path),left=node.toGlobal({x:0,y:0}),right=node.toGlobal({x:rect.width,y:rect.height});
          return [...view.entries].filter(([p,e])=>p.includes('/SoundOptionPanel/')&&p.endsWith('/Name/Text')&&e.view.worldVisible&&e.rawText).filter(([p,e])=>{
            const b=e.tmpText.getBounds();return b.y>=left.y&&b.y+b.height<=right.y&&(b.x<left.x-1||b.x+b.width>right.x+1);
          }).map(([p])=>p);
        });
      }
      await page.screenshot({path:`output/playwright/popup-round2-${name}-${width}x${height}.png`});
      results.push(result);
    }
  }
  await page.evaluate(report=>window.popupRound2Report=report,{results,errors});
  const failures=results.filter(r=>!r.titleOneLine||!r.summaryPresent||!r.cardPresent||r.diagnostics.length||r.clippedLabels?.length||(r.modeSelected&&r.modeSelected.length!==1)||r.texts.some(t=>t.missing.length||t.measuredWidth>t.width+1||t.measuredHeight>t.height+1));
  if(failures.length||errors.length)throw Error(JSON.stringify({failures:failures.map(r=>({name:r.name,width:r.width,height:r.height,titleOneLine:r.titleOneLine,summaryPresent:r.summaryPresent,clippedLabels:r.clippedLabels,modeSelected:r.modeSelected,diagnostics:r.diagnostics})),errors}));
  return {cases:results.length,errors,results};
}
