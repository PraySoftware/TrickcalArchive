import test from 'node:test';
import assert from 'node:assert/strict';
import {Container} from 'pixi.js';
import {evaluateUnityCurve,effectCueScale,EffectLayer} from '../src/render/effects.ts';
import {sampleFilterParticles,type FilterDefinition,type FilterEmitter} from '../src/render/filters.ts';
import * as filters from '../src/render/filters.ts';

const constant=(scalar:number)=>({minMaxState:0,scalar});
const color={minMaxState:0,maxColor:{r:1,g:1,b:1,a:1}};
function fixture():FilterDefinition {
  const emitter:FilterEmitter={objectKey:'fixture:1',path:'Root/Loop/Particle',phase:'Loop',order:0,pixelScale:100,
    transform:{m_LocalPosition:{x:0,y:0,z:0},m_LocalRotation:{x:0,y:0,z:0,w:1},m_LocalScale:{x:1,y:1,z:1}},
    renderer:{m_RenderMode:0,m_Pivot:{x:0,y:0,z:0}},sprites:[{url:'/original.png',name:'original',width:32,height:32,pivot:{x:.5,y:.5}}],
    material:{shaderName:'Epidgames/Mobile/Particles/Alpha Blended',shaderProperties:[],data:{},blend:{destBlend:{val:10}}},
    particle:{lengthInSec:1,simulationSpeed:1,looping:true,startDelay:constant(0),InitialModule:{enabled:true,maxNumParticles:100,startLifetime:constant(.75),startSpeed:constant(0),startSize:constant(1),startRotation:constant(0),startColor:color},
      EmissionModule:{enabled:true,rateOverTime:constant(0),m_Bursts:[{time:0,countCurve:constant(1),cycleCount:1,repeatInterval:0,probability:1}]},
      ShapeModule:{enabled:false},SizeModule:{enabled:false},ColorModule:{enabled:false},VelocityModule:{enabled:false},UVModule:{enabled:false}}};
  return {id:'fixture',seed:11,phaseDurations:{},emitters:[emitter]};
}

test('weighted Unity curves invert time handles instead of rejecting authored weights',()=>{
  const value=evaluateUnityCurve({minMaxState:1,scalar:1,maxCurve:{m_Curve:[
    {time:0,value:0,inSlope:0,outSlope:0,weightedMode:2,outWeight:.1},
    {time:1,value:1,inSlope:0,outSlope:0,weightedMode:1,inWeight:.6}]}},.3125);
  // At Bezier parameter .5, x=.3125 and y=.5.
  assert.ok(Math.abs(value-.5)<1e-8);
});

test('loop burst random values retain birth identity when the seek window changes',()=>{
  const d=fixture();const initial=d.emitters[0].particle.InitialModule as Record<string,unknown>;
  initial.startSize={minMaxState:3,minScalar:1,scalar:3};initial.startLifetime=constant(1.5);
  const a=sampleFilterParticles(d,1.25)[1];
  const b=sampleFilterParticles(d,2.25);
  assert.equal(b.length,2);assert.equal(a.width,b[0].width);
});

test('source burst probability zero never emits particles',()=>{
  const d=fixture();const emission=d.emitters[0].particle.EmissionModule as {m_Bursts:{probability:number}[]};emission.m_Bursts[0].probability=0;
  assert.deepEqual(sampleFilterParticles(d,.25),[]);
});

test('sprite-sheet frames select exact exported sprites from authored normalized frame curves',()=>{
  const d=fixture(),e=d.emitters[0];e.sprites.push({...e.sprites[0],url:'/second.png'});
  e.particle.UVModule={enabled:true,mode:1,timeMode:0,cycles:1,frameOverTime:constant(.75),startFrame:constant(0)};
  assert.equal(sampleFilterParticles(d,.25)[0].textureUrl,'/second.png');
});

test('disabled sprite-sheet data cannot replace the material texture used by the original shader',()=>{
  const d=fixture();d.emitters[0].material.textureUrl='/authored-material.png';d.emitters[0].particle.UVModule={enabled:false,mode:1};
  assert.equal(sampleFilterParticles(d,.25)[0].textureUrl,'/authored-material.png');
});

