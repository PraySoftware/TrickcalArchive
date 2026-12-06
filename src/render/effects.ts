import {assetURL,rebaseAssetData} from '../engine/asset-mount.ts';
import {Assets, Container, Graphics, Sprite, Texture, Rectangle, type IDestroyOptions} from 'pixi.js';
import {Spine} from '@esotericsoftware/spine-pixi';
import type {ActorAsset} from '../actors/ActorLayer.ts';

export interface EmoticonRow {
  Uid:number;EmoticonType:string;EmoticonX?:number;EmoticonY?:number;EmoticonScale?:number;
  EmoticonRotation?:number;EmoticonFlip?:boolean;EmoticonTime?:number;EmoticonDelay?:number;
}
export interface EffectRow {Uid:number;EffectType?:string;[key:string]:unknown}
export interface EffectDiagnostic {code:string;message:string;slot?:number;uid?:number;epoch?:number;eventUid?:number;episodeUid?:number;[key:string]:unknown}
export interface EmoticonCue {slot:number;uid:number;animation:string;x:number;y:number;scaleX:number;scaleY:number;rotation:number;delay:number;duration?:number;hideAfter?:number;loop?:boolean}
export interface EmoticonPlayback {view:Container;duration:number;update:(seconds:number)=>void;dispose:()=>void}
export interface EffectLayerOptions {
  manifest:{actors:Record<string,ActorAsset>;effectResources?:Record<string,string>};emoticonTable:Record<string,EmoticonRow>;effectTable?:Record<string,EffectRow>;
  /** Optional deterministic loader seam. The default loads the exact manifest Spine asset. */
  createEmoticon?:(asset:ActorAsset,cue:EmoticonCue)=>Promise<EmoticonPlayback>;
  createParticle?:(resource:string,cue:EmoticonCue)=>Promise<EmoticonPlayback>;
  particleDefinitions?:Record<string,CartoonBoomDefinition|import('./filters.ts').FilterDefinition>;
  onSound?:(key:string)=>void;
  screenOverlay?:Container;
  width?:number;
  height?:number;
}
type Event=Record<string,unknown>;
const array=(value:unknown):unknown[]=>Array.isArray(value)?value:[];
const finite=(value:unknown,fallback=0)=>{const number=Number(value);return Number.isFinite(number)?number:fallback;};
const originalUiEffects=new Set(['Cartoon_Boom_1','Flash_1','Explosion_1','Cartoon_Focus_1','Cartoon_Focus_2','Cartoon_Focus_3','Fire_1','Macaron_1','1st_Aniversary','No_Pet_1']);

export function effectCueScale(eventScale:number,tableScale:number,resourceType:number,effectName=''):number{
  const uiScale=effectName.startsWith('Cartoon_Focus')?0.25:1;
  return (Math.abs(eventScale)<1.1210387714598537e-44?(tableScale>0?tableScale:1):eventScale)*(resourceType===2?100:uiScale);
}
/** Native PlayCoroutine adds event offsets/delay to the table; only scale has a zero fallback. */
export function resolveEmoticonCues(event:Event,table:Record<string,EmoticonRow>){
  const ids=array(event.EmoticonUid),xs=array(event.EmoticonPosX),ys=array(event.EmoticonPosY),
    scales=array(event.EmoticonScale),delays=array(event.EmoticonDelay);
  const cues:EmoticonCue[]=[],diagnostics:EffectDiagnostic[]=[];
  for(let slot=0;slot<3;slot++){
    const uid=finite(ids[slot]);if(!uid)continue;
    const row=table[String(uid)];
    if(!row){diagnostics.push({code:'missing-emoticon-row',message:'DialogueEmoticon row is missing',slot,uid});continue;}
    if(!row.EmoticonType){diagnostics.push({code:'missing-emoticon-animation',message:'DialogueEmoticon.EmoticonType is empty',slot,uid});continue;}
    const eventScale=finite(scales[slot]),tableScale=finite(row.EmoticonScale);
    const scale=Math.abs(eventScale)<1.1210387714598537e-44?(tableScale>0?tableScale:1):eventScale;
    const delay=finite(delays[slot])+finite(row.EmoticonDelay),hideAfter=finite(row.EmoticonTime);
    cues.push({slot,uid,animation:row.EmoticonType,x:finite(xs[slot])+finite(row.EmoticonX),y:-(finite(ys[slot])+finite(row.EmoticonY)),
      scaleX:scale*(row.EmoticonFlip?-1:1),scaleY:scale,rotation:-finite(row.EmoticonRotation)*Math.PI/180,
      delay:Math.max(0,delay),hideAfter:hideAfter>0?hideAfter:undefined});
  }
  return {cues,diagnostics};
}

