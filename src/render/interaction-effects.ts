import {Assets,BLEND_MODES,Container,DRAW_MODES,MeshMaterial,Program,SimpleMesh,Texture} from 'pixi.js';
import {samplePopupParticles,type PopupParticleDefinition} from '../ui/popup-particles.ts';
import type {FilterDefinition} from './filters.ts';

export type InteractionEffectDefinition=FilterDefinition&Partial<PopupParticleDefinition>;
export interface InteractionEffectsOptions {
  getActorView(slot:number):Container|undefined;
  /** Actor-local raw Spine worldXY; already includes the Spine y-down conversion. */
  getBonePosition(slot:number,name:string):{x:number;y:number}|undefined;
  definitions:Record<string,string>;
  loadDefinition?:(url:string)=>Promise<InteractionEffectDefinition>;
  loadTexture?:(url:string)=>Promise<Texture>;
}
export interface InteractionEffectRequest {slot:number;effectId:string;bone:string;front?:boolean;persistent?:boolean}
export interface InteractionEffectDiagnostic {kind:string;slot?:number;effectId?:string;[key:string]:unknown}
type Instance={id:number;slot:number;effectId:string;actor:Container;view:Container;alive:boolean;elapsed:number;duration:number;data?:PopupParticleDefinition;textures:Map<string,Texture>;meshes:Map<string,SimpleMesh>;shaders:Set<MeshMaterial>;motion:Parameters<typeof samplePopupParticles>[2]};
const vertex=`attribute vec2 aVertexPosition;attribute vec2 aTextureCoord;
uniform mat3 projectionMatrix;uniform mat3 translationMatrix;uniform mat3 uTextureMatrix;
varying vec2 vTextureCoord;void main(){gl_Position=vec4((projectionMatrix*translationMatrix*vec3(aVertexPosition,1.)).xy,0.,1.);vTextureCoord=(uTextureMatrix*vec3(aTextureCoord,1.)).xy;}`;
// Recovered current FX_Master_Mask branch: tex.a, white color/mask, no dissolve/noise.
// Custom1.w is RGB gain; _Main_Tex_Mul is not read by this source fragment branch.
const fragment=`varying vec2 vTextureCoord;uniform sampler2D uSampler;uniform vec4 uColor;
uniform float uBrightness;void main(){vec4 color=texture2D(uSampler,vTextureCoord)*uColor;gl_FragColor=vec4(color.rgb*uBrightness,color.a);}`;

/** Preserve the source transform chain; pixelScale is redundant with that chain. */
export function normalizeInteractionEffect(source:InteractionEffectDefinition):PopupParticleDefinition {
  const data=structuredClone(source) as PopupParticleDefinition;
  data.meshes??={};
  data.emitters=data.emitters.map(e=>{
    e.group='background';
    // UIParticle bakes an intentionally disabled ParticleSystemRenderer.
    const graphic=e.uiParticle as any;
    const rendererEnabled=graphic?graphic.m_Enabled!==false&&graphic.m_Enabled!==0:e.renderer.m_Enabled!==false&&e.renderer.m_Enabled!==0;
    e.activeInHierarchy=e.activeInHierarchy!==false&&e.hierarchy?.every(h=>h.active!==false)!==false&&rendererEnabled;
    if(!(e.particle.UVModule as any)?.enabled&&e.material.textureUrl)e.sprites=[];
    return e;
  });
  return data;
}
const maximumConstant=(value:any):number|undefined=>{
  if(!value)return 0;
  if(value.minMaxState===0)return Number.isFinite(value.scalar)?value.scalar:undefined;
  if(value.minMaxState===3)return Math.max(value.scalar,value.minScalar);
};
/** Exact finite bound for current constant/two-constant lifetimes, including reversed min/max. */
export function interactionEffectDuration(source:InteractionEffectDefinition):number {
  let end=0;
  for(const e of source.emitters){
    const p=e.particle as any,emission=p.EmissionModule;
    if((e as any).activeInHierarchy===false||!emission?.enabled)continue;
    if(p.looping)return Infinity;
    const delay=maximumConstant(p.startDelay),life=maximumConstant(p.InitialModule.startLifetime),rate=maximumConstant(emission.rateOverTime);
    if(delay===undefined||life===undefined||rate===undefined||!(p.simulationSpeed>0))return Infinity;
    let birth=rate>0?p.lengthInSec:0;
    for(const burst of emission.m_Bursts??[])if((maximumConstant(burst.countCurve)??1)>0)
      birth=Math.max(birth,burst.time+Math.max(0,burst.cycleCount-1)*burst.repeatInterval);
    end=Math.max(end,(delay+birth+life)/p.simulationSpeed);
  }
  return end;
}

