import {Assets,BLEND_MODES,Container,DRAW_MODES,MeshMaterial,Program,SimpleMesh,Texture,WRAP_MODES,type IDestroyOptions} from 'pixi.js';
import {evaluateUnityCurve,type UnityMinMaxCurve} from './effects.ts';
import {sampleEffectGradient} from './tmp-effect.ts';

type Json=Record<string,any>;
type V={x:number;y:number;z:number};
export interface MindEffectsDefinition {
  id:string;seed:number;sourceSha256:string;
  emitters:{objectKey:string;path:string;order:number;activeInHierarchy:boolean;particle:Json;renderer:Json;uiParticle:Json;
    hierarchy:{path:string;active:boolean;transform:Json}[];meshKey:string;material:Json}[];
  meshes:Record<string,{vertices:number[][];uv0:number[][];triangles:number[][][]}>;
  textures:Record<string,{url:string;textureSettings:Json}>;
}
export interface MindEffectSample {emitterPath:string;positions:number[];uvs:number[];indices:number[];color:number[];custom:number[];material:Json;order:number}
export interface MindEffectDiagnostic {code:string;message:string}
export interface MindEffectsOptions {data:MindEffectsDefinition;width:number;height:number;loadTexture?:(url:string)=>Promise<Texture>}
const value=(curve:Json,t=0)=>evaluateUnityCurve({...curve,scalar:Number(curve.scalar),minScalar:Number(curve.minScalar)} as UnityMinMaxCurve,t);
const v=(a:Json|undefined,defaultValue=0):V=>({x:Number(a?.x??defaultValue),y:Number(a?.y??defaultValue),z:Number(a?.z??defaultValue)});
function quaternion(p:V,q:Json):V {
  const {x,y,z,w}=q,tx=2*(y*p.z-z*p.y),ty=2*(z*p.x-x*p.z),tz=2*(x*p.y-y*p.x);
  return {x:p.x+w*tx+y*tz-z*ty,y:p.y+w*ty+z*tx-x*tz,z:p.z+w*tz+x*ty-y*tx};
}
function transform(p:V,hierarchy:MindEffectsDefinition['emitters'][number]['hierarchy']):V {
  for(let j=hierarchy.length-1;j>=0;j--){
    const t=hierarchy[j].transform,s=v(t.m_LocalScale,1),offset=v(t.m_AnchoredPosition?{...t.m_AnchoredPosition,z:t.m_LocalPosition.z}:t.m_LocalPosition);
    p=quaternion({x:p.x*s.x,y:p.y*s.y,z:p.z*s.z},t.m_LocalRotation);
    p={x:p.x+offset.x,y:p.y+offset.y,z:p.z+offset.z};
  }return p;
}
function particleColor(source:Json,t:number):number[]{
  if(source.minMaxState===0){const c=source.maxColor;return [c.r,c.g,c.b,c.a];}
  if(source.minMaxState===1)return sampleEffectGradient(source.maxGradient,t);
  throw Error('Mind source particle contract changed: randomized gradient');
}
function contract(e:MindEffectsDefinition['emitters'][number]){
  const p=e.particle,i=p.InitialModule,em=p.EmissionModule;
  const unsupported=Object.entries(p).filter(([name,data])=>data&&typeof data==='object'&&(data as Json).enabled&&
    !['InitialModule','ShapeModule','EmissionModule','ColorModule','CustomDataModule'].includes(name)).map(([name])=>name);
  if(unsupported.length||e.renderer.m_RenderMode!==4||value(i.startLifetime)!==Infinity||value(i.startSpeed)!==0||value(i.gravityModifier)!==0||
    !p.looping||i.maxNumParticles!==1||value(em.rateOverTime)!==0||em.m_Bursts.length!==1||em.m_Bursts[0].time!==0||value(em.m_Bursts[0].countCurve)!==1||
    p.ShapeModule.type!==10||p.ShapeModule.radiusThickness!==0||p.CustomDataModule.mode0!==1||e.material.shaderName!=='Shader Graphs/FX_UI_Basic_Distortion_ab')
    throw Error('Mind source particle contract changed: '+e.path+' '+unsupported.join(','));
}