async function createSpine(asset:ActorAsset,cue:EmoticonCue):Promise<EmoticonPlayback>{
  await Assets.load([asset.skeletonUrl,asset.atlasUrl]);
  const spine=Spine.from(asset.skeletonUrl,asset.atlasUrl,{autoUpdate:false});
  const animation=spine.skeleton.data.findAnimation(cue.animation);
  if(!animation){spine.destroy({children:true,texture:false,baseTexture:false});throw new Error('Spine animation not found: '+cue.animation);}
  spine.eventMode='none';spine.interactiveChildren=false;spine.state.setAnimation(0,cue.animation,false);spine.update(0);
  return {view:spine,duration:animation.duration,update:seconds=>spine.update(seconds),
    dispose:()=>spine.destroy({children:true,texture:false,baseTexture:false})};
}

export interface UnityCurveKey {time:number;value:number;inSlope:number;outSlope:number;weightedMode?:number;inWeight?:number;outWeight?:number}
export interface UnityMinMaxCurve {minMaxState:number;scalar:number;minScalar?:number;maxCurve?:{m_Curve:UnityCurveKey[]};minCurve?:{m_Curve:UnityCurveKey[]}}
interface UnityColor {r:number;g:number;b:number;a:number}
interface UnityGradient {[key:string]:unknown;m_NumColorKeys?:number;m_NumAlphaKeys?:number}
interface UnityMinMaxGradient {minMaxState:number;maxColor:UnityColor;minColor:UnityColor;maxGradient:UnityGradient;minGradient:UnityGradient}
export interface CartoonBoomDefinition {
  id:string;textureUrl:string;pixelScale:number;seed:number;shaderName:string;
  particle:{lengthInSec:number;simulationSpeed:number;looping:boolean;autoRandomSeed:boolean;startDelay:UnityMinMaxCurve;
    InitialModule:{startLifetime:UnityMinMaxCurve;startSpeed:UnityMinMaxCurve;startSize:UnityMinMaxCurve;startRotation:UnityMinMaxCurve;startColor:UnityMinMaxGradient;size3D:boolean};
    EmissionModule:{enabled:boolean;rateOverTime:UnityMinMaxCurve;m_Bursts:{time:number;countCurve:UnityMinMaxCurve;cycleCount:number;repeatInterval:number;probability:number}[]};
    SizeModule:{enabled:boolean;curve:UnityMinMaxCurve;separateAxes:boolean};ColorModule:{enabled:boolean;gradient:UnityMinMaxGradient};
    UVModule:{enabled:boolean;tilesX:number;tilesY:number;cycles:number;frameOverTime:UnityMinMaxCurve;startFrame:UnityMinMaxCurve};
    [key:string]:unknown};
  activeModules:string[];
}
export interface ParticleSnapshot {frame:number;size:number;rotation:number;color:number;alpha:number;age:number;lifetime:number}
function hermite(keys:UnityCurveKey[],time:number){
  if(!keys.length)throw new Error('Enabled Unity curve has no keys');
  if(time<=keys[0].time)return keys[0].value;if(time>=keys.at(-1)!.time)return keys.at(-1)!.value;
  const end=keys.findIndex(key=>key.time>time),a=keys[end-1],b=keys[end];
  if(!Number.isFinite(a.outSlope)||!Number.isFinite(b.inSlope))return a.value;
  if(((a.weightedMode??0)&2)||((b.weightedMode??0)&1)){
    const delta=b.time-a.time,out=((a.weightedMode??0)&2)?a.outWeight??1/3:1/3,inside=((b.weightedMode??0)&1)?b.inWeight??1/3:1/3;
    const cubic=(u:number,p0:number,p1:number,p2:number,p3:number)=>{const v=1-u;return v*v*v*p0+3*v*v*u*p1+3*v*u*u*p2+u*u*u*p3;};
    let low=0,high=1;
    for(let i=0;i<48;i++){const mid=(low+high)/2;if(cubic(mid,a.time,a.time+delta*out,b.time-delta*inside,b.time)<time)low=mid;else high=mid;}
    return cubic((low+high)/2,a.value,a.value+a.outSlope*delta*out,b.value-b.inSlope*delta*inside,b.value);
  }
  const delta=b.time-a.time,t=(time-a.time)/delta,t2=t*t,t3=t2*t;
  return (2*t3-3*t2+1)*a.value+(t3-2*t2+t)*delta*a.outSlope+(-2*t3+3*t2)*b.value+(t3-t2)*delta*b.inSlope;
}
/** Unity MinMaxCurve modes: constant, curve, two curves, two constants. */
export function evaluateUnityCurve(curve:UnityMinMaxCurve,time:number,random=.5):number {
  const r=Math.max(0,Math.min(1,random));
  if(curve.minMaxState===0)return curve.scalar;
  if(curve.minMaxState===1)return hermite(curve.maxCurve?.m_Curve??[],time)*curve.scalar;
  if(curve.minMaxState===2){const low=hermite(curve.minCurve?.m_Curve??[],time),high=hermite(curve.maxCurve?.m_Curve??[],time);return (low+(high-low)*r)*curve.scalar;}
  if(curve.minMaxState===3)return (curve.minScalar??0)+(curve.scalar-(curve.minScalar??0))*r;
  throw new Error('Unknown Unity curve mode '+curve.minMaxState);
}
function gradientChannel(gradient:UnityGradient,time:number,alpha:boolean){
  const count=finite(alpha?gradient.m_NumAlphaKeys:gradient.m_NumColorKeys),prefix=alpha?'atime':'ctime';
  const keys=Array.from({length:count},(_,i)=>({time:finite(gradient[prefix+i])/65535,value:gradient['key'+i] as UnityColor})).sort((a,b)=>a.time-b.time);
  if(!keys.length)return alpha?{r:1,g:1,b:1,a:1}:{r:1,g:1,b:1,a:1};
  if(time<=keys[0].time)return keys[0].value;if(time>=keys.at(-1)!.time)return keys.at(-1)!.value;
  const end=keys.findIndex(key=>key.time>time),a=keys[end-1],b=keys[end],ratio=finite(gradient.m_Mode)===1?0:(time-a.time)/(b.time-a.time);
  return {r:a.value.r+(b.value.r-a.value.r)*ratio,g:a.value.g+(b.value.g-a.value.g)*ratio,
    b:a.value.b+(b.value.b-a.value.b)*ratio,a:a.value.a+(b.value.a-a.value.a)*ratio};
}
function colorAt(value:UnityMinMaxGradient,time:number,random:number):UnityColor {
  const gradient=(input:UnityGradient)=>{const rgb=gradientChannel(input,time,false),alpha=gradientChannel(input,time,true);return {...rgb,a:alpha.a};};
  if(value.minMaxState===0)return value.maxColor;
  if(value.minMaxState===1)return gradient(value.maxGradient);
  const a=value.minMaxState===2?value.minColor:gradient(value.minGradient),b=value.minMaxState===2?value.maxColor:gradient(value.maxGradient);
  return {r:a.r+(b.r-a.r)*random,g:a.g+(b.g-a.g)*random,b:a.b+(b.b-a.b)*random,a:a.a+(b.a-a.a)*random};
}
function randomStream(seed:number){let value=seed>>>0;return ()=>{value=(value+0x6d2b79f5)>>>0;let t=Math.imul(value^(value>>>15),1|value);t^=t+Math.imul(t^(t>>>7),61|t);return ((t^(t>>>14))>>>0)/4294967296;};}

