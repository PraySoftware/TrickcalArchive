async page=>{
 await page.setViewportSize({width:1704,height:1136});
 let release;const hold=new Promise(resolve=>release=resolve);
 await page.route('**/media/audio/**',async route=>{await hold;await route.continue();});
 await page.goto('http://127.0.0.1:5174/?episode=101001001&manual&event=100');
 await page.waitForFunction(()=>window.storyLoading?.snapshot().files.some(f=>f.includes('/audio/')));
 await page.waitForTimeout(1000);
 const status=await page.locator('.loading-files').evaluate(node=>{
  const phase=node.querySelector('.loading-phase'),file=node.querySelector('.loading-current-files'),style=getComputedStyle(node),font=getComputedStyle(file);
  return {phase:phase.textContent,file:file.textContent,title:file.title,background:style.backgroundColor,font:font.fontFamily,stroke:font.webkitTextStrokeWidth};
 });
 if(/[/%()]/.test(status.phase)||/[\\/:]/.test(status.file)||status.title!==status.file||status.background!=='rgba(0, 0, 0, 0)'||status.font.includes('monospace')||status.stroke==='0px')throw Error('Loading style mismatch '+JSON.stringify(status));
 const geometry=await page.evaluate(()=>storyLoading.geometry());if(geometry.footer.bottom>geometry.percent.y)throw Error('Status overlaps native percent');
 await page.screenshot({path:'output/playwright/loading-style.png'});
 release();await page.waitForFunction(()=>window.storyteller?.diagnostics().ready&&!storyLoading.snapshot().visible,null,{timeout:60000});
 await page.unroute('**/media/audio/**');
 // All dictionaries are boot dependencies now; fail one on a fresh page.
 await page.route('**/data/locales/en.json',route=>route.abort());await page.reload();await page.waitForFunction(()=>storyLoading.snapshot().phase==='error');
 const failed=await page.locator('.loading-current-files').textContent();if(failed!=='en.json')throw Error('Error exposes URI '+failed);
 await page.unroute('**/data/locales/en.json');await page.getByRole('button',{name:'重试',exact:true}).click();await page.waitForFunction(()=>!storyLoading.snapshot().visible);
 return {status,errorFile:failed,retry:true};
}
