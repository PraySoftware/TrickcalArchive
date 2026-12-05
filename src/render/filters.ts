import {assetURL,rebaseAssetData} from '../engine/asset-mount.ts';
import {Assets,BLEND_MODES,Container,Sprite,Texture,type IDestroyOptions} from 'pixi.js';
import {evaluateUnityCurve,type UnityMinMaxCurve} from './effects.ts';

type Json=Record<string,unknown>;
const object=(v:unknown):Json=>v&&typeof v==='object'&&!Array.isArray(v)?v as Json:{};
const array=(v:unknown):unknown[]=>Array.isArray(v)?v:[];
const number=(v:unknown,fallback=0)=>{const n=Number(v);return Number.isNaN(n)?fallback:n;};
const finite=(v:unknown,fallback=0)=>{const n=number(v);return Number.isFinite(n)?n:fallback;};
const curve=(v:unknown,time:number,random=.5)=>{
  const data=object(v);return evaluateUnityCurve({...data,scalar:number(data.scalar),minScalar:number(data.minScalar)} as unknown as UnityMinMaxCurve,time,random);
};
export interface FilterDefinition {
  id:string;seed:number;phaseDurations:Record<string,number>;emitters:FilterEmitter[];
}
export interface FilterEmitter {
  objectKey:string;path:string;phase:string;order:number;particle:Json;renderer:Json;transform:Json;pixelScale:number;
  sprites:{url:string;name:string;width:number;height:number;pivot:{x:number;y:number}}[];
  material:{shaderName:string;shaderProperties:string[];data:Json;blend:Json;textureUrl?:string};
}
export interface FilterParticle {
  emitterPath:string;textureUrl:string;x:number;y:number;width:number;height:number;rotation:number;
  anchorX:number;anchorY:number;color:number;alpha:number;blend:'normal'|'add';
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
  else if(source.type===8){
    const length=number(source.length),tan=Math.tan(number(source.angle)*Math.PI/180),far=radius+length*tan;
    const z=tan?((radius**3+random()*(far**3-radius**3))**(1/3)-radius)/tan:random()*length;
    const outer=radius+z*tan,inner=outer*(1-thickness),r=Math.sqrt(inner*inner+random()*(outer*outer-inner*inner));
    p={x:Math.cos(theta)*r,y:Math.sin(theta)*r,z};d={x:Math.cos(theta)*Math.sin(Math.atan(tan)),y:Math.sin(theta)*Math.sin(Math.atan(tan)),z:Math.cos(Math.atan(tan))};
  }else throw new Error('Unsupported source particle shape '+source.type);
  p=rotateEuler({x:p.x*scale.x,y:p.y*scale.y,z:p.z*scale.z},vec(source.m_Rotation));d=rotateEuler(d,vec(source.m_Rotation));
  const offset=vec(source.m_Position);p.x+=offset.x;p.y+=offset.y;p.z+=offset.z;return {position:p,direction:d};
}
function colorGradient(value:unknown,t:number,random:number):{r:number;g:number;b:number;a:number}{
  const gradient=object(value),mode=number(gradient.minMaxState);
  const read=(v:unknown)=>{const c=object(v);return {r:number(c.r,1),g:number(c.g,1),b:number(c.b,1),a:number(c.a,1)};};
  const sample=(v:unknown)=>{
    const g=object(v);const channel=(alpha:boolean)=>{
      const count=number(alpha?g.m_NumAlphaKeys:g.m_NumColorKeys),prefix=alpha?'atime':'ctime';
      const keys=Array.from({length:count},(_,i)=>({t:number(g[prefix+i])/65535,c:read(g['key'+i])})).sort((a,b)=>a.t-b.t);
      if(!keys.length)return read(undefined);if(t<=keys[0].t)return keys[0].c;if(t>=keys.at(-1)!.t)return keys.at(-1)!.c;
      const index=keys.findIndex(k=>k.t>t),a=keys[index-1],b=keys[index],f=g.m_Mode===1?0:(t-a.t)/(b.t-a.t);
      return {r:a.c.r+(b.c.r-a.c.r)*f,g:a.c.g+(b.c.g-a.c.g)*f,b:a.c.b+(b.c.b-a.c.b)*f,a:a.c.a+(b.c.a-a.c.a)*f};
    };const rgb=channel(false);return {...rgb,a:channel(true).a};
  };
  if(mode===0)return read(gradient.maxColor);if(mode===1)return sample(gradient.maxGradient);
  const a=mode===2?read(gradient.minColor):sample(gradient.minGradient),b=mode===2?read(gradient.maxColor):sample(gradient.maxGradient);
  return {r:a.r+(b.r-a.r)*random,g:a.g+(b.g-a.g)*random,b:a.b+(b.b-a.b)*random,a:a.a+(b.a-a.a)*random};
}
function maximumCurve(value:unknown){const c=object(value);return number(c.minMaxState)===3?Math.max(number(c.minScalar),number(c.scalar)):curve(c,1,1);}
function emitterSamples(emitter:FilterEmitter,seconds:number,seed:number):FilterParticle[]{
  const p=emitter.particle,initial=object(p.InitialModule),emission=object(p.EmissionModule),shapeModule=object(p.ShapeModule),velocity=object(p.VelocityModule),sizes=object(p.SizeModule);
  const duration=number(p.lengthInSec,1),speed=number(p.simulationSpeed,1),t=seconds*speed-curve(p.startDelay,0),maxLife=maximumCurve(initial.startLifetime);
  if(t<0||!emission.enabled)return [];
  const births:{time:number;index:number}[]=[],rate=curve(emission.rateOverTime,0),lastEmission=p.looping?t:Math.min(t,duration);
  if(rate>0)for(let i=Math.max(1,Math.ceil((t-maxLife)*rate));i<=Math.floor(lastEmission*rate);i++)births.push({time:i/rate,index:i});
  let burstIndex=0;
  for(const raw of array(emission.m_Bursts)){
    const burst=object(raw),count=Math.round(curve(burst.countCurve,0));if(!count)continue;
    const last=p.looping&&Number.isFinite(maxLife)?Math.floor(t/duration):0,first=p.looping?Math.max(0,Math.ceil((t-maxLife)/duration)):0;
    for(let cycle=first;cycle<=last;cycle++)for(let repeat=0;repeat<number(burst.cycleCount,1);repeat++){
      const at=cycle*duration+number(burst.time)+repeat*number(burst.repeatInterval);
      for(let i=0;i<count;i++)births.push({time:at,index:0x100000+burstIndex++});
    }
  }
  births.sort((a,b)=>a.time-b.time);const result:FilterParticle[]=[],limit=number(initial.maxNumParticles,1000),pixel=emitter.pixelScale;
  for(const birth of births){
    if(result.length>=limit)break;
    const random=rng(seed^hash(emitter.objectKey)^Math.imul(birth.index+1,0x9e3779b1)),life=curve(initial.startLifetime,birth.time/duration,random()),age=t-birth.time;
    if(age<0||age>=life)continue;const progress=Number.isFinite(life)?age/life:0,mix=random();
    const shaped=shape(shapeModule,random),startSpeed=curve(initial.startSpeed,birth.time/duration,random());
    const movement:Vec={x:shaped.direction.x*startSpeed,y:shaped.direction.y*startSpeed,z:shaped.direction.z*startSpeed};
    if(velocity.enabled){movement.x+=curve(velocity.x,progress,mix);movement.y+=curve(velocity.y,progress,mix);movement.z+=curve(velocity.z,progress,mix);}
    const modifier=velocity.enabled?curve(velocity.speedModifier,progress,mix):1;
    movement.x*=modifier;movement.y*=modifier;movement.z*=modifier;
    const position=rotateQuaternion({x:shaped.position.x+movement.x*age,y:shaped.position.y+movement.y*age,z:shaped.position.z+movement.z*age},emitter.transform.m_LocalRotation);
    const direction=rotateQuaternion(movement,emitter.transform.m_LocalRotation),localPosition=vec(emitter.transform.m_LocalPosition);
    let width=curve(initial.startSize,birth.time/duration,random()),height=initial.size3D?curve(initial.startSizeY,birth.time/duration,random()):width;
    if(sizes.enabled){const x=curve(sizes.curve,progress,mix);width*=x;height*=sizes.separateAxes?curve(sizes.y,progress,mix):x;}
    const initialColor=colorGradient(initial.startColor,birth.time/duration,random()),overLife=object(p.ColorModule).enabled?colorGradient(object(p.ColorModule).gradient,progress,mix):{r:1,g:1,b:1,a:1};
    const r=emitter.renderer,stretched=r.m_RenderMode===1,pivot=vec(r.m_Pivot),originalHeight=height;
    if(stretched)height=height*number(r.m_LengthScale,1)+Math.hypot(direction.x,direction.y)*number(r.m_VelocityScale)*age;
    const angle=stretched?-Math.atan2(direction.y,direction.x)+Math.PI/2:-curve(initial.startRotation,birth.time/duration,random());
    const channel=(a:number,b:number)=>Math.round(Math.max(0,Math.min(1,a*b))*255);
    result.push({emitterPath:emitter.path,textureUrl:emitter.sprites[0]?.url??emitter.material.textureUrl??'',
      x:(position.x+localPosition.x)*pixel,y:-(position.y+localPosition.y)*pixel,width:Math.abs(width*pixel),height:Math.abs(height*pixel),rotation:angle,
      anchorX:.5-number(pivot.x),anchorY:.5-number(pivot.y)*(height?originalHeight/height:1),color:(channel(initialColor.r,overLife.r)<<16)|(channel(initialColor.g,overLife.g)<<8)|channel(initialColor.b,overLife.b),
      alpha:Math.max(0,Math.min(1,initialColor.a*overLife.a)),blend:number(object(emitter.material.blend.destBlend).val)===1?'add':'normal'});
  }
  return result;
}

