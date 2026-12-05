// Original end-of-episode cue: localized text, source layout and viewport anchoring.
async page=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));const cases=[];
 for(const [type,root,label]of [[18,'StoryProduction_StoryNext','——下一章——'],[17,'StoryProduction_StoryEnd','——完——']]){
 for(const [width,height]of [[1704,1136],[1704,818],[900,1200]]){
  await page.setViewportSize({width,height});await page.goto('http://127.0.0.1:5174/?episode=101001001&event=1340&manual');
  await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);await page.evaluate(()=>storyteller.scene.whenReady());
  await page.evaluate(type=>storyteller.scene.transitions.enter({Transition:type}),type);
  const r=await page.evaluate(root=>{const s=storyteller,t=s.scene.transitions;t.tick(1);s.app.render();const v=t.view,text=v.entries.get(root+'/TextLayOut/LayOut/Text'),hero=v.getNode(root+'/TextLayOut/LayOut/Text/Hero/Image');return{text:text.rawText,glyphs:text.tmpText.layout.glyphs.length,textBounds:text.tmpText.getBounds(),heroBounds:hero.getBounds(),diagnostics:t.getDiagnostics(),visible:v.visible};},root);
  if(r.text!==label||r.glyphs<5)throw Error('Original ending label is missing '+JSON.stringify(r));
  if(r.textBounds.x<width*.6||r.textBounds.y<height*.7||r.textBounds.x+r.textBounds.width>width+1||r.heroBounds.x<width*.45||r.heroBounds.y+r.heroBounds.height>height+1)throw Error('StoryNext group is detached from source bottom-right anchor '+JSON.stringify({width,height,...r}));
  await page.screenshot({path:`output/playwright/story-next-${type}-${width}x${height}.png`});
  if(type===18&&width===1704&&height===1136){const x=Math.max(0,Math.floor(r.heroBounds.x-20)),y=Math.max(0,Math.floor(r.heroBounds.y-20));await page.screenshot({path:'output/playwright/story-next-cue-fixed.png',clip:{x,y,width:width-x,height:height-y}});}
  const idle=await page.evaluate(()=>{const t=storyteller.scene.transitions;t.tick(3);return{visible:t.view.visible,running:t.isRunning()};});
  if(!idle.visible||idle.running)throw Error('Completed StoryNext must retain source Idle until the next event '+JSON.stringify(idle));
  cases.push({type,width,height,...r,idle});
  await page.evaluate(type=>storyteller.scene.transitions.enter({Transition:type}),type);
  const fast=await page.evaluate(root=>{const t=storyteller.scene.transitions;t.tick(2);return{x:t.view.getNode(root+'/TextLayOut/LayOut/Text/Hero').x,alpha:t.view.getNode(root+'/TextLayOut/LayOut/Text/Hero/Image').alpha};},root);
  if(Math.abs(fast.x+50)>.001||fast.alpha!==1)throw Error('Large tick lost the Entry terminal pose '+JSON.stringify(fast));
  await page.evaluate(()=>storyteller.scene.transitions.enter({Transition:0}));
  if(await page.evaluate(()=>[...storyteller.scene.transitions.views.values()].some(v=>v.visible)))throw Error('Next event retained the old cue');
 }
 }
 await page.setViewportSize({width:1704,height:1136});await page.goto('http://127.0.0.1:5174/?episode=101001001&event=1350&manual');
 await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);await page.evaluate(()=>storyteller.scene.whenReady());
 await page.evaluate(()=>{for(let i=0;i<220;i++)storyteller.tick(.01);});
 await page.waitForFunction(()=>storyteller.popups.current&&storyteller.popups.extras.length>0&&storyteller.popups.popupAnimator);
 await page.evaluate(()=>{for(let i=0;i<60;i++)storyteller.tick(.01);});
 const ending=await page.evaluate(()=>{const s=storyteller,t=s.scene.transitions,v=t.views.get('storyproduction_storynext'),text=v.entries.get('StoryProduction_StoryNext/TextLayOut/LayOut/Text');return{phase:s.snapshot().phase,cueVisible:v.visible,cueRunning:t.isRunning(),text:text.rawText,order:{cue:s.scene.root.getChildIndex(t),popup:s.scene.root.getChildIndex(s.popups)}};});
 if(ending.phase!=='ended'||!ending.cueVisible||ending.cueRunning||ending.order.cue>=ending.order.popup)throw Error('Natural ending popup/cue layering '+JSON.stringify(ending));
 await page.setViewportSize({width:1704,height:818});
 await page.waitForFunction(()=>storyteller.app.screen.height===818);
 const resized=await page.evaluate(()=>{const s=storyteller,t=s.scene.transitions;t.tick(.01);s.app.render();return t.view.entries.get('StoryProduction_StoryNext/TextLayOut/LayOut/Text').tmpText.getBounds();});
 if(resized.x<1704*.6||resized.y<818*.7||resized.x+resized.width>1705||resized.y+resized.height>819)throw Error('Cached cue failed viewport resize '+JSON.stringify(resized));
 await page.screenshot({path:'output/playwright/story-next-popup-fixed.png'});
 const next=await page.evaluate(()=>{const p=storyteller.popups,n=p.getNode('PopupDialogueNext/ButtonGroup/AcceptBtn'),r=p.current.getRect('PopupDialogueNext/ButtonGroup/AcceptBtn');return n.toGlobal({x:r.width/2,y:r.height/2});});
 await page.mouse.click(next.x,next.y);await page.waitForFunction(()=>storyteller.player.episode.uid===101001002&&storyteller.diagnostics().ready);
 const switched=await page.evaluate(()=>({episode:storyteller.player.episode.uid,oldCue:[...storyteller.scene.transitions.views.keys()].some(k=>/storynext|storyend/.test(k))}));
 if(switched.oldCue)throw Error('Old ending cue leaked across episodes');
 if(errors.length)throw Error(errors.join('\n'));return{cases,ending,resized,switched,errors};
}
