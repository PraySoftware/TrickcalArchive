import {Assets,BLEND_MODES,Container,DRAW_MODES,SimpleMesh,Texture,type IDestroyOptions} from 'pixi.js';
import {evaluateUnityCurve,type UnityMinMaxCurve} from '../render/effects.ts';
import {sampleEffectGradient} from '../render/tmp-effect.ts';
import type {FilterDefinition,FilterEmitter} from '../render/filters.ts';

type Json=Record<string,any>;
type V={x:number;y:number;z:number};
const n=(v:unknown,fallback=0)=>Number.isFinite(Number(v))?Number(v):fallback;
const v=(a:Json|undefined,scalar=0):V=>({x:n(a?.x,scalar),y:n(a?.y,scalar),z:n(a?.z,scalar)});
const add=(a:V,b:V):V=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z});
const mul=(a:V,k:number):V=>({x:a.x*k,y:a.y*k,z:a.z*k});
const length=(a:V)=>Math.hypot(a.x,a.y,a.z);
const clamp=(a:number)=>Math.max(0,Math.min(1,a));
const c=(value:Json|undefined,time=0,random=.5,fallback=0)=>value?evaluateUnityCurve(value as UnityMinMaxCurve,time,random):fallback;
const hash=(s:string)=>{let h=2166136261;for(const a of s)h=Math.imul(h^a.charCodeAt(0),16777619);return h>>>0;};
function random(seed:number){let x=seed>>>0;return()=>{x=(x+0x6d2b79f5)>>>0;let t=Math.imul(x^x>>>15,1|x);t^=t+Math.imul(t^t>>>7,61|t);return ((t^t>>>14)>>>0)/4294967296;};}
function rotate(p:V,r:V):V{
  const a={x:p.x*Math.cos(r.z)-p.y*Math.sin(r.z),y:p.x*Math.sin(r.z)+p.y*Math.cos(r.z),z:p.z};
  const b={x:a.x,y:a.y*Math.cos(r.x)-a.z*Math.sin(r.x),z:a.y*Math.sin(r.x)+a.z*Math.cos(r.x)};
  return {x:b.x*Math.cos(r.y)+b.z*Math.sin(r.y),y:b.y,z:-b.x*Math.sin(r.y)+b.z*Math.cos(r.y)};
}
function quaternion(p:V,q:Json={w:1}):V{
  const x=n(q.x),y=n(q.y),z=n(q.z),w=n(q.w,1),tx=2*(y*p.z-z*p.y),ty=2*(z*p.x-x*p.z),tz=2*(x*p.y-y*p.x);
  return {x:p.x+w*tx+y*tz-z*ty,y:p.y+w*ty+z*tx-x*tz,z:p.z+w*tz+x*ty-y*tx};
}
export interface PopupEmitter extends FilterEmitter {
  activeInHierarchy:boolean;group:'background'|'butterfly';uiParticle:Json;meshKey?:string;
  hierarchy:{path:string;active:boolean;transform:Json}[];
}
export interface PopupParticleDefinition extends Omit<FilterDefinition,'emitters'> {
  emitters:PopupEmitter[];meshes:Record<string,{vertices:number[][];uv0:number[][];triangles:number[][][];normals?:number[][]|null}>;
  nativeLifecycle?:{butterfly?:{restartSeconds:number;hideAfterSeconds:number}};
  [key:string]:unknown;
}
export interface PopupParticleDiagnostic {code:string;message:string;emitterPath?:string}
export interface PopupParticleSample {
  id:string;emitterPath:string;textureUrl:string;meshKey?:string;positions:number[];uvs:number[];indices:number[];
  color:number;alpha:number;blend:'normal'|'add';
}
type Motion={age:number;position:V;rotation:V;velocity:V};
type Birth={time:number;index:number;origin?:V;inheritedVelocity?:V};
type Born={emitter:PopupEmitter;birth:Birth;life:number;mix:number;size:V;rotation:V;position:V;velocity:V;seed:number;color:number[]};
const STEP=1/60;
/** Direct scalar translation of the recovered GLES3 FX_Butterfly vertex program. */
export function deformPopupButterfly(point:V,normal:V,u:number,time:number,parameters:{amplitude:number;speed:number}):V{
  const offset=Math.cos(time*parameters.speed)*clamp(u*parameters.amplitude)*.5;
  return {x:point.x+normal.x*offset,y:point.y+(normal.y+1)*offset,z:point.z+normal.z*offset};
}
/** SetRandomStartPosAndRot0x71cdc04: source ranges/edge margins with a web RNG. */
export function popupButterflyStart(seed:number,width:number,height:number,cycle:number){
  const rng=random(seed^Math.imul(cycle+1,0x9e3779b1)),rx=rng()*200-100,ry=rng()*200-100;
  const position={x:rx+(rx<0?-1:1)*(width/2+100),y:ry+(ry<0?-1:1)*(height/2+100),z:0};
  const angle=Math.acos(clamp((-position.y/Math.hypot(position.x,position.y)+1)/2)*2-1);
  return {position,rotation:position.x>0?angle:-angle};
}

