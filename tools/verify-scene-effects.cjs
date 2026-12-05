async (page) => {
 const assert=(v,m)=>{if(!v)throw Error(m);};
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setViewportSize({width:1440,height:900});
 await page.goto('http://127.0.0.1:5180/');
 await page.waitForSelector('.scene-effects[data-frame]');
 const scenes=[['面包房的午后','bakery'],['月光森林','forest'],['仙灵王国','kingdom'],['钻石宫殿','palace']];
 const results=[];
 for(const [name,theme] of scenes){
  await page.getByRole('button',{name:'切换场景',exact:true}).click();
  await page.getByRole('button',{name,exact:true}).click();
  await page.getByRole('button',{name:'关闭场景选择',exact:true}).click();
  await page.waitForSelector(`.scene-effects[data-theme=${theme}][data-frame]`);
  const before=Number(await page.locator('.scene-effects').getAttribute('data-frame'));
  await page.waitForTimeout(700);
  const after=Number(await page.locator('.scene-effects').getAttribute('data-frame'));
  assert(after>before+8,`${theme} was static`);
  assert(await page.locator('.scene-effects').count()===1,'Old canvases retained');
  const clear=await page.evaluate(()=>{
   const c=document.querySelector('.scene-effects'),box=document.querySelector('.player-panel').getBoundingClientRect(),rect=c.getBoundingClientRect();
   return c.getContext('2d').getImageData(Math.floor((box.x+30-rect.x)*c.width/rect.width),Math.floor((box.y+30-rect.y)*c.height/rect.height),1,1).data[3]===0;
  });
  assert(clear,'Scene effects painted inside player controls');
  await page.screenshot({path:`output/playwright/ambient-${theme}.png`});
  results.push({theme,frames:after-before});
 }
 await page.getByRole('button',{name:'切换场景',exact:true}).click();
 await page.getByRole('switch',{name:'场景特效',exact:true}).click();
 assert(await page.locator('.scene-effects').count()===0,'Disabled effect still exists');
 await page.getByRole('button',{name:'关闭场景选择',exact:true}).click();
 await page.reload();
 await page.waitForSelector('.player-panel');
 assert(await page.locator('.scene-effects').count()===0,'Off preference not persisted');
 await page.getByRole('button',{name:'切换场景',exact:true}).click();
 await page.getByRole('button',{name:'月光森林',exact:true}).click();
 await page.getByRole('switch',{name:'场景特效',exact:true}).click();
 await page.getByRole('button',{name:'关闭场景选择',exact:true}).click();
 await page.waitForSelector('.scene-effects[data-frame]');
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.waitForTimeout(100);
 const a=await page.locator('.scene-effects').getAttribute('data-frame');
 await page.waitForTimeout(200);
 assert(a===await page.locator('.scene-effects').getAttribute('data-frame'),'Reduced motion still animates');
 await page.emulateMedia({reducedMotion:'no-preference'});
 await page.waitForTimeout(150);
 assert(a!==await page.locator('.scene-effects').getAttribute('data-frame'),'Motion did not resume');
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'曲库',exact:true}).click();
 await page.screenshot({path:'output/playwright/ambient-mobile.png'});
 assert(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),'Mobile overflow');
 await page.getByRole('button',{name:'播放',exact:true}).click();
 await page.waitForFunction(()=>window.audioPlayer.engine.snapshot().playing);
 await page.getByRole('button',{name:'暂停',exact:true}).click();
 assert(errors.length===0,errors.join('\n'));
 return {scenes:results,reducedMotion:'passed',togglePersistence:'passed',playback:'passed',errors};
}