test('rotation over lifetime integrates angular velocity in source radians',()=>{
  const d=fixture();d.emitters[0].particle.RotationModule={enabled:true,separateAxes:false,curve:constant(2)};
  assert.equal(sampleFilterParticles(d,.25)[0].rotation,-.5);
});

test('RectTransform anchored position is preserved for authored filter bars',()=>{
  const d=fixture();d.emitters[0].pixelScale=1;d.emitters[0].transform.m_AnchoredPosition={x:12,y:879};
  const p=sampleFilterParticles(d,.25)[0];assert.equal(p.x,12);assert.equal(p.y,-879);
});

test('mirrored source phase transforms compose particle scale and authored offsets',()=>{
  const apply=(filters as unknown as {applyParticleCanvasTransform?:(view:Container,m:{a:number;b:number;c:number;d:number;tx:number;ty:number})=>void}).applyParticleCanvasTransform;
  assert.equal(typeof apply,'function');const view=new Container();
  view.position.set(5,-4);view.scale.set(7,8);apply!(view,{a:-2,b:0,c:0,d:3,tx:10,ty:-20});view.transform.updateLocalTransform();
  assert.deepEqual([view.localTransform.a,view.localTransform.d,view.localTransform.tx,view.localTransform.ty],[-14,24,0,-32]);view.destroy();
});

test('time-varying emission integrates rate before scheduling birth times',()=>{
  const d=fixture(),emission=d.emitters[0].particle.EmissionModule as Record<string,unknown>;
  emission.m_Bursts=[];emission.rateOverTime={minMaxState:1,scalar:1,maxCurve:{m_Curve:[{time:0,value:0,inSlope:4,outSlope:4},{time:1,value:4,inSlope:4,outSlope:4}]}};
  assert.equal(sampleFilterParticles(d,.5).length,0);assert.equal(sampleFilterParticles(d,.9).length,1);
});

test('stretched billboard velocity scale depends on speed rather than particle age',()=>{
  const d=fixture(),e=d.emitters[0];(e.particle.InitialModule as Record<string,unknown>).startSpeed=constant(2);
  e.renderer={m_RenderMode:1,m_LengthScale:1,m_VelocityScale:.5,m_Pivot:{x:0,y:0,z:0}};
  assert.equal(sampleFilterParticles(d,.25)[0].height,200);assert.equal(sampleFilterParticles(d,.5)[0].height,200);
});

test('constant source force uses acceleration rather than replacing start velocity',()=>{
  const d=fixture();d.emitters[0].particle.ForceModule={enabled:true,x:constant(4),y:constant(0),z:constant(0)};
  assert.equal(sampleFilterParticles(d,.5)[0].x,50);
});

test('changing source force is integrated twice across normalized lifetime',()=>{
  const d=fixture();(d.emitters[0].particle.InitialModule as Record<string,unknown>).startLifetime=constant(1);
  d.emitters[0].particle.ForceModule={enabled:true,x:{minMaxState:1,scalar:1,maxCurve:{m_Curve:[{time:0,value:0,inSlope:4,outSlope:4},{time:1,value:4,inSlope:4,outSlope:4}]}},y:constant(0),z:constant(0)};
  assert.ok(Math.abs(sampleFilterParticles(d,.5)[0].x-100/12)<1e-8);
});

test('source NoiseModule applies the authored frequency, strength and position amount',()=>{
  const zero=fixture(),noisy=fixture();
  const module={enabled:true,frequency:1,octaves:1,octaveMultiplier:.5,octaveScale:2,strength:constant(0),positionAmount:constant(1),damping:false,scrollSpeed:constant(0),remapEnabled:false};
  zero.emitters[0].particle.NoiseModule=module;
  noisy.emitters[0].particle.NoiseModule={...module,strength:constant(100)};
  const a=sampleFilterParticles(zero,.25)[0],b=sampleFilterParticles(noisy,.25)[0];
  assert.ok(Math.abs(b.x-a.x)>1e-6);assert.ok(Number.isFinite(b.x)&&Number.isFinite(b.y));
});

test('source RotationBySpeedModule integrates the authored speed range',()=>{
  const d=fixture(),e=d.emitters[0];
  (e.particle.InitialModule as Record<string,unknown>).startSpeed=constant(10);
  e.particle.RotationBySpeedModule={enabled:true,range:{x:0,y:10},curve:constant(2)};
  assert.equal(sampleFilterParticles(d,.25)[0].rotation,-.5);
});

