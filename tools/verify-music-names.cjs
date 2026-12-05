async (page) => {
 await page.goto('http://127.0.0.1:5180');
 await page.waitForFunction(()=>window.audioPlayer&&!window.audioPlayer.engine.snapshot().loading);
 await page.getByRole('textbox',{name:'搜索音乐',exact:true}).fill('再来一点嘟嘟脸');
 if(await page.locator('.track-row').count()!==1)throw Error('Official-title search failed');
 await page.getByRole('button',{name:'播放 再来一点嘟嘟脸',exact:true}).click();
 await page.waitForFunction(()=>window.audioPlayer.engine.snapshot().track.id==='BGM_TitleGL'&&!window.audioPlayer.engine.snapshot().loading);
 if(await page.locator('.now-playing h2').textContent()!=='再来一点嘟嘟脸')throw Error('Official title not displayed');
 if(await page.locator('.source-name').textContent()!=='BGM_TitleGL.wav')throw Error('Original filename lost');
 await page.getByRole('textbox',{name:'搜索音乐',exact:true}).fill('BGM_ThemeTigMG_Lobby');
 if(await page.locator('.track-row').count()!==1)throw Error('Original sound-key search failed');
 if(!(await page.locator('.track-row').textContent()).includes('平衡之旅'))throw Error('Second record mapping wrong');
 await page.evaluate(()=>window.audioPlayer.engine.pause());
 return {officialNames:await page.evaluate(()=>window.audioPlayer.library.counts.officialNames),officialTitleSearch:'passed',filenameSearch:'passed'};
}