/** Current source has four infinite-life, max-one mesh particles. No lifetime coercion or repeated-loop spawning. */
export function sampleMindEffects(data:MindEffectsDefinition,seconds:number):MindEffectSample[]{
  if(!Number.isFinite(seconds)||seconds<0)return [];
  return data.emitters.filter(e=>e.activeInHierarchy&&e.uiParticle.m_Enabled&&e.particle.EmissionModule.enabled).map(e=>{
    contract(e);
    const p=e.particle,i=p.InitialModule,mesh=data.meshes[e.meshKey];if(!mesh)throw Error('Missing original Mind mesh: '+e.meshKey);
    const initial=particleColor(i.startColor,0),over=p.ColorModule.enabled?particleColor(p.ColorModule.gradient,0):[1,1,1,1],graphic=e.uiParticle.m_Color;
    const color=initial.map((x,j)=>x*over[j]*[graphic.r,graphic.g,graphic.b,graphic.a][j]);
    const size={x:value(i.startSize),y:value(i.size3D?i.startSizeY:i.startSize),z:value(i.size3D?i.startSizeZ:i.startSize)},pivot=v(e.renderer.m_Pivot);
    // The only random displacement is the source circle's 1e-5-unit ring.
    // A deterministic angle differs from Unity's autoRandomSeed, retained explicitly in diagnostics.
    let hash=data.seed;for(const c of e.objectKey)hash=Math.imul(hash^c.charCodeAt(0),16777619);
    const angle=(hash>>>0)/4294967296*2*Math.PI,shape=p.ShapeModule,radius=shape.radius.value,scale=v(shape.m_Scale,1);
    const origin={x:Math.cos(angle)*radius*scale.x,y:Math.sin(angle)*radius*scale.y,z:0};
    const positions=mesh.vertices.flatMap(point=>{
      // Renderer.pivot is an additive normalized mesh offset, not RectTransform.pivot.
      const q=transform({x:(point[0]+pivot.x)*size.x+origin.x,y:(point[1]+pivot.y)*size.y+origin.y,z:(point[2]+pivot.z)*size.z},e.hierarchy);
      return [q.x,-q.y];
    });
    return {emitterPath:e.path,positions,uvs:mesh.uv0.flat(),indices:mesh.triangles.flat(2),color,
      custom:Array.from({length:4},(_,j)=>value(p.CustomDataModule['vector0_'+j],0)),material:e.material,order:e.order};
  });
}

const rotateUV=(uv:number[],degrees:number):[number,number]=>{const a=degrees*Math.PI/180,x=uv[0]-.5,y=uv[1]-.5;return [Math.cos(a)*x+Math.sin(a)*y+.5,-Math.sin(a)*x+Math.cos(a)*y+.5];};
/** Scalar counterpart of the embedded GLES fragment, with original Unity (bottom-left) UVs. */
export function mindShaderCoordinates(uv:number[],custom:number[],seconds:number,material:Json,distortionRed:number){
  const floats=Object.fromEntries(material.data.m_SavedProperties.m_Floats),colors=Object.fromEntries(material.data.m_SavedProperties.m_Colors);
  const rotated=rotateUV(uv,floats._Main_Tex_Rot),main=colors._Main_Tex_Tiling,dis=colors._Dis_Tex_Tiling;
  return {main:[rotated[0]*main.r+seconds*floats._Main_U_Speed+distortionRed*floats._Dis_Value,
    rotated[1]*main.g+seconds*floats._Main_V_Speed+distortionRed*floats._Dis_Value],
    distortion:[uv[0]*dis.r+seconds*custom[2],uv[1]*dis.g+seconds*custom[3]],mask:rotateUV(uv,custom[0])};
}
export function mindFragmentColor(main:number[],maskAlpha:number,particle:number[],worldAlpha=1):number[]{
  return [main[0]*particle[0],main[1]*particle[1],main[2]*particle[2],maskAlpha*particle[3]*worldAlpha];
}

const vertex=`attribute vec2 aVertexPosition;attribute vec2 aTextureCoord;
uniform mat3 projectionMatrix;uniform mat3 translationMatrix;varying vec2 vUV;
void main(){gl_Position=vec4((projectionMatrix*translationMatrix*vec3(aVertexPosition,1.)).xy,0.,1.);vUV=aTextureCoord;}`;
// Direct reduction of shader-source.json program0 FRAGMENT, no material _Color or main texture alpha.
const fragment=`varying vec2 vUV;uniform sampler2D uSampler;uniform sampler2D uMask;uniform sampler2D uDistortion;
uniform vec4 uParticle;uniform vec4 uCustom;uniform vec4 uColor;uniform float uTime;
uniform vec2 uMainTiling;uniform vec2 uDisTiling;uniform vec2 uMainSpeed;uniform float uMainRotation;uniform float uDisValue;
vec2 rotateUV(vec2 uv,float degrees){float a=degrees*.0174532924;float c=cos(a),s=sin(a);vec2 p=uv-.5;return vec2(c*p.x+s*p.y,-s*p.x+c*p.y)+.5;}
vec2 pngUV(vec2 uv){return vec2(uv.x,1.-uv.y);}
void main(){vec2 mainUV=rotateUV(vUV,uMainRotation)*uMainTiling+uTime*uMainSpeed;
float distortion=texture2D(uDistortion,pngUV(vUV*uDisTiling+uTime*uCustom.zw)).r;
vec3 rgb=texture2D(uSampler,pngUV(mainUV+distortion*uDisValue)).rgb*uParticle.rgb;
float alpha=texture2D(uMask,pngUV(rotateUV(vUV,uCustom.x))).a*uParticle.a*uColor.a;
gl_FragColor=vec4(rgb,alpha);}`;