test('UI effects keep their authored scale while world-unit effects use 100x scale',()=>{
  assert.equal(effectCueScale(1,0,0,'Cartoon_Focus_1'),1);
  assert.equal(effectCueScale(0,2,0,'Cartoon_Focus_2'),2);
  assert.equal(effectCueScale(1,0,0,'Cartoon_Boom_1'),1);
  assert.equal(effectCueScale(1,0,2,'FX_Rude_Skill_1_Roar'),100);
});

test('source ClampVelocityModule caps the integrated speed before projection',()=>{
  const d=fixture(),e=d.emitters[0];
  (e.particle.InitialModule as Record<string,unknown>).startSpeed=constant(10);
  e.particle.ClampVelocityModule={enabled:true,magnitude:constant(2),dampen:0,separateAxes:false};
  const p=sampleFilterParticles(d,.25)[0];
  assert.ok(Math.abs(p.x)<=.5+1e-9);
});

test('FX_TEX_Tint is accepted as the original plain tint shader and routes _Main_Tex_Alpha/Mul to nativeShader',()=>{
  const d=fixture();d.emitters[0].material.shaderName='Shader Graphs/FX_TEX_Tint';
  assert.doesNotThrow(()=>sampleFilterParticles(d,.25));
  d.emitters[0].material.data={m_SavedProperties:{m_Floats:[['_Main_Tex_Alpha',1],['_Main_Tex_Mul',10]],m_Colors:[]}};
  const p=sampleFilterParticles(d,.25)[0];
  assert.ok(p.nativeShader,'FX_TEX_Tint with _Main_Tex_Alpha=1 must route to native GLSL shader to avoid opaque boxes');
});

test('TrailModule is accepted for the playback ribbon instead of being dropped',()=>{
  const d=fixture();d.emitters[0].particle.TrailModule={enabled:true};
  assert.doesNotThrow(()=>sampleFilterParticles(d,.25));
});

test('unsupported source modules fail closed before returning an incomplete picture',()=>{
  const d=fixture();d.emitters[0].particle.CollisionModule={enabled:true};
  assert.throws(()=>sampleFilterParticles(d,.25),/CollisionModule/);
});

test('SubModule spawns Birth and Death child emitters at parent particle positions and RenderMode.None stays invisible',()=>{
  const d=fixture();
  const child=structuredClone(d.emitters[0]);
  child.objectKey='child:9001';child.path='Loop/Child';
  (child.particle.InitialModule as Record<string,unknown>).startSpeed=constant(0);
  const parent=d.emitters[0];
  parent.renderer.m_RenderMode=5; // RenderMode.None: invisible trigger emitter
  (parent.particle.InitialModule as Record<string,unknown>).startLifetime=constant(.5);
  (parent.particle.InitialModule as Record<string,unknown>).startSpeed=constant(10);
  parent.particle.SubModule={enabled:true,subEmitters:[{emitter:{m_FileID:0,m_PathID:9001},type:2,emitProbability:1}]};
  d.emitters.push(child);
  assert.equal(sampleFilterParticles(d,.25).length,0,'RenderMode.None parent emits no visible particles and Death child has not spawned yet');
  const afterDeath=sampleFilterParticles(d,.75);
  assert.equal(afterDeath.length,1,'Death sub-emitter spawns after parent particle dies at t=0.5s');
  assert.equal(afterDeath[0].emitterPath,'Loop/Child');
  assert.ok(Math.abs(afterDeath[0].y-(-500))<1e-3,'Death sub-emitter spawns at parent death position (y=-500 in Pixi coords with pixelScale=100)');
});

