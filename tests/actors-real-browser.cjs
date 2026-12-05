// Geometry/input matrix only: deferred audio release is deliberately bypassed.
// Actual wall-paced voice/phase synchronization is a separate integration test.
// Playwright CLI run-code script; use an isolated session, never story-main.
async page => {
  await page.waitForFunction(()=>window.storyteller?.scene);
  const results=[];
  for(const slot of [3,1]) for(const flip of [true,false]) for(const zoom of [1,1.6]) for(const gesture of ['pinch','pat','tickle']) {
    await page.mouse.up();
    const setup=await page.evaluate(async ({slot,flip,zoom,gesture})=>{
      const s=window.storyteller;
      await s.seek(100); await s.scene.whenReady(); s.app.ticker.stop();
      const layer=s.scene.actors;
      layer.options.onEndRequest=undefined;
      const poses=[{...layer.actors.get(slot).pose,flip}];
      layer.clear(); await layer.apply(poses);
      s.scene.world.scale.set(zoom); s.scene.world.position.set(600,1050);
      window.actorMaxDistance=0;
      window.actorFrame=(dt=1/60)=>{
        layer.tick(dt);s.app.render();
        const session=layer.session;
        if(session && ['pinch','pat'].includes(session.gesture)) {
          const b=session.bone, distance=Math.hypot(b.x-b.data.x,b.y-b.data.y);
          const scale=session.actor.pose.asset.unitySkeletonScale;
          if(!(Number.isFinite(scale)&&scale>0)) throw Error('test resource has no verified import scale');
          const limit=session.gesture==='pinch' ? (Math.hypot(-.30000001192092896,.05000000074505806)+.5)/scale : (.05000000074505806+.6499999761581421)/scale;
          window.actorMaxDistance=Math.max(window.actorMaxDistance,distance);
          if(distance>limit+1e-5) throw Error(`source deformation bound exceeded: ${distance}>${limit}`);
        }
      };
      for(let n=0;n<60;n++)window.actorFrame();
      window.actorMeasure=()=>{
        const a=layer.actors.get(slot), sk=a.spine.skeleton;
        const bones=sk.bones.map(b=>({name:b.data.name,x:b.x,y:b.y,wx:b.worldX,wy:b.worldY}));
        const vertices=a.spine.children.filter(m=>m.visible&&m.geometry).flatMap(m=>Array.from(m.geometry.getBuffer('aVertexPosition').data));
        return {uid:s.snapshot().event.Uid,session:layer.session?.gesture,maxDistance:window.actorMaxDistance,
          tracks:a.spine.state.tracks.map(t=>t&&({name:t.animation.name,time:t.trackTime,loop:t.loop})),
          bones: bones.filter(b=>['Character_Ball_Move','Character_Pat','Character_Tickle'].includes(b.name)),
          bad:bones.filter(b=>[b.x,b.y,b.wx,b.wy].some(v=>!Number.isFinite(v))).length+vertices.filter(v=>!Number.isFinite(v)).length,
          bounds:[Math.min(...vertices.filter((_,i)=>i%2===0)),Math.min(...vertices.filter((_,i)=>i%2===1)),Math.max(...vertices.filter((_,i)=>i%2===0)),Math.max(...vertices.filter((_,i)=>i%2===1))]};
      };
      const a=layer.actors.get(slot), action=a.capabilities.actions[gesture], b=a.spine.skeleton.findBone(action.bone);
      const old=a.spine.toGlobal({x:b.worldX,y:b.worldY});
      const parent=s.scene.world.parent.worldTransform;
      s.scene.world.position.x+=(s.app.screen.width*.5-old.x)/parent.a;
      s.scene.world.position.y+=(s.app.screen.height*.45-old.y)/parent.d;
      s.app.render();
      const g=a.spine.toGlobal({x:b.worldX,y:b.worldY}),c=s.app.view.getBoundingClientRect();
      return {point:{x:c.x+g.x*c.width/s.app.screen.width,y:c.y+g.y*c.height/s.app.screen.height},before:window.actorMeasure()};
    },{slot,flip,zoom,gesture});
    const p=setup.point;
    await page.mouse.move(p.x,p.y); await page.mouse.down();
    const accepted=await page.evaluate(()=>!!window.storyteller.scene.actors.session);
    if(!accepted) throw Error(`real pointer not accepted ${JSON.stringify({slot,flip,zoom,gesture,p})}`);
    for(let n=0;n<(gesture==='tickle'?64:18);n++) {
      await page.mouse.move(p.x+(gesture==='tickle'?(n%2?20:-20)*zoom:50),p.y+(gesture==='pat'?10:0));
      await page.evaluate(()=>{for(let i=0;i<12;i++)window.actorFrame();});
    }
    const held=await page.evaluate(()=>window.actorMeasure());
    const heldRepeat=await page.evaluate(()=>{for(let i=0;i<300;i++)window.actorFrame();return window.actorMeasure();});
    const renderStable=await page.evaluate(()=>{
      const a=window.storyteller.scene.actors.actors.values().next().value;
      const read=()=>JSON.stringify({bones:a.spine.skeleton.bones.map(b=>[b.x,b.y,b.worldX,b.worldY]),vertices:a.spine.children.filter(m=>m.visible&&m.geometry).map(m=>Array.from(m.geometry.getBuffer('aVertexPosition').data))});
      const before=read();for(let n=0;n<5;n++)window.storyteller.app.render();return before===read();
    });
    if(!renderStable) throw Error('render traversal changed simulated bone/vertex pose');
    if(flip && zoom===1) await page.screenshot({path:`output/playwright/actor-fixed-${slot}-${gesture}.png`});
    let extreme;
    if(gesture!=='tickle') {
      await page.mouse.move(p.x+5000,p.y-3000);
      extreme=await page.evaluate(()=>{for(let i=0;i<180;i++)window.actorFrame();return window.actorMeasure();});
    }
    await page.mouse.up();
    const ended=await page.evaluate(()=>{for(let i=0;i<100;i++)window.actorFrame(.1);return window.actorMeasure();});
    if([held,heldRepeat,ended].some(v=>v.bad || v.uid!==100)) throw Error('nonfinite geometry or gesture advanced dialogue');
    if(held.tracks[0]?.name!==({pinch:'Touch_Idle',pat:'Pat_Idle',tickle:'Tickle_Idle_2'}[gesture])) throw Error('wrong main interaction track '+JSON.stringify(held));
    if(held.tracks[1]) throw Error('unexpected second interaction track');
    if(ended.tracks[0]?.name!==setup.before.tracks[0]?.name) throw Error('story did not restore '+JSON.stringify(ended));
    if(ended.session) throw Error('pointer session leaked');
    const cancellations=[];
    if(flip && zoom===1) {
      for(const kind of ['blur','blocked','disabled','new-story']) {
        const point=await page.evaluate(({slot,gesture})=>{
          const s=window.storyteller,a=s.scene.actors.actors.get(slot),b=a.spine.skeleton.findBone(a.capabilities.actions[gesture].bone);
          const g=a.spine.toGlobal({x:b.worldX,y:b.worldY}),c=s.app.view.getBoundingClientRect();
          return{x:c.x+g.x*c.width/s.app.screen.width,y:c.y+g.y*c.height/s.app.screen.height};
        },{slot,gesture});
        await page.mouse.move(point.x,point.y);await page.mouse.down();
        if(!await page.evaluate(()=>!!window.storyteller.scene.actors.session)) throw Error('cancel probe did not acquire real pointer');
        await page.mouse.move(point.x+20,point.y);
        const outcome=await page.evaluate(({kind,slot})=>{
          const s=window.storyteller,l=s.scene.actors,a=l.actors.get(slot);
          for(let n=0;n<30;n++)window.actorFrame();
          let requested;
          if(kind==='blur')window.dispatchEvent(new Event('blur'));
          if(kind==='blocked'){l.setBlocked(true);l.setBlocked(false);}
          if(kind==='disabled'){l.setInteractionsEnabled(false);l.setInteractionsEnabled(true);}
          if(kind==='new-story') {
            requested=a.spine.skeleton.data.animations.find(v=>v.name!==a.pose.animation && !/Touch|Pat|Tickle|Smash/.test(v.name)).name;
            l.playAnimation(slot,requested,false);
          }
          return {requested};
        },{kind,slot});
        await page.mouse.up();
        const after=await page.evaluate(()=>{for(let n=0;n<100;n++)window.actorFrame(.1);return window.actorMeasure();});
        if(after.uid!==100||after.bad||after.session)throw Error('cancel/release leak '+JSON.stringify({kind,after}));
        if(after.tracks[0]?.name!==(outcome.requested??setup.before.tracks[0]?.name))throw Error('cancel did not restore latest story '+kind);
        if(kind==='new-story'&&after.tracks[0]?.loop!==false)throw Error('latest story loop changed');
        cancellations.push({kind,...outcome,after});
      }
    }
    results.push({slot,flip,zoom,gesture,...setup,held,heldRepeat,extreme,renderStable,ended,cancellations});
  }
  return results;
}