/** Independent source smash bursts. Assets and shared textures remain cache-owned. */
export class InteractionEffects {
  private instances=new Map<number,Instance>();
  private diagnostics:InteractionEffectDiagnostic[]=[];
  private dead=false;
  private serial=0;
  private previewVisible=true;
  private options:InteractionEffectsOptions;
  constructor(options:InteractionEffectsOptions){this.options=options;}
  setPreviewVisible(value:boolean){
    this.previewVisible=value;
    for(const instance of this.instances.values())instance.view.renderable=value;
  }
  private report(d:InteractionEffectDiagnostic){this.diagnostics.push(d);if(this.diagnostics.length>256)this.diagnostics.shift();}
  private current(i:Instance){return !this.dead&&i.alive&&this.instances.get(i.id)===i&&!i.actor.destroyed&&!i.view.destroyed&&this.options.getActorView(i.slot)===i.actor;}
  async play(request:InteractionEffectRequest):Promise<void>{
    if(this.dead)return;
    const {slot,effectId,bone}=request,url=this.options.definitions[effectId],actor=this.options.getActorView(slot);
    const anchor=url&&actor&&!actor.destroyed?this.options.getBonePosition(slot,bone):undefined;
    if(!url||!actor||actor.destroyed||!anchor||![anchor.x,anchor.y].every(Number.isFinite)){
      this.report({kind:'interaction-effect-unresolved',slot,effectId,bone});return;
    }
    const view=new Container();view.name=effectId;view.eventMode='none';view.interactiveChildren=false;view.renderable=this.previewVisible;view.position.set(anchor.x,anchor.y);
    const i:Instance={id:++this.serial,slot,effectId,actor,view,alive:true,elapsed:0,duration:Infinity,textures:new Map(),meshes:new Map(),shaders:new Set(),motion:new Map()};this.instances.set(i.id,i);
    try {
      const source=await (this.options.loadDefinition??(url=>Assets.load<InteractionEffectDefinition>(url)))(url);
      if(!this.current(i)){this.retire(i);return;}
      i.data=normalizeInteractionEffect(source);i.duration=request.persistent?Infinity:interactionEffectDuration(i.data);
      if(!Number.isFinite(i.duration)&&!request.persistent)this.report({kind:'interaction-effect-lifetime-unverified',slot,effectId});
      else if(Number.isFinite(i.duration))this.report({kind:'interaction-effect-retirement-bound-derived',slot,effectId,seconds:i.duration,message:'Finite last-birth + maximum source lifetime bound, not recovered pool auto-return timing.'});
      const urls=[...new Set(i.data.emitters.filter(e=>e.activeInHierarchy&&(e.particle.EmissionModule as any)?.enabled).flatMap(e=>[...e.sprites.map(s=>s.url),e.material.textureUrl??'']).filter(Boolean))];
      await Promise.all(urls.map(async url=>i.textures.set(url,await (this.options.loadTexture??(url=>Assets.load<Texture>(url)))(url))));
      if(!this.current(i)){this.retire(i);return;}
      this.render(i);if(request.front===false)actor.addChildAt(view,0);else actor.addChild(view);
      for(const d of samplePopupParticles(i.data,0).diagnostics)this.report({kind:d.code,slot,effectId,message:d.message});
      this.report({kind:'interaction-effect-loaded',slot,effectId});
    }catch(error){if(this.current(i))this.report({kind:'interaction-effect-load-failed',slot,effectId,message:String(error)});this.retire(i);}
  }
  private render(i:Instance){
    const particles=samplePopupParticles(i.data!,i.elapsed,i.motion).particles,alive=new Set<string>();
    for(const p of particles){
      const texture=i.textures.get(p.textureUrl);if(!texture)throw Error('Original interaction texture unavailable: '+p.textureUrl);
      alive.add(p.id);let mesh=i.meshes.get(p.id);
      if(!mesh){
        mesh=new SimpleMesh(texture,new Float32Array(p.positions),new Float32Array(p.uvs),new Uint16Array(p.indices),DRAW_MODES.TRIANGLES);
        const emitter=i.data!.emitters.find(e=>e.path===p.emitterPath)!,custom=emitter.particle.CustomDataModule as any;
        const gain=custom?.enabled?maximumConstant(custom.vector0_3):1;
        if(gain===undefined)this.report({kind:'interaction-effect-custom-data-unverified',slot:i.slot,effectId:i.effectId});
        mesh.shader.destroy();const shader=new MeshMaterial(texture,{program:Program.from(vertex,fragment,'source-smash-stars'),uniforms:{uBrightness:gain??1}});mesh.shader=shader;i.shaders.add(shader);
        mesh.eventMode='none';i.meshes.set(p.id,mesh);i.view.addChild(mesh);
      }
      else mesh.vertices=new Float32Array(p.positions);
      mesh.tint=p.color;mesh.alpha=p.alpha;mesh.blendMode=p.blend==='add'?BLEND_MODES.ADD:BLEND_MODES.NORMAL;
    }
    for(const [key,mesh] of i.meshes)if(!alive.has(key)){const shader=mesh.shader as MeshMaterial;mesh.destroy({texture:false,baseTexture:false});shader.destroy();i.shaders.delete(shader);i.meshes.delete(key);}
  }
  tick(dt:number){
    if(this.dead||!Number.isFinite(dt)||dt<0)return;
    for(const i of this.instances.values()){
      if(!this.current(i)){this.retire(i);continue;}
      if(!i.data||!i.view.parent)continue;
      i.elapsed+=dt;
      if(i.elapsed>=i.duration){this.retire(i);continue;}
      try{this.render(i);}catch(error){this.report({kind:'interaction-effect-render-failed',slot:i.slot,effectId:i.effectId,message:String(error)});this.retire(i);}
    }
  }
  private retire(i:Instance){i.alive=false;if(this.instances.get(i.id)===i)this.instances.delete(i.id);for(const shader of i.shaders)shader.destroy();i.shaders.clear();if(!i.view.destroyed)i.view.destroy({children:true,texture:false,baseTexture:false});i.meshes.clear();i.motion?.clear();i.textures.clear();}
  clear(slot?:number){for(const i of this.instances.values())if(slot===undefined||i.slot===slot)this.retire(i);}
  getDiagnostics(){return structuredClone(this.diagnostics);}
  destroy(){if(this.dead)return;this.dead=true;this.clear();}
}
