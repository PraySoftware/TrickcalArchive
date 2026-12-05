async(page)=>{
 await page.setViewportSize({width:1704,height:1018});
 await page.goto('http://127.0.0.1:5174/?episode=101001001&manual&event=230');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);
 const result=await page.evaluate(()=>{
  const s=storyteller;for(let i=0;i<120;i++)s.tick(1/60);
  const controls=s.scene.controls.visible;s.scene.controls.visible=false;
  const views=[...s.scene.views.values()].map(v=>[v,v.visible]);for(const [v] of views)v.visible=false;
  const sample=()=>{s.app.render();const p=s.app.renderer.extract.pixels(),w=s.app.renderer.width,h=s.app.renderer.height;return [.05,.5,.95].flatMap(x=>[.1,.5,.9].map(y=>Array.from(p.slice((Math.floor(y*h)*w+Math.floor(x*w))*4,(Math.floor(y*h)*w+Math.floor(x*w))*4+4))));};
  s.scene.filters.visible=false;const before=sample();s.scene.filters.visible=true;const after=sample();
  for(let i=0;i<before.length;i++)for(let c=0;c<3;c++)if(Math.abs(after[i][c]-before[i][c]*.8)>3)throw Error('Filter leaves an uncovered viewport region '+JSON.stringify({i,before:before[i],after:after[i]}));
  for(const [v,visible] of views)v.visible=visible;s.scene.controls.visible=controls;s.app.render();
  const view=s.scene.views.get('FixText/AnimeText'),root='WindowDialogue/FixText/AnimeText/Text/NamePlate',plate=view.entries.get(root),label=view.entries.get(root+'/Text');
  if(plate.height!==84||label.height!==84)throw Error('Source nameplate height was replaced by guessed sizing');
  const padding=view.layout.components.find(c=>c.path===root&&c.className==='HorizontalLayoutGroup').data.m_Padding;
  if(Math.abs(plate.width-label.width-padding.m_Left-padding.m_Right)>.01)throw Error('Nameplate source layout padding missing');
  const frame=plate.image.getBounds(),glyph=label.tmpText.getBounds();
  if(glyph.x<frame.x||glyph.x+glyph.width>frame.x+frame.width||glyph.y<frame.y||glyph.y+glyph.height>frame.y+frame.height)throw Error('Player name escapes its source plate '+JSON.stringify({frame,glyph}));
  return {before,after,filterParentIsRoot:s.scene.filters.parent===s.scene.root,name:{plate:plate.width,height:plate.height,labelWidth:label.width,frame,glyph}};
 });
 await page.screenshot({path:'output/playwright/player-name-and-filter-fixed.png'});return result;
}
