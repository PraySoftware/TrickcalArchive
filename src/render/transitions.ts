import {Assets,Container} from 'pixi.js';
import {Spine} from '@esotericsoftware/spine-pixi';
import {useAtlasDimensions} from '../actors/atlas-size.ts';
import type {ActorAsset} from '../actors/ActorLayer.ts';
import {PrefabView,type UILayout,type UIManifest,type UISprite} from '../ui/prefab.ts';
import {crc32,decodeCurves,evaluateCurve,type Curve} from './unity-curves.ts';
import {sourceTransitionCue,sampleTransitionCue,type TransitionCue} from './transition-cue.ts';
export {crc32,decodeCurves,evaluateCurve} from './unity-curves.ts';
interface Clip {rootPath:string;name:string;duration:number;data:any;pptrKeys?:string[];bindings:{genericBindings:{path:number;attribute:number;typeID:number;isPPtrCurve:number}[]}}
type TransitionLayout=UILayout&{animations?:Clip[];animatorController?:Record<string,any>};
export interface TransitionData {ui:Record<string,UISprite>;layouts:Record<string,TransitionLayout>}
const names:Record<number,string>={1:'fadeinblack',2:'fadeoutblack',3:'fadeinwhite',4:'fadeoutwhite',5:'circlein',6:'circleout',7:'rightpushin',8:'rightpushout',9:'rightpushblackin',10:'rightpushblackout',11:'placein',12:'placeout',13:'colorbarsin',14:'colorbarsout',15:'slatein',16:'slateout',17:'storyend',18:'storynext'};
const eyeMotions:Record<number,string>={19:'Open',20:'Close',21:'Open_Idle',22:'Idle_Close'};
const eyeAsset=(type:number)=>type<=20?'eyeblink_1':'eyeblink_2';
const holdsFinalFrame=(type:number)=>(type>=2&&type<=16&&type%2===0)||type===20||type===22;
const transitionLayout=(data:TransitionData,type:number)=>data.layouts['storyproduction_'+names[type]];
const entryCue=(layout:TransitionLayout)=>sourceTransitionCue(layout.animatorController,layout.animations??[]);
const transitionSeconds=(event:Record<string,unknown>,source:number)=>
  Math.max(0,Number(event.TransitionDelay)||0)+(Number(event.TransitionTime)>0?Number(event.TransitionTime):source);