/** Absolute-time sampling makes seeking and uneven frame deltas deterministic. */
export function sampleCartoonBoom(definition:CartoonBoomDefinition,seconds:number,seed=definition.seed):ParticleSnapshot[]{
  const p=definition.particle;if(!Number.isFinite(seconds)||seconds<0||!p.EmissionModule.enabled)return [];
  const random=randomStream(seed),time=seconds*p.simulationSpeed-evaluateUnityCurve(p.startDelay,0,random()),result:ParticleSnapshot[]=[];
  const initial=p.InitialModule,uv=p.UVModule,total=uv.tilesX*uv.tilesY;
  for(const burst of p.EmissionModule.m_Bursts)for(let cycle=0;cycle<burst.cycleCount;cycle++){
    const at=burst.time+cycle*burst.repeatInterval,count=Math.round(evaluateUnityCurve(burst.countCurve,at,random()));
    const emitted=random()<=burst.probability;
    for(let i=0;i<count;i++){
      const lifetime=evaluateUnityCurve(initial.startLifetime,at,random()),startSize=evaluateUnityCurve(initial.startSize,at,random()),
        startRotation=evaluateUnityCurve(initial.startRotation,at,random()),startColor=colorAt(initial.startColor,at,random()),mix=random();
      const age=time-at;if(!emitted||age<0||age>=lifetime||lifetime<=0)continue;
      const progress=age/lifetime,size=p.SizeModule.enabled?evaluateUnityCurve(p.SizeModule.curve,progress,mix):1;
      const color=p.ColorModule.enabled?colorAt(p.ColorModule.gradient,progress,mix):{r:1,g:1,b:1,a:1};
      const frameProgress=uv.enabled?evaluateUnityCurve(uv.frameOverTime,progress,mix)*uv.cycles:0;
      const start=uv.enabled?evaluateUnityCurve(uv.startFrame,at,mix)/Math.max(1,total):0;
      const frame=uv.enabled?Math.min(total-1,Math.floor(((frameProgress+start)%1+1)%1*total)):0;
      const channel=(a:number,b:number)=>Math.round(Math.max(0,Math.min(1,a*b))*255);
      result.push({frame,size:startSize*size*definition.pixelScale,rotation:-startRotation,color:(channel(startColor.r,color.r)<<16)|(channel(startColor.g,color.g)<<8)|channel(startColor.b,color.b),
        alpha:Math.max(0,Math.min(1,startColor.a*color.a)),age,lifetime});
    }
  }
  return result;
}

