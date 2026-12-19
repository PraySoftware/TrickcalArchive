import {Application,Assets,Container,Sprite,Texture,Rectangle,Text,type FederatedPointerEvent} from 'pixi.js';
import {ActorLayer,type ActorPose} from '../actors/ActorLayer.ts';
import {PrefabView,type UILayout} from '../ui/prefab.ts';
import {StoryControls} from '../ui/controls.ts';
import {MindControls,MIND_PATHS} from '../ui/mind-controls.ts';
import type {MindRevertAnimation} from '../ui/mind-button-motion.ts';
import {MindEffects,type MindEffectsDefinition} from './mind-effects.ts';
import {StoryPlayer,eventPath,inheritedState,inheritPresentation,type StorySnapshot,type DialogueEvent} from '../engine/story.ts';
import {AudioDirector} from '../engine/audio.ts';
import type {monitorRoute} from '../engine/monitor-route.ts';
import {characterTransform,rgbaToHex,scenarioTextColor,type CameraState} from './model.ts';
import {CameraTimeline} from './camera.ts';
import {TransitionLayer,type TransitionData} from './transitions.ts';
import {TmpTextBox,TmpFontLibrary,layoutTmpText,type TmpFontFile} from './tmp-text.ts';
import {MoveTimeline,type MoveRow,type MoveTarget} from './moves.ts';
import {EffectLayer,type EmoticonRow,type EffectRow} from './effects.ts';
import {FilterLayer,parseFilterColor,DialogueBloomFilter,bloomSettings,type BloomSettings} from './filters.ts';
import {Spine} from '@esotericsoftware/spine-pixi';
import {useAtlasDimensions} from '../actors/atlas-size.ts';
import {bubbleOffset} from './bubble-motion.ts';
import {InteractionAudio,type InteractionData} from '../engine/interactions.ts';
import {InteractionEffects} from './interaction-effects.ts';
import {PrefabAnimation,type PrefabAnimationData} from './prefab-animation.ts';
import {getBubbleMoveType} from '../engine/text-motion.ts';
import {nums,strings,bools,type GameManifest} from '../types.ts';
import {canvasViewport,actorDrawOrder,actorBaseColor,nativeTextFontSize,nativeCGPlane,sourceLayerOrder} from './scene-layout.ts';
import {progressEndUid,dialogueProgress} from '../engine/progress.ts';
import {previewAffinityLevel} from '../engine/interactions.ts';
import {formatInfoText} from '../engine/info-text.ts';
import {sourceSpineSkin,type CostumeSettings} from '../engine/costumes.ts';
import {resolveFrameActor,actorVariantKey} from '../engine/actor-variants.ts';
import {sharedCGAnimation} from './shared-cg.ts';
import type {StageDuration} from '../engine/stage-timing.ts';
import {ScriptReactionDirector} from '../engine/script-reactions.ts';
import {CompositeFade} from './composite-fade.ts';
import {DialogueMovie} from './movie.ts';
import {SpecialEventDispatcher,resolveSpecialBGM,type SpecialEventPorts} from '../engine/special-events.ts';
import {preparedAudioURL} from '../engine/prepared-media.ts';
import {dialogueVoiceKey} from '../engine/dialogue-voice.ts';
import {frameMoves,monitorActorTime} from '../engine/monitor-actor.ts';
import {assetURL} from '../engine/asset-mount.ts';

const ROOT='WindowDialogue';
const BG_PATTERN_ROOT=ROOT+'/Background/Background1/RectParent/BackgroundPattern';
const BG_PATTERN_NAMES:Record<number,string>={4:'PatternTypeA',5:'PatternTypeB',6:'PatternTypeC',7:'PatternTypeD',8:'PatternTypeE'};
function parseBgColor(raw:string,bgType=0):{color:number;alpha:number}|undefined{
  const trimmed=raw.trim();
  const parsed=parseFilterColor(trimmed);
  if(parsed)return parsed;
  const lower=trimmed.toLowerCase();
  if(lower==='white')return {color:0xffffff,alpha:1};
  if(lower==='black')return {color:0x000000,alpha:1};
  if(bgType>=3&&/^[a-f\d]{6}(?:[a-f\d]{2})?$/i.test(trimmed))return parseFilterColor('#'+trimmed);
  return undefined;
}
const identity=():CameraState=>({x:0,y:0,scaleX:1,scaleY:1,rotation:0});
const bubblePositions:Record<number,[number,number]>={1:[-550,200],2:[-550,-200],3:[-180,200],4:[-180,-200],5:[-200,200],6:[-200,-200],7:[200,200],8:[200,-200],9:[550,200],10:[550,-200],11:[-650,450],12:[-650,-450],13:[650,450],14:[650,-450],15:[-750,450],16:[-750,-450],17:[750,450],18:[750,-450]};
export interface SceneOptions {app:Application;manifest:GameManifest;layout:UILayout;player:StoryPlayer;onAction:(name:string,value?:unknown)=>void;playerName:string;episodeOrder:number;onUISound:(cue:{key:string})=>void;moveTable:Record<string,MoveRow[]>;bubbleTable?:Record<string,[number,number]>;tmpFonts:TmpFontFile;emoticonTable:Record<string,EmoticonRow>;effectTable:Record<string,EffectRow>;transitionData:TransitionData;interactionData:InteractionData;titleAnimation:PrefabAnimationData;clearTextAnimation:PrefabAnimationData;infoAnimation:PrefabAnimationData;mindRevertAnimation?:MindRevertAnimation;mindEffects:MindEffectsDefinition;affinityLevel?:number;reactionLevel?:number;costumes?:CostumeSettings;specialEventPorts?:SpecialEventPorts}

