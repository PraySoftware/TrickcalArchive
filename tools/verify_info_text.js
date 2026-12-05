// Source location banner: scene text must remain in the same Axis as its base.
async(page)=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 const cases=[];
 for(const [width,height]of [[1704,1136],[1704,818],[900,1200]]){
  await page.setViewportSize({width,height});
  await page.goto('http://127.0.0.1:5174/?episode=101001006&event=11&manual');
  await page.waitForFunction(()=>window.storyteller?.diagnostics().ready);
  await page.evaluate(()=>storyteller.scene.whenReady());
  for(const time of [0,.2,.6,1.5]){
   const result=await page.evaluate(time=>{
    const s=storyteller,scene=s.scene;while(scene.elapsed<time-1e-9)s.tick(Math.min(.01,time-scene.elapsed));s.app.render();
    const v=scene.views.get('FixText/InfoText'),root='WindowDialogue/FixText/InfoText';
    const holder=v.getNode(root+'/Axis/Text'),base=v.getNode(root+'/Axis/Base'),b=holder.children.find(c=>c.constructor.name==='TmpTextBox');
    if(!b)throw Error('Source InfoText glyph container missing');
    const bb=base.getBounds(),tb=b.getBounds();
    return{time,parentMatches:b.parent===holder&&!scene.body.visible,lines:b.layout.lines.length,styles:b.layout.glyphs.map(g=>({text:g.text,color:g.color,size:g.pointSize})),underlay:b.meshes[0]?.shader.uniforms.uUnderlayEnabled,underlayColor:b.meshes[0]?.shader.uniforms.uUnderlayColor,base:bb,text:tb,diagnostics:scene.diagnostics.slice(),textRect:v.getRect(root+'/Axis/Text')};
   },time);
   if(!result.parentMatches)throw Error('InfoText detached from source Axis/Text '+JSON.stringify(result));
   if(result.lines!==1)throw Error('Location banner wrapped despite preferred-width layout '+JSON.stringify(result));
   if(result.styles[0].color!==0x237526||result.styles[0].size!==94.5||result.styles.slice(1).some(g=>g.color!==0x323232||g.size!==70)||result.underlay!==1||result.underlayColor[0]<.98)throw Error('Source first-character/white-edge style missing '+JSON.stringify(result));
   if(result.text.x<result.base.x-1||result.text.x+result.text.width>result.base.x+result.base.width+1)throw Error('Info text outside its source bar '+JSON.stringify(result));
   cases.push({width,height,...result});
  }
  await page.screenshot({path:`output/playwright/info-fixed-${width}x${height}.png`});
 }
 if(errors.length)throw Error(JSON.stringify(errors));return{cases,errors};
}