async function createCartoonBoom(definition:CartoonBoomDefinition):Promise<EmoticonPlayback>{
  const unsupported=definition.activeModules.filter(module=>!['InitialModule','EmissionModule','SizeModule','ColorModule','UVModule'].includes(module));
  if(unsupported.length||definition.particle.InitialModule.size3D||definition.particle.SizeModule.separateAxes||definition.particle.looping||evaluateUnityCurve(definition.particle.InitialModule.startSpeed,0)!==0||evaluateUnityCurve(definition.particle.EmissionModule.rateOverTime,0)!==0)
    throw new Error('Unsupported source particle modules: '+unsupported.join(','));
  if(definition.shaderName!=='Mobile/Particles/Alpha Blended')throw new Error('Unexpected original particle shader: '+definition.shaderName);
  const texture=await Assets.load<Texture>(definition.textureUrl),uv=definition.particle.UVModule,columns=uv.tilesX,rows=uv.tilesY;
  const frames=Array.from({length:columns*rows},(_,i)=>new Texture(texture.baseTexture,new Rectangle((i%columns)*texture.width/columns,Math.floor(i/columns)*texture.height/rows,texture.width/columns,texture.height/rows)));
  const view=new Container();view.eventMode='none';const sprites:Sprite[]=[];let elapsed=0;
  const render=()=>{
    const particles=sampleCartoonBoom(definition,elapsed);
    for(let i=0;i<Math.max(particles.length,sprites.length);i++){
      const particle=particles[i];let sprite=sprites[i];
      if(!particle){if(sprite)sprite.visible=false;continue;}
      if(!sprite){sprite=new Sprite(frames[particle.frame]);sprite.anchor.set(.5);sprite.eventMode='none';view.addChild(sprite);sprites[i]=sprite;}
      sprite.visible=true;sprite.texture=frames[particle.frame];sprite.width=sprite.height=particle.size;sprite.rotation=particle.rotation;sprite.tint=particle.color;sprite.alpha=particle.alpha;
    }
  };
  const p=definition.particle;
  const duration=(evaluateUnityCurve(p.startDelay,0)+Math.max(0,...p.EmissionModule.m_Bursts.map(b=>b.time+(b.cycleCount-1)*b.repeatInterval))+evaluateUnityCurve(p.InitialModule.startLifetime,0))/p.simulationSpeed;
  render();return {view,duration,update:seconds=>{elapsed+=seconds;render();},dispose:()=>{view.destroy({children:true,texture:false,baseTexture:false});for(const frame of frames)frame.destroy(false);}};
}
interface Scheduled {cue:EmoticonCue;particle:boolean;playback?:EmoticonPlayback;advanced:number;finished:boolean;started?:boolean}

