import {crc32,decodeCurves,evaluateCurve,type Curve} from './unity-curves.ts';
export interface AnimationSample {path:string;property:string;value:number}
export interface PrefabClip {name:string;rootPath:string;duration:number;data:unknown;bindings:{genericBindings:{path:number;attribute:number;typeID:number;isPPtrCurve?:number}[]}}
export interface PrefabAnimationData {rootPath:string;animations:PrefabClip[];bindingPaths:Record<string,string>;bindingProperties:Record<string,string>}
export function animationDataFromLayout(layout:{nodes:{path:string}[];animations?:PrefabClip[]}):PrefabAnimationData{
  const animations=layout.animations??[],rootPath=animations[0]?.rootPath??layout.nodes.find(n=>!n.path.includes('/'))?.path??'';
  const properties=['m_Alpha','m_IsActive','m_Enabled','IsFinished','m_fontColor.a','m_FillAmount','m_UVRect.x','m_UVRect.y','m_UVRect.width','m_UVRect.height',...['r','g','b','a'].map(c=>'m_Color.'+c),...['x','y','z'].map(c=>'m_AnchoredPosition.'+c),...['x','y'].map(c=>'m_SizeDelta.'+c)];
  return {rootPath,animations,bindingProperties:Object.fromEntries(properties.map(p=>[crc32(p),p])),bindingPaths:Object.fromEntries(layout.nodes.map(n=>[crc32(n.path===rootPath?'':n.path.slice(rootPath.length+1)),n.path]))};
}
/** Samples the shipped Unity clip, preserving scalar binding order and cubic interpolation. */
export class PrefabAnimation {
  private clips=new Map<string,{duration:number;channels:{path:string;property:string;curve:Curve}[]}>();
  constructor(data:PrefabAnimationData){
    for(const clip of data.animations){
      const curves=decodeCurves(clip.data);let channel=0;
      const channels:{path:string;property:string;curve:Curve}[]=[];
      for(const binding of clip.bindings.genericBindings){
        const transform=binding.typeID===4&&binding.attribute>=1&&binding.attribute<=4;
        const count=transform?(binding.attribute===2?4:3):1;
        const path=data.bindingPaths[String(binding.path)]??(binding.path===crc32('')?data.rootPath:undefined);
        for(let component=0;component<count;component++,channel++){
          const property=transform?({1:'position',2:'quaternion',3:'scale',4:'euler'} as Record<number,string>)[binding.attribute]+'.'+['x','y','z','w'][component]:data.bindingProperties[String(binding.attribute)];
          if(!path||!property)throw Error(`Unresolved animation binding ${clip.name}/${binding.path}/${binding.attribute}`);
          channels.push({path,property,curve:curves[channel]});
        }
      }
      if(channel!==curves.length)throw Error(`Animation channel count mismatch ${clip.name}`);
      this.clips.set(clip.name,{duration:clip.duration,channels});
    }
  }
  sample(name:string,time:number):AnimationSample[]{
    const clip=this.clips.get(name);if(!clip)throw Error(`Unknown animation ${name}`);
    return clip.channels.map(c=>({path:c.path,property:c.property,value:evaluateCurve(c.curve,Math.min(clip.duration,Math.max(0,time)))}));
  }
}
