import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {SkeletonBinary,TextureAtlas,AtlasAttachmentLoader,Skeleton,AnimationState,AnimationStateData} from '@esotericsoftware/spine-core';
import {withLanguageSettings} from '../src/ui/language-layout.ts';
import {withCostumeSettings,COSTUME_ROOT} from '../src/ui/costume-layout.ts';
import {normalizeInteractionEffect} from '../src/render/interaction-effects.ts';
import {samplePopupParticles} from '../src/ui/popup-particles.ts';
import {Container} from 'pixi.js';
import {ButtonBindings} from '../src/ui/button-bindings.ts';
const json=(path:string)=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8'));
test('every chapter unit has a catalog and native outfit and reaction identities are preserved',()=>{
 const files=new Set(readdirSync(new URL('../public/data/costumes',import.meta.url)));
 for(const chapter of readdirSync(new URL('../public/data/chapters',import.meta.url))){
  const episodes=json('public/data/chapters/'+chapter).episodes;
  for(const episode of Object.values(episodes) as {characters:Record<string,{Characters:number[]}>}[]){
   for(const frame of Object.values(episode.characters))for(const uid of frame.Characters){
    if(uid)assert.ok(files.has(uid+'.json'),chapter+' lacks a catalog for '+uid);
   }
  }
 }
 // HeroAffinityReaction records for alternate units retain the original voice owner.
 const reactionOwners:Record<number,number>={12101:10081,12102:10063,12103:10073,12104:10075,12105:10079,12106:10082,
  12107:10084,12108:10085,12109:10088,12110:10089,12111:10090,12112:10085};
 const skinUnits=new Map<number,number>();
 for(const file of files){
  const catalog=json('public/data/costumes/'+file);assert.equal(file,catalog.unitUid+'.json');
  for(const outfit of catalog.outfits){
   assert.ok(!skinUnits.has(outfit.uid),'Duplicate native skin '+outfit.uid);skinUnits.set(outfit.uid,catalog.unitUid);
   assert.ok(outfit.actor.unitySkeletonScale>0);
   for(const locale of ['zh-CN','zh-TW','en','ja'])assert.ok(outfit.names[locale]);
   for(const row of outfit.reactions){
    assert.equal(row.SkinUid,outfit.uid);assert.equal(row.HeroUid,reactionOwners[catalog.unitUid]??catalog.unitUid);
   }
   for(const e of outfit.effects)assert.ok(e.url,'Missing costume effect URL '+e.name);
  }
 }
 // The original fourteen known-good skins span six units. Larger releases include more.
 const originalOutfits={10006:[1000601,1000602,1000603,1000604],10016:[1001601,1001602,1001603,1001604],
  10018:[1001801,1001802],10032:[1003201],10039:[1003901,1003902],20002:[200021]};
 for(const [unit,skins] of Object.entries(originalOutfits))for(const uid of skins){
  assert.equal(skinUnits.get(uid),Number(unit),'Missing or misplaced active native skin '+uid);
 }
 assert.ok(!skinUnits.has(1001606),'Inactive Erpin skin is selectable');
});
test('each outfit atlas, imported skin and representative source motions produce finite poses',()=>{
 for(const file of readdirSync(new URL('../public/data/costumes',import.meta.url)))for(const o of json('public/data/costumes/'+file).outfits){
  const url=new URL('../public'+o.actor.atlasUrl,import.meta.url),atlas=new TextureAtlas(readFileSync(url,'utf8'));
  for(const p of atlas.pages){const bytes=readFileSync(new URL(p.name,url));p.setTexture({setFilters(){},setWraps(){},getImage:()=>({width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20)})} as any);}
  const parsed=new SkeletonBinary(new AtlasAttachmentLoader(atlas)).readSkeletonData(readFileSync(new URL('../public'+o.actor.skeletonUrl,import.meta.url)));
  assert.ok(parsed.findSkin(o.spineSkin),o.uid+' / '+o.spineSkin);
  const s=new Skeleton(parsed);s.setSkinByName(o.spineSkin);s.setSlotsToSetupPose();const state=new AnimationState(new AnimationStateData(parsed));
  for(const animation of parsed.animations.filter(a=>/^(Idle_1|Happy_1|Pat_|Tickle_|Smash_|Touch_)/.test(a.name))){
   state.setAnimation(0,animation.name,true);
   for(let i=0;i<10;i++){state.update(.1);state.apply(s);s.updateWorldTransform();for(const bone of s.bones)assert.ok([bone.a,bone.b,bone.c,bone.d,bone.worldX,bone.worldY].every(Number.isFinite),o.uid+' / '+animation.name);}
  }
 }
});
test('settings extension keeps unique source references, renderable portraits and a current-cast-only pane',()=>{
 const data=json('public/data/popups.json'),layout=withCostumeSettings(withLanguageSettings(data.layouts.popupdialoguesetting),data.layouts.heroskinslot);
 assert.equal(new Set(layout.nodes.map((n:any)=>n.path)).size,layout.nodes.length);
 assert.equal(new Set(layout.nodes.map((n:any)=>n.gameObjectId)).size,layout.nodes.length);
 for(let i=0;i<4;i++)assert.equal(layout.images.find((x:any)=>x.path===COSTUME_ROOT+'/Card'+i+'/Panel/Hero')!.image.m_Enabled,1);
 assert.ok(layout.nodes.some((n:any)=>n.path===COSTUME_ROOT+'/Retry'));
 assert.equal(layout.nodes.filter((n:any)=>/^PopupDialogueSetting\/TabGroup\/[^/]+$/.test(n.path)).length,5);
});

test('both native wardrobe effects emit finite particles, including the front rectangle emitter',()=>{
 for(const id of ['FX_FrontStandingUI_ErpinSkin2_1','FX_StandingUI_ErpinSkin2_1']){
  const data=normalizeInteractionEffect(json('public/data/interactions/'+id+'.runtime.json'));
  const particles=samplePopupParticles(data,1).particles;
  assert.ok(particles.length>0,id);
  assert.ok(particles.every(p=>p.positions.every(Number.isFinite)&&Number.isFinite(p.alpha)));
 }
});

test('native button registration and hide/show resets preserve the adapted outfit card scale',()=>{
 const data=json('public/data/popups.json'),layout=withCostumeSettings(withLanguageSettings(data.layouts.popupdialoguesetting),data.layouts.heroskinslot);
 const node=new Container();node.scale.set(.69);const path=COSTUME_ROOT+'/Card0',bindings=new ButtonBindings();
 const view={getNode:()=>node,getRect:()=>({width:1120,height:398})};
 bindings.bind(view as any,layout,path,()=>{});
 assert.equal(node.scale.x,.69,'registration');
 node.visible=false;bindings.tick(.016);assert.equal(node.scale.x,.69,'hidden reset');
 node.visible=true;bindings.tick(.016);assert.equal(node.scale.x,.69,'show reset');
 bindings.destroy();assert.equal(node.scale.x,.69,'cleanup reset');
});
