import {Container,Point,type FederatedPointerEvent} from 'pixi.js';
import {ButtonEffects,NATIVE_BUTTON_TIMING,type ButtonExtendSource,type ButtonSoundCue} from './button-effects.ts';
import {ButtonTapClaims,resolveButtonSource,resolveButtonColorSource} from './button-model.ts';
import {ButtonColor,type ButtonColorBlock} from './button-color.ts';
import type {PrefabView,UILayout} from './prefab.ts';

/** Source ButtonExtend wiring shared by controls and dynamically created popup rows. */
export class ButtonBindings {
  private static selections=new WeakMap<object,{node:Container;token:object;deselect:()=>void}>();
  private effects:ButtonEffects;
  private colors=new Map<string,{model:ButtonColor;node:Container;source:Record<string,any>;enabled:boolean;interactable:boolean}>();
  private frameDelta=0;
  private serial=0;
  private roots=new Set<Container>();
  private claims=new ButtonTapClaims<Container>();
  private cleanups:(()=>void)[]=[];
  private diagnostics:{kind:string;path:string;targetId?:string}[]=[];
  constructor(onSound?:(cue:ButtonSoundCue)=>void){this.effects=new ButtonEffects({onSound});}
  private onDownCapture=(e:FederatedPointerEvent)=>{
    this.claims.newPointer(e.pointerId);
    const root=e.manager?.rootTarget as Container|undefined;if(!root)return;
    const selected=ButtonBindings.selections.get(root);if(!selected)return;
    let target=e.target as Container|null;while(target&&target!==selected.node)target=target.parent;
    if(!target){selected.deselect();ButtonBindings.selections.delete(root);}
  };
  private onUpCapture=(e:FederatedPointerEvent)=>{
    const pointer=e.pointerId,ticket=this.claims.ticket(pointer);
    queueMicrotask(()=>this.claims.retire(pointer,ticket));
  };
  private onTap=(e:FederatedPointerEvent)=>{
    const source=this.claims.get(e.pointerId);if(!source)return;
    let target=e.target as Container|null;
    while(target&&target!==source)target=target.parent;
    if(this.claims.blocks(e.pointerId,target??undefined)){e.stopImmediatePropagation();e.preventDefault();}
  };
  private attachRoot(e:FederatedPointerEvent){
    const root=e.manager?.rootTarget as Container|undefined;if(!root||this.roots.has(root))return;
    this.roots.add(root);
    root.on('pointerdowncapture',this.onDownCapture);
    root.on('pointerupcapture',this.onUpCapture);root.on('pointercancelcapture',this.onUpCapture);
    root.on('pointertapcapture',this.onTap);
    // Pixi 7's single-listener path ignores the capture immediate flag. An ordinary
    // guard also makes the root use its listener-array path before scene advance.
    root.on('pointertap',this.onTap);
  }
  bind(view:PrefabView,layout:UILayout,path:string,action:()=>void,allowActivate:()=>boolean=()=>true,hooks:{onPress?:(event:FederatedPointerEvent)=>void;onEnd?:(pointer:number)=>void}={}){
    const node=view.getNode(path);if(!node)return;
    const id=`${++this.serial}:${path}`,resolved=resolveButtonSource(layout,path);
    const button=layout.components?.find(c=>c.path===path&&c.className==='Button')?.data;
    const colorSource=resolveButtonColorSource(layout,path),selectionToken={},selectionKeys=new Set<object>();
    let tint:ButtonColor|undefined;
    if(colorSource){
      const graphicPath=colorSource.targetPath;
      if(graphicPath&&view.getNode(graphicPath)){
        tint=new ButtonColor(colorSource.source.m_Colors as ButtonColorBlock,rgba=>{
          if(!view.setGraphicModulation(graphicPath,rgba)&&!this.diagnostics.some(d=>d.kind==='button-color-graphic-unsupported'&&d.path===path))this.diagnostics.push({kind:'button-color-graphic-unsupported',path,targetId:colorSource.targetId});
        },button?.m_Interactable!==0);
        this.colors.set(id,{model:tint,node,source:colorSource.source,enabled:true,interactable:button?.m_Interactable!==0});
      }else this.diagnostics.push({kind:'button-color-target-unresolved',path,targetId:colorSource.targetId});
    }
    const target=resolved?.targetPath?view.getNode(resolved.targetPath):undefined;
    if(resolved){
      if(!target)this.diagnostics.push({kind:'button-target-unresolved',path,targetId:resolved.targetId});
      const source=resolved.source as ButtonExtendSource;
      this.effects.register(id,{target:target??node,source:target?source:{...source,UseScaled:0},timing:NATIVE_BUTTON_TIMING,isEnabled:()=>node.worldVisible&&!node.destroyed});
    }
    let owner:number|undefined,released:number|undefined,consumed=true,active=true;
    const down=(e:FederatedPointerEvent)=>{
      e.stopPropagation();e.preventDefault();
      if(!active||owner!==undefined||button?.m_Enabled===0||button?.m_Interactable===0)return;
      owner=e.pointerId;released=undefined;consumed=true;
      if(resolved&&!this.effects.press(id,e.pointerId)){owner=undefined;return;}
      if(!active)return;
      if(button&&button.m_Navigation?.m_Mode!==0){
        const root=(e.manager?.rootTarget as object|undefined)??this,previous=ButtonBindings.selections.get(root);
        if(previous?.token!==selectionToken){
          previous?.deselect();
          ButtonBindings.selections.set(root,{node,token:selectionToken,deselect:()=>tint?.update({selected:false},this.frameDelta)});
          selectionKeys.add(root);tint?.update({selected:true},this.frameDelta);
        }
      }
      tint?.update({pressed:true},this.frameDelta);
      this.attachRoot(e);this.claims.begin(e.pointerId,node);hooks.onPress?.(e);
    };
    const finish=(e:FederatedPointerEvent,outside=false)=>{
      e.stopPropagation();if(!active||owner!==e.pointerId)return;
      owner=undefined;released=e.pointerId;consumed=outside;
      if(resolved&&!this.effects.release(id,e.pointerId,{activate:false}))consumed=true;
      tint?.update({pressed:false},this.frameDelta);
      if(active)hooks.onEnd?.(e.pointerId);
    };
    const up=(e:FederatedPointerEvent)=>finish(e);
    const upOutside=(e:FederatedPointerEvent)=>finish(e,true);
    const cancel=(e:FederatedPointerEvent)=>{
      e.stopPropagation();if(!active||owner!==e.pointerId)return;
      owner=undefined;released=undefined;consumed=true;this.effects.cancel(id);tint?.update({pressed:false},this.frameDelta);hooks.onEnd?.(e.pointerId);
    };
    const move=(e:FederatedPointerEvent)=>{
      if(owner!==e.pointerId)return;
      const r=view.getRect(path);if(!r)return;const p=node.toLocal(e.global,undefined,new Point());
      if(p.x<0||p.y<0||p.x>r.width||p.y>r.height)this.effects.leave(id,e.pointerId);
    };
    const tap=(e:FederatedPointerEvent)=>{
      e.stopPropagation();e.preventDefault();
      if(!active||released!==e.pointerId||consumed)return;
      consumed=true;
      if(!allowActivate()||(resolved&&!this.effects.click(id,e.pointerId)))return;
      if(active)action();
    };
    const enter=()=>{if(button?.m_Enabled!==0&&button?.m_Interactable!==0)tint?.update({hover:true},this.frameDelta);};
    const leave=()=>{if(button?.m_Enabled!==0&&button?.m_Interactable!==0)tint?.update({hover:false},this.frameDelta);};
    node.on('pointerdown',down);node.on('pointerup',up);node.on('pointerupoutside',upOutside);
    node.on('pointercancel',cancel);node.on('globalpointermove',move);node.on('pointertap',tap);
    node.on('pointerenter',enter);node.on('pointerleave',leave);
    this.cleanups.push(()=>{
      active=false;owner=undefined;released=undefined;
      for(const root of selectionKeys)if(ButtonBindings.selections.get(root)?.token===selectionToken)ButtonBindings.selections.delete(root);
      tint?.update({active:false});this.colors.delete(id);
      node.off('pointerdown',down);node.off('pointerup',up);node.off('pointerupoutside',upOutside);node.off('pointercancel',cancel);node.off('globalpointermove',move);node.off('pointertap',tap);node.off('pointerenter',enter);node.off('pointerleave',leave);
    });
  }
  tick(dt:number){
    if(!Number.isFinite(dt)||dt<0)return;this.frameDelta=dt;this.effects.tick(dt);
    for(const color of this.colors.values()){
      const enabled=color.node.worldVisible&&!color.node.destroyed&&color.source.m_Enabled!==0,interactable=color.source.m_Interactable!==0;
      if(enabled!==color.enabled){color.enabled=enabled;color.model.update({active:enabled});}
      if(interactable!==color.interactable){color.interactable=interactable;color.model.update({interactable},this.frameDelta);}
      color.model.tick(dt);
    }
  }
  getDiagnostics(){return [...structuredClone(this.diagnostics),...this.effects.getDiagnostics()];}
  clear(){
    this.effects.clear();this.diagnostics=[];for(const cleanup of this.cleanups)cleanup();this.cleanups=[];
    // Keep claims and root guards through this event dispatch: closing a popup
    // during its own pointer-tap must not expose that same event to the scene.
  }
  destroy(){this.clear();this.effects.destroy();this.claims.clear();for(const root of this.roots){root.off('pointerdowncapture',this.onDownCapture);root.off('pointerupcapture',this.onUpCapture);root.off('pointercancelcapture',this.onUpCapture);root.off('pointertapcapture',this.onTap);root.off('pointertap',this.onTap);}this.roots.clear();}
}
