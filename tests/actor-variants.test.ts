import test from 'node:test';
import assert from 'node:assert/strict';
import {actorVariantKey,resolveFrameActor,nativeStorySkin} from '../src/engine/actor-variants.ts';

const standing={id:'standing',skeletonUrl:'/media/a.skel',atlasUrl:'/media/a.atlas'};
const battle={id:'battle',skeletonUrl:'/media/b.skel',atlasUrl:'/media/b.atlas'};
const winter={id:'winter',skeletonUrl:'/media/c.skel',atlasUrl:'/media/c.atlas'};
const base={actors:{standing,battle,winter},characters:{'123':{assetId:'standing'}}};

test('one unit may change standing, battle and authored costume skeleton across frames',()=>{
 const m={...base,actorVariants:{[actorVariantKey(0,123,'Normal')]:'standing',[actorVariantKey(1,123,'Normal')]:'battle',[actorVariantKey(0,123,'Winter')]:'winter'}};
 assert.equal(resolveFrameActor(m,{Characters:[123],CharacterTypes:[0]},0),standing);
 assert.equal(resolveFrameActor(m,{Characters:[123],CharacterTypes:[1]},0),battle);
 assert.equal(resolveFrameActor(m,{Characters:[123],CharacterTypes:[0],SkinKeys:['Winter']},0),winter);
});
test('an explicit variant registry never substitutes a standing actor for a missing battle or skin route',()=>{
 const m={...base,actorVariants:{[actorVariantKey(0,123,'Normal')]:'standing'}};
 assert.throws(()=>resolveFrameActor(m,{Characters:[123],CharacterTypes:[1]},0),/Missing actor variant/);
 assert.throws(()=>resolveFrameActor(m,{Characters:[123],SkinKeys:['Unknown']},0),/Missing actor variant/);
});
test('legacy packs resolve their original unit binding, absent slots do not require assets',()=>{
 assert.equal(resolveFrameActor(base,{Characters:[123]},0),standing);
 assert.equal(resolveFrameActor(base,{Characters:[0]},0),undefined);
 assert.equal(resolveFrameActor({...base,actorVariants:{[actorVariantKey(0,123)]:''}},{Characters:[123],Scale:[0]},0),undefined);
 assert.notEqual(actorVariantKey(0,123,'a:b'),actorVariantKey(0,123,'a'));
});
test('silhouette route identity remains independent of the same visible unit',()=>{
 assert.notEqual(actorVariantKey(0,123),actorVariantKey(2,123));
 assert.throws(()=>actorVariantKey(8,123),/Character type/);
 assert.throws(()=>actorVariantKey(0,NaN),/Character identity/);
});
test('native story skin fallback follows explicit, type-specific default, then default only',()=>{
 assert.equal(nativeStorySkin('NPC','Normal',['Normal','default']),'Normal');
 assert.equal(nativeStorySkin('Named','Normal',['Named','Normal']),'Named');
 assert.equal(nativeStorySkin('Skin1','Shadow_Off',['default','Shadow_Off']),'Shadow_Off');
 assert.throws(()=>nativeStorySkin('Missing','Normal',['Unrelated']),/native skin/i);
});
