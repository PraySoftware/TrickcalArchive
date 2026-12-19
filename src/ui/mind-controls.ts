import {Container,Rectangle,type IDestroyOptions} from 'pixi.js';
import {PrefabView,type UILayout,type UIManifest,type UISpineAsset} from './prefab.ts';
import {ButtonBindings} from './button-bindings.ts';
import type {ButtonSoundCue} from './button-effects.ts';
import {MindButtonElastic,sampleMindRevert,type MindRevertAnimation} from './mind-button-motion.ts';
export type {MindRevertAnimation} from './mind-button-motion.ts';

const ROOT='WindowDialogue/UI/DefaultUI';
export const MIND_PATHS={
  entryRoot:ROOT+'/MindButton',mangaRoot:ROOT+'/MindButtonManga',revertRoot:ROOT+'/MindRevertButton',
  entry:ROOT+'/MindButton/BehindBtnRight',manga:ROOT+'/MindButtonManga/BehindBtnCenter',revert:ROOT+'/MindRevertButton/BehindBtnRight',
} as const;
export interface MindControlsState {
  canEnter:boolean;isMind:boolean;
  hidden?:boolean;suppressed?:boolean;
  /** Only use when the native caller's manga placement rule has been established. */
  manga?:boolean;
}
export interface MindControlDiagnostic {kind:string;path:string;assetPath?:string}
export interface MindControlsOptions {
  layout:UILayout;manifest:UIManifest;width:number;height:number;
  onAction:(action:'mind'|'mindRevert')=>void;
  onSound?:(cue:ButtonSoundCue)=>void;
  /** Source SkeletonGraphicDataAllocator.AssetPath -> verified exported skeleton. */
  allocatorAssets?:Record<string,UISpineAsset>;
  revertAnimation?:MindRevertAnimation;
}
export function mindControlVisibility(state:MindControlsState){
  const visible=!state.hidden&&!state.suppressed;
  return {entry:visible&&state.canEnter&&!state.manga,manga:visible&&state.canEnter&&!!state.manga,revert:visible&&state.isMind};
}
/** Preserve the source lifecycle Spawn assignment; no guessed character/scale fallback. */
export function resolveMindSpines(layout:UILayout,manifest:UIManifest,allocatorAssets:Record<string,UISpineAsset>={}){
  const spines={...manifest.uiSpines},diagnostics:MindControlDiagnostic[]=[];
  for(const component of layout.components??[]){
    if(component.className!=='SkeletonGraphicDataAllocator'||!component.path.startsWith(ROOT+'/MindButton/'))continue;
    const path=component.path,assetPath=String(component.data.AssetPath??'');if(spines[path])continue;
    const asset=allocatorAssets[assetPath];
    if(!asset){diagnostics.push({kind:'mind-spine-runtime-assignment-unresolved',path,assetPath});continue;}
    if(!Number.isFinite(asset.scale)||asset.scale!<=0){diagnostics.push({kind:'mind-spine-scale-unverified',path,assetPath});continue;}
    const graphic=layout.components?.find(c=>c.path===path&&c.className==='SkeletonGraphic')?.data;
    spines[path]={...asset,skin:graphic?.initialSkinName,animation:component.data.StartingAnimation||graphic?.startingAnimation,
      loop:component.data.IsOverrideStartingLoop?!!component.data.OverrideStartingLoop:!!graphic?.startingLoop,sourceGraphic:graphic};
  }
  return {manifest:{...manifest,uiSpines:spines},diagnostics};
}
/** Three original button subtrees, independently mounted beside StoryControls. */
export class MindControls extends Container {
  private options:MindControlsOptions;
  private state:MindControlsState={canEnter:false,isMind:false};
  private bindings:ButtonBindings;
  private views=new Map<'entry'|'manga'|'revert',PrefabView>();
  private pending?:Promise<void>;
  private dead=false;
  private diagnostics:MindControlDiagnostic[]=[];
  private elastic=new Map<'entry'|'manga'|'revert',{node:Container;motion:MindButtonElastic}>();
  private revertTime=0;
  constructor(options:MindControlsOptions){
    super();this.options=options;this.eventMode='passive';this.bindings=new ButtonBindings(cue=>this.options.onSound?.(cue));
  }
  load():Promise<void>{return this.pending??=this.initialize();}
  private async initialize(){
    const resolved=resolveMindSpines(this.options.layout,this.options.manifest,this.options.allocatorAssets);
    this.diagnostics.push(...resolved.diagnostics);
    for(const kind of ['entry','manga','revert'] as const){
      if(this.dead)return;
      const root=MIND_PATHS[`${kind}Root`],path=MIND_PATHS[kind];
      const view=await PrefabView.create(this.options.layout,resolved.manifest,root,this.options.width,this.options.height);
      if(this.dead){view.destroy({children:true});return;}
      this.views.set(kind,view);this.addChild(view);view.applySourceStrings();
      const elastic=this.options.layout.components?.find(c=>c.path===root&&c.className==='ButtonElastic'),elasticNode=view.getNode(root);
      if(elastic&&elasticNode&&elastic.data.state===1){
        view.protectTransform(root,{scale:true});
        this.elastic.set(kind,{node:elasticNode,motion:new MindButtonElastic({x:elasticNode.scale.x,y:elasticNode.scale.y},elastic.data)});
      }
      const node=view.getNode(path);
      if(node){
        node.eventMode='static';node.interactiveChildren=false;node.cursor='pointer';
        const rect=view.getRect(path);if(rect)node.hitArea=new Rectangle(0,0,rect.width,rect.height);
        this.bindings.bind(view,this.options.layout,path,()=>this.options.onAction(kind==='revert'?'mindRevert':'mind'),()=>mindControlVisibility(this.state)[kind]);
      }else this.diagnostics.push({kind:'mind-button-source-node-missing',path});
      for(const component of this.options.layout.components??[]){
        if(component.path!==root&&!component.path.startsWith(root+'/'))continue;
        if(component.className==='UIParticle'||component.className==='ButtonElastic'&&component.data.state!==1||component.className==='Animation'&&!this.options.revertAnimation)this.diagnostics.push({kind:`mind-${component.className.toLowerCase()}-not-rendered`,path:component.path});
        if(component.className==='StringBind'&&typeof this.options.manifest.strings?.[component.data.stringTableKey]!=='string')this.diagnostics.push({kind:'mind-source-string-missing',path:component.path});
      }
      this.refresh();
    }
  }
  setState(state:MindControlsState){
    if(this.state.canEnter===state.canEnter&&this.state.isMind===state.isMind&&Boolean(this.state.hidden)===Boolean(state.hidden)&&Boolean(this.state.suppressed)===Boolean(state.suppressed)&&Boolean(this.state.manga)===Boolean(state.manga))return;
    this.state={...state};this.refresh();
  }
  relocalize(){for(const view of this.views.values())view.relocalize();}
  private refresh(){
    const shown=mindControlVisibility(this.state);
    for(const [kind,view]of this.views){
      if(kind==='revert'&&shown[kind]&&!view.visible)this.revertTime=0;
      view.visible=shown[kind];this.elastic.get(kind)?.motion.setEnabled(shown[kind]);
    }
  }
  resize(width:number,height:number){
    this.options.width=width;this.options.height=height;
    for(const [kind,view]of this.views){view.resize(width,height);const path=MIND_PATHS[kind],rect=view.getRect(path),node=view.getNode(path);if(rect&&node)node.hitArea=new Rectangle(0,0,rect.width,rect.height);}
  }
  tick(dt:number){
    if(this.dead||!Number.isFinite(dt)||dt<0)return;
    const revert=this.views.get('revert'),clip=this.options.revertAnimation;
    if(revert?.visible&&clip){
      this.revertTime+=dt;
      // Prefab relayout updates all Rects. Preserve the two transforms that this
      // Icon-only clip does not own (the root elastic and child ButtonExtend).
      const preserved=[MIND_PATHS.revertRoot,MIND_PATHS.revert].map(path=>revert.getNode(path)).filter((n):n is Container=>!!n).map(node=>({node,x:node.scale.x,y:node.scale.y}));
      revert.applyAnimation(sampleMindRevert(clip,this.revertTime));
      for(const saved of preserved)saved.node.scale.set(saved.x,saved.y);
    }
    this.bindings.tick(dt);
    for(const [kind,view]of this.views)if(view.visible){
      view.tick(dt);const elastic=this.elastic.get(kind),scale=elastic?.motion.tick(dt);if(scale)elastic!.node.scale.set(scale.x,scale.y);
    }
  }
  getNode(path:string):Container|undefined{for(const view of this.views.values()){const node=view.getNode(path);if(node)return node;}return undefined;}
  getDiagnostics(){return [...this.diagnostics,...this.bindings.getDiagnostics(),...[...this.views.values()].flatMap(view=>view.getDiagnostics())];}
  override destroy(options?:boolean|IDestroyOptions){
    this.dead=true;this.bindings.destroy();for(const view of this.views.values())view.destroy({children:true});this.views.clear();this.elastic.clear();super.destroy(options);
  }
}
