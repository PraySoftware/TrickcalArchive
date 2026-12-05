// Real pointer release + native raw-bone bounce, isolated browser only.
async page => {
  const setup=await page.evaluate(async()=>{
    const s=window.storyteller;await s.seek(100);await s.scene.whenReady();s.app.ticker.stop();
    const l=s.scene.actors,pose={...l.actors.get(3).pose};l.clear();await l.apply([pose]);
    l.options.onEndRequest=undefined;
    window.bounceFrame=(dt=1/60)=>{l.tick(dt);s.app.render();};
    window.bouncePoint=()=>{const a=l.actors.get(3),b=a.spine.skeleton.findBone('Character_Ball_Move'),g=a.spine.toGlobal({x:b.worldX,y:b.worldY}),c=s.app.view.getBoundingClientRect();return{x:c.x+g.x*c.width/s.app.screen.width,y:c.y+g.y*c.height/s.app.screen.height};};
    s.scene.world.scale.set(1);for(let n=0;n<30;n++)window.bounceFrame();
    const p=window.bouncePoint(),parent=s.scene.world.parent.worldTransform;
    s.scene.world.position.x+=(s.app.screen.width*.5-p.x)/parent.a;
    s.scene.world.position.y+=(s.app.screen.height*.45-p.y)/parent.d;
    s.app.render();return {point:window.bouncePoint(),pose};
  });
  async function release() {
    const p=await page.evaluate(()=>window.bouncePoint());
    await page.mouse.move(p.x,p.y);await page.mouse.down();
    if(!await page.evaluate(()=>window.storyteller.scene.actors.session?.gesture==='pinch'))throw Error('real pinch not acquired');
    await page.mouse.move(p.x+50,p.y+10);
    const before=await page.evaluate(()=>{for(let n=0;n<30;n++)window.bounceFrame();const b=window.storyteller.scene.actors.actors.get(3).spine.skeleton.findBone('Character_Ball_Move');return{x:b.x,y:b.y,ox:b.data.x,oy:b.data.y};});
    await page.mouse.up();return before;
  }
  const released=await release();
  const samples=await page.evaluate(async released=>{
    const {easeInElastic17}=await import('/src/actors/bounce.ts');
    const s=window.storyteller,l=s.scene.actors,a=l.actors.get(3),b=a.spine.skeleton.findBone('Character_Ball_Move');
    if(a.bounce?.motion.remaining!==1)throw Error('release did not capture one-second bounce');
    const samples=[];
    for(let n=0;n<11;n++) {
      window.bounceFrame(.1);
      const remaining=a.bounce?.motion.remaining??0;
      const factor=remaining===0?0:.5*easeInElastic17(remaining);
      const expected={x:released.ox+(released.x-released.ox)*factor,y:released.oy+(released.y-released.oy)*factor};
      if(Math.abs(b.x-expected.x)>1e-6||Math.abs(b.y-expected.y)>1e-6)throw Error('bounce formula/local capture mismatch');
      const vertices=()=>JSON.stringify(a.spine.children.filter(m=>m.visible&&m.geometry).map(m=>Array.from(m.geometry.getBuffer('aVertexPosition').data)));
      const before=vertices(),bx=b.x,by=b.y;for(let i=0;i<5;i++)s.app.render();
      if(before!==vertices()||bx!==b.x||by!==b.y)throw Error('render accumulated bounce');
      samples.push({time:(n+1)*.1,remaining,x:b.x,y:b.y,expected});
    }
    if(a.bounce||b.x!==released.ox||b.y!==released.oy)throw Error('bounce did not settle exactly at origin');
    return samples;
  },released);
  const cancellations=[];
  for(const kind of ['new-pinch','pat-continue','blocked','apply','clear']) {
    await release();await page.evaluate(()=>window.bounceFrame(.1));
    if(kind==='new-pinch') {
      const p=await page.evaluate(()=>window.bouncePoint());await page.mouse.move(p.x,p.y);await page.mouse.down();
    }
    if(kind==='pat-continue') {
      const p=await page.evaluate(()=>{const s=window.storyteller,a=s.scene.actors.actors.get(3),b=a.spine.skeleton.findBone('Character_Pat'),g=a.spine.toGlobal({x:b.worldX,y:b.worldY}),c=s.app.view.getBoundingClientRect();return{x:c.x+g.x*c.width/s.app.screen.width,y:c.y+g.y*c.height/s.app.screen.height};});
      await page.mouse.move(p.x,p.y);await page.mouse.down();
      await page.evaluate(()=>{window.bounceFrame(.1);window.bounceFrame(.1);});
    }
    const outcome=await page.evaluate(async ({kind,pose})=>{
      const l=window.storyteller.scene.actors,a=l.actors.get(3);
      if(kind==='blocked'){l.setBlocked(true);l.setBlocked(false);}
      if(kind==='apply')await l.apply([pose]);
      if(kind==='clear')l.clear();
      return {bounce:!!a.bounce,session:l.session?.gesture,count:l.actors.size,uid:window.storyteller.snapshot().event.Uid};
    },{kind,pose:setup.pose});
    if((kind==='pat-continue'?!outcome.bounce:outcome.bounce)||outcome.uid!==100)throw Error('bounce cancellation failed '+kind);
    if(kind==='new-pinch'&&outcome.session!=='pinch')throw Error('new pinch was not acquired');
    if(kind==='pat-continue'&&outcome.session!=='pat')throw Error('Pat did not preserve the separate release bone');
    if(kind==='new-pinch'||kind==='pat-continue'){await page.mouse.up();await page.evaluate(()=>window.storyteller.scene.actors.setBlocked(true));await page.evaluate(()=>window.storyteller.scene.actors.setBlocked(false));}
    cancellations.push({kind,...outcome});
  }
  return {released,samples,cancellations};
}