test('Smoothstep, UV_Offset_ab, Dissolve_Gradient and forceLoop are accepted by runtime sampling',()=>{
  for(const shaderName of ['Shader Graphs/FX_Simple_Dissolve_Smoothstep','Shader Graphs/FX_UV_Offset_ab','Shader Graphs/FX_Simple_Dissolve_Gradient','Shader Graphs/FX_TEX_Tint_Front']){
    const d=fixture(),m=d.emitters[0].material as typeof d.emitters[0]['material']&Record<string,unknown>;
    m.shaderName=shaderName;
    m.nativeShader={language:'GLSL300ES',fragment:'#version 300 es\nvoid main(){}',sourceSha256:'fixture'};
    assert.equal(sampleFilterParticles(d,.25).length,1,shaderName);
  }
  const d=fixture();
  d.emitters[0].particle.looping=false;d.emitters[0].particle.lengthInSec=1;
  (d.emitters[0].particle.InitialModule as Record<string,unknown>).startLifetime=constant(.5);
  assert.equal(sampleFilterParticles(d,2.25,undefined,2.25,false).length,0);
  assert.equal(sampleFilterParticles(d,2.25,undefined,2.25,true).length,1,'forceLoop repeats non-looping prefabs for EffectLoop');
});

test('unknown source shaders fail closed even if their texture could be displayed',()=>{
  const d=fixture();d.emitters[0].material.shaderName='Shader Graphs/Unverified';
  assert.throws(()=>sampleFilterParticles(d,.25),/shader/i);
});

test('the verified OldTV fragment keeps its source material texture and receives the playback clock',()=>{
  const d=fixture(),m=d.emitters[0].material as typeof d.emitters[0]['material'] & Record<string,unknown>;
  m.shaderName='Shader Graphs/FX_Glitch_OldTV';m.textureUrl='/native-noise.png';m.nativeShader={language:'GLSL300ES',fragment:'#version 300 es\nprecision highp float;out vec4 SV_Target0;void main(){SV_Target0=vec4(1.0);}',sourceSha256:'fixture'};
  const particle=sampleFilterParticles(d,.25)[0];assert.equal(particle.textureUrl,'/native-noise.png');assert.equal(particle.nativeShader?.time,.25);
  d.phaseDurations.Start=1;assert.equal(sampleFilterParticles(d,1.25)[0].nativeShader?.time,1.25,'shader time survives the Start-to-Loop phase switch');
});

test('native dissolve receives authored CustomData0 curves independently from particle color',()=>{
  const d=fixture(),e=d.emitters[0];e.material.shaderName='Shader Graphs/FX_Simple_Dissolve_Step';
  (e.material as unknown as Record<string,unknown>).nativeShader={language:'GLSL300ES',fragment:'#version 300 es\nvoid main(){}',sourceSha256:'fixture'};
  e.particle.CustomDataModule={enabled:true,mode0:1,mode1:0,vectorComponentCount0:4,vector0_0:constant(0),vector0_1:constant(1),vector0_2:constant(.3),vector0_3:constant(15)};
  assert.deepEqual(sampleFilterParticles(d,.25)[0].nativeShader?.customData,[0,1,.3,15]);
});

test('effect factories admit original UI prefabs beyond Cartoon Boom and preserve loop lifetime',async()=>{
  let disposed=0;const view=new Container();const layer=new EffectLayer({manifest:{actors:{}},emoticonTable:{},effectTable:{'1':{Uid:1,EffectType:'Explosion_1',EffectLoop:true}},
    createParticle:async()=>({view,duration:1,update:()=>{},dispose:()=>{disposed++;view.destroy();}})});
  layer.enter({Uid:1,EffectUid:[1]},1);await layer.ready;layer.tick(20);
  assert.equal(layer.children.length,1);assert.equal(disposed,0);assert.deepEqual(layer.getDiagnostics(),[]);
  layer.clear();assert.equal(disposed,1);layer.destroy();
});

test('Cartoon_Focus_1 is admitted by EffectLayer without unsupported-focus-renderer diagnostics',async()=>{
  const view=new Container();const layer=new EffectLayer({manifest:{actors:{}},emoticonTable:{},effectTable:{'17':{Uid:17,EffectType:'Cartoon_Focus_1',EffectScale:0,EffectResourceType:0}},
    createParticle:async()=>({view,duration:1,update:()=>{},dispose:()=>{view.destroy();}})});
  layer.enter({Uid:80,EffectUid:[17],EffectPosY:[100]},1);await layer.ready;layer.tick(.5);
  assert.equal(layer.children.length,1);assert.equal(view.y,-100);assert.equal(view.scale.x,1);assert.deepEqual(layer.getDiagnostics(),[]);
  layer.destroy();
});