function gradient(source:Json|undefined,t:number,mix:number):number[]{
  if(!source)return [1,1,1,1];
  const color=(a:Json|undefined)=>[n(a?.r,1),n(a?.g,1),n(a?.b,1),n(a?.a,1)];
  switch(n(source.minMaxState)){
    case 0:return color(source.maxColor);
    case 1:return sampleEffectGradient(source.maxGradient,t);
    case 4:return sampleEffectGradient(source.maxGradient,mix);
    default:{const a=source.minMaxState===2?color(source.minColor):sampleEffectGradient(source.minGradient,t),b=source.minMaxState===2?color(source.maxColor):sampleEffectGradient(source.maxGradient,t);return a.map((x,i)=>x+(b[i]-x)*mix);}
  }
}
function shape(s:Json,rng:()=>number):{position:V;direction:V}{
  if(!s.enabled)return {position:v(undefined),direction:{x:0,y:0,z:1}};
  const angle=rng()*n(s.arc?.value,360)*Math.PI/180,radius=n(s.radius?.value,1),inner=radius*(1-n(s.radiusThickness,1));
  const r=Math.sqrt(inner*inner+rng()*(radius*radius-inner*inner));let p:V,d:V;
  if(s.type===12){p={x:(rng()*2-1)*radius,y:0,z:0};d={x:0,y:1,z:0};}
  // Unity 6000.3 ParticleSystemShapeType.Rectangle=18; source m_Scale sizes the XY plane.
  else if(s.type===18){p={x:rng()-.5,y:rng()-.5,z:0};d={x:0,y:0,z:1};}
  else if(s.type===4||s.type===8){const tilt=n(s.angle)*Math.PI/180,z=s.type===8?rng()*n(s.length):0;p={x:Math.cos(angle)*(r+z*Math.tan(tilt)),y:Math.sin(angle)*(r+z*Math.tan(tilt)),z};d={x:Math.cos(angle)*Math.sin(tilt),y:Math.sin(angle)*Math.sin(tilt),z:Math.cos(tilt)};}
  else if(s.type===10||s.type===11){p={x:Math.cos(angle)*r,y:Math.sin(angle)*r,z:0};d={x:Math.cos(angle),y:Math.sin(angle),z:0};}
  else throw Error('Unsupported popup ShapeModule '+s.type);
  const scale=v(s.m_Scale,1),euler=mul(v(s.m_Rotation),Math.PI/180);
  return {position:add(rotate({x:p.x*scale.x,y:p.y*scale.y,z:p.z*scale.z},euler),v(s.m_Position)),direction:rotate(d,euler)};
}
/** Seeded smooth lattice noise; module controls are retained, Unity's kernel/seed are not claimed. */
function noise(x:number,y:number,z:number,seed:number):number{
  const ix=Math.floor(x),iy=Math.floor(y),iz=Math.floor(z),fade=(t:number)=>t*t*t*(t*(t*6-15)+10),fx=fade(x-ix),fy=fade(y-iy),fz=fade(z-iz);
  let sum=0;for(let a=0;a<2;a++)for(let b=0;b<2;b++)for(let c=0;c<2;c++){
    let h=seed^Math.imul(ix+a,73856093)^Math.imul(iy+b,19349663)^Math.imul(iz+c,83492791);h=Math.imul(h^h>>>16,0x45d9f3b);h=Math.imul(h^h>>>16,0x45d9f3b);
    sum+=(((h^h>>>16)>>>0)/4294967296*2-1)*(a?fx:1-fx)*(b?fy:1-fy)*(c?fz:1-fz);
  }return sum;
}
function born(e:PopupEmitter,b:Birth,seed:number):Born{
  const rng=random(seed^hash(e.objectKey)^Math.imul(b.index+1,0x9e3779b1)),p=e.particle as Json,i=p.InitialModule,t=b.time/n(p.lengthInSec,1),mix=rng(),shaped=shape(p.ShapeModule,rng);
  const size=c(i.startSize,t,rng(),1),speed=c(i.startSpeed,t,rng()),inherit=p.InheritVelocityModule;
  return {emitter:e,birth:b,seed,life:c(i.startLifetime,t,rng(),1),mix,size:{x:size,y:i.size3D?c(i.startSizeY,t,rng(),size):size,z:i.size3D?c(i.startSizeZ,t,rng(),size):size},
    rotation:{x:i.rotation3D?c(i.startRotationX,t,rng()):0,y:i.rotation3D?c(i.startRotationY,t,rng()):0,z:c(i.startRotation,t,rng())},
    position:add(shaped.position,b.origin??v(undefined)),velocity:add(mul(shaped.direction,speed),inherit?.enabled?mul(b.inheritedVelocity??v(undefined),c(inherit.m_Curve,t,mix)):v(undefined)),color:gradient(i.startColor,t,rng())};
}
function integrate(b:Born,age:number,cache:Map<string,Motion>,id:string):Motion{
  const target=Math.floor((age+1e-9)/STEP)*STEP,p=b.emitter.particle as Json;
  let m=cache.get(id);if(!m||m.age>target+1e-9)m={age:0,position:{...b.position},rotation:{...b.rotation},velocity:{...b.velocity}};
  for(let time=m.age;time<target-1e-9;time+=STEP){
    const t=clamp((time+STEP/2)/b.life),vel=p.VelocityModule,limit=p.ClampVelocityModule,rot=p.RotationBySpeedModule;
    let velocity={...b.velocity};
    if(vel?.enabled){velocity=add(velocity,{x:c(vel.x,t,b.mix),y:c(vel.y,t,b.mix),z:c(vel.z,t,b.mix)});velocity=mul(velocity,c(vel.speedModifier,t,b.mix,1));}
    velocity.y-=9.81*c(p.InitialModule.gravityModifier,t,b.mix)*time;
    if(limit?.enabled){
      const speed=length(velocity),cap=Math.max(0,c(limit.magnitude,t,b.mix)),d=clamp(n(limit.dampen));
      if(limit.separateAxis)for(const axis of ['x','y','z'] as const){const cap=Math.max(0,c(limit[axis],t,b.mix));if(Math.abs(velocity[axis])>cap)velocity[axis]*=(1-d)+d*cap/Math.abs(velocity[axis]);}
      else if(speed>cap&&speed)velocity=mul(velocity,1-d+d*cap/speed);
      let drag=c(limit.drag,t,b.mix);if(limit.multiplyDragByParticleSize)drag*=b.size.x;if(limit.multiplyDragByParticleVelocity)drag*=length(velocity);velocity=mul(velocity,Math.max(0,1-drag*STEP));
    }
    m.position=add(m.position,mul(velocity,STEP));m.velocity=velocity;
    if(rot?.enabled){const range=rot.range??{x:0,y:1},u=clamp((length(velocity)-n(range.x))/(n(range.y,1)-n(range.x)||1));m.rotation=add(m.rotation,mul({x:rot.separateAxes?c(rot.x,u,b.mix):0,y:rot.separateAxes?c(rot.y,u,b.mix):0,z:c(rot.curve,u,b.mix)},STEP));}
    const lifeRot=p.RotationModule;if(lifeRot?.enabled)m.rotation=add(m.rotation,mul({x:lifeRot.separateAxes?c(lifeRot.x,t,b.mix):0,y:lifeRot.separateAxes?c(lifeRot.y,t,b.mix):0,z:c(lifeRot.curve,t,b.mix)},STEP));
  }
  m.age=target;cache.set(id,m);return m;
}
function noiseOffset(b:Born,m:Motion,age:number):V{
  const s=(b.emitter.particle as Json).NoiseModule;if(!s?.enabled)return v(undefined);
  const t=clamp(age/b.life),f=n(s.frequency,1),scroll=c(s.scrollSpeed,t,b.mix)*age,octaves=Math.max(1,Math.min(4,n(s.octaves,1))),q=v(undefined);
  for(const axis of ['x','y','z'] as const){let value=0,a=1,scale=1;for(let i=0;i<octaves;i++){value+=a*noise(m.position.x*f*scale+scroll,m.position.y*f*scale,m.position.z*f*scale,b.seed^hash(axis+b.emitter.path));a*=n(s.octaveMultiplier,.5);scale*=n(s.octaveScale,2);}
    if(s.remapEnabled)value=c(axis==='x'?s.remap:s['remap'+axis.toUpperCase()],clamp((value+1)/2),b.mix);
    const strength=c(s.separateAxes&&axis!=='x'?s['strength'+axis.toUpperCase()]:s.strength,t,b.mix);
    q[axis]=value*strength*c(s.positionAmount,t,b.mix,1)/(s.damping&&f?f:1);
  }return q;
}
function transform(point:V,e:PopupEmitter):V{
  let out=point;
  const chain=e.hierarchy??[{path:e.path,active:true,transform:e.transform}];
  for(let j=chain.length-1;j>=0;j--){const t=chain[j].transform;
    // UIParticle zeros its RectTransform as a baking bridge; PS sizes use the source parent's 50x scale.
    const scale=v(t.m_LocalScale,1),leaf=j===chain.length-1;
    if(leaf&&scale.x===0&&scale.y===0&&scale.z===0){scale.x=scale.y=scale.z=1;}
    out=quaternion({x:out.x*scale.x,y:out.y*scale.y,z:out.z*scale.z},t.m_LocalRotation);
    const offset=t.m_AnchoredPosition?{...t.m_AnchoredPosition,z:n(t.m_LocalPosition?.z)}:t.m_LocalPosition;out=add(out,v(offset));
  }return out;
}
function projected(b:Born,m:Motion,age:number,id:string,definition:PopupParticleDefinition,shaderTime:number,start?:ReturnType<typeof popupButterflyStart>):PopupParticleSample{
  const e=b.emitter,p=e.particle as Json,t=clamp(age/b.life),size={...b.size},s=p.SizeModule;
  if(s?.enabled){size.x*=c(s.curve,t,b.mix,1);size.y*=c(s.separateAxes?s.y:s.curve,t,b.mix,1);size.z*=c(s.separateAxes?s.z:s.curve,t,b.mix,1);}
  const mesh=e.meshKey?definition.meshes[e.meshKey]:undefined,r=e.renderer as Json,pivot=v(r.m_Pivot),image=e.sprites[0];
  const vertices=mesh?.vertices??[[-.5,-.5,0],[.5,-.5,0],[.5,.5,0],[-.5,.5,0]];
  const floats=Object.fromEntries((e.material.data as Json).m_SavedProperties?.m_Floats??[]),butterfly=e.material.shaderName.includes('Butterfly');
  const position=add(m.position,noiseOffset(b,m,age)),points=vertices.map((original,index)=>{
    const raw=butterfly?Object.values(deformPopupButterfly({x:original[0],y:original[1],z:n(original[2])},v(mesh?.normals?.[index]?{x:mesh.normals[index][0],y:mesh.normals[index][1],z:mesh.normals[index][2]}:undefined),mesh?.uv0[index]?.[0]??0,shaderTime,{amplitude:n(floats.Vector1_b8d5fcb681ab475c88c6a87269575693,.5),speed:n(floats.Vector1_ed0cff0de4f9402ebc5d30805231c541,10)})):original;
    const local={x:(raw[0]-pivot.x)*size.x,y:(raw[1]-pivot.y)*size.y,z:(n(raw[2])-pivot.z)*size.z};
    let point=transform(add(rotate(local,m.rotation),position),e);if(start)point=add(rotate(point,{x:0,y:0,z:start.rotation}),start.position);return [point.x,-point.y];
  }).flat();
  const col=gradient(p.ColorModule?.enabled?p.ColorModule.gradient:undefined,t,b.mix).map((x,i)=>x*b.color[i]);
  const channel=(x:number)=>Math.round(clamp(x)*255);
  return {id,emitterPath:e.path,textureUrl:image?.url??e.material.textureUrl??'',meshKey:mesh?e.meshKey:undefined,positions:points,
    uvs:mesh?mesh.uv0.flatMap(a=>[a[0],1-a[1]]):[0,1,1,1,1,0,0,0],indices:mesh?mesh.triangles.flat(2):[0,1,2,0,2,3],
    color:(channel(col[0])<<16)|(channel(col[1])<<8)|channel(col[2]),alpha:clamp(col[3]),blend:n((e.material.blend as Json).destBlend?.val)===1?'add':'normal'};
}
function births(e:PopupEmitter,time:number):Birth[]{
  const p=e.particle as Json,emission=p.EmissionModule;if(!emission?.enabled||time<0)return [];
  const duration=n(p.lengthInSec,1),maxLife=Math.max(n(p.InitialModule.startLifetime.scalar,1),n(p.InitialModule.startLifetime.minScalar,1)),rate=c(emission.rateOverTime),end=p.looping?time:Math.min(time,duration),result:Birth[]=[];
  if(rate>0)for(let i=Math.max(1,Math.ceil((time-maxLife)*rate));i<=Math.floor(end*rate+1e-9);i++)result.push({time:i/rate,index:i});
  for(let cycle=p.looping?Math.max(0,Math.floor((time-maxLife)/duration)):0;cycle<=(p.looping?Math.floor(time/duration):0);cycle++){
    for(const [index,burst] of (emission.m_Bursts??[]).entries())for(let repeat=0;repeat<n(burst.cycleCount,1);repeat++){
      const at=cycle*duration+n(burst.time)+repeat*n(burst.repeatInterval);if(at>time)continue;
      const count=Math.round(c(burst.countCurve));for(let i=0;i<count;i++)result.push({time:at,index:0x100000+cycle*0x10000+index*1000+repeat*100+i});
    }
  }return result;
}
export function popupParticleDiagnostics(data:PopupParticleDefinition):PopupParticleDiagnostic[]{
  const diagnostics:PopupParticleDiagnostic[]=[{code:'unity-random-stream-differs',message:'Deterministic web seed; Unity auto-random sequence and Noise kernel differ.'}];
  for(const e of data.emitters.filter(e=>e.activeInHierarchy)){
    const p=e.particle as Json;
    if(p.NoiseModule?.enabled)diagnostics.push({code:'noise-kernel-approximation',emitterPath:e.path,message:'Uses source frequency/octaves/strength/damping/remap/positionAmount with a deterministic smooth lattice kernel.'});
    if(e.hierarchy?.some(h=>Object.values(h.transform.m_LocalScale??{}).every(x=>x===0)))diagnostics.push({code:'ui-particle-runtime-scale-one',emitterPath:e.path,message:'UIParticleUpdater.Refresh0x873522c calls UpdateTransformScale0x87307c0, forcing localScale=Vector3.one before mesh baking; parent transforms remain.'});
    if(e.material.shaderName.includes('Butterfly'))diagnostics.push({code:'butterfly-shader-bake-coordinates',emitterPath:e.path,message:'Recovered GLES3 cosine/UV deformation is applied in source mesh coordinates; exact UIParticle BakeMesh normal/space ordering is not yet calibrated. Source mesh has no normals; no normals are invented.'});
    if(p.SubModule?.enabled)diagnostics.push({code:'sub-emitter-attachment-approximation',emitterPath:e.path,message:'Birth attachment, source rateOverDistance and inherited velocity are sampled along the parent particle path; native local-space baking remains unverified.'});
  }return diagnostics;
}
/** Absolute sampling; an optional private motion cache makes successive display frames incremental. */
export function samplePopupParticles(data:PopupParticleDefinition,seconds:number,cache=new Map<string,Motion>(),options:{width?:number;height?:number;shaderTime?:number;butterflySeconds?:number}={}){
  const diagnostics=popupParticleDiagnostics(data),particles:PopupParticleSample[]=[],alive=new Set<string>();
  if(!Number.isFinite(seconds)||seconds<0)return {particles,diagnostics};
  const cycleLength=data.nativeLifecycle?.butterfly?.restartSeconds??20,hide=data.nativeLifecycle?.butterfly?.hideAfterSeconds??19;
  const butterflySeconds=options.butterflySeconds??seconds,cycle=Math.floor(butterflySeconds/cycleLength),local=butterflySeconds-cycle*cycleLength;
  const start=popupButterflyStart(data.seed,options.width??2560,options.height??1440,cycle);
  const active=data.emitters.filter(e=>e.activeInHierarchy),subKeys=new Set(active.flatMap(e=>((e.particle as Json).SubModule?.subEmitters??[]).map((s:Json)=>String(s.emitter.m_PathID))));
  const sample=(e:PopupEmitter,birth:Birth,time:number,seed:number,prefix='')=>{
    const b=born(e,birth,seed),age=time-birth.time;if(age<0||age>=b.life)return;
    const id=prefix+e.objectKey+':'+birth.index;alive.add(id);const m=integrate(b,age,cache,id);particles.push(projected(b,m,age,id,data,options.shaderTime??seconds,e.group==='butterfly'?start:undefined));return {b,m,age,id};
  };
  for(const e of active){
    if(subKeys.has(e.objectKey.split(':').at(-1)!))continue;
    if(e.group==='butterfly'&&local>=hide)continue;
    const time=e.group==='butterfly'?local:seconds,seed=data.seed^(e.group==='butterfly'?Math.imul(cycle,2654435761):0),p=e.particle as Json;
    let count=0;for(const birth of births(e,time)){
      const result=sample(e,birth,time,seed,e.group==='butterfly'?cycle+':':'');if(!result)continue;
      if(++count>=n(p.InitialModule.maxNumParticles,1000))break;
      for(const sub of p.SubModule?.enabled?p.SubModule.subEmitters??[]:[]){
        if(sub.type!==0)continue;
        const child=active.find(c=>c.objectKey.split(':').at(-1)===String(sub.emitter.m_PathID));if(!child)continue;
        const childP=child.particle as Json,rate=c(childP.EmissionModule.rateOverDistance),speed=length(result.b.velocity),total=Math.floor(result.age*speed*rate);
        for(let i=Math.max(1,total-n(childP.InitialModule.maxNumParticles,1000)+1);i<=total;i++){
          const at=i/(speed*rate),origin=add(result.b.position,mul(result.b.velocity,at));
          sample(child,{time:birth.time+at,index:i,origin,inheritedVelocity:result.b.velocity},time,seed,result.id+':');
        }
      }
    }
  }
  for(const key of cache.keys())if(!alive.has(key))cache.delete(key);
  const order=new Map(data.emitters.map(e=>[e.path,e.order]));particles.sort((a,b)=>(order.get(a.emitterPath)??0)-(order.get(b.emitterPath)??0));
  return {particles,diagnostics};
}
export interface PopupParticlesOptions {
  data:PopupParticleDefinition;width:number;height:number;loadTexture?:(url:string)=>Promise<Texture>;
}
/** Cached shared dim decoration. All clocks are caller-owned; no ticker or real-time timers. */
export class PopupParticles extends Container {
  ready:Promise<void>=Promise.resolve();
  private elapsed=0;private shaderTime=0;private butterflyStartTime=0;private revision=0;private dead=false;private loading=false;private activeName='';
  private textures=new Map<string,Texture>();private meshes=new Map<string,SimpleMesh>();private motion=new Map<string,Motion>();
  private diagnostics:PopupParticleDiagnostic[]=[];
  private options:PopupParticlesOptions;
  constructor(options:PopupParticlesOptions){super();this.options=options;this.eventMode='none';this.interactiveChildren=false;this.sortableChildren=true;this.visible=false;this.resize(options.width,options.height);}
  show(name:string):Promise<void>{
    const revision=++this.revision;if(this.dead)return Promise.resolve();
    if(name!==this.options.data.id){this.hide();if(name)this.diagnostics.push({code:'unknown-popup-effect',message:'No original definition for '+name});return Promise.resolve();}
    if(this.activeName!==name||!this.visible)this.elapsed=0;
    this.activeName=name;this.butterflyStartTime=this.elapsed;this.motion.clear();this.visible=true;this.loading=true;this.diagnostics=popupParticleDiagnostics(this.options.data);
    for(const mesh of this.meshes.values())mesh.visible=false;
    const urls=[...new Set(this.options.data.emitters.filter(e=>e.activeInHierarchy).flatMap(e=>[...e.sprites.map(s=>s.url),e.material.textureUrl??'']).filter(Boolean))];
    this.ready=Promise.all(urls.map(async url=>{if(!this.textures.has(url)){const texture=await (this.options.loadTexture??(url=>Assets.load<Texture>(url)))(url);if(!this.dead)this.textures.set(url,texture);}})).then(()=>{
      if(this.dead||revision!==this.revision)return;this.loading=false;this.renderParticles();
    }).catch(error=>{if(!this.dead&&revision===this.revision){this.loading=false;this.diagnostics.push({code:'popup-particle-load-failed',message:String(error)});this.visible=false;this.activeName='';}});
    return this.ready;
  }
  hide(){this.revision++;this.activeName='';this.visible=false;this.loading=false;this.motion.clear();for(const mesh of this.meshes.values())mesh.visible=false;}
  resize(width:number,height:number){this.options.width=width;this.options.height=height;this.position.set(n(width)/2,n(height)/2);}
  tick(dt:number){if(this.dead||!Number.isFinite(dt)||dt<=0)return;this.shaderTime+=dt;if(!this.activeName)return;this.elapsed+=dt;this.renderParticles();}
  private renderParticles(){
    if(this.loading)return;
    const samples=samplePopupParticles(this.options.data,this.elapsed,this.motion,{width:this.options.width,height:this.options.height,shaderTime:this.shaderTime,butterflySeconds:this.elapsed-this.butterflyStartTime}).particles,alive=new Set<string>();
    for(const p of samples){const texture=this.textures.get(p.textureUrl);if(!texture){if(!this.diagnostics.some(d=>d.code==='missing-popup-particle-texture'&&d.emitterPath===p.emitterPath))this.diagnostics.push({code:'missing-popup-particle-texture',emitterPath:p.emitterPath,message:'Original material texture unresolved: '+p.textureUrl});continue;}
      alive.add(p.id);let mesh=this.meshes.get(p.id);
      if(!mesh){mesh=new SimpleMesh(texture,new Float32Array(p.positions),new Float32Array(p.uvs),new Uint16Array(p.indices),DRAW_MODES.TRIANGLES);mesh.eventMode='none';this.meshes.set(p.id,mesh);this.addChild(mesh);}
      else{mesh.vertices=new Float32Array(p.positions);mesh.texture=texture;}
      mesh.visible=true;mesh.tint=p.color;mesh.alpha=p.alpha;mesh.zIndex=this.options.data.emitters.find(e=>e.path===p.emitterPath)?.order??0;mesh.blendMode=p.blend==='add'?BLEND_MODES.ADD:BLEND_MODES.NORMAL;
    }
    for(const [id,mesh] of this.meshes)if(!alive.has(id)){mesh.destroy({children:true,texture:false,baseTexture:false});this.meshes.delete(id);}
    this.sortChildren();
  }
  getDiagnostics(){return this.diagnostics.map(d=>({...d}));}
  override destroy(options?:boolean|IDestroyOptions){if(this.dead)return;this.dead=true;this.hide();for(const mesh of this.meshes.values())mesh.destroy({texture:false,baseTexture:false});this.meshes.clear();this.textures.clear();super.destroy(options);}
}
