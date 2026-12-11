// node tools/verify-story-particles.mjs --url http://127.0.0.1:5194/trickcal/ [--out <screenshots>]
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {chromium} from 'playwright';

const {values}=parseArgs({options:{url:{type:'string'},out:{type:'string'}}});
if(!values.url)throw Error('Provide --url pointing to the mounted player and private resource pack');
const base=new URL(values.url.replace(/\/?$/,'/'));
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--autoplay-policy=no-user-gesture-required']});
const results=[];
try{
  if(values.out)await mkdir(values.out,{recursive:true});
  for(const [uid,name,time] of [[280,'Cartoon_Boom_1',.35],[1180,'Spotlight_1',1]]){
    const page=await browser.newPage({viewport:{width:960,height:540}});
    const requests=new Map(),errors=[];
    page.on('response',res=>requests.set(new URL(res.url()).pathname,res.status()));
    page.on('pageerror',e=>errors.push(e.message));
    const launch=new URL('player.html',base);
    launch.search=new URLSearchParams({episode:'101001001',event:String(uid),manual:'',ui:'zh-CN',story:'zh-CN',voice:'jpn',
      catalog:'/data/entries/101001001/catalog.json',manifest:'/data/entries/101001001/manifest.json'});
    await page.goto(launch.href,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.storyteller?.diagnostics().ready,null,{timeout:120000});
    const observation=await page.evaluate(async ({name,time})=>{
      const api=window.storyteller,{app,scene}=api;
      api.player.setAuto(false);
      await scene.whenReady();
      api.tick(time);
      const raw=api.player.snapshot().event;
      const isBoom=name==='Cartoon_Boom_1';
      const state=isBoom?scene.effects.scheduled.find(s=>s.cue.animation===name):[...scene.filters.slots.values()].find(s=>s.name===name);
      const view=state?.playback?.view;
      if(!view?.worldVisible)throw Error('No visible playback for '+name);
      const canvas=document.createElement('canvas');
      canvas.width=app.view.width;canvas.height=app.view.height;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      function pixels(){
        app.render();ctx.drawImage(app.view,0,0);
        return ctx.getImageData(0,0,canvas.width,canvas.height).data;
      }
      const before=pixels();
      view.visible=false;
      const hidden=pixels();
      view.visible=true;
      app.render();
      let changedPixels=0;
      for(let i=0;i<before.length;i+=4)
        if(Math.abs(before[i]-hidden[i])>2||Math.abs(before[i+1]-hidden[i+1])>2||Math.abs(before[i+2]-hidden[i+2])>2)changedPixels++;
      const sprites=view.children.filter(s=>s.visible).map(s=>{
        const texture=s.texture,base=texture.baseTexture,f=texture.frame;
        const bounds=s.getBounds();
        return {texture:new URL(base.resource.url,location.href).pathname,width:s.width,height:s.height,alpha:s.alpha,blend:s.blendMode,
          screenBounds:{x:bounds.x,y:bounds.y,width:bounds.width,height:bounds.height},
          frame:[f.x/base.width,f.y/base.height,f.width/base.width,f.height/base.height]};
      });
      const diag=api.diagnostics();
      return {episode:raw.EpisodeUid,event:raw.Uid,slot:isBoom?state.cue.slot:state.slot,source:isBoom?raw.EffectUid:raw.Filter,
        name,time,sprites,changedPixels,diagnostics:[...diag.effects,...diag.filters]};
    },{name,time});
    assert.equal(observation.episode,101001001);assert.equal(observation.event,uid);assert.equal(observation.slot,0);
    assert.deepEqual(observation.diagnostics,[]);assert.deepEqual(errors,[]);
    const definition=new URL('data/'+(uid===280?'effects':'filters')+'/'+name+'.runtime.json',base).pathname;
    assert.equal(requests.get(definition),200,'Original particle definition '+definition);
    if(uid===280){
      assert.equal(observation.source[0],481);assert.equal(observation.sprites.length,1);
      const smoke=observation.sprites[0];
      assert.match(smoke.texture,/FX_Seq_Smoke_Steam_01/);
      assert.deepEqual(smoke.frame,[0,2/3,1/3,1/3]);
      assert.equal(smoke.alpha,1);
    }else{
      assert.equal(observation.source[0],name);
      const planes=observation.sprites.filter(s=>s.texture.includes('FX_IN_Spotlight'));
      assert.equal(planes.length,2);
      assert.deepEqual(planes.map(p=>p.blend).sort(),[0,1]);
      for(const p of planes){assert.equal(p.width,1350);assert.equal(p.height,1800);}
    }
    for(const s of observation.sprites)assert.equal(requests.get(s.texture),200,'Original sprite '+s.texture);
    assert.ok(observation.changedPixels>100,`Hiding ${name} changed only ${observation.changedPixels} pixels`);
    if(values.out)await page.screenshot({path:path.join(values.out,name+'.png')});
    results.push({...observation,definition});
    console.log(JSON.stringify({...observation,sprites:observation.sprites.length}));
    await page.close();
  }
  if(values.out)await writeFile(path.join(values.out,'story-particles.json'),JSON.stringify({browser:browser.version(),results},null,2));
}finally{await browser.close();}
