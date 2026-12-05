async (page) => {
 await page.setViewportSize({width:1440,height:900});
 await page.goto('http://127.0.0.1:5180/?track=BGM_TowerBattle_Ingame');
 await page.waitForFunction(()=>window.audioPlayer&&!window.audioPlayer.engine.snapshot().loading);
 if(await page.locator('.track-meta,.scene-label').count())throw Error('Unwanted metadata remains');
 if(await page.locator('.brand').count())throw Error('Removed brand block returned');
 await page.getByRole('button',{name:'播放',exact:true}).click();
 await page.evaluate(()=>window.audioPlayer.engine.seek(3));
 await page.waitForTimeout(600);
 const bands=await page.evaluate(async()=>{const {spectrumBands}=await import('/src/spectrum.ts');const e=window.audioPlayer.engine;return [...spectrumBands(e.fft(),e.diagnostics().sampleRate)];});
 if(!bands.slice(48).some(x=>x>.1))throw Error('Rightmost bands still inactive');
 await page.screenshot({path:'output/playwright/spectrum-cleaned.png'});
 await page.evaluate(()=>window.audioPlayer.engine.pause());
 return {rightmostActiveBands:bands.slice(48).filter(x=>x>.1).length,bands:bands.length};
}