/** Absolute phase-local sampling; the explicit seed differs from Unity's auto-random stream. */
export function sampleFilterParticles(definition:FilterDefinition,seconds:number,phase?:'Start'|'Loop'|'End'):FilterParticle[]{
  if(seconds<0||!Number.isFinite(seconds))return [];
  const start=definition.phaseDurations.Start??0,active=phase??(seconds<start?'Start':'Loop'),time=phase?seconds:active==='Loop'?seconds-start:seconds;
  return definition.emitters.filter(e=>e.phase===active).flatMap(e=>emitterSamples(e,time,definition.seed));
}
async function particlePlayback(definition:FilterDefinition):Promise<FilterPlayback>{
  const urls=[...new Set(definition.emitters.flatMap(e=>e.sprites.map(s=>s.url)))],textures=new Map<string,Texture>();
  await Promise.all(urls.map(async url=>textures.set(url,await Assets.load<Texture>(url))));
  const view=new Container();view.eventMode='none';const sprites:Sprite[]=[];let elapsed=0,ending=false;
  const render=()=>{
    const particles=sampleFilterParticles(definition,elapsed,ending?'End':undefined);
    for(let i=0;i<Math.max(particles.length,sprites.length);i++){
      const p=particles[i];let sprite=sprites[i];if(!p){if(sprite)sprite.visible=false;continue;}
      const texture=textures.get(p.textureUrl);if(!texture)throw new Error('Original filter texture unavailable: '+p.textureUrl);
      if(!sprite){sprite=new Sprite(texture);sprite.eventMode='none';view.addChild(sprite);sprites[i]=sprite;}
      sprite.visible=true;sprite.texture=texture;sprite.position.set(p.x,p.y);sprite.anchor.set(p.anchorX,p.anchorY);sprite.width=p.width;sprite.height=p.height;
      sprite.rotation=p.rotation;sprite.tint=p.color;sprite.alpha=p.alpha;sprite.blendMode=p.blend==='add'?BLEND_MODES.ADD:BLEND_MODES.NORMAL;
    }
  };
  render();return {view,update:dt=>{elapsed+=dt;render();},end:()=>{ending=true;elapsed=0;render();return Math.max(definition.phaseDurations.End??0,...definition.emitters.filter(e=>e.phase==='End').map(e=>maximumCurve(object(e.particle.InitialModule).startLifetime)));},
    dispose:()=>view.destroy({children:true,texture:false,baseTexture:false})};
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
            if(!['Spotlight_1','Cartoon_Focus_Filter_1','Cartoon_Focus_Filter_2'].includes(name))throw new Error('No verified filter definition for '+name);
            const definition=this.options.definitions?.[name]??rebaseAssetData(await Assets.load<FilterDefinition>(assetURL('/data/filters/'+name+'.runtime.json')));
            playback=await particlePlayback(definition);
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