/** One source-coordinate stage; only the outer container follows browser size. */
export class StoryScene {
  readonly root=new Container();
  readonly world=new Container();
  private program=new Container();
  private particlePlanes=[new Container(),new Container(),new Container()] as const;
  private bloom?:DialogueBloomFilter;
  private bloomState:BloomSettings|null=null;
  readonly actors=new ActorLayer({onInteraction:event=>this.onInteraction(event),onEndRequest:event=>event.gesture==='tickle'&&(this.interactionAudio?.deferEnd(event.slot,event.apply)??false)});
  readonly audio:AudioDirector;
  readonly scriptReactions:ScriptReactionDirector;
  readonly movie:DialogueMovie;
  private specialEvents:SpecialEventDispatcher;
  private audioLanguage:'kor'|'jpn'|'original'='kor';
  private movieView=new Sprite(Texture.EMPTY);
  private movieTransition?:{finish:()=>void};
  private compositeFade=new CompositeFade();
  readonly controls:StoryControls;
  readonly mindControls:MindControls;
  readonly mindEffects:MindEffects;
  private mindBackground?:PrefabView;
  readonly moves:MoveTimeline;
  readonly effects:EffectLayer;
  readonly transitions:TransitionLayer;
  readonly filters:FilterLayer;
  readonly interactionAudio:InteractionAudio;
  readonly interactionEffects:InteractionEffects;
  readonly interactions:unknown[]=[];
  readonly diagnostics:string[]=[];
  private backgroundLayer=new Container();
  private background=new Sprite(Texture.WHITE);
  private backgroundPatternHost=new Container();
  private backgroundPattern?:PrefabView;
  private backgroundPatternType=0;
  private backgroundPatternTime=0;
  private backgroundPatternBase=new Map<string,{x:number;y:number}>();
  private cg=new Sprite(Texture.EMPTY);
  private cgBackground=new Sprite(Texture.WHITE);
  private backgroundCG=new Container();
  private foregroundCG=new Container();
  private cgSpine?:Spine;
  private cgSpineKey='';
  private views=new Map<string,PrefabView>();
  private body:TmpTextBox;
  private titleAnimation:PrefabAnimation;
  private clearTextAnimation:PrefabAnimation;
  private infoAnimation:PrefabAnimation;
  private clearTextClip='Dialogue_ClearText_Entry';
  private retiredTexts:{view:PrefabView;body:TmpTextBox;node:Container;scaleX:number;scaleY:number;epoch:number;time:number;duration:number;motion:'bounce'|'fade'}[]=[];
  private narrationReplacement?:Promise<void>;
  private camera:CameraState=identity();
  private cameraTimeline=new CameraTimeline();
  private elapsed=0;
  private epoch=-1;
  private version=0;
  private ready=false;
  private activeView?:PrefabView;
  private currentBodyPath='';
  private last?:StorySnapshot;
  private unsubscribe?:()=>void;
  private width=2560;
  private height=1706.6667;
  private hidden=false;
  private interaction=true;
  private aside=false;
  private blocked=false;
  private controlsSuppressed=false;
  private dead=false;
  private backgroundKey='';
  private presentationEvent?:DialogueEvent;
  private pendingMonitorRoute?:ReturnType<typeof monitorRoute>;
  private cgKey='';
  private previousUid=0;
  private moveProxies=new WeakMap<Container,MoveTarget>();
  private actorOrder=[0,1,2,3,4,5,6];
  private costumeEffectDefinitions:Record<string,string>={};
  private costumeEffects:InteractionEffects;
  private costumeEffectActors=new Map<number,{uid:number;actor:Container}>();
  private pendingEntry:Promise<void>=Promise.resolve();
  private bubbleMotion?:{node:Container;x:number;y:number;kind:number;seed:number};
  private progressEnd=0;
  private monitor?:{actors:'all'|'partial'|'numbers';slots:boolean[];effects:boolean;text:boolean};
  private monitorNumbers?:Container;
  private monitorPaused=false;
  private monitorChoiceTime?:number;
  private monitorVoiceDurations:Record<string,number>={};
  private monitorPhases:Record<string,StageDuration>={};
  constructor(private options:SceneOptions){
    this.aside=Boolean(options.costumes?.enabled);
    this.progressEnd=progressEndUid(options.player.episode.events);
    this.titleAnimation=new PrefabAnimation(options.titleAnimation);
    this.clearTextAnimation=new PrefabAnimation(options.clearTextAnimation);
    this.infoAnimation=new PrefabAnimation(options.infoAnimation);
    this.body=new TmpTextBox(new TmpFontLibrary(options.tmpFonts),{fontName:'SystemFontOthers'});
    this.audio=new AudioDirector(options.manifest.audio);
    this.scriptReactions=new ScriptReactionDirector(request=>this.audio.playReaction(request.key,request.gain),sound=>this.audio.stopCue(sound));
    this.costumeEffects=new InteractionEffects({definitions:this.costumeEffectDefinitions,getActorView:slot=>this.actors.getActorView(slot),getBonePosition:(slot,name)=>{
      const spine=this.actors.getActorView(slot)?.children.find(c=>c instanceof Spine) as Spine|undefined,bone=spine?.skeleton.findBone(name);
      return bone?{x:bone.worldX,y:bone.worldY}:undefined;
    }});
    this.interactionEffects=new InteractionEffects({definitions:Object.fromEntries(Object.entries(options.interactionData.smash?.effects??{}).map(([id,effect])=>[id,effect.dataUrl])),getActorView:slot=>this.actors.getActorView(slot),getBonePosition:(slot,name)=>{
      const spine=this.actors.getActorView(slot)?.children.find(child=>child instanceof Spine) as Spine|undefined,bone=spine?.skeleton.findBone(name);
      return bone?{x:bone.worldX,y:bone.worldY}:undefined;
    }});
    this.interactionAudio=new InteractionAudio(options.interactionData,(key,channel)=>this.audio.playCue(key,channel),sound=>this.audio.stopCue(sound),{onEffect:event=>{this.interactions.push({...event,phase:'effect'});void this.interactionEffects.play({slot:event.slot,effectId:event.effectId,bone:'Character_Pat'});},onInterrupted:slot=>this.actors.cancelPendingEnd(slot)});
    this.effects=new EffectLayer({particlePlanes:this.particlePlanes,manifest:options.manifest,emoticonTable:options.emoticonTable,effectTable:options.effectTable,onSound:key=>this.audio.playCue(key,'sfx')});
    this.filters=new FilterLayer({manifest:options.manifest,width:this.width,height:this.height});
    this.transitions=new TransitionLayer({data:options.transitionData,manifest:options.manifest,width:this.width,height:this.height});
    this.specialEvents=new SpecialEventDispatcher(options.specialEventPorts??{profile:{getName:()=>options.playerName,requestName:async()=>{throw Error('Name entry requires an embedding profile port');}}});
    this.movieView.anchor.set(.5);this.movieView.visible=false;
    this.movie=new DialogueMovie({transition:(type,signal,elapsed)=>this.playMovieTransition(type,signal,elapsed),onVideo:video=>{
      const old=this.movieView.texture;this.movieView.texture=video?Texture.from(video as HTMLVideoElement,{resourceOptions:{autoPlay:false}}):Texture.EMPTY;
      if(old!==Texture.EMPTY)old.destroy(true);this.movieView.visible=Boolean(video);this.resize();
    },onComplete:()=>this.refreshControls(),onError:error=>{this.diagnostics.push(String(error));options.onAction('error',error);}});
    this.moves=new MoveTimeline({table:options.moveTable,coordinateSpace:'unity',actors:{getActorView:slot=>{
      const view=this.actors.getActorView(slot);if(!view)return undefined;
      let proxy=this.moveProxies.get(view);
      if(!proxy){proxy={get x(){return view.x;},set x(v){view.x=v;},get y(){return -view.y;},set y(v){view.y=-v;},get rotation(){return -view.rotation;},set rotation(v){view.rotation=-v;},get alpha(){return view.alpha;},set alpha(v){view.alpha=v;},scale:view.scale};this.moveProxies.set(view,proxy);}return proxy;
    },getActorColor:slot=>this.actors.getColor(slot),playAnimation:(slot,name,loop)=>this.actors.playAnimation(slot,name,loop),
      acquireRenderTextureFade:(slot,alpha)=>{const view=this.actors.getActorView(slot);return view?this.compositeFade.acquire(slot,view,alpha):undefined;},
      releaseRenderTextureFade:(slot,alpha)=>this.compositeFade.release(slot,alpha)}});
    this.controls=new StoryControls({layout:options.layout,manifest:options.manifest,width:this.width,height:this.height,onAction:(name,value)=>this.action(name,value),onSound:options.onUISound});
    const mindSource=options.manifest.uiSpines?.[MIND_PATHS.manga+'/Spine'],youngchun=options.manifest.actors.youngchun;
    this.mindControls=new MindControls({layout:options.layout,manifest:options.manifest,width:this.width,height:this.height,onAction:name=>this.action(name),onSound:options.onUISound,revertAnimation:options.mindRevertAnimation,
      allocatorAssets:mindSource&&youngchun?{'Spine/Standing/Youngchun/Youngchun_Standing':{...mindSource,id:'mind-source-youngchun',skeletonUrl:youngchun.skeletonUrl,atlasUrl:youngchun.atlasUrl}}:{}});
    this.mindEffects=new MindEffects({data:options.mindEffects,width:this.width,height:this.height});
    this.background.anchor.set(.5);this.cg.anchor.set(.5);
    this.backgroundPatternHost.scale.set(1.2);this.backgroundPatternHost.position.set(-1920,-1228.8);this.backgroundPatternHost.visible=false;this.backgroundPatternHost.eventMode='none';
    this.backgroundLayer.addChild(this.background,this.backgroundPatternHost);
    this.cgBackground.anchor.set(.5);this.cgBackground.tint=0;this.cgBackground.width=this.cgBackground.height=99999;this.cgBackground.visible=false;
    // The source CG/Background Image has raycastTarget=1. It occludes covered
    // actor gestures while its ordinary tap still bubbles to the story window.
    this.cgBackground.eventMode='static';
    this.foregroundCG.addChild(this.cgBackground,this.cg);
    const sourceOrder=sourceLayerOrder(options.layout);
    const worldLayers:[string,Container][]=[['Background',this.backgroundLayer],['BackgroundCG',this.backgroundCG],['Effect3',this.particlePlanes[2]],['Hero',this.actors],['CG',this.foregroundCG]];
    if(worldLayers.some(([name])=>!sourceOrder.includes(name)))throw Error('Source dialogue layer order is incomplete');
    worldLayers.sort((a,b)=>sourceOrder.indexOf(a[0])-sourceOrder.indexOf(b[0]));
    this.world.addChild(...worldLayers.map(([,view])=>view));
    // DialogueFilterLayer.IsControllableCamera is false in the native player.
    this.program.addChild(this.world,this.filters,this.particlePlanes[1]);
    this.program.filterArea=options.app.screen;
    this.root.addChild(this.program);
    options.app.stage.addChild(this.root);
    options.app.stage.eventMode='static';options.app.stage.hitArea=options.app.screen;
    options.app.stage.on('pointertap',this.advance);
  }
  private storyManifest(){return {...this.options.manifest,tmpFonts:this.options.tmpFonts,strings:this.options.player.episode.texts};}
  relocalize(story=false){
    this.controls.relocalize();this.mindControls.relocalize();this.transitions.relocalize();
    if(story){
      for(const view of this.views.values())view.resize(this.width,this.height);
      if(this.last?.event){this.layoutText(this.last);this.body.reveal(this.last.visibleCharacters);this.tickPresentation(this.last);}
    }
  }
  setVoiceSources(sources?:Record<string,string>,replay=true,fallback?:Record<string,string>){
    this.audioLanguage=sources?'jpn':'kor';this.scriptReactions.clear();this.interactionAudio.clear();this.actors.cancelPendingEnd();this.audio.setVoiceSources(sources,fallback);
    if(replay&&this.last?.event)this.scriptReactions.enter(this.last.event,this.options.manifest.scriptReactionSpeakers??{heroes:{},npcs:[]});
    const event=this.last?.event,epoch=this.epoch;
    if(replay){
      const settled=this.options.player.waitForVoiceReplay(epoch);
      const key=event&&dialogueVoiceKey(event,this.options.manifest.scriptReactionSpeakers);
      const sound=key?this.audio.replayVoice(key,Number(event?.VoiceVolume??1),settled):null;
      if(!sound)settled(0);
    }
  }
  async load(){
    const paths=['FixText/NormalText','FixText/AnimeText','FixText/NarrationText','FixText/ClearText','FixText/FullScreenText','FixText/ScrollText','FixText/InfoText','FixText/NormalTextNews','FixText/NarrationTextNews','MangaText/MangaNormalText','MangaText/MangaNarrationText','TitleText/TitleText'];
    const storyMan=this.storyManifest();
    const hasBgPattern=this.options.layout.nodes.some(n=>n.path===BG_PATTERN_ROOT);
    const [,bgPattern,mindBg,loaded]=await Promise.all([
      this.body.ready,
      hasBgPattern?PrefabView.create(this.options.layout,this.options.manifest,BG_PATTERN_ROOT,3200,2048):Promise.resolve(undefined),
      PrefabView.create(this.options.layout,this.options.manifest,ROOT+'/Mind/Mind',this.width,this.height),
      Promise.all(paths.map(async path=>[path,await PrefabView.create(['TitleText/TitleText','FixText/InfoText'].includes(path)?{...this.options.layout,runtimeLayout:true}:this.options.layout,storyMan,ROOT+'/'+path,this.width,this.height)] as const)),
      this.controls.load(),
      this.mindControls.load(),
    ]);
    if(this.dead){
      bgPattern?.destroy({children:true});
      mindBg.destroy({children:true});
      loaded.forEach(([,v])=>v.destroy({children:true}));
      return;
    }
    if(bgPattern){this.backgroundPattern=bgPattern;this.backgroundPatternHost.addChild(bgPattern);}
    this.mindBackground=mindBg;this.mindBackground.visible=false;
    for(const [path,view] of loaded){this.views.set(path,view);view.visible=false;this.program.addChild(view);}
    // Source WindowDialogue siblings: Manga/Fix/Title text < Mind < Transition < UI.
    this.program.addChild(this.effects,this.particlePlanes[0]);
    this.root.addChild(this.mindBackground,this.mindEffects,this.movieView,this.transitions,this.controls,this.mindControls);this.resize();
    this.unsubscribe=this.options.player.subscribe(s=>this.update(s));
    this.options.player.start();
    await this.pendingEntry;
  }
  private advance=(event?:FederatedPointerEvent)=>{
    if(this.actors.consumeAdvance(event))return;
    this.audio.unlock();
    if(!this.movie.isEndEffect){void this.movie.resume();this.movie.setUIVisible(!this.movie.uiVisible);this.refreshControls();return;}
    if(this.hidden){this.setHidden(false);return;}
    if(this.blocked||!this.ready)return;
    this.options.player.advance();
  };
  private onInteraction(event:{slot:number;gesture:string;phase:string}){
    this.interactions.push(event);if(this.interactions.length>256)this.interactions.shift();this.audio?.unlock();
    const heroUid=this.last?.characters?.Characters[event.slot];
    if(heroUid)this.interactionAudio?.enter(event,{heroUid,skinUid:this.options.costumes?.selected(heroUid)?.uid,affinityLevel:this.options.affinityLevel??previewAffinityLevel(undefined),reactionLevel:this.options.reactionLevel??1});
  }
  action(name:string,value?:unknown){
    this.audio.unlock();
    if(name==='mind'||name==='mindRevert'){
      if(!this.ready||this.blocked||this.last?.presentation?.phase==='intro')return;
      if(name==='mind')this.options.player.enterMind();else this.options.player.revertMind();
    }
    else if(name==='auto')this.options.player.setAuto(Boolean(value));
    else if(name==='skip'&&!this.movie.isEndEffect){const token=this.movie.requestSkip();if(token!==null)this.options.onAction('movieSkip',token);return;}
    else if(name==='interaction'){this.interaction=Boolean(value);this.actors.setInteractionsEnabled(this.interaction);}
    else if(name==='aside'){
      this.aside=Boolean(value);if(this.options.costumes)this.options.costumes.enabled=this.aside;
      void this.refreshCostumes().catch(error=>this.options.onAction('error',error));
    }
    else if(name==='hide'){this.controls.setMenuOpen(false);this.setBlocked(false);this.setHidden(true);}
    else if(name==='menu'){this.controls.setMenuOpen(Boolean(value));this.setBlocked(Boolean(value));}
    this.options.onAction(name,value);this.refreshControls();
  }
  private setHidden(value:boolean){this.hidden=value;for(const view of this.views.values())view.visible=!value&&view===this.activeView;this.refreshControls();}
  setBlocked(value:boolean){this.blocked=value;this.actors.setBlocked(value);}
  setControlsSuppressed(value:boolean){this.controlsSuppressed=value;this.refreshControls();}
  currentCast():number[]{return [...new Set((this.last?.characters?.Characters??[]).filter((uid,slot)=>uid&&this.actors.getActorView(slot)))];}
  async refreshCostumes(){
    const frame=this.last?.characters;if(!frame)return;
    this.aside=this.options.costumes?.enabled??this.aside;this.interactionAudio.clear();this.actors.cancelPendingEnd();
    const replacements=new Map<number,Pick<ActorPose,'asset'|'skin'|'nativeSkinDefault'|'blendingRows'>>();
    frame.Characters.forEach((uid,slot)=>{if(!uid)return;const outfit=this.options.costumes?.selected(uid);
      const type=nums(frame.CharacterTypes)[slot]??0,variant=actorVariantKey(type,uid,strings(frame.SkinKeys)[slot]??'Normal');
      const skinUid=outfit?.uid??this.options.manifest.actorSkinUids?.[variant];
      const asset=outfit?.actor??resolveFrameActor(this.options.manifest,frame,slot);if(asset)replacements.set(slot,{asset,skin:outfit?.spineSkin??(strings(frame.Skins)[slot]||this.options.manifest.actorSkinDefaults?.[variant]||sourceSpineSkin(frame,slot)),nativeSkinDefault:!outfit&&this.options.manifest.actorVariants?([0,2,4,5].includes(type)?'Normal':'Shadow_Off'):undefined,blendingRows:skinUid===undefined?undefined:this.options.manifest.animationBlending?.[skinUid]??[]});
    });
    await this.actors.replaceAssets(replacements);await this.syncCostumeEffects();this.refreshControls();
    if(this.last)this.layoutText(this.last);
  }
  private async syncCostumeEffects(){
    const tasks:Promise<void>[]=[];
    for(let slot=0;slot<7;slot++){
      const uid=this.last?.characters?.Characters[slot],outfit=uid?this.options.costumes?.selected(uid):undefined,actor=this.actors.getActorView(slot),old=this.costumeEffectActors.get(slot);
      if(old?.uid===outfit?.uid&&old?.actor===actor)continue;
      this.costumeEffects.clear(slot);this.costumeEffectActors.delete(slot);
      if(!outfit||!actor)continue;
      this.costumeEffectActors.set(slot,{uid:outfit.uid,actor});
      for(const e of outfit.effects??[]){if(!e.url)continue;this.costumeEffectDefinitions[e.name]=e.url;tasks.push(this.costumeEffects.play({slot,effectId:e.name,bone:e.bone,front:e.front,persistent:true}));}
    }
    await Promise.all(tasks);
  }
  private refreshControls(){
    const s=this.last;if(!s)return;
    const suppressed=this.controlsSuppressed||!this.movie.isEndEffect&&!this.movie.uiVisible;
    this.controls.setState({auto:s.auto,hasPrevious:this.options.player.hasPrevious(),interaction:this.interaction,aside:this.aside,hidden:this.hidden,suppressed,progress:dialogueProgress(s.event?.Uid??0,this.progressEnd)});
    const mind=this.options.player.mind.snapshot();
    this.mindControls.setState({canEnter:mind.canEnter,isMind:mind.isMind,hidden:this.hidden,suppressed:suppressed||this.blocked||!this.movie.isEndEffect});
    if(this.mindBackground)this.mindBackground.visible=mind.isMind&&!this.hidden;
    if(mind.isMind&&!this.hidden)void this.mindEffects.show();else this.mindEffects.hide();
  }
  resize(){
    const screen=this.options.app.screen;
    const {scale,width,height}=canvasViewport(screen.width,screen.height);this.width=width;this.height=height;
    this.root.scale.set(scale);
    this.world.position.set(this.width/2,this.height/2);
    for(const view of this.views.values())view.resize(this.width,this.height);
    this.controls.resize(this.width,this.height);
    this.mindControls.resize(this.width,this.height);this.mindBackground?.resize(this.width,this.height);
    this.mindEffects.resize(this.width,this.height);
    this.transitions.resize(this.width,this.height);
    this.filters.resize(this.width,this.height);
    this.movieView.position.set(this.width/2,this.height/2);this.movieView.width=this.width;this.movieView.height=this.height;
    this.filters.position.set(this.width/2,this.height/2);
    this.options.app.stage.hitArea=new Rectangle(0,0,screen.width,screen.height);
    this.fitImage(this.background);this.fitImage(this.cg);
    if(this.last?.event)this.layoutText(this.last);
    this.applyCamera();
  }
  private fitImage(image:Sprite){
    if(!image.texture.valid)return;
    if(image===this.background){image.width=3840;image.height=2457.6;return;}
    if(image===this.cg){image.width=2876.3999;image.height=1438.2;return;}
    const s=Math.max(this.width/image.texture.width,this.height/image.texture.height);
    image.scale.set(s);
  }
  private async playMovieTransition(type:3|4,signal:AbortSignal,elapsed=0):Promise<void>{
    this.movieTransition?.finish();
    await this.transitions.enter({Transition:type});
    if(signal.aborted||this.dead)return;
    if(elapsed>0)this.transitions.tick(elapsed);
    await new Promise<void>(resolve=>{
      const current={finish:()=>{signal.removeEventListener('abort',current.finish);if(this.movieTransition===current)this.movieTransition=undefined;resolve();}};
      this.movieTransition=current;signal.addEventListener('abort',current.finish,{once:true});
      if(!this.transitions.isRunning())current.finish();
    });
  }
  private async image(sprite:Sprite,key:string,version:number,bgType=0){
    if(!key){sprite.visible=false;return;}
    const solid=parseBgColor(key,bgType)||(!this.options.manifest.images[key]?parseBgColor(key,3):undefined);
    if(solid){sprite.texture=Texture.WHITE;sprite.tint=solid.color;sprite.alpha=solid.alpha;sprite.visible=true;this.fitImage(sprite);return;}
    const url=this.options.manifest.images[key];
    if(!url){this.diagnostics.push(`缺少图像 ${key}`);sprite.visible=false;return;}
    try{const texture=await Assets.load<Texture>(url);if(version!==this.version||this.dead)return;sprite.texture=texture;sprite.tint=0xffffff;sprite.alpha=1;sprite.visible=true;this.fitImage(sprite);}
    catch(e){this.diagnostics.push(`图像载入失败 ${key}: ${e}`);}
  }
  private async updateBackground(event:DialogueEvent,version:number){
    const bg=strings(event.BG)[0];
    if(!bg)return;
    const bgType=nums(event.BGType)[0]??0;
    this.backgroundKey=bg;
    if(bgType>=4&&bgType<=8&&this.backgroundPattern){
      const solid=parseBgColor(bg,bgType)??{color:0xffffff,alpha:1};
      const r=((solid.color>>16)&255)/255,g=((solid.color>>8)&255)/255,b=(solid.color&255)/255;
      this.backgroundPattern.setGraphicColor(BG_PATTERN_ROOT+'/BasicBg',{r,g,b,a:solid.alpha});
      for(const [type,name] of Object.entries(BG_PATTERN_NAMES)){
        this.backgroundPattern.setActive(BG_PATTERN_ROOT+'/'+name,Number(type)===bgType);
      }
      if(this.backgroundPatternType!==bgType)this.backgroundPatternTime=0;
      this.backgroundPatternType=bgType;
      this.backgroundPatternHost.visible=true;
      this.background.visible=false;
      this.tickBackgroundPattern(0);
      return;
    }
    this.backgroundPatternType=0;
    this.backgroundPatternHost.visible=false;
    await this.image(this.background,bg,version,bgType);
  }
  private tickBackgroundPattern(dt:number){
    if(!this.backgroundPattern||!this.backgroundPatternHost.visible||!this.backgroundPatternType)return;
    this.backgroundPatternTime+=dt;
    const t=this.backgroundPatternTime;
    const type=this.backgroundPatternType;
    const baseOf=(path:string)=>{
      const node=this.backgroundPattern?.getNode(path);
      if(!node)return undefined;
      let base=this.backgroundPatternBase.get(path);
      if(!base){base={x:node.x,y:node.y};this.backgroundPatternBase.set(path,base);}
      return {node,base};
    };
    if(type===4){
      const entry=baseOf(BG_PATTERN_ROOT+'/PatternTypeA');
      if(entry)entry.node.position.set(entry.base.x+((t*86.6)%260),entry.base.y+((t*87)%261));
    }else if(type===5){
      const entry=baseOf(BG_PATTERN_ROOT+'/PatternTypeB');
      if(entry)entry.node.x=entry.base.x+((t*84)%80);
    }else if(type===6){
      const entry=baseOf(BG_PATTERN_ROOT+'/PatternTypeC/PatternImage');
      if(entry)entry.node.x=entry.base.x+((t*64)%192);
    }else if(type===7){
      const entry=baseOf(BG_PATTERN_ROOT+'/PatternTypeD/PatternImage');
      if(entry)entry.node.x=entry.base.x-((t*52.3)%157);
    }else if(type===8){
      const entry=baseOf(BG_PATTERN_ROOT+'/PatternTypeE');
      if(entry)entry.node.rotation=Math.sin(t*Math.PI/1.025)*0.04;
    }
  }
  private async updateCG(event:DialogueEvent,version:number){
    const key=String(event.CG??''),oldKey=this.cgKey;this.cgKey=key;
    if(Number(event.CGType)===8){
      const movie=this.options.manifest.movies?.[key];if(!movie)throw Error('Missing original movie: '+key);
      void this.movie.start({key,url:preparedAudioURL(assetURL(movie.url)),epoch:this.epoch,sender:Number(event.Sender),discontinuous:this.last?.discontinuous});return;
    }
    if(!this.movie.isEndEffect)this.movie.clear();
    const plane=nativeCGPlane(Number(event.CGType))==='background'?this.backgroundCG:this.foregroundCG;
    if(this.cg.parent!==plane){plane.addChild(this.cgBackground,this.cg);if(this.cgSpine)plane.addChild(this.cgSpine);}
    this.cgBackground.visible=Boolean(key)&&![2,6].includes(Number(event.CGType))&&nums(event.CameraType)[0]!==9;
    const shared=this.options.manifest.sharedCG?.[key];
    if(!shared&&![3,7].includes(Number(event.CGType))){if(this.cgSpine)this.cgSpine.visible=false;await this.image(this.cg,key,version);return;}
    this.cg.visible=false;const asset=this.options.manifest.actors[shared?.assetId??key];if(!asset){this.diagnostics.push(`缺少动画CG ${key}`);return;}
    if(!this.cgSpine||this.cgSpineKey!==asset.id){
      try{
        await Assets.load([asset.skeletonUrl,asset.atlasUrl]);if(version!==this.version||this.dead)return;
        useAtlasDimensions(Assets.get(asset.atlasUrl));
        this.cgSpine?.destroy({children:true,texture:false,baseTexture:false});
        this.cgSpine=Spine.from(asset.skeletonUrl,asset.atlasUrl,{autoUpdate:false});this.cgSpine.scale.set(asset.scale??1);this.cgSpine.eventMode='none';this.cgSpineKey=asset.id;
        plane.addChild(this.cgSpine);
      }catch(error){
        this.cgSpine?.destroy({children:true,texture:false,baseTexture:false});
        this.cgSpine=undefined;this.cgSpineKey='';
        this.diagnostics.push(`动画CG载入失败 ${key}: ${error}`);
        return;
      }
    }
    if(shared){
      const cue=sharedCGAnimation(key,shared.senderResources[String(event.Sender)],this.cgSpine.skeleton.data.animations.map(a=>a.name));
      if(oldKey!==key||this.cgSpine.state.getCurrent(0)?.animation?.name!==cue.loop){
        this.cgSpine.state.clearTracks();this.cgSpine.skeleton.setToSetupPose();
        if(cue.enter){this.cgSpine.state.setAnimation(0,cue.enter,false);this.cgSpine.state.addAnimation(0,cue.loop,true,0);}
        else this.cgSpine.state.setAnimation(0,cue.loop,true);
      }
      this.cgSpine.visible=true;this.cgSpine.update(0);return;
    }
    const animation=String(event.CGAnimation||'Idle');
    if(this.cgSpine.skeleton.data.findAnimation(animation)){if(this.cgSpine.state.getCurrent(0)?.animation?.name!==animation)this.cgSpine.state.setAnimation(0,animation,true);}
    else this.diagnostics.push(`动画CG缺少源动画 ${key}/${animation}`);
    this.cgSpine.visible=true;this.cgSpine.update(0);
  }
  private update(s:StorySnapshot){
    this.movie.setPaused(s.paused||this.monitorPaused);
    const previous=this.last;
    this.last=s;
    if(this.monitor&&s.phase==='choice'&&previous?.phase!=='choice')this.monitorChoiceTime=this.elapsed;
    if(s.epoch!==this.epoch){this.epoch=s.epoch;this.pendingEntry=this.enter(s).catch(error=>{this.diagnostics.push(String(error));this.options.onAction('error',error);});}
    else if(s.retiringPresentation&&s.event?.TextType!==4&&s.phase==='choice'&&previous?.phase!=='choice'){
      this.ready=false;this.pendingEntry=this.captureRetiringText(s).then(()=>{if(s.epoch===this.epoch&&!this.dead)this.ready=true;});
    }
    if(s.event&&s.event.TextType!==4)this.body.reveal(s.visibleCharacters);this.refreshControls();
    if(s.phase==='choice'&&previous?.phase!=='choice')this.options.onAction('choices',s.choices);
    if(s.phase==='ended'&&previous?.phase!=='ended')this.options.onAction('ended');
  }
  private async enter(s:StorySnapshot){
    const route=this.pendingMonitorRoute;this.pendingMonitorRoute=undefined;
    this.monitorChoiceTime=undefined;
    const version=++this.version;this.ready=false;this.elapsed=0;
    // Native end/next is a popup over the current story, not an empty scene.
    // A new episode creates a new StoryScene and owns resource/audio cleanup.
    if(!s.event){this.ready=true;return;}
    if(s.discontinuous)this.clearRetiredNarration();
    if(this.narrationReplacement){await this.narrationReplacement;if(this.dead||version!==this.version)return;}
    if(s.event.TextType!==4)await this.captureRetiringText(s);if(this.dead||version!==this.version)return;
    this.moves.clear();
    this.compositeFade.clear();
    if(s.discontinuous)this.scriptReactions.clear();else this.scriptReactions.complete();
    this.interactionAudio.clear();
    this.interactionEffects.clear();
    const previous=this.options.player.episode.events[String(this.previousUid)];
    const isSeek=s.discontinuous||!previous||!(previous.NextEvent===s.event.Uid||previous.HiddenEvent===s.event.Uid||previous.Branchs?.includes(s.event.Uid));
    const authored=route?.authored??(isSeek?inheritedState(this.options.player.episode,s.event.Uid):inheritPresentation(s.event,this.presentationEvent));
    const event:DialogueEvent={...authored,BGM:resolveSpecialBGM(authored,this.options.player.episode.events,this.audioLanguage)};
    const special=await this.specialEvents.enter({epoch:s.epoch,event,text:s.text,audioLanguage:this.audioLanguage,events:this.options.player.episode.events});
    if(this.dead||version!==this.version)return;
    if(!special)throw Error('Native special-event context unavailable: '+this.specialEvents.state.reason);
    if(special.skipLine||special.advanceNext){this.options.player.completeNativeEvent(s.epoch);return;}
    if(special.text!==undefined&&event.TextIndex)this.options.player.setTexts({...this.options.player.episode.texts,[event.TextIndex]:special.text});
    this.effects.enter(event,s.epoch);
    const clearReentry=Number(event.DialogueEventType)===1||(!s.discontinuous&&previous?.TextType===event.TextType&&(Number(previous.DialogueEventType)===1||Boolean(previous.TextIndex)));
    this.clearTextClip=clearReentry?'Dialogue_ClearText_ReEntry':'Dialogue_ClearText_Entry';
    if(isSeek)this.reconstructCamera(event.Uid,route?.prior);
    this.filters.enter(event,s.epoch,isSeek);
    this.bloomState=bloomSettings(event);this.updateBloom();
    this.previousUid=event.Uid;
    this.presentationEvent=authored;
    if(this.monitor)this.options.player.setVoiceDuration(this.monitorVoiceDurations[String(event.Uid)]??0,s.epoch);
    if(this.monitor&&isSeek&&!event.BGM)this.audio.clearMusic();
    this.audio.enter({...event,Voice:dialogueVoiceKey(event,this.options.manifest.scriptReactionSpeakers)},s.epoch,seconds=>this.options.player.setVoiceDuration(seconds,s.epoch));
    this.scriptReactions.enter(event,this.options.manifest.scriptReactionSpeakers??{heroes:{},npcs:[]});
    this.setupCameras(event);
    const hasTransition=Number(event.CGType)!==8&&Number(event.Transition??0)>0;
    if(hasTransition&&Number(event.TextType)!==4){this.clearRetiredNarration();for(const view of this.views.values())view.visible=false;}
    const tasks:Promise<unknown>[]=[];
    tasks.push(this.updateBackground(event,version));
    tasks.push(this.updateCG(event,version),this.mindEffects.ready);
    tasks.push(this.applyActors(s),this.effects.ready,this.filters.ready);
    if(Number(event.CGType)!==8)tasks.push(this.transitions.enter(event));
    if(!hasTransition){
      this.layoutText(s);
      if(event.TextType===5)tasks.push(this.setTitleNumber());
    }
    await Promise.all(tasks);
    if(this.dead||version!==this.version)return;
    if(hasTransition){
      this.layoutText(s);
      if(event.TextType===5){await this.setTitleNumber();if(this.dead||version!==this.version)return;}
    }
    const f=s.characters;
    if(f)for(let slot=0;slot<7;slot++){
      if(route?.prior.length)this.actors.restoreMonitorPhase(slot,(names,current,asset)=>
        monitorActorTime(route.prior,this.options.player.episode.characters,slot,names,current,frame=>{
          const source=this.options.costumes?.selected(frame.Characters[slot])?.actor??resolveFrameActor(this.options.manifest,frame,slot);
          return source?.id===asset.id&&source.skeletonUrl===asset.skeletonUrl&&source.atlasUrl===asset.atlasUrl;
        },this.options.moveTable));
      this.moves.start(slot,frameMoves(f,slot));
    }
    this.ready=true;
  }
  private async applyActors(s:StorySnapshot){
    const frame=s.characters;if(!frame){this.actors.clear();return;}
    const poses:(ActorPose|null)[]=frame.Characters.map((id,slot)=>{
      if(!id)return null;
      const outfit=this.options.costumes?.selected(id);
      const asset=outfit?.actor??resolveFrameActor(this.options.manifest,frame,slot);
      if(!asset)return null;
      const t=characterTransform(slot,id,{x:nums(frame.PosX)[slot],y:nums(frame.PosY)[slot],scale:nums(frame.Scale)[slot],flip:bools(frame.Flips)[slot]});
      const type=nums(frame.CharacterTypes)[slot]??0,variant=actorVariantKey(type,id,strings(frame.SkinKeys)[slot]??'Normal');
      const skin=strings(frame.Skins)[slot]||this.options.manifest.actorSkinDefaults?.[variant]||sourceSpineSkin(frame,slot);
      const skinUid=outfit?.uid??this.options.manifest.actorSkinUids?.[variant];
      return {slot,asset,x:t.x,y:-t.y,scale:t.scaleY,flip:t.scaleX<0,alpha:1,
        animation:strings(frame.Motions)[slot]||'Idle_1',loop:true,skin:outfit?.spineSkin??skin,
        nativeMotion:{requested:strings(frame.Motions)[slot]??undefined,characterType:type},
        blendingRows:skinUid===undefined?undefined:this.options.manifest.animationBlending?.[skinUid]??[],
        nativeSkinDefault:!outfit&&this.options.manifest.actorVariants?([0,2,4,5].includes(type)?'Normal':'Shadow_Off'):undefined,
        tint:[2,3,5,7].includes(nums(frame.CharacterTypes)[slot])?0x000000:0xffffff,
        gestures:bools(frame.Interactables)[slot]?['pinch','pat','tickle','smash']:[]};
    });
    await this.actors.apply(poses);
    if(this.last?.epoch!==s.epoch)return;
    this.actorOrder=actorDrawOrder(frame.Characters.map((id,slot)=>({slot,id,depth:nums(frame.Depths)[slot]??-1,highlight:nums(frame.HighLights)[slot]??0,moving:strings(frame.Moves).slice(slot*5,slot*5+5).some(Boolean)})),Number(s.event?.Sender));
    for(let slot=0;slot<7;slot++){
      const view=this.actors.getActorView(slot);if(view)view.rotation=-Number(nums(frame.Rotation)[slot]||0)*Math.PI/180;
      const color=this.actors.getColor(slot),rgba=actorBaseColor(nums(frame.CharacterTypes)[slot]??0,nums(frame.HighLights)[slot]??0,frame.Characters[slot],Number(s.event?.Sender));
      if(color)[color.r,color.g,color.b,color.a]=rgba;
    }
    let child=0;for(const slot of this.actorOrder){const view=this.actors.getActorView(slot);if(view)this.actors.setChildIndex(view,child++);}
    await this.syncCostumeEffects();
  }
  private setupCameras(event:DialogueEvent){
    this.cameraTimeline.enter(event);
    this.tickCamera(0);
  }
  private reconstructCamera(target:number,prior?:{event:DialogueEvent;seconds:number}[]){
    const replay=new CameraTimeline();
    if(prior){
      for(const {event,seconds} of prior){replay.enter(event);replay.tick(seconds);}
    }else for(const event of eventPath(this.options.player.episode,target).slice(0,-1)){
      replay.enter({...event,CameraLoop:[false,false,false,false,false]});replay.tick(Math.max(4,...nums(event.CameraDelay))+Math.max(4,...nums(event.CameraTime)));
    }
    this.cameraTimeline.reset(replay.state);this.camera=replay.state;
  }
  private tickCamera(dt:number){
    this.elapsed+=dt;
    this.cameraTimeline.tick(dt);this.camera=this.cameraTimeline.state;
    this.applyCamera();
  }
  private applyCamera(){
    // The native Effect and Emoticon layers have IsControllableCamera=true.
    // Their text-relative siblings share the world transform despite drawing outside it.
    for(const plane of [this.world,this.effects,this.particlePlanes[0],this.particlePlanes[1]]){
      plane.position.set(this.width/2+this.camera.x,this.height/2-this.camera.y);
      plane.scale.set(this.camera.scaleX,this.camera.scaleY);plane.rotation=-this.camera.rotation;
    }
    for(const key of ['MangaText/MangaNormalText','MangaText/MangaNarrationText']){
      const view=this.views.get(key);if(view){view.position.set(this.camera.x,-this.camera.y);view.rotation=-this.camera.rotation;}
    }
  }
  private layoutText(s:StorySnapshot){
    const e=s.event;if(!e)return;
    // Select-only events put their choices over the previous native dialogue layer.
    if(Number(e.TextType)===4)return;
    for(const view of this.views.values())view.visible=false;
    const type=Number(e.TextType);
    const key=type===5?'TitleText/TitleText':type===12?'MangaText/MangaNarrationText':[9,10,11].includes(type)?'MangaText/MangaNormalText':type===13?'FixText/AnimeText':type===3?'FixText/NarrationText':type===7?'FixText/ClearText':[14,15].includes(type)?'FixText/FullScreenText':[16,19].includes(type)?'FixText/ScrollText':type===6?'FixText/InfoText':type===17?'FixText/NormalTextNews':type===18?'FixText/NarrationTextNews':'FixText/NormalText';
    const view=this.views.get(key);if(!view)return;
    const hasText=Boolean(s.text);
    this.activeView=hasText?view:undefined;view.visible=hasText&&!this.hidden;
    if(!hasText){this.body.visible=false;this.bubbleMotion=undefined;return;}
    const path=ROOT+'/'+key;
    this.bubbleMotion=undefined;
    if(key==='FixText/NormalText'){
      const sprite=type===8?'Dialogue_TextBox_Blast':type===1?'Dialogue_TextBox_Cloud':type===2?'Dialogue_TextBox_CloudBlast':'Dialogue_TextBox_Default';
      void view.setSprite(path+'/Base/Box',sprite);void view.setSprite(path+'/Base/Shadow',sprite);
    }
    if(type===5){
      view.setText(path+'/Panel/TitleGroup/Text_Title',s.text);
      view.setText(path+'/Panel/TitleGroup/Text_Title_Shdaow',s.text);
      this.body.visible=false;this.tickPresentation(s);return;
    }
    if(type===6){
      this.currentBodyPath=path+'/Axis/Text';
      view.setText(this.currentBodyPath,formatInfoText(s.text));
      view.rebuildLayout(path+'/Axis');
      this.body.visible=false;this.tickPresentation(s);return;
    }
    const manga=key.startsWith('MangaText/'),narration=type===12;
    const behindText=Number(e.DialogueEventType)===1&&['FixText/NormalText','FixText/ClearText','MangaText/MangaNormalText'].includes(key);
    const sourceTextPath=path+(manga?(narration?'/Text':behindText?'/Base/BehindText':'/Base/Text'):[16,19].includes(type)?'/Desc':behindText?'/BehindText':'/Text');
    const sourceText=this.options.layout.texts.find(t=>t.path===sourceTextPath),sourceStyle=sourceText?.style;
    const size=nativeTextFontSize(Number(sourceStyle?.m_fontSize??52),Number(e.TextSize));
    this.body.setTypography({fontName:sourceStyle?.fontName??this.body.library.fontNameForKey(sourceText?.fontKey)??'SystemFontOthers',characterSpacing:sourceStyle?.m_characterSpacing??0,lineSpacing:sourceStyle?.m_lineSpacing??0,kerning:sourceStyle?.m_enableKerning!==0});
    const contentWidth=manga?(narration?532:714):type===7?(view.getRect(sourceTextPath)?.width??808):[14,15,16,19].includes(type)?this.width-360:1334;
    const align=sourceStyle?.m_HorizontalAlignment===1?'left':sourceStyle?.m_HorizontalAlignment===4?'right':'center';
    const ordinaryColor=rgbaToHex(sourceStyle?.m_fontColor as {r?:number;g?:number;b?:number}|undefined,type===13||[14,15].includes(type)?0xffffff:0x333333);
    const textColor=scenarioTextColor(Number(e.DialogueEventType),ordinaryColor);
    this.body.visible=true;this.body.setText(s.text,contentWidth,size,align,undefined,textColor);
    let textPath=sourceTextPath;
    if(['FixText/NormalText','FixText/ClearText'].includes(key)){view.setActive(path+'/Text',!behindText);view.setActive(path+'/BehindText',behindText);}
    if(type===13)view.setRect(textPath,{m_SizeDelta:{x:this.body.measuredWidth,y:this.body.measuredHeight}});
    if(manga){
      const padding=narration?150:180,minW=narration?400:700,minH=narration?400:320,maxW=narration?682:894;
      const w=Math.min(maxW,Math.max(minW,this.body.measuredWidth+padding)),h=Math.max(minH,this.body.measuredHeight+padding);
      const [bx,by]=this.options.bubbleTable?.[String(Number(e.BubbleUid))]??bubblePositions[Number(e.BubbleUid)]??[0,0];
      const rootX=bx+Number(e.BubblePosX||0),rootY=by+Number(e.BubblePosY||0);
      view.setRect(path,{m_AnchoredPosition:{x:rootX,y:rootY}});
      if(narration){const z=(rootX>0?-2:2)*Math.PI/180;view.setRect(path,{m_LocalRotation:{x:0,y:0,z:Math.sin(z/2),w:Math.cos(z/2)}});}
      const boxPath=path+(narration?'/Base':'/Base/Base');
      let pivot={x:.5,y:.5},flipX=false,flipY=false;
      const senderSlot=s.characters?.Characters.indexOf(Number(e.Sender))??-1;
      if(!narration&&senderSlot>=0){
        const senderX=characterTransform(senderSlot,Number(e.Sender),{x:nums(s.characters?.PosX)[senderSlot]}).x;
        const direction=Number(e.BubbleTailDirection||0),t=Number(e.BubbleTail??20)/100;
        flipX=direction===0?rootX<senderX:[2,4].includes(direction);flipY=direction===0?rootY<0:[3,4].includes(direction);
        pivot={x:flipX?1-t:t,y:flipY?1:0};
      }
      view.setRect(boxPath,{m_SizeDelta:{x:w,y:h},m_Pivot:pivot,m_AnchoredPosition:{x:0,y:0}});
      if(narration)view.setRect(path+'/Base',{m_LocalScale:{x:rootX>0?1:-1,y:1,z:1}});
      textPath=sourceTextPath;
      view.setRect(textPath,{m_SizeDelta:{x:contentWidth,y:this.body.measuredHeight}});
      view.setActive(path+'/Base/Text',!behindText);
      view.setActive(path+'/Base/BehindText',behindText);
      view.setActive(path+'/Base/Base/TextBoxLayOut/Behind',behindText);
      if(!narration){
        const tail=path+'/Base/BubbleTail',scale={x:flipX?-1:1,y:flipY?-1:1,z:1};
        view.setActive(tail,senderSlot>=0);
        view.setActive(tail+'/NormalTail',type===9&&senderSlot>=0);
        view.setActive(tail+'/ThinkingTail',type===10&&senderSlot>=0);
        view.setRect(tail,{m_AnchoredPosition:{x:flipX?-120:0,y:flipY?-90:0}});
        view.setActive(tail+'/NormalTail/NormalShadow',!flipY);
        view.setActive(tail+'/NormalTail/NormalShadowTop',flipY);
        view.setActive(tail+'/ThinkingTail/ThinkingShadow',!flipY);
        for(const sub of ['NormalTail/NormalBase','NormalTail/NormalShadow','NormalTail/NormalShadowTop','ThinkingTail/ThinkingBase','ThinkingTail/ThinkingShadow'])view.setRect(tail+'/'+sub,{m_LocalScale:scale});
        for(const old of ['BubbleTailNormal','BubbleTailThink'])view.setActive(path+'/Base/'+old,false);
      }
    }
    const holder=view.getNode(textPath);
    const textStyle=this.options.layout.texts.find(t=>t.path===textPath);
    this.body.setMaterial(textStyle?.materialKey as string|undefined);
    this.currentBodyPath=textPath;
    if(holder){
      holder.addChild(this.body);const rect=view.getRect(textPath);this.body.position.set(((rect?.width??contentWidth)-contentWidth)/2,((rect?.height??this.body.measuredHeight)-this.body.measuredHeight)/2);
      if(manga&&!narration){const textPos=view.getNode(path+'/Base/Base/TextPos');if(textPos&&holder.parent)holder.position.copyFrom(holder.parent.toLocal(textPos.getGlobalPosition()));}
    }
    else{view.addChild(this.body);this.body.position.set((this.width-contentWidth)/2,this.height-this.body.measuredHeight-170);this.diagnostics.push(`未匹配文字节点 ${textPath}`);}
    const nameKey=this.options.manifest.historyPortraits?.units[String(e.Sender)]?.nameKey;
    const sender=e.SenderName==='Player'?this.options.playerName:(this.options.player.episode.texts[String(e.SenderName)]??this.options.player.episode.texts[String(nameKey)]??this.options.manifest.characters[String(e.Sender)]?.displayName??'');
    view.setText(path+'/Sender/Text',sender);view.setText(path+'/Sender/NameText',sender);view.setText(path+'/Text/NamePlate/Text',sender);
    if(type===7){
      view.setText(path+'/HeroHead/NamePlate/Text',sender);
      view.rebuildLayout(path+'/HeroHead/NamePlate');
      const portrait=this.options.costumes?.selected(Number(e.Sender))?.portrait??this.options.manifest.historyPortraits?.units[String(e.Sender)]?.defaultSprite;
      view.setActive(path+'/HeroHead',Boolean(portrait));
      if(portrait)void view.setSprite(path+'/HeroHead/Hero/HeroIcon',portrait);
      const hex=(this.options.manifest.characters[String(e.Sender)]?.color??'#ffffff').replace('#','');
      view.setGraphicColor(path+'/HeroHead/Hero/FrontBg',{r:parseInt(hex.slice(0,2),16)/255,g:parseInt(hex.slice(2,4),16)/255,b:parseInt(hex.slice(4,6),16)/255,a:1});
      const behind=Number(e.DialogueEventType)===1;
      for(const [name,visible] of [['Base',!behind],['Behind',behind]] as const){
        view.setRect(path+'/BaseParent/'+name,{m_AnchoredPosition:visible?{x:0,y:0}:{x:-30,y:-20}});
        view.setGraphicColor(path+'/BaseParent/'+name,{r:1,g:1,b:1,a:visible?1:0});
      }
      const parent=view.getNode(path+'/BaseParent'),front=view.getNode(path+'/BaseParent/'+(behind?'Behind':'Base'));
      if(parent&&front)parent.setChildIndex(front,parent.children.length-1);
    }
    if(type===13){
      view.rebuildLayout(path+'/Text/NamePlate');
    }
    view.setActive(path+'/Sender/EmoticonBase',Boolean(e.NameTagAni));
    const senderHex=(this.options.manifest.characters[String(e.Sender)]?.color??'ee9e7c').replace(/^#/,'');
    if(/^[a-f\d]{6}$/i.test(senderHex)){
      view.setGraphicColor(path+'/Sender',{r:parseInt(senderHex.slice(0,2),16)/255,g:parseInt(senderHex.slice(2,4),16)/255,b:parseInt(senderHex.slice(4,6),16)/255,a:1});
    }
    const bubbleNode=view.getNode(path);
    if(bubbleNode){this.bubbleMotion={node:bubbleNode,x:bubbleNode.x,y:bubbleNode.y,kind:getBubbleMoveType(type,Number(e.BubbleMove||0)),seed:e.EpisodeUid^e.Uid};this.tickBubble();}
    this.body.reveal(s.visibleCharacters);
    this.tickPresentation(s);
  }
  private tickPresentation(s:StorySnapshot){
    if(s.event?.TextType===6&&this.activeView){this.activeView.applyAnimation(this.infoAnimation.sample(s.presentation?.clip??'Start',s.presentation?.time??this.elapsed),this.elapsed);return;}
    const p=s.presentation;if(!p||!this.activeView)return;
    if(p.kind==='clear')this.activeView.applyAnimation(this.clearTextAnimation.sample(this.clearTextClip,this.elapsed),this.elapsed);
    if(p.kind==='title')this.activeView.applyAnimation(this.titleAnimation.sample(p.clip??'Start',p.time),this.elapsed);
    else if(p.kind==='narration'){const t=p.phase==='intro'?Math.min(1,p.time):1;this.activeView.alpha=1-(1-t)**2;}
    else{
      const motion=this.bubbleMotion;if(!motion)return;
      const t=p.phase==='intro'?Math.min(1,p.time/(p.duration??.3)):1;
      this.activeView.alpha=p.motion==='bounce'?1:1-(1-t)**2;
      if(p.motion==='bounce'){
        const node=s.event?.TextType===9?this.activeView.getNode(ROOT+'/MangaText/MangaNormalText/Base'):motion.node;
        const k=1+2.70158*(t-1)**3+1.70158*(t-1)**2;
        if(node)node.scale.set(k);
      }
    }
  }
  private async setTitleNumber(){
    const view=this.views.get('TitleText/TitleText');if(!view)return;
    const digits=String(this.options.episodeOrder).split('');
    const root=ROOT+'/TitleText/TitleText/Panel/TitleGroup/TitleFrameGroup/NumberLayout';
    await Promise.all([0,1].map(async i=>{
      const path=root+'/Number_Base'+i;view.setActive(path,i<digits.length);
      if(i<digits.length){
        const meta=this.options.manifest.ui['Story_NumberFont_Base_'+digits[i]];
        await Promise.all([view.setSprite(path,'Story_NumberFont_Base_'+digits[i]),view.setSprite(path+'/Number_White','Story_NumberFont_White_'+digits[i])]);
        if(meta)view.setPreferredSize(path,meta.width,meta.height);
      }
    }));
  }
  private async captureRetiringText(s:StorySnapshot){
    const p=s.retiringPresentation;if(!p||!this.activeView||!this.activeView.visible||this.retiredTexts.some(v=>v.epoch===p.epoch))return;
    const pair=[...this.views.entries()].find(([,view])=>view===this.activeView);if(!pair)return;
    const [key,view]=pair,root=ROOT+'/'+key;
    const node=view.getNode(key==='MangaText/MangaNormalText'?root+'/Base':root)!;
    this.retiredTexts.push({view,body:this.body,node,scaleX:node.scale.x,scaleY:node.scale.y,epoch:p.epoch,time:0,duration:p.duration,motion:p.motion??'bounce'});
    this.views.delete(key);this.activeView=undefined;this.bubbleMotion=undefined;
    this.body=new TmpTextBox(this.body.library,{fontName:'SystemFontOthers'});
    const pending=Promise.all([this.body.ready,PrefabView.create(this.options.layout,this.storyManifest(),root,this.width,this.height)]).then(([,replacement])=>{
      if(this.dead){replacement.destroy({children:true});return;}
      replacement.resize(this.width,this.height);replacement.visible=false;this.views.set(key,replacement);
      this.program.addChildAt(replacement,this.program.getChildIndex(this.effects));
    });
    this.narrationReplacement=pending;
    try{await pending;}finally{if(this.narrationReplacement===pending)this.narrationReplacement=undefined;}
  }
  private clearRetiredNarration(){for(const old of this.retiredTexts){old.body.removeFromParent();old.body.destroy();old.view.destroy({children:true});}this.retiredTexts=[];}
  private tickRetiredTexts(dt:number){
    for(const old of this.retiredTexts){
      old.time+=dt;const t=Math.min(1,old.time/old.duration),back=1.70158;
      if(old.motion==='fade')old.view.alpha=(1-t)**2;
      else{const k=1-((back+1)*t*t*t-back*t*t);old.node.scale.set(old.scaleX*k,old.scaleY*k);}
      old.view.visible=!this.hidden;
      if(t>=1){old.body.removeFromParent();old.body.destroy();old.view.destroy({children:true});}
    }
    this.retiredTexts=this.retiredTexts.filter(old=>old.time<old.duration);
  }
  tickUI(dt:number){if(Number.isFinite(dt)&&dt>0){this.tickRetiredTexts(dt);this.mindEffects.tick(dt);}}
  private tickBubble(){const motion=this.bubbleMotion;if(!motion)return;const p=bubbleOffset(motion.kind,this.elapsed,motion.seed);motion.node.position.set(motion.x+p.x,motion.y+p.y);motion.node.alpha=this.last?.presentation?1:p.alpha;}
  tick(dt:number,holdNavigation=false){
    if(!this.ready)return;
    const movieStart=this.monitorPhases[String(this.last?.event?.Uid)]?.movieStart;
    let mediaTime:number|undefined;
    if(!holdNavigation&&movieStart!==undefined&&!this.monitorPaused){
      if(this.movie.phase==='playing'&&this.movie.video){
        mediaTime=this.movie.video.currentTime;
        dt=Math.max(0,movieStart+mediaTime-this.elapsed);
      }else if(this.movie.phase==='loading')dt=0;
    }
    this.tickCamera(dt);this.interactionAudio.tick();this.actors.tick(dt);this.interactionEffects.tick(dt);this.costumeEffects.tick(dt);this.audio.tick(dt);this.scriptReactions.tick(dt);this.movie.tick(dt,mediaTime);
    this.tickBubble();
    this.moves.tick(dt);
    this.effects.tick(dt);
    this.tickBackgroundPattern(dt);
    this.filters.tick(dt);if(this.cgSpine?.visible)this.cgSpine.update(dt);
    this.transitions.tick(dt);
    if(this.movieTransition&&!this.transitions.isRunning())this.movieTransition.finish();
    if(!this.moves.isRunning()&&!this.cameraTimeline.isRunning()&&!this.transitions.isRunning())this.options.player.completeVisual(this.epoch);
    for(const view of this.views.values())if(view.visible)view.tick(dt);
    this.mindControls.tick(dt);
    this.options.player.setEffectsComplete(this.movie.isEndEffect&&this.specialEvents.isEndEffect&&this.scriptReactions.isEndEffect({auto:Boolean(this.last?.auto),forceAuto:Number(this.last?.event?.ForceAuto??0)}),this.epoch);
    this.options.player.tick(dt,holdNavigation);
    if(this.last)this.tickPresentation(this.last);
    if(this.monitor)this.updateMonitor();
  }
  get eventTime(){return this.monitorChoiceTime??this.elapsed;}
  cameraEditPose(slot:number,x:number,y:number,value:number){
    return this.cameraTimeline.editPose(slot,x,y,value);
  }
  showCameraEditPose(pose?:CameraState){
    this.camera=pose??this.cameraTimeline.state;this.applyCamera();
  }
  get timingResources(){return {moveTable:this.options.moveTable,transitions:this.options.transitionData};}
  get monitorVoiceLanguage(){return this.audioLanguage;}
  setMonitorTiming(durations:Record<string,number>,phases:Record<string,StageDuration>){
    this.monitorPhases=phases;
    this.monitorVoiceDurations=durations;
    const event=this.last?.event,seconds=event&&durations[String(event.Uid)];
    if(typeof seconds==='number'&&seconds>0)this.options.player.setVoiceDuration(seconds,this.epoch);
  }
  prepareMonitorSeek(route?:ReturnType<typeof monitorRoute>){this.pendingMonitorRoute=route;this.actors.clear();this.moves.clear();this.clearRetiredNarration();}
  setMonitorPaused(value:boolean){this.monitorPaused=value;this.movie.setPaused(value||Boolean(this.last?.paused));}
  seekMonitorMovie(event:number,time:number){
    const phase=this.monitorPhases[event];
    if(phase?.movieStart!==undefined)this.movie.seekMonitor(time-phase.movieStart,phase.cueSeconds['cg/0']);
  }
  private updateBloom(){
    if(this.bloomState?.intensity&&this.monitor?.effects!==false){
      this.bloom??=new DialogueBloomFilter();this.bloom.configure(this.bloomState);
      this.program.filters=[this.bloom];
    }else this.program.filters=null;
  }
  setMonitorDisplay(settings:NonNullable<StoryScene['monitor']>){
    this.monitor=settings;
    this.setControlsSuppressed(true);
    this.effects.renderable=settings.effects;
    for(const plane of this.particlePlanes)plane.renderable=settings.effects;
    this.updateBloom();
    this.filters.renderable=settings.effects;
    this.transitions.renderable=settings.effects;
    this.mindEffects.renderable=settings.effects;
    this.interactionEffects.setPreviewVisible(settings.effects);
    this.costumeEffects.setPreviewVisible(settings.effects);
    this.updateMonitor();
  }
  private updateMonitor(){
    const settings=this.monitor;
    if(!settings)return;
    for(const view of this.views.values())view.renderable=settings.text;
    for(const retired of this.retiredTexts)retired.view.renderable=settings.text;
    if(!this.monitorNumbers&&settings.actors==='numbers'){
      this.monitorNumbers=new Container();this.monitorNumbers.eventMode='none';
      for(let slot=0;slot<7;slot++){
        const marker=new Text(String(slot+1),{fontFamily:'KN Bobohei',fontSize:48,fill:0xffffef,stroke:0x3f652a,strokeThickness:7});
        marker.anchor.set(.5,1);this.monitorNumbers.addChild(marker);
      }
      this.world.addChild(this.monitorNumbers);
    }
    for(let slot=0;slot<7;slot++){
      const view=this.actors.getActorView(slot),marker=this.monitorNumbers?.children[slot];
      if(view)view.renderable=settings.actors==='all'||(settings.actors==='partial'&&Boolean(settings.slots[slot]));
      if(marker){
        marker.visible=settings.actors==='numbers'&&Boolean(view);
        if(view)marker.position.set(view.x,view.y-50);
      }
    }
  }
  getDiagnostics(){return {ready:this.ready,event:this.last?.event?.Uid,camera:this.camera,cameraDiagnostics:this.cameraTimeline.getDiagnostics(),bodyPath:this.currentBodyPath,scene:this.diagnostics,actors:this.actors.getDiagnostics(),moves:this.moves.getDiagnostics(),effects:this.effects.getDiagnostics(),interactionEffects:this.interactionEffects.getDiagnostics(),costumeEffects:this.costumeEffects.getDiagnostics(),filters:this.filters.getDiagnostics(),bloom:this.bloomState&&{...this.bloomState,preview:'Pixi LDR approximation'},transitions:this.transitions.getDiagnostics(),audio:this.audio.diagnostics,activeAudio:this.audio.getActivePlayback(),ui:[...this.views.values()].flatMap(v=>v.getDiagnostics()),controls:this.controls.getDiagnostics(),mind:{state:this.options.player.mind.snapshot(),diagnostics:this.mindControls.getDiagnostics()}};}
  whenReady(){return this.pendingEntry;}
  destroy(){this.scriptReactions.clear();this.specialEvents.clear();this.movie.clear();this.movieTransition?.finish();this.compositeFade.clear();this.clearRetiredNarration();this.dead=true;this.version++;this.program.filters=null;this.bloom?.destroy();this.moves.clear();this.interactionAudio.clear();this.interactionEffects.destroy();this.costumeEffects.destroy();this.effects.destroy({children:true});this.unsubscribe?.();this.audio.stop();this.options.app.stage.off('pointertap',this.advance);this.body.removeFromParent();this.body.destroy();this.actors.destroy({children:true});this.controls.destroy({children:true});for(const view of this.views.values())view.destroy({children:true});this.root.destroy({children:true});}
}



