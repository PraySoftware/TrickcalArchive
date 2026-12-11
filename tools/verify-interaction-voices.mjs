import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {chromium} from 'playwright';

const {values}=parseArgs({options:{url:{type:'string'},report:{type:'string'}}});
if(!values.url)throw Error('Pass --url http://127.0.0.1:PORT/trickcal/');
const cases=[
  ['Ner',10006,101001001,100],['Erpin',10016,101001001,50],
  ['Youngchun',20002,101001001,280],['Marie',10032,101001002,950],
  ['Ashur',10018,101001004,100],['Mayo',10039,101001006,400],
];
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const results=[];
try {
  for(const [name,hero,episode,start] of cases)for(const voice of ['kor','jpn']){
    const page=await browser.newPage({viewport:{width:1440,height:810}});
    try{
      const url=new URL('player.html',values.url);
      url.search=new URLSearchParams({episode,event:start,voice,story:'zh-CN',ui:'zh-CN',manual:'1',
        catalog:'/data/entries/'+episode+'/catalog.json',manifest:'/data/entries/'+episode+'/manifest.json'});
      await page.goto(url.href);await page.waitForFunction(()=>window.storyteller?.diagnostics().ready,null,{timeout:90000});
      const point=await page.evaluate(async({hero,start})=>{
        const api=window.storyteller,scene=api.scene,ep=api.player.episode;
        const ids=[start,...Object.keys(ep.events).map(Number).filter(id=>id!==start)];
        for(const id of ids){
          const frame=ep.characters[id],slot=frame?.Characters.indexOf(hero)??-1;
          if(slot<0||!frame.Interactables[slot]||frame.CharacterTypes[slot]!==0||!ep.events[id].TextIndex)continue;
          if(api.snapshot().event.Uid!==id){api.player.seek(id);await scene.whenReady();}
          api.player.completeText();for(let i=0;i<90;i++)api.tick(1/60);
          const actor=scene.actors.actors.get(slot),bone=actor?.spine.skeleton.findBone('Character_Pat');
          if(!bone||!actor.spine.skeleton.data.findAnimation('Smash_End_1'))continue;
          api.app.render();
          const target=actor.spine.toGlobal({x:bone.worldX,y:bone.worldY}),bounds=api.app.view.getBoundingClientRect();
          const x=bounds.left+target.x*bounds.width/api.app.screen.width,y=bounds.top+target.y*bounds.height/api.app.screen.height;
          if(x<10||x>innerWidth-90||y<45||y>innerHeight*.73||scene.actors.occluded(actor,target))continue;
          const played=[];window.observedVoices=played;
          const original=scene.audio.playCue.bind(scene.audio);
          scene.audio.playCue=(key,channel)=>{const media=original(key,channel);if(channel==='voice')played.push({key,media});return media;};
          return {id,slot,x,y};
        }
        throw Error('No visible interactive head for actor '+hero);
      },{hero,start});
      await page.mouse.click(point.x,point.y);
      const proof=[];
      for(const phase of [1,2]){
        if(phase===2)await page.evaluate(()=>{
          const api=window.storyteller;
          for(let i=0;i<900&&window.observedVoices.length<2;i++)api.tick(1/120);
        });
        const key='Voice_'+name+'_DutchRubEnd'+phase;
        try{await page.waitForFunction(key=>{
          const media=window.observedVoices.find(r=>r.key===key)?.media;
          return media&&media.currentTime>.04&&media.readyState>=2;
        },key,{timeout:5000});}catch(error){
          throw Error(JSON.stringify({name,episode,voice,point,observed:await page.evaluate(()=>({
            cues:window.observedVoices.map(x=>[x.key,x.media?.sourceUrl]),event:storyteller.snapshot().event.Uid,
            interactions:storyteller.scene.interactions.slice(-5),audio:storyteller.scene.audio.diagnostics.slice(-4)}))}),{cause:error});
        }
        const sample=await page.evaluate(async key=>{
          const media=window.observedVoices.find(r=>r.key===key).media;
          const ctx=new OfflineAudioContext(1,1,48000);
          const pcm=await ctx.decodeAudioData(await (await fetch(media.src)).arrayBuffer());
          const signal=pcm.getChannelData(0);let peak=0;
          for(let i=0;i<signal.length;i+=8)peak=Math.max(peak,Math.abs(signal[i]));
          return {key,path:media.sourceUrl,seconds:pcm.duration,peak,started:media.currentTime,event:storyteller.snapshot().event.Uid};
        },key);
        assert.equal(sample.event,point.id);assert.ok(sample.peak>.0001&&sample.seconds>.1);
        assert.ok(sample.path.includes('/'+voice+'/'),JSON.stringify(sample));
        proof.push(sample);
      }
      results.push({name,episode,event:point.id,slot:point.slot,voice,proof});
      console.log(name,episode,point.id,voice,proof.map(p=>p.seconds.toFixed(3)).join('/'));
    } finally {await page.close();}
  }
  if(values.report)await writeFile(values.report,JSON.stringify(results,null,2));
} finally {await browser.close();}