/** Root-level, camera-independent Mind FX. Place above the original Mind Image and all dialogue views, below Transition/Click/Branch/UI. */
export class MindEffects extends Container {
  ready:Promise<void>=Promise.resolve();
  private options:MindEffectsOptions;private dead=false;private revision=0;private shaderTime=0;private loaded=false;
  private textures=new Map<string,Texture>();private shaders=new Set<MeshMaterial>();private diagnostics:MindEffectDiagnostic[]=[];
  constructor(options:MindEffectsOptions){super();this.options=options;this.name='FX_UI_Mind_BG';this.eventMode='none';this.interactiveChildren=false;this.visible=false;this.resize(options.width,options.height);}
  show():Promise<void>{
    if(this.dead)return Promise.resolve();if(this.visible)return this.ready;
    this.visible=true;const revision=++this.revision;
    if(this.loaded)return this.ready;
    this.ready=(async()=>{
      try{
        const samples=sampleMindEffects(this.options.data,0),urls=[...new Set(samples.flatMap(p=>Object.values(p.material.textures as Record<string,Json>).map(t=>t.url as string)))];
        const loaded=await Promise.all(urls.map(async url=>({url,texture:await (this.options.loadTexture??(url=>Assets.load<Texture>(url)))(url)})));
        if(this.dead||revision!==this.revision)return;
        for(const {url,texture} of loaded){
          const settings=Object.values(this.options.data.textures).find(t=>t.url===url)!.textureSettings;
          texture.baseTexture.wrapMode=settings.m_WrapU===0?WRAP_MODES.REPEAT:WRAP_MODES.CLAMP;
          this.textures.set(url,texture);
        }
        for(const p of samples){
          const textures=p.material.textures,f=Object.fromEntries(p.material.data.m_SavedProperties.m_Floats),c=Object.fromEntries(p.material.data.m_SavedProperties.m_Colors);
          const texture=this.textures.get(textures._Main_Tex.url)!,mesh=new SimpleMesh(texture,new Float32Array(p.positions),new Float32Array(p.uvs),new Uint16Array(p.indices),DRAW_MODES.TRIANGLES);
          mesh.shader.destroy();const shader=new MeshMaterial(texture,{program:Program.from(vertex,fragment,'source-mind-distortion'),uniforms:{
            uMask:this.textures.get(textures._Mask_Tex.url),uDistortion:this.textures.get(textures._Distortion_Tex.url),uParticle:new Float32Array(p.color),uCustom:new Float32Array(p.custom),uTime:this.shaderTime,
            uMainTiling:new Float32Array([c._Main_Tex_Tiling.r,c._Main_Tex_Tiling.g]),uDisTiling:new Float32Array([c._Dis_Tex_Tiling.r,c._Dis_Tex_Tiling.g]),
            uMainSpeed:new Float32Array([f._Main_U_Speed,f._Main_V_Speed]),uMainRotation:f._Main_Tex_Rot,uDisValue:f._Dis_Value}});
          mesh.shader=shader;mesh.blendMode=BLEND_MODES.NORMAL_NPM;mesh.name=p.emitterPath;mesh.eventMode='none';this.shaders.add(shader);this.addChild(mesh);
        }
        this.loaded=true;this.diagnostics.push({code:'mind-effects-source-loaded',message:'Four exact source infinite-life meshes and three-texture distortion shader loaded.'},
          {code:'mind-effects-random-stream-differs',message:'Source autoRandomSeed differs; deterministic 0.00144-pixel circle displacement is retained. Global shader time is caller-owned UI time.'});
      }catch(error){if(!this.dead&&revision===this.revision){this.visible=false;this.diagnostics.push({code:'mind-effects-load-failed',message:String(error)});this.clearMeshes();}}
    })();return this.ready;
  }
  hide(){this.revision++;this.visible=false;}
  /** Call once each unscaled UI frame, including while hidden; Unity's _Time does not pause when this GameObject is inactive. */
  tick(seconds:number){if(this.dead||!Number.isFinite(seconds)||seconds<0)return;this.shaderTime+=seconds;for(const shader of this.shaders)shader.uniforms.uTime=this.shaderTime;}
  resize(width:number,height:number){if(Number.isFinite(width)&&Number.isFinite(height))this.position.set(width/2,height/2);}
  getDiagnostics(){return this.diagnostics.map(d=>({...d}));}
  private clearMeshes(){for(const child of this.removeChildren())child.destroy({children:true,texture:false,baseTexture:false});for(const shader of this.shaders)shader.destroy();this.shaders.clear();this.loaded=false;}
  override destroy(options?:boolean|IDestroyOptions){if(this.dead)return;this.dead=true;this.hide();this.clearMeshes();this.textures.clear();super.destroy(options);}
}
