// Isolated actor boundary test. Audio's real deadline is tested by the coordinator.
async page => {
  const results=[];
  for(const kind of ['resume','blocked','disabled','blur','plot','new-gesture','clear','smash-end2']) {
    await page.mouse.up();
    const p=await page.evaluate(async kind=>{
      const s=window.storyteller;await s.seek(100);await s.scene.whenReady();s.app.ticker.stop();
      const l=s.scene.actors,pose={...l.actors.get(3).pose};l.clear();await l.apply([pose]);
      window.endEvents=[];window.endClock=0;window.endResume=undefined;
      l.options.onInteraction=e=>window.endEvents.push({...e,time:window.endClock});
      l.options.onEndRequest=e=>{if(e.gesture!=='tickle')return false;window.endResume=e.apply;return true;};
      window.endFrame=(dt=1/60)=>{window.endClock+=dt;l.tick(dt);s.app.render();};
      window.endPoint=()=>{
        const a=l.actors.get(3),b=a.spine.skeleton.findBone(kind==='smash-end2'?'Character_Pat':'Character_Tickle');
        const g=a.spine.toGlobal({x:b.worldX,y:b.worldY}),c=s.app.view.getBoundingClientRect();
        return{x:c.x+g.x*c.width/s.app.screen.width,y:c.y+g.y*c.height/s.app.screen.height};
      };
      s.scene.world.scale.set(1);s.app.render();
      const point=window.endPoint(),parent=s.scene.world.parent.worldTransform;
      s.scene.world.position.x+=(s.app.screen.width*.5-point.x)/parent.a;
      s.scene.world.position.y+=(s.app.screen.height*.45-point.y)/parent.d;
      s.app.render();return window.endPoint();
    },kind);
    await page.mouse.move(p.x,p.y);await page.mouse.down();
    if(!await page.evaluate(()=>!!window.storyteller.scene.actors.session))throw Error('real pointer not acquired '+kind);
    if(kind!=='smash-end2')await page.evaluate(()=>{for(let n=0;n<30;n++)window.endFrame();});
    await page.mouse.up();
    if(kind==='smash-end2') {
      const result=await page.evaluate(()=>{
        const a=window.storyteller.scene.actors.actors.get(3),duration=a.spine.skeleton.data.findAnimation('Smash_End_1').duration;
        const end2Duration=a.spine.skeleton.data.findAnimation('Smash_End_2').duration;
        const end=a.spine.state.getCurrent(0),queue={end2Loop:end.next.loop,end2Delay:end.next.delay,returnDelay:end.next.next.delay};
        let returnedAt;
        a.spine.state.addListener({start:entry=>{if(entry.animation?.name===a.pose.animation)returnedAt=window.endClock;}});
        for(let n=0;n<Math.ceil((duration+end2Duration+.5)*100);n++)window.endFrame(.01);
        return{duration,end2Duration,queue,returnedAt,events:window.endEvents,uid:window.storyteller.snapshot().event.Uid};
      });
      const end=result.events.find(e=>e.phase==='end'),end2=result.events.filter(e=>e.phase==='end2');
      if(!end||end2.length!==1||Math.abs(end2[0].time-end.time-result.duration)>.021||result.uid!==100)throw Error('End2 time/phase mismatch '+JSON.stringify(result));
      if(result.queue.end2Loop!==true||result.queue.returnDelay!==result.end2Duration||result.returnedAt<result.duration+result.end2Duration||result.returnedAt>result.duration+result.end2Duration+.031)throw Error('return did not wait full End2 '+JSON.stringify(result));
      results.push({kind,...result});continue;
    }
    const pending=await page.evaluate(()=>{const l=window.storyteller.scene.actors,a=l.actors.get(3);return{session:!!l.session,pending:a.endGate.pending,track:a.spine.state.getCurrent(0).animation.name,events:window.endEvents.slice()};});
    if(pending.session||!pending.pending||pending.track!=='Tickle_Idle_1'||pending.events.some(e=>e.phase==='end'))throw Error('deferred release did not retain the current pose '+JSON.stringify(pending));
    if(kind==='new-gesture') {
      const p2=await page.evaluate(()=>window.endPoint());await page.mouse.move(p2.x,p2.y);await page.mouse.down();
    }
    const outcome=await page.evaluate(kind=>{
      const l=window.storyteller.scene.actors,a=l.actors.get(3);
      if(kind==='blocked'){l.setBlocked(true);l.setBlocked(false);}
      if(kind==='disabled'){l.setInteractionsEnabled(false);l.setInteractionsEnabled(true);}
      if(kind==='blur')window.dispatchEvent(new Event('blur'));
      let requested;
      if(kind==='plot'){
        requested=a.spine.skeleton.data.animations.find(v=>v.name!==a.pose.animation && !/Touch|Pat|Tickle|Smash/.test(v.name)).name;
        if(!l.playAnimation(3,requested,false))throw Error('test plot animation rejected');
      }
      if(kind==='clear')l.clear();
      window.endResume();window.endResume();
      return{requested,pending:a.endGate.pending,track:a.spine.state.getCurrent(0)?.animation?.name,events:window.endEvents.slice(),actorCount:l.actors.size};
    },kind);
    const ends=outcome.events.filter(e=>e.phase==='end');
    if(kind==='resume' ? ends.length!==1 : ends.length!==0)throw Error('stale/double End callback '+kind+' '+JSON.stringify(outcome));
    if(outcome.pending)throw Error('pending not cleared '+kind);
    if(['blocked','disabled','blur'].includes(kind)&&outcome.track!=='Surprise_1')throw Error('pending UI cancel did not restore story');
    if(kind==='plot'&&outcome.track!==outcome.requested)throw Error('old release overwrote new plot');
    if(kind==='clear'&&outcome.actorCount!==0)throw Error('clear retained actor');
    await page.mouse.up();await page.evaluate(()=>window.storyteller.scene.actors.cancelPendingEnd());
    results.push({kind,pending,outcome});
  }
  return results;
}
