import {assetURL,rebaseAssetData} from '../engine/asset-mount.ts';
import {Assets,BLEND_MODES,Container,DRAW_MODES,Sprite,SimpleMesh,Texture,Rectangle,Matrix,type IDestroyOptions} from 'pixi.js';
import {evaluateUnityCurve,type UnityMinMaxCurve} from './effects.ts';
import {createNativeParticleMesh,type NativeParticleMesh} from './native-particle-material.ts';

type Json=Record<string,unknown>;
const object=(v:unknown):Json=>v&&typeof v==='object'&&!Array.isArray(v)?v as Json:{};
const array=(v:unknown):unknown[]=>Array.isArray(v)?v:[];
const number=(v:unknown,fallback=0)=>{const n=Number(v);return Number.isNaN(n)?fallback:n;};
const finite=(v:unknown,fallback=0)=>{const n=number(v);return Number.isFinite(n)?n:fallback;};
const curve=(v:unknown,time:number,random=.5)=>{
  const data=object(v);return evaluateUnityCurve({...data,scalar:number(data.scalar),minScalar:number(data.minScalar)} as unknown as UnityMinMaxCurve,time,random);
};
export interface FilterMesh {vertices:number[][];uv0:number[][];triangles:number[]|number[][]|number[][][]}
export interface FilterDefinition {
  id:string;seed:number;phaseDurations:Record<string,number>;emitters:FilterEmitter[];meshes?:Record<string,FilterMesh>;
  nativeProjection?:{verified:boolean;reason?:string}|null;
}
export interface FilterEmitter {
  objectKey:string;path:string;phase:string;order:number;particle:Json;renderer:Json;transform:Json;ancestors?:Json[];pixelScale:number;
  sprites:{url:string;name:string;width:number;height:number;pivot:{x:number;y:number}}[];
  meshKey?:string;
  material:{shaderName:string;shaderProperties:string[];data:Json;blend:Json;textureUrl?:string;textureRole?:string;textureTransform?:Json;
    nativeShader?:{language:string;fragment:string;sourceSha256:string};textures?:Record<string,{sampler?:{wrapU:number;wrapV:number}}>};
  canvasTransform?:{a:number;b:number;c:number;d:number;tx:number;ty:number};
}
export interface FilterParticle {
  id:string;emitterPath:string;textureUrl:string;x:number;y:number;width:number;height:number;rotation:number;
  anchorX:number;anchorY:number;color:number;alpha:number;blend:'normal'|'add';
  textureFrame?:{x:number;y:number;width:number;height:number};
  mesh?:{positions:number[];uvs:number[];indices:number[]};
  nativeShader?:{time:number;color:[number,number,number,number];customData?:[number,number,number,number]};
  canvasTransform?:FilterEmitter['canvasTransform'];
}
export interface FilterDiagnostic {code:string;message:string;slot?:number;epoch?:number;resource?:string;[key:string]:unknown}
export interface FilterPlayback {view:Container;update:(seconds:number)=>void;resize?:(width:number,height:number)=>void;end?:()=>number;dispose:()=>void}
export interface FilterLayerOptions {
  manifest:unknown;width:number;height:number;
  definitions?:Record<string,FilterDefinition>;
  createResource?:(resource:string)=>Promise<FilterPlayback>;
  createColor?:(color:{color:number;alpha:number})=>FilterPlayback;
}
export function parseFilterColor(raw:string):{color:number;alpha:number}|undefined {
  const match=/^#([a-f\d]{6})([a-f\d]{2})?$/i.exec(raw);
  return match?{color:parseInt(match[1],16),alpha:match[2]?parseInt(match[2],16)/255:1}:undefined;
}
function rng(seed:number){let x=seed>>>0;return ()=>{x=(x+0x6d2b79f5)>>>0;let v=Math.imul(x^(x>>>15),x|1);v^=v+Math.imul(v^(v>>>7),v|61);return ((v^(v>>>14))>>>0)/4294967296;};}
function hash(value:string){let n=2166136261;for(const c of value)n=Math.imul(n^c.charCodeAt(0),16777619);return n>>>0;}
type Vec={x:number;y:number;z:number};
const vec=(v:unknown,defaults:Vec={x:0,y:0,z:0}):Vec=>{const p=object(v);return {x:number(p.x,defaults.x),y:number(p.y,defaults.y),z:number(p.z,defaults.z)};};
function rotateEuler(v:Vec,degrees:Vec):Vec {
  const z=degrees.z*Math.PI/180,x=degrees.x*Math.PI/180,y=degrees.y*Math.PI/180;
  const a={x:v.x*Math.cos(z)-v.y*Math.sin(z),y:v.x*Math.sin(z)+v.y*Math.cos(z),z:v.z};
  const b={x:a.x,y:a.y*Math.cos(x)-a.z*Math.sin(x),z:a.y*Math.sin(x)+a.z*Math.cos(x)};
  return {x:b.x*Math.cos(y)+b.z*Math.sin(y),y:b.y,z:-b.x*Math.sin(y)+b.z*Math.cos(y)};
}
function rotateQuaternion(v:Vec,value:unknown):Vec {
  const q=object(value),x=finite(q.x),y=finite(q.y),z=finite(q.z),w=number(q.w,1);
  const tx=2*(y*v.z-z*v.y),ty=2*(z*v.x-x*v.z),tz=2*(x*v.y-y*v.x);
  return {x:v.x+w*tx+y*tz-z*ty,y:v.y+w*ty+z*tx-x*tz,z:v.z+w*tz+x*ty-y*tx};
}
function shape(source:Json,random:()=>number):{position:Vec;direction:Vec}{
  if(!source.enabled)return {position:{x:0,y:0,z:0},direction:{x:0,y:1,z:0}};
  const radius=number(object(source.radius).value,1),arc=number(object(source.arc).value,360)*Math.PI/180,
    theta=random()*arc,thickness=number(source.radiusThickness,1),scale=vec(source.m_Scale,{x:1,y:1,z:1});
  let p:Vec,d:Vec;
  if(source.type===10||source.type===11){
    const inner=radius*(1-thickness),r=Math.sqrt(inner*inner+random()*(radius*radius-inner*inner));
    p={x:Math.cos(theta)*r,y:Math.sin(theta)*r,z:0};d={x:Math.cos(theta),y:Math.sin(theta),z:0};
  }else if(source.type===12){p={x:(random()*2-1)*radius,y:0,z:0};d={x:0,y:1,z:0};}
  else if(source.type===18||source.type===5){p={x:random()-.5,y:random()-.5,z:source.type===5?random()-.5:0};d={x:0,y:0,z:1};}
  else if(source.type===8){
    const length=number(source.length),tan=Math.tan(number(source.angle)*Math.PI/180),far=radius+length*tan;
    const z=tan?((radius**3+random()*(far**3-radius**3))**(1/3)-radius)/tan:random()*length;
    const outer=radius+z*tan,inner=outer*(1-thickness),r=Math.sqrt(inner*inner+random()*(outer*outer-inner*inner));
    p={x:Math.cos(theta)*r,y:Math.sin(theta)*r,z};d={x:Math.cos(theta)*Math.sin(Math.atan(tan)),y:Math.sin(theta)*Math.sin(Math.atan(tan)),z:Math.cos(Math.atan(tan))};
  }else throw new Error('Unsupported source particle shape '+source.type);
  p=rotateEuler({x:p.x*scale.x,y:p.y*scale.y,z:p.z*scale.z},vec(source.m_Rotation));
  if(source.type===10||source.type===11){
    const dx=d.x*scale.x,dy=d.y*scale.y,dz=d.z*scale.z,len=Math.hypot(dx,dy,dz);
    if(len>1e-8)d={x:dx/len,y:dy/len,z:dz/len};
  }
  d=rotateEuler(d,vec(source.m_Rotation));
  const offset=vec(source.m_Position);p.x+=offset.x;p.y+=offset.y;p.z+=offset.z;return {position:p,direction:d};
}
function colorGradient(value:unknown,t:number,random:number):{r:number;g:number;b:number;a:number}{  const gradient=object(value),mode=number(gradient.minMaxState);
  const read=(v:unknown)=>{const c=object(v);return {r:number(c.r,1),g:number(c.g,1),b:number(c.b,1),a:number(c.a,1)};};
  const sample=(v:unknown)=>{
    const g=object(v),sampleTime=mode===4?random:t;const channel=(alpha:boolean)=>{
      const count=number(alpha?g.m_NumAlphaKeys:g.m_NumColorKeys),prefix=alpha?'atime':'ctime';
      const keys=Array.from({length:count},(_,i)=>({t:number(g[prefix+i])/65535,c:read(g['key'+i])})).sort((a,b)=>a.t-b.t);
      if(!keys.length)return read(undefined);if(sampleTime<=keys[0].t)return keys[0].c;if(sampleTime>=keys.at(-1)!.t)return keys.at(-1)!.c;
      const index=keys.findIndex(k=>k.t>sampleTime),a=keys[index-1],b=keys[index],f=g.m_Mode===1?0:(sampleTime-a.t)/(b.t-a.t);
      return {r:a.c.r+(b.c.r-a.c.r)*f,g:a.c.g+(b.c.g-a.c.g)*f,b:a.c.b+(b.c.b-a.c.b)*f,a:a.c.a+(b.c.a-a.c.a)*f};
    };const rgb=channel(false);return {...rgb,a:channel(true).a};
  };
  if(mode===0)return read(gradient.maxColor);if(mode===1||mode===4)return sample(gradient.maxGradient);
  const a=mode===2?read(gradient.minColor):sample(gradient.minGradient),b=mode===2?read(gradient.maxColor):sample(gradient.maxGradient);
  return {r:a.r+(b.r-a.r)*random,g:a.g+(b.g-a.g)*random,b:a.b+(b.b-a.b)*random,a:a.a+(b.a-a.a)*random};
}
function maximumCurve(value:unknown){
  const c=object(value),mode=number(c.minMaxState);if(mode===0)return number(c.scalar);if(mode===3)return Math.max(number(c.minScalar),number(c.scalar));
  // Bezier control bounds also cover Hermite overshoot, avoiding lost live births.
  const bounds=(v:unknown)=>{const keys=array(object(v).m_Curve).map(object);return keys.flatMap((k,i)=>{
    const next=keys[i+1],previous=keys[i-1],out=number(k.weightedMode)&2?number(k.outWeight,1/3):1/3,inside=number(k.weightedMode)&1?number(k.inWeight,1/3):1/3;
    return [number(k.value),next&&Number.isFinite(number(k.outSlope))?number(k.value)+number(k.outSlope)*(number(next.time)-number(k.time))*out:number(k.value),previous&&Number.isFinite(number(k.inSlope))?number(k.value)-number(k.inSlope)*(number(k.time)-number(previous.time))*inside:number(k.value)];
  });};
  return Math.max(0,...bounds(c.maxCurve),...(mode===2?bounds(c.minCurve):[]))*number(c.scalar,1);
}
const supportedModules=new Set(['InitialModule','EmissionModule','ShapeModule','SizeModule','ColorModule','UVModule','VelocityModule','RotationModule','RotationBySpeedModule','ForceModule','NoiseModule','ClampVelocityModule','TrailModule','CustomDataModule']);
const supportedShaders=new Set(['Mobile/Particles/Alpha Blended','Mobile/Particles/Additive','Epidgames/Mobile/Particles/Alpha Blended','Epidgames/Mobile/Particles/Additive','Shader Graphs/FX_TEX_Tint']);
/** Reject the whole prefab rather than silently dropping an authored module. */
export function validateParticleDefinition(definition:FilterDefinition):void {
  if(definition.nativeProjection&&!definition.nativeProjection.verified)throw new Error(definition.id+': '+definition.nativeProjection.reason);
  for(const emitter of definition.emitters){
    const fail=(reason:string):never=>{throw new Error(definition.id+' '+emitter.path+': '+reason);};
    const native=['Shader Graphs/FX_Glitch_OldTV','Shader Graphs/FX_Simple_Dissolve_Step'].includes(emitter.material.shaderName)&&emitter.material.nativeShader?.language==='GLSL300ES'&&emitter.material.nativeShader.fragment.startsWith('#version 300 es');
    if(!supportedShaders.has(emitter.material.shaderName)&&!native)fail('Unsupported original particle shader '+emitter.material.shaderName);
    for(const [name,module] of Object.entries(emitter.particle))if(object(module).enabled&&name.endsWith('Module')&&!supportedModules.has(name))fail('Unsupported source particle module '+name);
    const p=emitter.particle,initial=object(p.InitialModule),velocity=object(p.VelocityModule),shapeModule=object(p.ShapeModule),uv=object(p.UVModule),rotation=object(p.RotationModule);
    if(![0,1,4].includes(number(emitter.renderer.m_RenderMode)))fail('Unsupported source particle render mode '+emitter.renderer.m_RenderMode);
    if(number(emitter.renderer.m_RenderMode)===4&&(!emitter.meshKey||!definition.meshes?.[emitter.meshKey]))fail('Mesh render mode requires the original exported mesh');
    if(shapeModule.enabled&&![5,8,10,11,12,18].includes(number(shapeModule.type)))fail('Unsupported source particle shape '+shapeModule.type);
    if(velocity.enabled&&['orbitalX','orbitalY','orbitalZ','radial'].some(k=>object(velocity[k]).scalar&&maximumCurve(velocity[k])!==0))fail('Unsupported orbital/radial VelocityModule');
    if(rotation.enabled&&rotation.separateAxes&&['x','y'].some(k=>maximumCurve(rotation[k])!==0)&&!emitter.meshKey)fail('Unsupported 3D RotationModule');
    if(uv.enabled&&number(uv.timeMode)!==0)fail('Unsupported UVModule timeMode '+uv.timeMode);
    if(uv.enabled&&(number(uv.flipU)!==0||number(uv.flipV)!==0))fail('Unsupported UVModule random texture flip');
    if(object(object(p.EmissionModule).rateOverDistance).scalar&&maximumCurve(object(p.EmissionModule).rateOverDistance)!==0)fail('Unsupported distance emission');
    if(!(number(p.lengthInSec)>0)||!(number(p.simulationSpeed,1)>0))fail('Invalid particle duration or simulation speed');
  }
}
function integral(value:unknown,end:number,random:number){
  const c=object(value);if(number(c.minMaxState)===0||number(c.minMaxState)===3)return curve(c,0,random)*end;
  // Composite Simpson integration over normalized particle life, including weighted curves.
  const n=64,h=end/n;let sum=curve(c,0,random)+curve(c,end,random);
  for(let i=1;i<n;i++)sum+=(i%2?4:2)*curve(c,i*h,random);return sum*h/3;
}
function accelerationIntegral(value:unknown,end:number,random:number){
  const c=object(value);if(number(c.minMaxState)===0||number(c.minMaxState)===3)return .5*curve(c,0,random)*end*end;
  const n=64,h=end/n;let sum=curve(c,0,random)*end;
  for(let i=1;i<n;i++)sum+=(i%2?4:2)*curve(c,i*h,random)*(end-i*h);return sum*h/3;
}
/** Seeded smooth lattice noise; source module controls are retained, Unity's kernel is not claimed. */
function latticeNoise(x:number,y:number,z:number,seed:number):number{
  const ix=Math.floor(x),iy=Math.floor(y),iz=Math.floor(z),fade=(t:number)=>t*t*t*(t*(t*6-15)+10),fx=fade(x-ix),fy=fade(y-iy),fz=fade(z-iz);
  let sum=0;for(let a=0;a<2;a++)for(let b=0;b<2;b++)for(let c=0;c<2;c++){
    let h=seed^Math.imul(ix+a,73856093)^Math.imul(iy+b,19349663)^Math.imul(iz+c,83492791);h=Math.imul(h^h>>>16,0x45d9f3b);h=Math.imul(h^h>>>16,0x45d9f3b);
    sum+=(((h^h>>>16)>>>0)/4294967296*2-1)*(a?fx:1-fx)*(b?fy:1-fy)*(c?fz:1-fz);
  }return sum;
}
function noiseOffset(position:Vec,module:Json,age:number,life:number,mix:number,seed:number):Vec{
  const t=life>0&&Number.isFinite(life)?Math.min(1,age/life):0,f=number(module.frequency,1),
    scroll=(module.scrollSpeed===undefined?0:curve(module.scrollSpeed,t,mix))*age,
    octaves=Math.max(1,Math.min(4,number(module.octaves,1))),out={x:0,y:0,z:0};
  for(const axis of ['x','y','z'] as const){
    let value=0,a=1,scale=1;
    for(let i=0;i<octaves;i++){
      value+=a*latticeNoise(position.x*f*scale+scroll,position.y*f*scale,position.z*f*scale,seed^hash(axis));
      a*=number(module.octaveMultiplier,.5);scale*=number(module.octaveScale,2);
    }
    if(module.remapEnabled)value=curve(axis==='x'?module.remap:module['remap'+axis.toUpperCase()],Math.max(0,Math.min(1,(value+1)/2)),mix);
    const strength=curve(module.separateAxes&&axis!=='x'?module['strength'+axis.toUpperCase()]:module.strength,t,mix),
      amount=module.positionAmount===undefined?1:curve(module.positionAmount,t,mix);
    out[axis]=value*strength*amount/(module.damping&&f?f:1);
  }
  return out;
}
function emitterSamples(emitter:FilterEmitter,seconds:number,seed:number,shaderTime:number,meshes?:Record<string,FilterMesh>):FilterParticle[]{
  const p=emitter.particle,initial=object(p.InitialModule),emission=object(p.EmissionModule),shapeModule=object(p.ShapeModule),velocity=object(p.VelocityModule),sizes=object(p.SizeModule);
  const duration=number(p.lengthInSec,1),speed=number(p.simulationSpeed,1),t=seconds*speed-curve(p.startDelay,0),maxLife=maximumCurve(initial.startLifetime);
  if(t<0||!emission.enabled)return [];
  const births:{time:number;index:number}[]=[],lastEmission=p.looping?t:Math.min(t,duration),rateMix=rng(seed^hash(emitter.objectKey+':rate'))();
  const cycleTotal=integral(emission.rateOverTime,1,rateMix)*duration;
  const constantRate=[0,3].includes(number(object(emission.rateOverTime).minMaxState))?curve(emission.rateOverTime,0,rateMix):undefined;
  const cumulative=(at:number)=>{at=Math.max(0,at);const cycles=Math.floor(at/duration),local=(at-cycles*duration)/duration;return cycles*cycleTotal+integral(emission.rateOverTime,local,rateMix)*duration;};
  const first=Math.max(1,Math.ceil(cumulative(t-maxLife))),last=Math.floor(cumulative(lastEmission)+1e-10);
  for(let i=first;i<=last;i++){
    if(constantRate!==undefined){if(constantRate>0)births.push({time:i/constantRate,index:i});continue;}
    let low=0,high=lastEmission;
    for(let step=0;step<40;step++){const mid=(low+high)/2;if(cumulative(mid)<i)low=mid;else high=mid;}
    births.push({time:(low+high)/2,index:i});
  }
  for(const [burstIndex,raw] of array(emission.m_Bursts).entries()){
    const burst=object(raw);
    const last=p.looping&&Number.isFinite(maxLife)?Math.floor(t/duration):0,first=p.looping?Math.max(0,Math.ceil((t-maxLife)/duration)):0;
    for(let cycle=first;cycle<=last;cycle++)for(let repeat=0;repeat<number(burst.cycleCount,1);repeat++){
      const at=cycle*duration+number(burst.time)+repeat*number(burst.repeatInterval);
      const burstSeed=hash(emitter.objectKey+':'+cycle+':'+burstIndex+':'+repeat),random=rng(seed^burstSeed);
      if(random()>=number(burst.probability,1))continue;
      const count=Math.max(0,Math.round(curve(burst.countCurve,(at%duration)/duration,random())));
      for(let i=0;i<count;i++)births.push({time:at,index:hash(burstSeed+':'+i)});
    }
  }
  births.sort((a,b)=>a.time-b.time);const result:FilterParticle[]=[],limit=number(initial.maxNumParticles,1000),pixel=emitter.pixelScale;
  for(const birth of births){
    if(result.length>=limit)break;
    const birthProgress=((birth.time%duration)+duration)%duration/duration;
    const birthSeed=seed^hash(emitter.objectKey)^Math.imul(birth.index+1,0x9e3779b1);
    const random=rng(birthSeed),life=curve(initial.startLifetime,birthProgress,random()),age=t-birth.time;
    if(age<0||age>=life)continue;const progress=Number.isFinite(life)?age/life:0,mix=random();
    const shaped=shape(shapeModule,random),startSpeed=curve(initial.startSpeed,birthProgress,random());
    const movement:Vec={x:shaped.direction.x*startSpeed,y:shaped.direction.y*startSpeed,z:shaped.direction.z*startSpeed};
    const displacement={x:movement.x*age,y:movement.y*age,z:movement.z*age};
    if(velocity.enabled){for(const axis of ['x','y','z'] as const){movement[axis]+=curve(velocity[axis],progress,mix);displacement[axis]+=Number.isFinite(life)?integral(velocity[axis],progress,mix)*life:curve(velocity[axis],0,mix)*age;}}
    const modifier=velocity.enabled?curve(velocity.speedModifier,progress,mix):1;
    movement.x*=modifier;movement.y*=modifier;movement.z*=modifier;
    displacement.x*=modifier;displacement.y*=modifier;displacement.z*=modifier;
    const force=object(p.ForceModule);
    if(force.enabled)for(const axis of ['x','y','z'] as const){
      displacement[axis]+=Number.isFinite(life)?accelerationIntegral(force[axis],progress,mix)*life*life:.5*curve(force[axis],0,mix)*age*age;
      movement[axis]+=Number.isFinite(life)?integral(force[axis],progress,mix)*life:curve(force[axis],0,mix)*age;
    }
    const gravity=initial.gravityModifier===undefined?0:curve(initial.gravityModifier,progress,mix);
    if(gravity){movement.y-=9.81*gravity*age;displacement.y-=.5*9.81*gravity*age*age;}
    const clampVelocity=object(p.ClampVelocityModule);
    if(clampVelocity.enabled){
      const before={...movement},speed=Math.hypot(movement.x,movement.y,movement.z),damp=Math.max(0,Math.min(1,number(clampVelocity.dampen))),
        separate=Boolean(clampVelocity.separateAxes??clampVelocity.separateAxis);
      if(separate)for(const axis of ['x','y','z'] as const){
        const cap=Math.max(0,curve(clampVelocity[axis],progress,mix));
        if(Math.abs(movement[axis])>cap)movement[axis]*=(1-damp)+damp*cap/Math.abs(movement[axis]);
      }else{
        const cap=Math.max(0,curve(clampVelocity.magnitude,progress,mix));
        if(speed>cap&&speed)movement.x*=1-damp+damp*cap/speed,movement.y*=1-damp+damp*cap/speed,movement.z*=1-damp+damp*cap/speed;
      }
      let drag=clampVelocity.drag===undefined?0:curve(clampVelocity.drag,progress,mix);
      if(clampVelocity.multiplyDragByParticleSize)drag*=curve(initial.startSize,birthProgress,mix);
      if(clampVelocity.multiplyDragByParticleVelocity)drag*=Math.hypot(movement.x,movement.y,movement.z);
      if(drag)movement.x*=Math.max(0,1-drag*age),movement.y*=Math.max(0,1-drag*age),movement.z*=Math.max(0,1-drag*age);
      for(const axis of ['x','y','z'] as const)displacement[axis]+=(movement[axis]-before[axis])*age;
    }
    const basePosition:Vec={x:shaped.position.x+displacement.x,y:shaped.position.y+displacement.y,z:shaped.position.z+displacement.z};
    const noise=object(p.NoiseModule),noiseVector=noise.enabled?noiseOffset(basePosition,noise,age,life,mix,birthSeed):{x:0,y:0,z:0};
    const position=rotateQuaternion({x:basePosition.x+noiseVector.x,y:basePosition.y+noiseVector.y,z:basePosition.z+noiseVector.z},emitter.transform.m_LocalRotation);
    const direction=rotateQuaternion(movement,emitter.transform.m_LocalRotation),localPosition=vec(emitter.transform.m_AnchoredPosition??emitter.transform.m_LocalPosition);
    const startWidth=curve(initial.startSize,birthProgress,random()),startHeight=initial.size3D?curve(initial.startSizeY,birthProgress,random()):startWidth;
    const sizeScaleX=sizes.enabled?curve(sizes.curve,progress,mix):1;
    const sizeScaleY=sizes.enabled?(sizes.separateAxes?curve(sizes.y,progress,mix):sizeScaleX):1;
    let width=startWidth*sizeScaleX,height=startHeight*sizeScaleY;
    const initialColor=colorGradient(initial.startColor,birthProgress,random()),overLife=object(p.ColorModule).enabled?colorGradient(object(p.ColorModule).gradient,progress,mix):{r:1,g:1,b:1,a:1};
    const r=emitter.renderer,stretched=r.m_RenderMode===1,pivot=vec(r.m_Pivot),originalHeight=height;
    const speed2D=Math.hypot(direction.x,direction.y);
    const stretchBase=initial.size3D?startWidth*sizeScaleY:width;
    const signedLength=stretched?stretchBase*number(r.m_LengthScale,1)+speed2D*number(r.m_VelocityScale):height;
    if(stretched)height=Math.abs(signedLength);
    const rotation=object(p.RotationModule),angular=rotation.enabled?(Number.isFinite(life)?integral(rotation.curve,progress,mix)*life:curve(rotation.curve,0,mix)*age):0;
    const angular3=(value:unknown)=>value===undefined?0:rotation.enabled?(Number.isFinite(life)?integral(value,progress,mix)*life:curve(value,0,mix)*age):0;
    const angularX=rotation.enabled&&rotation.separateAxes?angular3(rotation.x):0,angularY=rotation.enabled&&rotation.separateAxes?angular3(rotation.y):0;
    const rotBySpeed=object(p.RotationBySpeedModule);
    let bySpeed=0;
    if(rotBySpeed.enabled){
      const range=object(rotBySpeed.range),speed=Math.hypot(movement.x,movement.y,movement.z),
        u=Math.max(0,Math.min(1,(speed-number(range.x))/(number(range.y,1)-number(range.x)||1)));
      bySpeed=(rotBySpeed.separateAxes?curve(rotBySpeed.z??rotBySpeed.curve,u,mix):curve(rotBySpeed.curve,u,mix))*age;
    }
    const angle=stretched?-Math.atan2(direction.y,direction.x)+Math.PI/2:-curve(initial.startRotation,birthProgress,random())-angular-bySpeed;
    let meshParticle:FilterParticle['mesh'];
    if(emitter.meshKey){
      const mesh=meshes?.[emitter.meshKey];if(!mesh)throw new Error('Missing original particle mesh for '+emitter.path+': '+emitter.meshKey);
      const pivot=vec(emitter.renderer.m_Pivot),positions:number[]=[];
      for(const vertex of mesh.vertices){
        const lx=(vertex[0]-pivot.x)*width,ly=(vertex[1]-pivot.y)*height,lz=(number(vertex[2])-pivot.z)*width,
          y1=ly*Math.cos(angularX)-lz*Math.sin(angularX),z1=ly*Math.sin(angularX)+lz*Math.cos(angularX),
          x1=lx*Math.cos(angularY)+z1*Math.sin(angularY),
          x2=x1*Math.cos(angle)-y1*Math.sin(angle),y2=x1*Math.sin(angle)+y1*Math.cos(angle),
          wx=position.x+localPosition.x+x2,wy=position.y+localPosition.y+y2;
        positions.push(wx*pixel,-wy*pixel);
      }
      const indices=(Array.isArray(mesh.triangles[0])?(mesh.triangles as (number[]|number[][])[]).flat(2):mesh.triangles) as number[];
      meshParticle={positions,uvs:mesh.uv0.flatMap(a=>[a[0],1-a[1]]),indices};
    }else if(stretched&&!emitter.material.nativeShader){
      // Unity StretchedBillboard: U runs along velocity (0 at leading head, 1 at trailing tail), V spans width.
      const dirX=speed2D>1e-8?direction.x/speed2D:0,dirY=speed2D>1e-8?direction.y/speed2D:1;
      const sideX=-dirY,sideY=dirX;
      const head=-pivot.y*originalHeight,tail=head-signedLength;
      const left=(-.5-pivot.x)*width,right=(.5-pivot.x)*width;
      const cx=position.x+localPosition.x,cy=position.y+localPosition.y;
      const vtx=(along:number,across:number):[number,number]=>[(cx+dirX*along+sideX*across)*pixel,-(cy+dirY*along+sideY*across)*pixel];
      meshParticle={
        positions:[...vtx(head,left),...vtx(head,right),...vtx(tail,right),...vtx(tail,left)],
        uvs:[0,0,0,1,1,1,1,0],
        indices:[0,1,2,0,2,3],
      };
    }
    const uv=object(p.UVModule),singleRow=number(uv.animationType)===1,columns=Math.max(1,number(uv.tilesX,1)),rows=Math.max(1,number(uv.tilesY,1)),total=singleRow?columns:number(uv.mode)===1?Math.max(1,emitter.sprites.length):columns*rows;
    const custom=object(p.CustomDataModule),customData=custom.enabled&&number(custom.mode0)===1?Array.from({length:4},(_,i)=>i<number(custom.vectorComponentCount0,4)?curve(custom['vector0_'+i],progress,mix):0) as [number,number,number,number]:undefined;
    const frameProgress=uv.enabled?curve(uv.frameOverTime,progress,mix)*number(uv.cycles,1)+curve(uv.startFrame,0,mix)/total:0,
      frame=Math.min(total-1,Math.floor(((frameProgress%1)+1)%1*total)),textureFrame=uv.enabled&&number(uv.mode)===0?{x:frame%columns/columns,y:(singleRow?number(uv.rowIndex,0):Math.floor(frame/columns))/rows,width:1/columns,height:1/rows}:undefined;
    const channel=(a:number,b:number)=>Math.round(Math.max(0,Math.min(1,a*b))*255);
    result.push({id:emitter.path+'#'+birth.time.toFixed(6)+'#'+birth.index,emitterPath:emitter.path,textureUrl:uv.enabled&&number(uv.mode)===1?emitter.sprites[frame]?.url??'':emitter.material.textureUrl??emitter.sprites[0]?.url??'',textureFrame,canvasTransform:emitter.canvasTransform,
      x:meshParticle?0:(position.x+localPosition.x)*pixel,y:meshParticle?0:-(position.y+localPosition.y)*pixel,width:Math.abs(width*pixel),height:Math.abs(height*pixel),rotation:angle,
      anchorX:.5-number(pivot.x),anchorY:.5-number(pivot.y)*(height?originalHeight/height:1),color:(channel(initialColor.r,overLife.r)<<16)|(channel(initialColor.g,overLife.g)<<8)|channel(initialColor.b,overLife.b),
      alpha:Math.max(0,Math.min(1,initialColor.a*overLife.a)),blend:number(object(emitter.material.blend.destBlend).val)===1?'add':'normal',mesh:meshParticle,
      nativeShader:emitter.material.nativeShader?{time:shaderTime,color:[initialColor.r*overLife.r,initialColor.g*overLife.g,initialColor.b*overLife.b,initialColor.a*overLife.a],customData}:undefined});
  }
  return result;
}

