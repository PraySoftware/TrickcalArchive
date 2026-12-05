import fs from 'node:fs';
import {SkeletonBinary,AtlasAttachmentLoader,TextureAtlas,Skeleton,Vector2} from '@esotericsoftware/spine-core';
const root=new URL('../',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1');
const index=JSON.parse(fs.readFileSync(root+'.cache/character-export.json','utf8'));
Skeleton.yDown=true;let failures=0;
for(const unit of index.units){
 const valid=[];
 for(const outfit of unit.outfits){
  try{
   const atlas=new TextureAtlas(fs.readFileSync(root+'public'+outfit.actor.atlasUrl,'utf8'));
   for(const page of atlas.pages)page.setTexture({getImage:()=>({width:page.width,height:page.height}),setFilters(){},setWraps(){}});
   const data=new SkeletonBinary(new AtlasAttachmentLoader(atlas)).readSkeletonData(new Uint8Array(fs.readFileSync(root+'public'+outfit.actor.skeletonUrl)));
   if(!data.findSkin(outfit.skin))throw Error('Missing exact source skin '+outfit.skin);
   const skeleton=new Skeleton(data);skeleton.setSkinByName(outfit.skin);skeleton.setToSetupPose();skeleton.updateWorldTransform();
   const origin=new Vector2(),size=new Vector2();skeleton.getBounds(origin,size,[]);
   if(!(size.x>0&&size.y>0&&Number.isFinite(size.y)))throw Error('Invalid skeleton bounds');
   outfit.bounds={x:origin.x,y:origin.y,width:size.x,height:size.y};
   outfit.animations=data.animations.map(a=>({name:a.name,duration:a.duration}));
   outfit.defaultAnimation=data.findAnimation('Idle_1')?'Idle_1':data.animations[0]?.name;
   outfit.gestures=[];
   for(const [gesture,bone,animations] of [['pinch','Character_Ball_Move',['Touch_Idle','Touch_End']],['pat','Character_Pat',['Pat_Idle','Pat_End']],['tickle','Character_Tickle',['Tickle_Idle_1','Tickle_Idle_2','Tickle_End']],['smash','Character_Pat',['Smash_End_1']]]){
    if(data.findBone(bone)&&animations.every(n=>data.findAnimation(n)))outfit.gestures.push(gesture);
   }
   valid.push(outfit);
  }catch(error){index.unresolved.push({unit:unit.id,outfit:outfit.id,error:String(error)});failures++;}
 }
 unit.outfits=valid;
 fs.writeFileSync(root+`public/data/characters/${unit.id}.json`,JSON.stringify(unit));
}
const units=index.units.filter(u=>u.outfits.length).map(u=>({id:u.id,name:u.name,portrait:u.outfits.find(o=>o.isDefault)?.portrait??u.outfits[0].portrait,defaultOutfit:u.outfits.find(o=>o.isDefault)?.id??u.outfits[0].id,outfitCount:u.outfits.length,url:`/data/characters/${u.id}.json`}));
fs.writeFileSync(root+'public/data/characters/index.json',JSON.stringify({units}));
fs.writeFileSync(root+'docs/characters-assets.json',JSON.stringify({units:units.length,outfits:units.reduce((s,u)=>s+u.outfitCount,0),sources:index.sources,unresolved:index.unresolved,actorKernel:'Read-only copy from the verified Storyteller ActorLayer, same Pixi7 / Spine4.1; story slot upper bound removed for this independent player.'},null,2));
console.log(JSON.stringify({units:units.length,outfits:units.reduce((s,u)=>s+u.outfitCount,0),parseFailures:failures,unresolved:index.unresolved},null,2));
