import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {selectLoadingHero,loadingAnimationName,applyLoadingSkin} from '../src/ui/loading-heroes.ts';
import {SkeletonBinary,TextureAtlas,AtlasAttachmentLoader,Skeleton,AnimationState,AnimationStateData,RegionAttachment,MeshAttachment} from '@esotericsoftware/spine-core';

const data=()=>JSON.parse(readFileSync(new URL('../public/data/loading-screen.json',import.meta.url),'utf8'));
test('ordinary loading exports the complete verified native pool, not a fixed Maison',()=>{
 const heroes=data().heroes??[];
 assert.equal(heroes.length,85);assert.equal(new Set(heroes.map((h:any)=>h.uid)).size,85);
 for(const h of heroes){
  assert.equal(h.skin,'Normal','Native default outfit skin '+h.uid);
  assert.ok(h.loadingAnimation&&h.completeAnimation);assert.equal(h.position.length,2);
  for(const locale of ['zh-CN','zh-TW','en','ja'])for(const key of ['name','title','quote'])assert.ok(h.locales[locale][key]);
  for(const url of [h.actor.skeletonUrl,h.actor.atlasUrl])assert.ok(existsSync(new URL('../public'+url,import.meta.url)),url);
 }
 const maison=heroes.find((h:any)=>h.uid===10047);assert.deepEqual(maison.position,[50,-990]);assert.equal(maison.loadingAnimation,'Happy_4');
 const ner=heroes.find((h:any)=>h.uid===10006);assert.deepEqual(ner.position,[20,-1030]);assert.equal(ner.loadingAnimation,'Angry_6');
});
test('every exported standing parses with its actual atlas and plays both native phase animations',()=>{
 for(const hero of data().heroes){
  const atlasURL=new URL('../public'+hero.actor.atlasUrl,import.meta.url),atlas=new TextureAtlas(readFileSync(atlasURL,'utf8'));
  for(const page of atlas.pages){
   const png=readFileSync(new URL(page.name,atlasURL));
   const width=png.readUInt32BE(16),height=png.readUInt32BE(20);assert.ok(width>0&&height>0);
   // Core pose validation needs dimensions, not a GPU texture.
   page.setTexture({setFilters(){},setWraps(){},getImage:()=>({width,height})} as any);
  }
  const parsed=new SkeletonBinary(new AtlasAttachmentLoader(atlas)).readSkeletonData(readFileSync(new URL('../public'+hero.actor.skeletonUrl,import.meta.url)));
  const skeleton=new Skeleton(parsed),state=new AnimationState(new AnimationStateData(parsed));
  applyLoadingSkin(skeleton,hero);
  for(const name of [hero.loadingAnimation,hero.completeAnimation]){
   const resolved=loadingAnimationName(name,parsed.animations);assert.ok(parsed.findAnimation(resolved),hero.uid+' / '+name);state.setAnimation(0,resolved,true);
   for(let i=0;i<15;i++){
    state.update(.1);state.apply(skeleton);skeleton.updateWorldTransform();
    for(const b of skeleton.bones)assert.ok([b.a,b.b,b.c,b.d,b.worldX,b.worldY].every(Number.isFinite),hero.uid+' / '+name+' / '+b.data.name);
    assert.ok(skeleton.slots.some(s=>s.bone.active&&s.color.a>0&&(s.attachment instanceof RegionAttachment||s.attachment instanceof MeshAttachment)),hero.uid+' / '+name+' has no visible attachments');
   }
  }
 }
});
test('missing native table animation uses the first skeleton animation, without inventing an Idle fallback',()=>{
 assert.equal(loadingAnimationName('Idle_3',[{name:'Angry_1'},{name:'Idle_1'}]),'Angry_1');
 assert.equal(loadingAnimationName('Idle_1',[{name:'Angry_1'},{name:'Idle_1'}]),'Idle_1');
 assert.throws(()=>loadingAnimationName('Idle_1',[]),/no animations/);
});
test('ordinary selection samples all source candidates uniformly and allows source repeats',()=>{
 const heroes=Array.from({length:85},(_,uid)=>({uid:uid+1})) as any;
 for(let i=0;i<85;i++)assert.equal(selectLoadingHero(heroes,0,()=>(i+.5)/85),heroes[i]);
 assert.equal(selectLoadingHero(heroes,0,()=>0),heroes[0]);assert.equal(selectLoadingHero(heroes,0,()=>0),heroes[0]);
 assert.equal(selectLoadingHero(heroes,47,()=>{throw Error('Explicit source UID must not draw');}),heroes[46]);
 assert.throws(()=>selectLoadingHero([]),/empty/);assert.throws(()=>selectLoadingHero(heroes,999),/unavailable/);
});
