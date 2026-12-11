import {assetURL,rebaseAssetData} from '../engine/asset-mount.ts';
import {Assets,BlurFilter,Filter,CLEAR_MODES,type FilterSystem,type RenderTexture,BLEND_MODES,Container,DRAW_MODES,Geometry,Mesh,Shader,Sprite,SimpleMesh,Texture,Rectangle,Matrix,type IDestroyOptions} from 'pixi.js';
import {
  asArray as array,asFinite as finite,asNumber as number,asObject as object,asVec3 as vec,clamp01,
  doubleIntegrateUnityCurve as accelerationIntegral,evalCurveJson as curve,evaluateUnityMinMaxGradient as colorGradient,
  hashString as hash,integrateUnityCurve as integral,maximumUnityCurve as maximumCurve,packRgb,particleRng as rng,
  rotateEulerRad,rotateQuaternion,sampleNoiseOffset as noiseOffset,sampleShapeModule as shape,type JsonRecord as Json,type Vec3 as Vec,
} from './unity-particle/math.ts';
import {createNativeParticleMesh,NATIVE_PARTICLE_SHADERS,needsTexTintShader,type NativeParticleMesh} from './native-particle-material.ts';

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
    nativeShader?:{language:string;fragment:string;sourceSha256:string};
    textures?:Record<string,{url?:string;transform?:Json;sampler?:{wrapU:number;wrapV:number}}>};
  canvasTransform?:{a:number;b:number;c:number;d:number;tx:number;ty:number};
}
export interface FilterParticle {
  id:string;emitterPath:string;textureUrl:string;x:number;y:number;width:number;height:number;rotation:number;
  anchorX:number;anchorY:number;color:number;alpha:number;blend:'normal'|'add';
  progress?:number;mix?:number;rgba?:[number,number,number,number];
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

export interface BloomSettings {intensity:number;scatter:number;threshold:number}

/** URP uses HDR prefiltering and a downsample pyramid. This LDR preview exposes
 * the three native controls without modifying or quantizing authored values. */
export function bloomSettings(event:Record<string,unknown>):BloomSettings|null {
  if(!event.BloomActive)return null;
  const value=(key:string)=>{const n=Number(event[key]);return Number.isFinite(n)?Math.max(0,n):0;};
  return {intensity:value('BloomIntensity'),scatter:Math.min(1,value('BloomScatter')),threshold:value('BloomThreshold')};
}

export class DialogueBloomFilter extends Filter {
  private bright=new Filter(undefined,`
    varying vec2 vTextureCoord;
    uniform sampler2D uSampler;
    uniform float threshold;
    void main(void){
      vec4 color=texture2D(uSampler,vTextureCoord);
      float brightness=max(max(color.r,color.g),color.b);
      float weight=max(brightness-threshold,0.0)/max(brightness,0.0001);
      gl_FragColor=vec4(color.rgb*weight,color.a);
    }`,{threshold:1});
  private diffuse=new BlurFilter(6,2);
  constructor(){
    super(undefined,`
      varying vec2 vTextureCoord;
      uniform sampler2D uSampler;
      uniform sampler2D glow;
      uniform float intensity;
      void main(void){
        vec4 base=texture2D(uSampler,vTextureCoord);
        vec3 halo=texture2D(glow,vTextureCoord).rgb*intensity;
        gl_FragColor=vec4(base.rgb+halo,max(base.a,max(max(halo.r,halo.g),halo.b)));
      }`,{glow:Texture.EMPTY,intensity:0});
    this.diffuse.repeatEdgePixels=true;
  }
  configure(settings:BloomSettings){
    this.uniforms.intensity=settings.intensity;
    this.bright.uniforms.threshold=settings.threshold;
    this.diffuse.blur=2+settings.scatter*18;
  }
  override apply(manager:FilterSystem,input:RenderTexture,output:RenderTexture,clear:CLEAR_MODES){
    const highlights=manager.getFilterTexture(input),halo=manager.getFilterTexture(input);
    try{
      manager.applyFilter(this.bright,input,highlights,CLEAR_MODES.CLEAR);
      this.diffuse.apply(manager,highlights,halo,CLEAR_MODES.CLEAR);
      this.uniforms.glow=halo;
      manager.applyFilter(this,input,output,clear);
    }finally{
      this.uniforms.glow=Texture.EMPTY;
      manager.returnFilterTexture(highlights);manager.returnFilterTexture(halo);
    }
  }
  override destroy(){this.bright.destroy();this.diffuse.destroy();super.destroy();}
}

const supportedModules=new Set([
  'InitialModule','EmissionModule','ShapeModule','SizeModule','ColorModule','UVModule',
  'VelocityModule','RotationModule','RotationBySpeedModule','ForceModule','NoiseModule',
  'ClampVelocityModule','TrailModule','CustomDataModule','SubModule','InheritVelocityModule',
]);
const supportedShaders=new Set([
  'Mobile/Particles/Alpha Blended','Mobile/Particles/Additive',
  'Epidgames/Mobile/Particles/Alpha Blended','Epidgames/Mobile/Particles/Additive',
  'Shader Graphs/FX_TEX_Tint','Shader Graphs/FX_TEX_Tint_Front',
  'Universal Render Pipeline/Particles/Unlit',
]);
/** Reject the whole prefab rather than silently dropping an authored module. */
export function validateParticleDefinition(definition:FilterDefinition):void {
  if(definition.nativeProjection&&!definition.nativeProjection.verified)throw new Error(definition.id+': '+definition.nativeProjection.reason);
  for(const emitter of definition.emitters){
    const fail=(reason:string):never=>{throw new Error(definition.id+' '+emitter.path+': '+reason);};
    const renderMode=number(emitter.renderer.m_RenderMode);
    const native=NATIVE_PARTICLE_SHADERS.has(emitter.material.shaderName)&&emitter.material.nativeShader?.language==='GLSL300ES'&&emitter.material.nativeShader.fragment.startsWith('#version 300 es');
    if(renderMode!==5&&!supportedShaders.has(emitter.material.shaderName)&&!native)fail('Unsupported original particle shader '+emitter.material.shaderName);
    for(const [name,module] of Object.entries(emitter.particle))if(object(module).enabled&&name.endsWith('Module')&&!supportedModules.has(name))fail('Unsupported source particle module '+name);
    const p=emitter.particle,shapeModule=object(p.ShapeModule),uv=object(p.UVModule),rotation=object(p.RotationModule);
    if(![0,1,4,5].includes(renderMode))fail('Unsupported source particle render mode '+renderMode);
    if(renderMode===4&&(!emitter.meshKey||!definition.meshes?.[emitter.meshKey]))fail('Mesh render mode requires the original exported mesh');
    if(shapeModule.enabled&&![0,2,4,5,8,10,11,12,18].includes(number(shapeModule.type)))fail('Unsupported source particle shape '+shapeModule.type);
    if(rotation.enabled&&rotation.separateAxes&&['x','y'].some(k=>maximumCurve(rotation[k])!==0)&&!emitter.meshKey&&renderMode!==5)fail('Unsupported 3D RotationModule');
    if(uv.enabled&&number(uv.timeMode)!==0)fail('Unsupported UVModule timeMode '+uv.timeMode);
    if(uv.enabled&&(number(uv.flipU)!==0||number(uv.flipV)!==0))fail('Unsupported UVModule random texture flip');
    if(object(object(p.EmissionModule).rateOverDistance).scalar&&maximumCurve(object(p.EmissionModule).rateOverDistance)!==0)fail('Unsupported distance emission');
    if(!(number(p.lengthInSec)>0)||!(number(p.simulationSpeed,1)>0))fail('Invalid particle duration or simulation speed');
  }
}

interface SubContext {
  byPathId:Map<string,FilterEmitter>;
  origin?:Vec;
  inheritedVelocity?:Vec;
  idPrefix:string;
  depth:number;
  forceLoop?:boolean;
}

function particleKinematics(
  emitter:FilterEmitter,
  age:number,
  life:number,
  birthProgress:number,
  mix:number,
  birthSeed:number,
  shaped:{position:Vec;direction:Vec},
  startSpeed:number,
  inheritedVelocity?:Vec,
){
  const p=emitter.particle,initial=object(p.InitialModule),velocity=object(p.VelocityModule);
  const progress=Number.isFinite(life)&&life>0?clamp01(age/life):0;
  const inherit=object(p.InheritVelocityModule);
  const inheritScale=inherit.enabled&&inheritedVelocity?curve(inherit.m_Curve,birthProgress,mix):0;
  const movement:Vec={
    x:shaped.direction.x*startSpeed+(inheritedVelocity?.x??0)*inheritScale,
    y:shaped.direction.y*startSpeed+(inheritedVelocity?.y??0)*inheritScale,
    z:shaped.direction.z*startSpeed+(inheritedVelocity?.z??0)*inheritScale,
  };
  const displacement={x:movement.x*age,y:movement.y*age,z:movement.z*age};
  if(velocity.enabled){for(const axis of ['x','y','z'] as const){movement[axis]+=curve(velocity[axis],progress,mix);displacement[axis]+=Number.isFinite(life)?integral(velocity[axis],progress,mix)*life:curve(velocity[axis],0,mix)*age;}}
  const modifier=velocity.enabled?curve(velocity.speedModifier,progress,mix,1):1;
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
    const before={...movement},speed=Math.hypot(movement.x,movement.y,movement.z),damp=clamp01(number(clampVelocity.dampen)),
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
  let basePosition:Vec={x:shaped.position.x+displacement.x,y:shaped.position.y+displacement.y,z:shaped.position.z+displacement.z};
  if(velocity.enabled){
    const hasOrbital=['orbitalX','orbitalY','orbitalZ'].some(k=>object(velocity[k]).scalar&&maximumCurve(velocity[k])!==0);
    const hasRadial=Boolean(object(velocity.radial).scalar&&maximumCurve(velocity.radial)!==0);
    if(hasOrbital||hasRadial){
      const center:Vec={
        x:velocity.orbitalOffsetX?curve(velocity.orbitalOffsetX,progress,mix):0,
        y:velocity.orbitalOffsetY?curve(velocity.orbitalOffsetY,progress,mix):0,
        z:velocity.orbitalOffsetZ?curve(velocity.orbitalOffsetZ,progress,mix):0,
      };
      let offset:Vec={x:basePosition.x-center.x,y:basePosition.y-center.y,z:basePosition.z-center.z};
      if(hasOrbital){
        const intOr=(k:string)=>velocity[k]?(Number.isFinite(life)?integral(velocity[k],progress,mix)*life:curve(velocity[k],0,mix)*age):0;
        const rotAngles:Vec={x:intOr('orbitalX'),y:intOr('orbitalY'),z:intOr('orbitalZ')};
        offset=rotateEulerRad(offset,rotAngles);
        const wx=velocity.orbitalX?curve(velocity.orbitalX,progress,mix):0;
        const wy=velocity.orbitalY?curve(velocity.orbitalY,progress,mix):0;
        const wz=velocity.orbitalZ?curve(velocity.orbitalZ,progress,mix):0;
        movement.x+=wy*offset.z-wz*offset.y;
        movement.y+=wz*offset.x-wx*offset.z;
        movement.z+=wx*offset.y-wy*offset.x;
      }
      if(hasRadial){
        const rLen=Math.hypot(offset.x,offset.y,offset.z);
        if(rLen>1e-8){
          const dr=Number.isFinite(life)?integral(velocity.radial,progress,mix)*life:curve(velocity.radial,0,mix)*age;
          const vr=curve(velocity.radial,progress,mix);
          const nx=offset.x/rLen,ny=offset.y/rLen,nz=offset.z/rLen;
          offset={x:offset.x+nx*dr,y:offset.y+ny*dr,z:offset.z+nz*dr};
          movement.x+=nx*vr;movement.y+=ny*vr;movement.z+=nz*vr;
        }
      }
      basePosition={x:center.x+offset.x,y:center.y+offset.y,z:center.z+offset.z};
    }
  }
  const noise=object(p.NoiseModule),noiseVector=noise.enabled?noiseOffset(basePosition,noise,age,life,mix,birthSeed):{x:0,y:0,z:0};
  return {progress,movement,basePosition:{x:basePosition.x+noiseVector.x,y:basePosition.y+noiseVector.y,z:basePosition.z+noiseVector.z}};
}

function emitterSamples(emitter:FilterEmitter,seconds:number,seed:number,shaderTime:number,meshes:Record<string,FilterMesh>|undefined,ctx:SubContext):FilterParticle[]{
  const p=emitter.particle,initial=object(p.InitialModule),emission=object(p.EmissionModule),shapeModule=object(p.ShapeModule),sizes=object(p.SizeModule),subModule=object(p.SubModule);
  const duration=number(p.lengthInSec,1),speed=number(p.simulationSpeed,1),t=seconds*speed-curve(p.startDelay,0),maxLife=maximumCurve(initial.startLifetime);
  if(t<0||!emission.enabled)return [];
  const looping=Boolean(p.looping)||Boolean(ctx.forceLoop&&ctx.depth===0);
  const subEntries=subModule.enabled&&ctx.depth<4?array(subModule.subEmitters).map(object).filter(s=>String(object(s.emitter).m_PathID??'0')!=='0'):[];
  const hasDeathSubs=subEntries.some(s=>number(s.type)===2);
  let maxSubTail=0;
  if(subEntries.length){
    for(const sub of subEntries){
      const child=ctx.byPathId.get(String(object(sub.emitter).m_PathID));
      if(!child)continue;
      const cp=child.particle;
      maxSubTail=Math.max(maxSubTail,number(cp.lengthInSec,1)+maximumCurve(object(cp.InitialModule).startLifetime));
    }
  }
  const lookback=maxLife+(subEntries.length?maxSubTail:0);
  const births:{time:number;index:number}[]=[],lastEmission=looping?t:Math.min(t,duration),rateMix=rng(seed^hash(emitter.objectKey+':rate'))();
  const cycleTotal=integral(emission.rateOverTime,1,rateMix)*duration;
  const constantRate=[0,3].includes(number(object(emission.rateOverTime).minMaxState))?curve(emission.rateOverTime,0,rateMix):undefined;
  const cumulative=(at:number)=>{at=Math.max(0,at);const cycles=Math.floor(at/duration),local=(at-cycles*duration)/duration;return cycles*cycleTotal+integral(emission.rateOverTime,local,rateMix)*duration;};
  const first=Math.max(1,Math.ceil(cumulative(t-lookback))),last=Math.floor(cumulative(lastEmission)+1e-10);
  for(let i=first;i<=last;i++){
    if(constantRate!==undefined){if(constantRate>0)births.push({time:i/constantRate,index:i});continue;}
    let low=0,high=lastEmission;
    for(let step=0;step<40;step++){const mid=(low+high)/2;if(cumulative(mid)<i)low=mid;else high=mid;}
    births.push({time:(low+high)/2,index:i});
  }
  for(const [burstIndex,raw] of array(emission.m_Bursts).entries()){
    const burst=object(raw);
    const lastCycle=looping&&Number.isFinite(lookback)?Math.floor(t/duration):0,firstCycle=looping?Math.max(0,Math.ceil((t-lookback)/duration)):0;
    for(let cycle=firstCycle;cycle<=lastCycle;cycle++)for(let repeat=0;repeat<number(burst.cycleCount,1);repeat++){
      const at=cycle*duration+number(burst.time)+repeat*number(burst.repeatInterval);
      if(at>t)continue;
      const burstSeed=hash(emitter.objectKey+':'+cycle+':'+burstIndex+':'+repeat),random=rng(seed^burstSeed);
      if(random()>=number(burst.probability,1))continue;
      const count=Math.max(0,Math.round(curve(burst.countCurve,((at%duration)+duration)%duration/duration,random())));
      for(let i=0;i<count;i++)births.push({time:at,index:hash(burstSeed+':'+i)});
    }
  }
  births.sort((a,b)=>a.time-b.time);
  const result:FilterParticle[]=[],limit=number(initial.maxNumParticles,1000),pixel=emitter.pixelScale,renderMode=number(emitter.renderer.m_RenderMode);
  let aliveCount=0;
  for(const birth of births){
    const birthProgress=((birth.time%duration)+duration)%duration/duration;
    const birthSeed=seed^hash(emitter.objectKey)^Math.imul(birth.index+1,0x9e3779b1);
    const random=rng(birthSeed),life=curve(initial.startLifetime,birthProgress,random()),age=t-birth.time;
    const alive=age>=0&&age<life;
    const subEligible=subEntries.length>0&&age>=0&&(alive||(hasDeathSubs&&age>=life&&age<life+maxSubTail));
    if(!alive&&!subEligible)continue;
    const mix=random();
    const shaped=shape(shapeModule,random),startSpeed=curve(initial.startSpeed,birthProgress,random());
    const startWidth=curve(initial.startSize,birthProgress,random()),startHeight=initial.size3D?curve(initial.startSizeY,birthProgress,random()):startWidth;
    const initialColor=colorGradient(initial.startColor,birthProgress,random());
    const startRot=curve(initial.startRotation,birthProgress,random());
    const localPosition=vec(emitter.transform.m_AnchoredPosition??emitter.transform.m_LocalPosition);
    const baseOrigin=ctx.origin??{x:0,y:0,z:0};

    // Spawn SubModule children (Birth type=0, Death type=2)
    if(subEntries.length){
      const subRng=rng(birthSeed^0x50b1234);
      for(let sIdx=0;sIdx<subEntries.length;sIdx++){
        const sub=subEntries[sIdx],subType=number(sub.type),prob=number(sub.emitProbability,1);
        if(subRng()>=prob)continue;
        const child=ctx.byPathId.get(String(object(sub.emitter).m_PathID));
        if(!child)continue;
        if(subType===0){
          const birthKin=particleKinematics(emitter,0,life,birthProgress,mix,birthSeed,shaped,startSpeed,ctx.inheritedVelocity);
          const worldOrigin=rotateQuaternion(birthKin.basePosition,emitter.transform.m_LocalRotation);
          const childOrigin:Vec={x:baseOrigin.x+localPosition.x+worldOrigin.x,y:baseOrigin.y+localPosition.y+worldOrigin.y,z:baseOrigin.z+localPosition.z+worldOrigin.z};
          const childVel=rotateQuaternion(birthKin.movement,emitter.transform.m_LocalRotation);
          result.push(...emitterSamples(child,age/speed,birthSeed^hash('sub:'+sIdx),shaderTime,meshes,{
            ...ctx,origin:childOrigin,inheritedVelocity:childVel,idPrefix:ctx.idPrefix+emitter.path+'#'+birth.index+':sub'+sIdx+':',depth:ctx.depth+1,
          }));
        }else if(subType===2&&age>=life){
          const deathKin=particleKinematics(emitter,life,life,birthProgress,mix,birthSeed,shaped,startSpeed,ctx.inheritedVelocity);
          const worldOrigin=rotateQuaternion(deathKin.basePosition,emitter.transform.m_LocalRotation);
          const childOrigin:Vec={x:baseOrigin.x+localPosition.x+worldOrigin.x,y:baseOrigin.y+localPosition.y+worldOrigin.y,z:baseOrigin.z+localPosition.z+worldOrigin.z};
          const childVel=rotateQuaternion(deathKin.movement,emitter.transform.m_LocalRotation);
          result.push(...emitterSamples(child,(age-life)/speed,birthSeed^hash('death:'+sIdx),shaderTime,meshes,{
            ...ctx,origin:childOrigin,inheritedVelocity:childVel,idPrefix:ctx.idPrefix+emitter.path+'#'+birth.index+':death'+sIdx+':',depth:ctx.depth+1,
          }));
        }
      }
    }

    if(!alive||renderMode===5)continue;
    if(++aliveCount>limit)continue;

    const kin=particleKinematics(emitter,age,life,birthProgress,mix,birthSeed,shaped,startSpeed,ctx.inheritedVelocity);
    const {progress,movement}=kin;
    const position=rotateQuaternion(kin.basePosition,emitter.transform.m_LocalRotation);
    const direction=rotateQuaternion(movement,emitter.transform.m_LocalRotation);
    const sizeScaleX=sizes.enabled?curve(sizes.curve,progress,mix,1):1;
    const sizeScaleY=sizes.enabled?(sizes.separateAxes?curve(sizes.y,progress,mix,1):sizeScaleX):1;
    let width=startWidth*sizeScaleX,height=startHeight*sizeScaleY;
    const overLife=object(p.ColorModule).enabled?colorGradient(object(p.ColorModule).gradient,progress,mix):{r:1,g:1,b:1,a:1};
    const r=emitter.renderer,stretched=renderMode===1,pivot=vec(r.m_Pivot),originalHeight=height;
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
      const range=object(rotBySpeed.range),spd=Math.hypot(movement.x,movement.y,movement.z),
        u=clamp01((spd-number(range.x))/(number(range.y,1)-number(range.x)||1));
      bySpeed=(rotBySpeed.separateAxes?curve(rotBySpeed.z??rotBySpeed.curve,u,mix):curve(rotBySpeed.curve,u,mix))*age;
    }
    const angle=stretched?-Math.atan2(direction.y,direction.x)+Math.PI/2:-startRot-angular-bySpeed;
    const cx=baseOrigin.x+position.x+localPosition.x,cy=baseOrigin.y+position.y+localPosition.y;
    let meshParticle:FilterParticle['mesh'];
    if(emitter.meshKey){
      const mesh=meshes?.[emitter.meshKey];if(!mesh)throw new Error('Missing original particle mesh for '+emitter.path+': '+emitter.meshKey);
      const positions:number[]=[];
      for(const vertex of mesh.vertices){
        const lx=(vertex[0]-pivot.x)*width,ly=(vertex[1]-pivot.y)*height,lz=(number(vertex[2])-pivot.z)*width,
          y1=ly*Math.cos(angularX)-lz*Math.sin(angularX),z1=ly*Math.sin(angularX)+lz*Math.cos(angularX),
          x1=lx*Math.cos(angularY)+z1*Math.sin(angularY),
          x2=x1*Math.cos(angle)-y1*Math.sin(angle),y2=x1*Math.sin(angle)+y1*Math.cos(angle);
        positions.push((cx+x2)*pixel,-(cy+y2)*pixel);
      }
      const indices=(Array.isArray(mesh.triangles[0])?(mesh.triangles as (number[]|number[][])[]).flat(2):mesh.triangles) as number[];
      meshParticle={positions,uvs:mesh.uv0.flatMap(a=>[a[0],1-a[1]]),indices};
    }else if(stretched){
      // Unity StretchedBillboard: U runs along velocity (0 at leading head, 1 at trailing tail), V spans width.
      const dirX=speed2D>1e-8?direction.x/speed2D:0,dirY=speed2D>1e-8?direction.y/speed2D:1;
      const sideX=-dirY,sideY=dirX;
      const head=-pivot.y*originalHeight,tail=head-signedLength;
      const left=(-.5-pivot.x)*width,right=(.5-pivot.x)*width;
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
    const rgba:[number,number,number,number]=[initialColor.r*overLife.r,initialColor.g*overLife.g,initialColor.b*overLife.b,clamp01(initialColor.a*overLife.a)];
    const useNativeShader=Boolean(emitter.material.nativeShader)||needsTexTintShader(emitter);
    result.push({
      id:ctx.idPrefix+emitter.path+'#'+birth.time.toFixed(6)+'#'+birth.index,emitterPath:emitter.path,
      textureUrl:uv.enabled&&number(uv.mode)===1?emitter.sprites[frame]?.url??'':emitter.material.textureUrl??emitter.sprites[0]?.url??'',
      textureFrame,canvasTransform:emitter.canvasTransform,
      x:meshParticle?0:cx*pixel,y:meshParticle?0:-cy*pixel,width:Math.abs(width*pixel),height:Math.abs(height*pixel),rotation:angle,
      // Unity offsets the billboard in Y-up space. Increasing a Pixi anchor moves the image up.
      anchorX:.5-number(pivot.x),anchorY:.5+number(pivot.y)*(height?originalHeight/height:1),
      color:packRgb(rgba[0],rgba[1],rgba[2]),alpha:rgba[3],rgba,progress,mix,
      blend:number(object(emitter.material.blend.destBlend).val)===1?'add':'normal',mesh:meshParticle,
      nativeShader:useNativeShader?{time:shaderTime,color:rgba,customData}:undefined,
    });
  }
  return result;
}

/** Absolute phase-local sampling; the explicit seed differs from Unity's auto-random stream. */
export function sampleFilterParticles(definition:FilterDefinition,seconds:number,phase?:'Start'|'Loop'|'End',shaderTime=seconds,forceLoop=false):FilterParticle[]{
  validateParticleDefinition(definition);
  if(seconds<0||!Number.isFinite(seconds))return [];
  const start=definition.phaseDurations.Start??0,active=phase??(seconds<start?'Start':'Loop'),time=phase?seconds:active==='Loop'?seconds-start:seconds;
  const phaseEmitters=definition.emitters.filter(e=>e.phase===active);
  const byPathId=new Map<string,FilterEmitter>();
  const subIds=new Set<string>();
  for(const e of definition.emitters){
    const pid=e.objectKey.split(':').at(-1);
    if(pid)byPathId.set(pid,e);
    const sub=object(e.particle.SubModule);
    if(sub.enabled)for(const entry of array(sub.subEmitters)){
      const id=String(object(object(entry).emitter).m_PathID??'0');
      if(id&&id!=='0')subIds.add(id);
    }
  }
  return phaseEmitters
    .filter(e=>!subIds.has(e.objectKey.split(':').at(-1)??''))
    .flatMap(e=>emitterSamples(e,time,definition.seed,shaderTime,definition.meshes,{byPathId,idPrefix:'',depth:0,forceLoop}));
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

const trailVertex=`attribute vec2 aVertexPosition;attribute vec2 aTextureCoord;attribute vec4 aVertexColor;
uniform mat3 projectionMatrix;uniform mat3 translationMatrix;
varying vec2 vUV;varying vec4 vColor;
void main(){gl_Position=vec4((projectionMatrix*translationMatrix*vec3(aVertexPosition,1.)).xy,0.,1.);vUV=aTextureCoord;vColor=aVertexColor;}`;
const trailFragment=`precision mediump float;varying vec2 vUV;varying vec4 vColor;uniform sampler2D uSampler;
void main(){vec4 tex=texture2D(uSampler,vUV);vec4 outCol=tex*vColor;gl_FragColor=vec4(outCol.rgb*outCol.a,outCol.a);}`;

interface TrailRibbon {view:Mesh<Shader>;geometry:Geometry;shader:Shader;positions:Float32Array;colors:Float32Array;dispose:()=>void}
function createTrailRibbon(texture:Texture,uvs:Float32Array,indices:Uint16Array,pointCount:number):TrailRibbon {
  const positions=new Float32Array(pointCount*2*2);
  const colors=new Float32Array(pointCount*2*4).fill(1);
  const geometry=new Geometry()
    .addAttribute('aVertexPosition',positions,2)
    .addAttribute('aTextureCoord',uvs,2)
    .addAttribute('aVertexColor',colors,4)
    .addIndex(indices);
  const shader=Shader.from(trailVertex,trailFragment,{uSampler:texture});
  const view=new Mesh(geometry,shader,undefined,DRAW_MODES.TRIANGLES);
  view.eventMode='none';
  return {view,geometry,shader,positions,colors,dispose:()=>{view.destroy({children:true,texture:false,baseTexture:false});}};
}

export async function createFilterParticlePlayback(definition:FilterDefinition,options:{forceLoop?:boolean}={}):Promise<FilterPlayback>{
  validateParticleDefinition(definition);
  const urls=[...new Set(definition.emitters.flatMap(e=>[
    ...e.sprites.map(s=>s.url),
    ...(e.material.textureUrl?[e.material.textureUrl]:[]),
    ...Object.values(e.material.textures??{}).map(t=>t.url??'').filter(Boolean),
  ]))],textures=new Map<string,Texture>(),frames=new Map<string,Texture>();
  await Promise.all(urls.map(async url=>textures.set(url,await Assets.load<Texture>(url))));
  const view=new Container();view.eventMode='none';const sprites:(Sprite|NativeParticleMesh|SimpleMesh)[]=[];let elapsed=0,shaderElapsed=0,ending=false;
  const trailConfig=new Map<string,Json>();for(const e of definition.emitters){const t=object(e.particle.TrailModule);if(t.enabled)trailConfig.set(e.path,t);}
  const trailHistory=new Map<string,{x:number;y:number;width:number;rgba:[number,number,number,number];time:number}[]>(),trails=new Map<string,TrailRibbon>();
  const TRAIL_POINTS=12,trailUV=new Float32Array(TRAIL_POINTS*2*2),trailIndices=new Uint16Array((TRAIL_POINTS-1)*6);
  for(let i=0;i<TRAIL_POINTS;i++){const u=i/(TRAIL_POINTS-1);trailUV[i*4]=u;trailUV[i*4+1]=1;trailUV[i*4+2]=u;trailUV[i*4+3]=0;}
  for(let i=0;i<TRAIL_POINTS-1;i++){const a=i*2,b=a+1,c=a+2,d=a+3,at=i*6;trailIndices[at]=a;trailIndices[at+1]=b;trailIndices[at+2]=c;trailIndices[at+3]=b;trailIndices[at+4]=d;trailIndices[at+5]=c;}
  let lastElapsed=0;
  const canvas=(target:Container,p:FilterParticle)=>{if(p.canvasTransform)applyParticleCanvasTransform(target,p.canvasTransform);};
  const renderTrail=(p:FilterParticle,config:Json,points:{x:number;y:number;width:number;rgba:[number,number,number,number];time:number}[],texture:Texture)=>{
    const count=Math.min(TRAIL_POINTS,points.length);let ribbon=trails.get(p.id);
    if(count<2){if(ribbon)ribbon.view.visible=false;return;}
    if(!ribbon){ribbon=createTrailRibbon(texture,trailUV,trailIndices,TRAIL_POINTS);trails.set(p.id,ribbon);view.addChild(ribbon.view);}
    const {positions,colors}=ribbon;
    const inheritColor=config.inheritParticleColor!==false;
    const lifeColor=config.colorOverLifetime?colorGradient(config.colorOverLifetime,p.progress??0,p.mix??.5):{r:1,g:1,b:1,a:1};
    for(let i=0;i<TRAIL_POINTS;i++){
      const q=points[Math.min(i,count-1)],prev=points[Math.max(0,Math.min(count-1,i-1))],next=points[Math.min(count-1,i+1)],
        dx=next.x-prev.x,dy=next.y-prev.y,length=Math.hypot(dx,dy)||1,nx=-dy/length,ny=dx/length,
        // Unity TrailModule evaluates widthOverTrail/colorOverTrail with 0 at particle head (newest) and 1 at tail (oldest).
        trailT=1-Math.min(i,count-1)/Math.max(1,count-1),
        w=Math.max(0,q.width*(config.widthOverTrail===undefined?1:curve(config.widthOverTrail,trailT,p.mix??.5)));
      positions[i*4]=q.x+nx*w/2;positions[i*4+1]=q.y+ny*w/2;positions[i*4+2]=q.x-nx*w/2;positions[i*4+3]=q.y-ny*w/2;
      const trailCol=config.colorOverTrail?colorGradient(config.colorOverTrail,trailT,p.mix??.5):{r:1,g:1,b:1,a:1};
      const pr=inheritColor?q.rgba[0]:1,pg=inheritColor?q.rgba[1]:1,pb=inheritColor?q.rgba[2]:1,pa=inheritColor?q.rgba[3]:1;
      const r=clamp01(pr*lifeColor.r*trailCol.r),g=clamp01(pg*lifeColor.g*trailCol.g),b=clamp01(pb*lifeColor.b*trailCol.b),a=clamp01(pa*lifeColor.a*trailCol.a);
      const base=i*8;
      colors[base]=r;colors[base+1]=g;colors[base+2]=b;colors[base+3]=a;
      colors[base+4]=r;colors[base+5]=g;colors[base+6]=b;colors[base+7]=a;
    }
    ribbon.geometry.getBuffer('aVertexPosition').update();
    ribbon.geometry.getBuffer('aVertexColor').update();
    ribbon.shader.uniforms.uSampler=texture;
    ribbon.view.visible=true;ribbon.view.position.set(0,0);ribbon.view.scale.set(1);ribbon.view.rotation=0;ribbon.view.skew.set(0);
    ribbon.view.blendMode=p.blend==='add'?BLEND_MODES.ADD:BLEND_MODES.NORMAL;canvas(ribbon.view,p);
  };
  const render=()=>{
    const particles=sampleFilterParticles(definition,elapsed,ending?'End':undefined,shaderElapsed,Boolean(options.forceLoop));
    if(elapsed<lastElapsed){trailHistory.clear();for(const ribbon of trails.values())ribbon.view.visible=false;}lastElapsed=elapsed;
    const alive=new Set<string>();
    for(let i=0;i<Math.max(particles.length,sprites.length);i++){
      const p=particles[i];let sprite:Sprite|NativeParticleMesh|SimpleMesh|undefined=sprites[i];if(!p){if(sprite)('view' in sprite?sprite.view:sprite).visible=false;continue;}
      let texture=textures.get(p.textureUrl)??Texture.WHITE;
      if(p.textureUrl&&!textures.has(p.textureUrl))throw new Error('Original filter texture unavailable: '+p.textureUrl);
      if(p.textureFrame){const f=p.textureFrame,key=p.textureUrl+':'+[f.x,f.y,f.width,f.height].join(',');let cropped=frames.get(key);if(!cropped){cropped=new Texture(texture.baseTexture,new Rectangle(f.x*texture.width,f.y*texture.height,f.width*texture.width,f.height*texture.height));frames.set(key,cropped);}texture=cropped;}
      const trail=trailConfig.get(p.emitterPath);
      if(trail){
        const center=p.mesh?{x:p.mesh.positions.filter((_,i)=>i%2===0).reduce((a,b)=>a+b,0)/Math.max(1,p.mesh.positions.length/2),y:p.mesh.positions.filter((_,i)=>i%2===1).reduce((a,b)=>a+b,0)/Math.max(1,p.mesh.positions.length/2)}:{x:p.x,y:p.y},
          points=trailHistory.get(p.id)??[];
        points.push({...center,width:p.width,rgba:p.rgba??[1,1,1,p.alpha],time:elapsed});
        const lifetime=trail.lifetime===undefined?1:Math.max(.01,curve(trail.lifetime,0,.5));
        while(points.length>2&&elapsed-points[0].time>lifetime)points.shift();
        if(points.length>TRAIL_POINTS)points.splice(0,points.length-TRAIL_POINTS);
        trailHistory.set(p.id,points);alive.add(p.id);renderTrail(p,trail,points,texture);
      }else if(trails.has(p.id)){
        trails.get(p.id)!.dispose();trails.delete(p.id);trailHistory.delete(p.id);
      }
      if(p.nativeShader){
        if(sprite&&!('view' in sprite)){sprite.destroy({texture:false,baseTexture:false});sprite=undefined;}
        if(!sprite){const emitter=definition.emitters.find(e=>e.path===p.emitterPath)!;sprite=createNativeParticleMesh(emitter);sprites[i]=sprite;view.addChild(sprite.view);}
        if('view' in sprite){sprite.view.visible=true;sprite.update(p,texture,textures);canvas(sprite.view,p);}continue;
      }
      if(p.mesh){
        let mesh:SimpleMesh|undefined=sprite instanceof SimpleMesh&&sprite.vertices?.length===p.mesh.positions.length&&sprite.geometry.getIndex()?.data?.length===p.mesh.indices.length?sprite:undefined;
        if(sprite&&!mesh){if('view' in sprite)sprite.dispose();else sprite.destroy({texture:false,baseTexture:false});}
        if(!mesh){mesh=new SimpleMesh(texture,new Float32Array(p.mesh.positions),new Float32Array(p.mesh.uvs),new Uint16Array(p.mesh.indices),DRAW_MODES.TRIANGLES);mesh.eventMode='none';view.addChild(mesh);sprites[i]=mesh;}
        else{mesh.vertices=new Float32Array(p.mesh.positions);mesh.uvs=new Float32Array(p.mesh.uvs);mesh.texture=texture;}
        mesh.visible=true;mesh.position.set(0,0);mesh.scale.set(1);mesh.rotation=0;mesh.skew.set(0);
        mesh.tint=p.color;mesh.alpha=p.alpha;mesh.blendMode=p.blend==='add'?BLEND_MODES.ADD:BLEND_MODES.NORMAL;canvas(mesh,p);continue;
      }
      if(!(sprite instanceof Sprite)){
        if(sprite){if('view' in sprite)sprite.dispose();else sprite.destroy({texture:false,baseTexture:false});}
        sprite=new Sprite(texture);sprite.eventMode='none';view.addChild(sprite);sprites[i]=sprite;
      }
      sprite.visible=true;sprite.texture=texture;sprite.scale.set(1);sprite.skew.set(0);sprite.position.set(p.x,p.y);sprite.anchor.set(p.anchorX,p.anchorY);sprite.width=p.width;sprite.height=p.height;
      sprite.rotation=p.rotation;sprite.tint=p.color;sprite.alpha=p.alpha;sprite.blendMode=p.blend==='add'?BLEND_MODES.ADD:BLEND_MODES.NORMAL;
      canvas(sprite,p);
    }
    for(const [id,ribbon] of trails)if(!alive.has(id)){ribbon.dispose();trails.delete(id);trailHistory.delete(id);}
  };
  render();return {view,update:dt=>{elapsed+=dt;shaderElapsed+=dt;render();},end:()=>{ending=true;elapsed=0;render();return Math.max(definition.phaseDurations.End??0,...definition.emitters.filter(e=>e.phase==='End').map(e=>maximumCurve(object(e.particle.InitialModule).startLifetime)));},
    dispose:()=>{for(const sprite of sprites){if(!sprite)continue;if('view' in sprite)sprite.dispose();else sprite.destroy({texture:false,baseTexture:false});}for(const ribbon of trails.values())ribbon.dispose();trails.clear();trailHistory.clear();view.destroy({children:true,texture:false,baseTexture:false});for(const frame of frames.values())frame.destroy(false);}};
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