/** Three source-coordinate Spine overlays. Nonloop final poses persist until event replacement. */
export class EffectLayer extends Container {
  ready:Promise<void>=Promise.resolve();
  private options:EffectLayerOptions;
  private scheduled:Scheduled[]=[];
  private diagnostics:EffectDiagnostic[]=[];
  private revision=0;
  private elapsed=0;
  private identity='';
  private epoch=0;
  private eventUid?:number;
  private episodeUid?:number;
  private dead=false;
  constructor(options:EffectLayerOptions){super();this.options=options;this.eventMode='none';this.interactiveChildren=false;}
  private report(diagnostic:EffectDiagnostic){
    this.diagnostics.push({...diagnostic,epoch:this.epoch,eventUid:this.eventUid,episodeUid:this.episodeUid});
    if(this.diagnostics.length>256)this.diagnostics.shift();
  }
  enter(event:Event,epoch:number):void {
    if(this.dead)return;
    const identity=JSON.stringify([epoch,event.EpisodeUid??null,event.Uid??null]);
    if(identity===this.identity)return;
    this.clear();this.identity=identity;this.epoch=epoch;this.eventUid=finite(event.Uid);this.episodeUid=finite(event.EpisodeUid);
    const revision=this.revision,result=resolveEmoticonCues(event,this.options.emoticonTable);
    for(const diagnostic of result.diagnostics)this.report(diagnostic);
    const particleCues:EmoticonCue[]=[];
    for(const [slot,value] of array(event.EffectUid).slice(0,3).entries()){
      const uid=finite(value);if(!uid)continue;const row=this.options.effectTable?.[String(uid)];
      const definitionUrl=row?.EffectType?this.options.manifest.effectResources?.[row.EffectType]:undefined,
        inlineDefinition=row?.EffectType?this.options.particleDefinitions?.[row.EffectType]:undefined;
      if(!row?.EffectType||(!originalUiEffects.has(row.EffectType)&&!definitionUrl&&!inlineDefinition&&!this.options.createParticle)){
        this.report({code:'unsupported-effect',uid,slot,resource:row?.EffectType,message:'Effect resource has no verified runtime definition.'});continue;
      }
      if(row.EffectBone){this.report({code:'unsupported-effect-bone',uid,slot,resource:row.EffectType,bone:row.EffectBone,message:'Source effect requires Highlight CG bone attachment.'});continue;}
      if(finite(row.EffectResourceType)===1){this.report({code:'unsupported-effect-resource-type',uid,slot,resource:row.EffectType,message:'Source effect is a UI animation prefab, not a particle resource.'});continue;}
      const eventScale=finite(array(event.EffectScale)[slot]),tableScale=finite(row.EffectScale),scale=effectCueScale(eventScale,tableScale,finite(row.EffectResourceType),String(row.EffectType));
      particleCues.push({slot,uid,animation:row.EffectType,x:finite(array(event.EffectPosX)[slot])+finite(row.EffectX),y:-(finite(array(event.EffectPosY)[slot])+finite(row.EffectY)),
        scaleX:scale,scaleY:scale,rotation:-finite(row.EffectRotation)*Math.PI/180,delay:Math.max(0,finite(array(event.EffectDelay)[slot])+finite(row.EffectDelay)),duration:finite(row.EffectTime)>0?finite(row.EffectTime):undefined,
        loop:Boolean(row.EffectLoop||array(event.EffectLoop)[slot])});
    }
    const asset=this.options.manifest.actors.emoticon;
    if(!asset&&result.cues.length)this.report({code:'missing-emoticon-asset',message:'manifest.actors.emoticon is missing'});
    const emoticonCues=asset?result.cues:[];
    this.scheduled=[...emoticonCues,...particleCues].map(cue=>({cue,particle:particleCues.includes(cue),advanced:0,finished:false}));
    const factory=this.options.createEmoticon??createSpine;
    this.ready=Promise.all(this.scheduled.map(async scheduled=>{
      let playback:EmoticonPlayback;
      const particle=particleCues.includes(scheduled.cue);
      try{
        if(particle){
          if(this.options.createParticle)playback=await this.options.createParticle(scheduled.cue.animation,scheduled.cue);
          else{
            const name=scheduled.cue.animation;if(!/^[A-Za-z0-9_-]+$/.test(name))throw new Error('Invalid original effect resource key '+name);
            const definition=this.options.particleDefinitions?.[name]??rebaseAssetData(await Assets.load<CartoonBoomDefinition|import('./filters.ts').FilterDefinition>(assetURL(this.options.manifest.effectResources?.[name]??'/data/effects/'+name+'.runtime.json')));
            if('emitters' in definition){
              const {createFilterParticlePlayback,particleDefinitionDuration}=await import('./filters.ts');
              const resource=await createFilterParticlePlayback(definition);playback={...resource,duration:particleDefinitionDuration(definition)};
            }else playback=await createCartoonBoom(definition);
          }
        }else playback=await factory(asset,scheduled.cue);
      }
      catch(error){if(!this.dead&&revision===this.revision)this.report({code:particle?'particle-load-failed':'emoticon-load-failed',slot:scheduled.cue.slot,uid:scheduled.cue.uid,message:String(error)});return;}
      if(this.dead||revision!==this.revision){playback.dispose();return;}
      scheduled.playback=playback;const {cue}=scheduled;
      playback.view.position.set(cue.x,cue.y);const assetScale=particle?1:(asset.scale??1);playback.view.scale.set(cue.scaleX*assetScale,cue.scaleY*assetScale);
      playback.view.rotation=cue.rotation;playback.view.visible=false;playback.view.eventMode='none';
      const focus=particle&&String(cue.animation).includes('Cartoon_Focus');
      if(focus&&this.options.screenOverlay){
        this.addChild(playback.view);
        playback.view.updateTransform();
        const matrix=playback.view.worldTransform.clone();
        this.removeChild(playback.view);
        const overlay=this.options.screenOverlay,width=this.options.width??1440,height=this.options.height??810;
        overlay.addChild(playback.view);matrix.decompose(playback.view.transform);
        const mask=new Graphics();mask.beginFill(0xffffff);mask.drawRect(-10,-10,width+20,height+20);mask.beginHole();mask.drawEllipse(width*.5,height*.5,width*.36,height*.40);mask.endHole();mask.endFill();
        overlay.addChild(mask);playback.view.mask=mask;(playback.view as Container & {__focusMask?:Graphics}).__focusMask=mask;
      }else this.addChild(playback.view);
      this.advance(scheduled);
    })).then(()=>{});
  }
  private advance(scheduled:Scheduled){
    const playback=scheduled.playback;if(!playback||scheduled.finished)return;
    const local=this.elapsed-scheduled.cue.delay;if(local<0){playback.view.visible=false;return;}
    if(!scheduled.started){scheduled.started=true;if(!scheduled.particle)this.options.onSound?.('SFX_Emoticon_'+scheduled.cue.animation.split('_')[0]);}
    const duration=scheduled.particle?(scheduled.cue.duration??(scheduled.cue.loop?Infinity:playback.duration)):scheduled.cue.hideAfter!==undefined?scheduled.cue.hideAfter+1:Infinity;
    if(Number.isNaN(playback.duration)||playback.duration<0||(!scheduled.particle&&!Number.isFinite(playback.duration))){this.report({code:'invalid-emoticon-duration',slot:scheduled.cue.slot,uid:scheduled.cue.uid,message:'Animation duration is invalid'});this.finish(scheduled);return;}
    playback.view.visible=true;
    const target=Math.min(local,duration),delta=target-scheduled.advanced;
    if(delta>0){playback.update(delta);scheduled.advanced=target;}
    if(!scheduled.particle&&scheduled.cue.hideAfter!==undefined){
      const t=Math.max(0,Math.min(1,local-scheduled.cue.hideAfter)),back=1.70158;
      const k=1-((back+1)*t*t*t-back*t*t);
      const assetScale=this.options.manifest.actors.emoticon?.scale??1;
      playback.view.scale.set(scheduled.cue.scaleX*assetScale*k,scheduled.cue.scaleY*assetScale*k);
    }
    if(local>=duration)this.finish(scheduled);
  }
  private finish(scheduled:Scheduled){
    if(scheduled.finished)return;scheduled.finished=true;
    const playback=scheduled.playback;scheduled.playback=undefined;
    if(playback){const mask=(playback.view as Container & {__focusMask?:Graphics}).__focusMask;if(mask){playback.view.mask=null;mask.destroy();}playback.view.removeFromParent();playback.dispose();}
  }
  tick(dtSeconds:number){
    if(this.dead||!Number.isFinite(dtSeconds)||dtSeconds<0)return;
    this.elapsed+=dtSeconds;for(const scheduled of this.scheduled)this.advance(scheduled);
  }
  clear(){
    this.revision++;for(const scheduled of this.scheduled)this.finish(scheduled);
    this.scheduled=[];this.elapsed=0;this.identity='';this.ready=Promise.resolve();
  }
  getDiagnostics():readonly EffectDiagnostic[]{return this.diagnostics.map(diagnostic=>({...diagnostic}));}
  override destroy(options?:boolean|IDestroyOptions){if(this.dead)return;this.dead=true;this.clear();super.destroy(options);}
}