/** Absolute phase-local sampling; the explicit seed differs from Unity's auto-random stream. */
export function sampleFilterParticles(definition:FilterDefinition,seconds:number,phase?:'Start'|'Loop'|'End',shaderTime=seconds):FilterParticle[]{
  validateParticleDefinition(definition);
  if(seconds<0||!Number.isFinite(seconds))return [];
  const start=definition.phaseDurations.Start??0,active=phase??(seconds<start?'Start':'Loop'),time=phase?seconds:active==='Loop'?seconds-start:seconds;
  return definition.emitters.filter(e=>e.phase===active).flatMap(e=>emitterSamples(e,time,definition.seed,shaderTime,definition.meshes));
}
export function particleDefinitionDuration(definition:FilterDefinition):number {
  return Math.max(0,...definition.emitters.map(e=>{
    const p=e.particle;if(p.looping)return Infinity;
    return (curve(p.startDelay,0)+number(p.lengthInSec)+maximumCurve(object(p.InitialModule).startLifetime))/number(p.simulationSpeed,1);
  }));
}
export function applyParticleCanvasTransform(target:Container,m:NonNullable<FilterEmitter['canvasTransform']>):void {
  target.transform.updateLocalTransform();target.transform.setFromMatrix(new Matrix(m.a,m.b,m.c,m.d,m.tx,m.ty).append(target.localTransform));
}
export async function createFilterParticlePlayback(definition:FilterDefinition):Promise<FilterPlayback>{
  validateParticleDefinition(definition);
  const urls=[...new Set(definition.emitters.flatMap(e=>[...e.sprites.map(s=>s.url),...(e.material.textureUrl?[e.material.textureUrl]:[])]))],textures=new Map<string,Texture>(),frames=new Map<string,Texture>();
  await Promise.all(urls.map(async url=>textures.set(url,await Assets.load<Texture>(url))));
  const view=new Container();view.eventMode='none';const sprites:(Sprite|NativeParticleMesh|SimpleMesh)[]=[];let elapsed=0,shaderElapsed=0,ending=false;
  const trailConfig=new Map<string,Json>();for(const e of definition.emitters){const t=object(e.particle.TrailModule);if(t.enabled)trailConfig.set(e.path,t);}
  const trailHistory=new Map<string,{x:number;y:number;width:number;color:number;alpha:number;time:number}[]>(),trails=new Map<string,SimpleMesh>();
  const TRAIL_POINTS=12,trailUV=new Float32Array(TRAIL_POINTS*2*2),trailIndices=new Uint16Array((TRAIL_POINTS-1)*6);
  for(let i=0;i<TRAIL_POINTS;i++){const u=i/(TRAIL_POINTS-1);trailUV[i*4]=u;trailUV[i*4+1]=1;trailUV[i*4+2]=u;trailUV[i*4+3]=0;}
  for(let i=0;i<TRAIL_POINTS-1;i++){const a=i*2,b=a+1,c=a+2,d=a+3,at=i*6;trailIndices[at]=a;trailIndices[at+1]=b;trailIndices[at+2]=c;trailIndices[at+3]=b;trailIndices[at+4]=d;trailIndices[at+5]=c;}
  let lastElapsed=0;
  const canvas=(target:Container,p:FilterParticle)=>{if(p.canvasTransform)applyParticleCanvasTransform(target,p.canvasTransform);};
  const renderTrail=(p:FilterParticle,config:Json,points:{x:number;y:number;width:number;color:number;alpha:number;time:number}[],texture:Texture)=>{
    const count=Math.min(TRAIL_POINTS,points.length);let mesh=trails.get(p.id);
    if(count<2){if(mesh)mesh.visible=false;return;}
    const positions=new Float32Array(TRAIL_POINTS*2*2);
    for(let i=0;i<TRAIL_POINTS;i++){
      const q=points[Math.min(i,count-1)],prev=points[Math.max(0,Math.min(count-1,i-1))],next=points[Math.min(count-1,i+1)],
        dx=next.x-prev.x,dy=next.y-prev.y,length=Math.hypot(dx,dy)||1,nx=-dy/length,ny=dx/length,
        u=i/(TRAIL_POINTS-1),w=Math.max(0,q.width*(config.widthOverTrail===undefined?1:curve(config.widthOverTrail,u,.5)));
      positions[i*4]=q.x+nx*w/2;positions[i*4+1]=q.y+ny*w/2;positions[i*4+2]=q.x-nx*w/2;positions[i*4+3]=q.y-ny*w/2;
    }
    if(!mesh){mesh=new SimpleMesh(texture,positions,trailUV,trailIndices,DRAW_MODES.TRIANGLES);mesh.eventMode='none';trails.set(p.id,mesh);view.addChild(mesh);}
    else{mesh.vertices=positions;mesh.texture=texture;}
    mesh.visible=true;mesh.tint=p.color;mesh.alpha=p.alpha*.7;mesh.blendMode=p.blend==='add'?BLEND_MODES.ADD:BLEND_MODES.NORMAL;canvas(mesh,p);
  };
  const render=()=>{
    const particles=sampleFilterParticles(definition,elapsed,ending?'End':undefined,shaderElapsed);
    if(elapsed<lastElapsed){trailHistory.clear();for(const mesh of trails.values())mesh.visible=false;}lastElapsed=elapsed;
    const alive=new Set<string>();
    for(let i=0;i<Math.max(particles.length,sprites.length);i++){
      const p=particles[i];let sprite:Sprite|NativeParticleMesh|SimpleMesh|undefined=sprites[i];if(!p){if(sprite)('view' in sprite?sprite.view:sprite).visible=false;continue;}
      let texture=textures.get(p.textureUrl);if(!texture)throw new Error('Original filter texture unavailable: '+p.textureUrl);
      if(p.textureFrame){const f=p.textureFrame,key=p.textureUrl+':'+[f.x,f.y,f.width,f.height].join(',');let cropped=frames.get(key);if(!cropped){cropped=new Texture(texture.baseTexture,new Rectangle(f.x*texture.width,f.y*texture.height,f.width*texture.width,f.height*texture.height));frames.set(key,cropped);}texture=cropped;}
      const trail=trailConfig.get(p.emitterPath);
      if(trail){
        const center=p.mesh?{x:p.mesh.positions.filter((_,i)=>i%2===0).reduce((a,b)=>a+b,0)/Math.max(1,p.mesh.positions.length/2),y:p.mesh.positions.filter((_,i)=>i%2===1).reduce((a,b)=>a+b,0)/Math.max(1,p.mesh.positions.length/2)}:{x:p.x,y:p.y},
          points=trailHistory.get(p.id)??[];
        points.push({...center,width:p.width,color:p.color,alpha:p.alpha,time:elapsed});
        const lifetime=trail.lifetime===undefined?1:Math.max(.01,curve(trail.lifetime,0,.5));
        while(points.length>2&&elapsed-points[0].time>lifetime)points.shift();
        if(points.length>TRAIL_POINTS)points.splice(0,points.length-TRAIL_POINTS);
        trailHistory.set(p.id,points);alive.add(p.id);renderTrail(p,trail,points,texture);
      }else if(trails.has(p.id)){
        trails.get(p.id)!.destroy({texture:false,baseTexture:false});trails.delete(p.id);trailHistory.delete(p.id);
      }
      if(p.mesh){
        let mesh:SimpleMesh|undefined=sprite instanceof SimpleMesh&&sprite.vertices.length===p.mesh.positions.length&&sprite.indices.length===p.mesh.indices.length?sprite:undefined;
        if(sprite&&!mesh){if('view' in sprite)sprite.dispose();else sprite.destroy({texture:false,baseTexture:false});}
        if(!mesh){mesh=new SimpleMesh(texture,new Float32Array(p.mesh.positions),new Float32Array(p.mesh.uvs),new Uint16Array(p.mesh.indices),DRAW_MODES.TRIANGLES);mesh.eventMode='none';view.addChild(mesh);sprites[i]=mesh;}
        else{mesh.vertices=new Float32Array(p.mesh.positions);mesh.uvs=new Float32Array(p.mesh.uvs);mesh.texture=texture;}
        mesh.visible=true;mesh.position.set(0,0);mesh.scale.set(1);mesh.rotation=0;mesh.skew.set(0);
        mesh.tint=p.color;mesh.alpha=p.alpha;mesh.blendMode=p.blend==='add'?BLEND_MODES.ADD:BLEND_MODES.NORMAL;canvas(mesh,p);continue;
      }
      if(p.nativeShader){
        if(sprite&&!('view' in sprite)){sprite.destroy({texture:false,baseTexture:false});sprite=undefined;}
        if(!sprite){const emitter=definition.emitters.find(e=>e.path===p.emitterPath)!;sprite=createNativeParticleMesh(emitter);sprites[i]=sprite;view.addChild(sprite.view);}
        if('view' in sprite){sprite.view.visible=true;sprite.update(p,texture);canvas(sprite.view,p);}continue;
      }
      if(!(sprite instanceof Sprite)){
        if(sprite){if('view' in sprite)sprite.dispose();else sprite.destroy({texture:false,baseTexture:false});}
        sprite=new Sprite(texture);sprite.eventMode='none';view.addChild(sprite);sprites[i]=sprite;
      }
      sprite.visible=true;sprite.texture=texture;sprite.scale.set(1);sprite.skew.set(0);sprite.position.set(p.x,p.y);sprite.anchor.set(p.anchorX,p.anchorY);sprite.width=p.width;sprite.height=p.height;
      sprite.rotation=p.rotation;sprite.tint=p.color;sprite.alpha=p.alpha;sprite.blendMode=p.blend==='add'?BLEND_MODES.ADD:BLEND_MODES.NORMAL;
      canvas(sprite,p);
    }
    for(const [id,mesh] of trails)if(!alive.has(id)){mesh.destroy({texture:false,baseTexture:false});trails.delete(id);trailHistory.delete(id);}
  };
  render();return {view,update:dt=>{elapsed+=dt;shaderElapsed+=dt;render();},end:()=>{ending=true;elapsed=0;render();return Math.max(definition.phaseDurations.End??0,...definition.emitters.filter(e=>e.phase==='End').map(e=>maximumCurve(object(e.particle.InitialModule).startLifetime)));},
    dispose:()=>{for(const sprite of sprites){if(!sprite)continue;if('view' in sprite)sprite.dispose();else sprite.destroy({texture:false,baseTexture:false});}for(const mesh of trails.values())mesh.destroy({texture:false,baseTexture:false});trails.clear();trailHistory.clear();view.destroy({children:true,texture:false,baseTexture:false});for(const frame of frames.values())frame.destroy(false);}};
}
function colorPlayback(color:{color:number;alpha:number}):FilterPlayback {
  const sprite=new Sprite(Texture.WHITE);sprite.anchor.set(.5);sprite.tint=color.color;sprite.alpha=color.alpha;sprite.eventMode='none';
  return {view:sprite,update:()=>{},resize:(width,height)=>{sprite.width=width;sprite.height=height;},dispose:()=>sprite.destroy({texture:false,baseTexture:false})};
}
interface Slot {slot:number;key:string;type:number;name:string;x:number;y:number;delay:number;elapsed:number;advanced:number;alive:boolean;playback?:FilterPlayback;load:Promise<void>}
interface Tail {playback:FilterPlayback;remaining:number}
/** Source-coordinate three-slot filter controller. Scene owns the only tick. */
export class FilterLayer extends Container {
  ready:Promise<void>=Promise.resolve();
  private options:FilterLayerOptions;private slots=new Map<number,Slot>();private tails:Tail[]=[];private diagnostics:FilterDiagnostic[]=[];
  private viewWidth:number;private viewHeight:number;private dead=false;private epoch=0;
  constructor(options:FilterLayerOptions){super();this.options=options;this.viewWidth=options.width;this.viewHeight=options.height;this.eventMode='none';this.interactiveChildren=false;this.sortableChildren=true;}
  private report(diagnostic:FilterDiagnostic){this.diagnostics.push({...diagnostic,epoch:this.epoch});if(this.diagnostics.length>256)this.diagnostics.shift();}
  enter(event:Record<string,unknown>,epoch:number,reset=false){
    if(this.dead)return;if(reset)this.clear();this.epoch=epoch;
    const types=array(event.FilterType),names=array(event.Filter),xs=array(event.FilterPosX),ys=array(event.FilterPosY),delays=array(event.FilterDelay);
    for(let slot=0;slot<3;slot++){
      const type=finite(types[slot]),name=typeof names[slot]==='string'?names[slot] as string:'',key=type+':'+name,old=this.slots.get(slot);
      const color=type===1?parseFilterColor(name):undefined;
      const valid=type===3&&Boolean(name)||type===1&&Boolean(color);
      if(!valid){if(old){this.slots.delete(slot);this.retire(old,false);}if(type&&type!==1)this.report({code:'unsupported-filter-type',message:'Filter type has no renderer: '+type,slot,resource:name});else if(type===1&&!color)this.report({code:'invalid-filter-color',message:'Expected an original RGBA hex color',slot,resource:name});continue;}
      const x=finite(xs[slot]),y=-finite(ys[slot]);
      if(old?.key===key){old.x=x;old.y=y;old.playback?.view.position.set(x,y);continue;}
      if(old){this.slots.delete(slot);this.retire(old,false);}
      const state:Slot={slot,key,type,name,x,y,delay:Math.max(0,finite(delays[slot])),elapsed:0,advanced:0,alive:true,load:Promise.resolve()};this.slots.set(slot,state);
      state.load=(async()=>{
        let playback:FilterPlayback;
        try{
          if(type===1)playback=(this.options.createColor??colorPlayback)(color!);
          else if(this.options.createResource)playback=await this.options.createResource(name);
          else{
            if(!/^[A-Za-z0-9_-]+$/.test(name))throw new Error('Invalid original filter resource key '+name);
            const definition=this.options.definitions?.[name]??rebaseAssetData(await Assets.load<FilterDefinition>(assetURL('/data/filters/'+name+'.runtime.json')));
            playback=await createFilterParticlePlayback(definition);
          }
        }catch(error){if(state.alive&&!this.dead)this.report({code:'filter-load-failed',message:String(error),slot,resource:name});return;}
        if(!state.alive||this.dead){playback.dispose();return;}
        state.playback=playback;playback.view.zIndex=slot;playback.view.position.set(state.x,state.y);playback.resize?.(this.viewWidth,this.viewHeight);
        this.addChild(playback.view);this.advance(state);
      })();
    }
    this.ready=Promise.all([...this.slots.values()].map(state=>state.load)).then(()=>{});this.sortChildren();
  }
  private advance(state:Slot){
    const playback=state.playback;if(!playback)return;const local=state.elapsed-state.delay;playback.view.visible=local>=0;
    if(local<0)return;const delta=local-state.advanced;if(delta>0){playback.update(delta);state.advanced=local;}
  }
  private retire(state:Slot,immediate:boolean){
    state.alive=false;const playback=state.playback;state.playback=undefined;if(!playback)return;
    const duration=!immediate&&state.type===3&&playback.view.visible?playback.end?.()??0:0;
    if(duration>0)this.tails.push({playback,remaining:duration});else{playback.view.removeFromParent();playback.dispose();}
  }
  tick(seconds:number){
    if(this.dead||!Number.isFinite(seconds)||seconds<0)return;
    for(const state of this.slots.values()){state.elapsed+=seconds;this.advance(state);}
    for(const tail of this.tails){const dt=Math.min(seconds,tail.remaining);tail.playback.update(dt);tail.remaining-=dt;if(tail.remaining<=1e-10){tail.playback.view.removeFromParent();tail.playback.dispose();}}
    this.tails=this.tails.filter(tail=>tail.remaining>1e-10);
  }
  resize(width:number,height:number){this.viewWidth=Math.max(1,finite(width,1));this.viewHeight=Math.max(1,finite(height,1));for(const state of this.slots.values())state.playback?.resize?.(this.viewWidth,this.viewHeight);}
  clear(){for(const state of this.slots.values())this.retire(state,true);this.slots.clear();for(const tail of this.tails){tail.playback.view.removeFromParent();tail.playback.dispose();}this.tails=[];this.ready=Promise.resolve();}
  getDiagnostics():readonly FilterDiagnostic[]{return this.diagnostics.map(d=>({...d}));}
  override destroy(options?:boolean|IDestroyOptions){if(this.dead)return;this.dead=true;this.clear();super.destroy(options);}
}