export async function plannedTransitionSeconds(event:Record<string,unknown>,data:TransitionData,actors:Record<string,ActorAsset>){
  const type=Number(event.Transition)||0;
  if(eyeMotions[type]){
    const asset=actors[eyeAsset(type)];
    if(!asset)return 0;
    if(Number(event.TransitionTime)>0)return transitionSeconds(event,0);
    await Assets.load([asset.skeletonUrl,asset.atlasUrl]);
    useAtlasDimensions(Assets.get(asset.atlasUrl));
    const eye=Spine.from(asset.skeletonUrl,asset.atlasUrl,{autoUpdate:false});
    try{
      const animation=eye.skeleton.data.findAnimation(eyeMotions[type]);
      return animation?transitionSeconds(event,animation.duration):0;
    }finally{eye.destroy({children:true,texture:false,baseTexture:false});}
  }
  const layout=transitionLayout(data,type),clip=layout?.animations?.[entryCue(layout)?.entryIndex??0];
  return clip?transitionSeconds(event,clip.duration):0;
}
const attrs=['m_Color.r','m_Color.g','m_Color.b','m_Color.a','m_Alpha','m_AnchoredPosition.x','m_AnchoredPosition.y','m_SizeDelta.x','m_SizeDelta.y','m_IsActive','m_Enabled','IsFinished'];
const hashes=new Map(attrs.map(name=>[crc32(name),name]));
type Binding={path:string;property:string;curve:Curve;base:{x:number;y:number;anchoredX:number;anchoredY:number}};
export class TransitionLayer extends Container {
  private views=new Map<string,PrefabView>();private dead=false;private version=0;private view?:PrefabView;
  private bindings:Binding[]=[];private elapsed=0;private delay=0;private duration=0;private sourceDuration=0;private running=false;private holdAfterEnd=false;
  private diagnostics:string[]=[];
  private eyes=new Map<string,Spine>();private activeEye?:Spine;private eyeAdvanced=0;
  private pptrKeys:string[]=[];
  private layout?:TransitionLayout;private activeClip?:Clip;private cue?:TransitionCue;private cueLoop=-1;
  private sampledTime=0;
  private options:{data:TransitionData;manifest:UIManifest;width:number;height:number};
  constructor(options:{data:TransitionData;manifest:UIManifest;width:number;height:number}){super();this.options=options;this.eventMode='none';}
  private hideAllViews(){for(const view of this.views.values())view.visible=false;for(const eye of this.eyes.values())eye.visible=false;}
  async enter(event:Record<string,unknown>){
    const version=++this.version;
    const type=Number(event.Transition??0);
    this.view=undefined;this.running=false;this.holdAfterEnd=false;this.bindings=[];this.elapsed=0;
    this.layout=undefined;this.activeClip=undefined;this.cue=undefined;this.cueLoop=-1;
    this.activeEye=undefined;this.eyeAdvanced=0;
    if(!type){this.hideAllViews();return;}
    if(type>=19&&type<=22){
      const key=eyeAsset(type),name=eyeMotions[type];
      const asset=(this.options.manifest.actors as Record<string,ActorAsset>)?.[key];
      if(!asset){this.hideAllViews();this.diagnostics.push(`缺少原始过场骨骼 ${key}`);return;}
      let eye=this.eyes.get(key);
      if(!eye){await Assets.load([asset.skeletonUrl,asset.atlasUrl]);if(this.dead||version!==this.version)return;useAtlasDimensions(Assets.get(asset.atlasUrl));eye=Spine.from(asset.skeletonUrl,asset.atlasUrl,{autoUpdate:false});eye.eventMode='none';this.eyes.set(key,eye);this.addChild(eye);}
      const animation=eye.skeleton.data.findAnimation(name);if(!animation){this.hideAllViews();this.diagnostics.push(`过场骨骼缺少动画 ${key}/${name}`);return;}
      this.hideAllViews();
      eye.state.setAnimation(0,name,false);eye.update(0);eye.position.set(this.options.width/2,this.options.height/2);eye.visible=true;this.activeEye=eye;
      this.sourceDuration=animation.duration;this.duration=Number(event.TransitionTime)>0?Number(event.TransitionTime):animation.duration;this.delay=Math.max(0,Number(event.TransitionDelay)||0);this.holdAfterEnd=holdsFinalFrame(type);this.running=true;return;
    }
    const key='storyproduction_'+names[type],layout=transitionLayout(this.options.data,type);
    if(!layout){this.hideAllViews();this.diagnostics.push(`未解析过场 ${type}`);return;}
    let view=this.views.get(key);if(!view){const root=layout.nodes.find(n=>!n.path.includes('/'))?.path;if(!root){this.hideAllViews();return;}
      view=await PrefabView.create({...layout,runtimeLayout:true},{...this.options.manifest,ui:{...this.options.manifest.ui,...this.options.data.ui}},root,this.options.width,this.options.height);
      if(this.dead||version!==this.version){view.destroy({children:true});return;}this.views.set(key,view);this.addChild(view);}
    if(version!==this.version)return;
    this.hideAllViews();
    view.applySourceStrings();view.resize(this.options.width,this.options.height);this.view=view;view.visible=true;
    this.layout=layout;this.cue=entryCue(layout);
    const clip=layout.animations?.[this.cue?.entryIndex??0];if(!clip){this.diagnostics.push(`过场缺少原始曲线 ${key}`);return;}
    this.sourceDuration=clip.duration;this.duration=Number(event.TransitionTime)>0?Number(event.TransitionTime):clip.duration;this.delay=Math.max(0,Number(event.TransitionDelay)||0);this.holdAfterEnd=holdsFinalFrame(type);this.running=true;
    const textEffects=(layout.components??[]).filter(c=>c.className==='TextMeshProEffect'&&c.data.Type===5);
    view.applyAnimation(textEffects.map(c=>({path:c.path,property:'m_Enabled',value:0})),0);
    view.applyAnimation(textEffects.map(c=>({path:c.path,property:'m_Enabled',value:c.data.m_Enabled&&c.data.AutoPlay?1:0})),0);
    this.bindClip(layout,clip);this.sample(0);
    if(this.delay>0)view.visible=false;
  }
  private bindClip(layout:TransitionLayout,clip:Clip){
    const view=this.view;if(!view)return;this.activeClip=clip;this.bindings=[];
    const curves=decodeCurves(clip.data);this.pptrKeys=clip.pptrKeys??[];let channel=0;
    for(const binding of clip.bindings.genericBindings){
      const count=binding.typeID===4&&binding.attribute>=1&&binding.attribute<=4?(binding.attribute===2?4:3):1;
      const path=layout.nodes.find(n=>crc32(n.path===clip.rootPath?'':n.path.slice(clip.rootPath.length+1))===binding.path)?.path;
      for(let component=0;component<count;component++,channel++){
        if(!path){this.diagnostics.push(`过场未解析目标 ${clip.name}/${binding.path}`);continue;}
        let property=hashes.get(binding.attribute);
        if(binding.typeID===4)property=({1:'position',2:'quaternion',3:'scale',4:'euler'} as Record<number,string>)[binding.attribute]+'.'+['x','y','z','w'][component];
        if(binding.isPPtrCurve)property='sprite';
        const node=view.getNode(path),source=layout.nodes.find(n=>n.path===path)?.transform;
        if(!node||!property){this.diagnostics.push(`过场未解析属性 ${binding.attribute}`);continue;}
        this.bindings.push({path,property,curve:curves[channel],base:{x:node.x,y:node.y,anchoredX:source?.m_AnchoredPosition?.x??0,anchoredY:source?.m_AnchoredPosition?.y??0}});
      }
    }
  }
  private sample(time:number){
    if(!this.view)return;
    this.sampledTime=time;
    const effects:{path:string;property:string;value:number}[]=[];
    for(const b of this.bindings){const node=this.view.getNode(b.path);if(!node)continue;const value=evaluateCurve(b.curve,time);
      // Image alpha belongs to the graphic. A fade-out starts with a fully
      // transparent image, so animating only its parent leaves it invisible.
      if(b.property==='m_Color.a')effects.push({path:b.path,property:b.property,value:Math.max(0,Math.min(1,value))});
      else if(b.property==='m_Alpha')node.alpha=Math.max(0,Math.min(1,value));
      else if(b.property==='m_IsActive')node.visible=value>0;
      else if(b.property==='scale.x')node.scale.x=value;else if(b.property==='scale.y')node.scale.y=value;
      else if(b.property==='m_AnchoredPosition.x')node.x=b.base.x+value-b.base.anchoredX;
      else if(b.property==='m_AnchoredPosition.y')node.y=b.base.y-value+b.base.anchoredY;
      else if(b.property==='euler.z')node.rotation=-value*Math.PI/180;
      else if(b.property==='sprite'){const key=this.pptrKeys[Math.round(value)];if(key)void this.view.setSprite(b.path,key);}
      else if(b.property==='m_Enabled'||b.property==='IsFinished')effects.push({path:b.path,property:b.property,value});
    }
    this.view.applyAnimation(effects,Math.max(0,this.elapsed-this.delay));
  }
  tick(dt:number){if((!this.running&&!this.cue)||!Number.isFinite(dt)||dt<=0)return;this.elapsed+=dt;if(this.elapsed<this.delay){if(this.view)this.view.visible=false;if(this.activeEye)this.activeEye.visible=false;return;}if(this.view)this.view.visible=true;if(this.activeEye)this.activeEye.visible=true;
    const sourceTime=(this.elapsed-this.delay)/Math.max(.000001,this.duration)*this.sourceDuration;
    const t=Math.min(1,(this.elapsed-this.delay)/Math.max(.000001,this.duration));
    if(this.cue&&this.layout){
      const sample=sampleTransitionCue(this.cue,sourceTime),clip=this.layout.animations![sample.clipIndex];
      if(clip!==this.activeClip){
        // A large step can skip the last Entry frame; Idle does not write its Hero position/alpha.
        if(this.activeClip===this.layout.animations![this.cue.entryIndex])this.sample(this.cue.switchTime);
        this.bindClip(this.layout,clip);
      }
      if(sample.loop!==this.cueLoop){this.cueLoop=sample.loop;this.view?.applyAnimation(this.bindings.filter(b=>b.property==='m_Enabled').map(b=>({path:b.path,property:b.property,value:0})),Math.max(0,this.elapsed-this.delay));}
      this.sample(sample.time);
    }else this.sample(t*this.sourceDuration);
    if(this.activeEye){const time=t*this.sourceDuration;this.activeEye.update(Math.max(0,time-this.eyeAdvanced));this.eyeAdvanced=time;}
    if(t>=1){this.running=false;if(this.view&&!this.cue&&!this.holdAfterEnd)this.view.visible=false;if(this.activeEye&&!this.holdAfterEnd)this.activeEye.visible=false;}}
  isRunning(){return this.running;}
  relocalize(){for(const view of this.views.values())view.relocalize();if(this.view)this.sample(this.sampledTime);}
  resize(width:number,height:number){this.options.width=width;this.options.height=height;for(const view of this.views.values())view.resize(width,height);for(const eye of this.eyes.values())eye.position.set(width/2,height/2);}
  getDiagnostics(){return [...this.diagnostics];}
  override destroy(){this.dead=true;this.version++;for(const view of this.views.values())view.destroy({children:true});this.views.clear();for(const eye of this.eyes.values())eye.destroy({children:true,texture:false,baseTexture:false});this.eyes.clear();super.destroy({children:true});}
}
