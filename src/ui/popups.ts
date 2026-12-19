import {
  Container,
  Rectangle,
  Graphics,
  Point,
  type FederatedPointerEvent,
  type FederatedWheelEvent,
  type IDestroyOptions,
} from "pixi.js";
import {
  PrefabView,
  type UILayout,
  type UIManifest,
  type UISprite,
} from "./prefab.ts";
import {ButtonBindings} from "./button-bindings.ts";
import type {UISoundCue} from "./button-effects.ts";
import {resolvePopupSound,resolvePopupDim,popupEscapePolicy,popupRaycastPaths,type PopupChromeFile} from "./button-model.ts";
import {PopupScaleMotion,PopupSlideMotion,popupBottomStartY,PopupAnimator,BranchSelection,type PopupAnimationFile} from "./popup-motion.ts";
import {PrefabAnimation,animationDataFromLayout,type PrefabClip} from "../render/prefab-animation.ts";
import {BranchAnimator,type BranchControllerFile} from './branch-animation.ts';
import {PopupParticles,type PopupParticleDefinition} from './popup-particles.ts';
import { popupKey, scrollOffset, popupStoryTexts, branchCells, SettingsPreview, soundVolumeControls, type SoundVolumeKey } from "./popup-model.ts";
import {applyHistoryIdentity,applyHistoryContent,type HistoryRow} from './history-row.ts';
import {applyEpisodeCard,type EpisodeCardModel} from './episode-card.ts';
import {withLanguageSettings,LANGUAGE_ROOT} from './language-layout.ts';
import {languageCopy,textLanguages,voiceLanguages,type LanguagePreferences} from '../engine/languages.ts';
import {withCostumeSettings,COSTUME_ROOT} from './costume-layout.ts';
import {costumeCopy,type CostumeCatalog} from '../engine/costumes.ts';
import {withPerfSettings,PERF_OPTION_ROOT} from './perf-layout.ts';
import {perfCopy} from '../engine/perf-monitor.ts';
export interface CostumePopupModel {catalogs:CostumeCatalog[];selected:Record<string,number>;status?:'loading'|'ready'|'error';file?:string}
export interface PopupData {
  ui: Record<string, UISprite>;
  layouts: Record<string, UILayout>;
  [key: string]: unknown;
}
export type PopupName =
  "history" | "settings" | "skip" | "end" | "next" | "choices" | string;
export type PopupAction =
  | "close"
  | "seek"
  | "voice"
  | "choose"
  | "speed"
  | "changeSpeed"
  | "mode"
  | "skip"
  | "next"
  | "restart"
  | "volume"
  | "language"
  | "costume"
  | "costumeReload"
  | "perfPanel";
export interface PopupModel {
  texts?: Record<string, string>;
  history?: HistoryRow[];
  choices?: { slot: number; text: string }[];
  speed?: number;
  changeSpeed?: number;
  automaticChoice?: boolean;
  speedOptions?: { value: number; label: string }[];
  changeSpeedOptions?: { value: number; label: string }[];
  title?: string;
  episodeTitle?: string;
  chapterNumber?: string;
  chapterTitle?: string;
  chapterLabel?: string;
  episodeLabel?: string;
  episodeCard?: EpisodeCardModel;
  summary?: string;
  hasNext?: boolean;
  volumes?: Partial<Record<SoundVolumeKey,number>>;
  languages?:LanguagePreferences;
  availableLanguages?:{story:string;voice:string}[];
  costumes?:CostumePopupModel;
  perfPanelEnabled?:boolean;
  [key: string]: unknown;
}
export interface PopupOptions {
  data: PopupData;
  manifest: UIManifest;
  width: number;
  height: number;
  onAction: (action: PopupAction, value?: unknown) => void;
  onSound?: (cue: UISoundCue) => void;
  popupAnimations?: PopupAnimationFile;
  branchController?: BranchControllerFile;
  chrome?: PopupChromeFile;
  particles?: PopupParticleDefinition;
  /** WindowDialogue contains the source dynamic BranchList GridLayoutGroup. */
  sourceLayout?: UILayout;
  /** Native Screen.height input, independent of the RectTransform's logical units. */
  screenHeight?: number;
}
type ScrollArea = {
  viewport: Container;
  content: Container;
  mask: Graphics;
  offset: number;
  base: number;
  contentHeight: number;
  width: number;
  height: number;
  path: string;
  view: PrefabView;
};
type Drag = {
  pointer: number;
  global: Point;
  start: Point;
  scroll?: ScrollArea;
  slider?: (global: Point) => void;
  offset: number;
  moved: boolean;
};
export class StoryPopupLayer extends Container {
  private particles?:PopupParticles;
  private options: PopupOptions;
  private dim=new Graphics();
  private buttonBindings: ButtonBindings;
  private viewLayouts = new WeakMap<PrefabView, UILayout>();
  private raycastPaths = new WeakMap<UILayout,string[]>();
  private backgroundPress=new Map<number,{outside:boolean}>();
  private soundLayout?: UILayout;
  private scaleMotion?: {view:PrefabView;path:string;target:Container;motion:PopupScaleMotion};
  private slideMotion?: {view:PrefabView;path:string;target:Container;motion:PopupSlideMotion};
  private popupAnimator?: {view:PrefabView;animation:PopupAnimator;time:number};
  private branchViews:PrefabView[]=[];
  private branchAnimation?:PrefabAnimation;
  private branchAnimators:{view:PrefabView;animation:BranchAnimator;time:number}[]=[];
  private branchSelection?:{motion:BranchSelection;slot:number};
  private revision = 0;
  private dead = false;
  private open = false;
  private current?: PrefabView;
  private settingsPreview?:{view:PrefabView;path:string;clock:SettingsPreview};
  private extras: PrefabView[] = [];
  private model: PopupModel = {};
  private popupName = "";
  private costumeHeroUid?:number;
  private scrolls: ScrollArea[] = [];
  private drag?: Drag;
  private diagnostics: { kind: string; [key: string]: unknown }[] = [];
  private extraPlacements: {
    view: PrefabView;
    root: string;
    size: { width: number; height: number };
    x: number;
    y: number;
  }[] = [];
  constructor(options: PopupOptions) {
    super();
    this.options = {...options,data:{...options.data,layouts:{...options.data.layouts,popupdialoguesetting:withPerfSettings(withCostumeSettings(withLanguageSettings(options.data.layouts.popupdialoguesetting),options.data.layouts.heroskinslot))}}};
    this.buttonBindings = new ButtonBindings(cue => this.options.onSound?.(cue));
    this.eventMode = "static";
    this.visible = false;
    this.dim.name='SourcePopupDim';this.dim.eventMode='none';this.addChild(this.dim);
    if(options.particles){this.particles=new PopupParticles({data:options.particles,width:options.width,height:options.height});this.addChild(this.particles);}
    this.hitArea = new Rectangle(0, 0, options.width, options.height);
    this.on("pointerdown", (e: FederatedPointerEvent) => {
      e.stopPropagation();
      e.preventDefault();
      this.backgroundPress.set(e.pointerId,{outside:!this.hitsSourcePanel(e.global)});
    });
    this.on("pointerup", (e: FederatedPointerEvent) => {
      e.stopPropagation();
      this.endDrag(e.pointerId);
      this.retireBackgroundPress(e.pointerId);
    });
    this.on("pointerupoutside", (e: FederatedPointerEvent) => {
      e.stopPropagation();
      this.endDrag(e.pointerId);
      this.retireBackgroundPress(e.pointerId);
    });
    this.on("pointercancel", (e: FederatedPointerEvent) => {
      e.stopPropagation();
      this.endDrag(e.pointerId);
      this.backgroundPress.delete(e.pointerId);
    });
    this.on("pointertap", (e: FederatedPointerEvent) => {
      e.stopPropagation();e.preventDefault();
      if(this.backgroundPress.get(e.pointerId)?.outside&&!this.drag?.moved&&!this.hitsSourcePanel(e.global))this.requestEscape();
    });
    this.on("globalpointermove", (e: FederatedPointerEvent) => {
      const drag = this.drag;
      if (!drag || drag.pointer !== e.pointerId) return;
      drag.global.copyFrom(e.global);
      if (Math.hypot(e.global.x - drag.start.x, e.global.y - drag.start.y) > 8)
        drag.moved = true;
      if (drag.slider) drag.slider(e.global);
      else if (drag.scroll) {
        const dy = this.toLocal(e.global).y - this.toLocal(drag.start).y;
        this.scrollTo(drag.scroll, drag.offset + dy);
      }
    });
    this.on("wheel", (e: FederatedWheelEvent) => {
      e.stopPropagation();
      e.preventDefault();
      for (const s of [...this.scrolls].reverse()) {
        const p = s.viewport.toLocal(e.global);
        if (p.x >= 0 && p.y >= 0 && p.x <= s.width && p.y <= s.height) {
          this.scrollTo(
            s,
            s.offset -
              e.deltaY /
                Math.max(
                  0.001,
                  Math.hypot(this.worldTransform.a, this.worldTransform.b),
                ),
          );
          break;
        }
      }
    });
  }
  private report(kind: string, details: Record<string, unknown> = {}) {
    this.diagnostics.push({ kind, ...details });
    if (this.diagnostics.length > 256) this.diagnostics.shift();
  }
  isOpen() {
    return this.open;
  }
  /** PopupMgr.OnClickEscape: type1 skips this popup; type2 handles without closing. */
  requestEscape():boolean {
    if(!this.open||this.dead)return false;
    const layout=this.options.data.layouts[this.popupName];if(!layout)return false;
    const policy=popupEscapePolicy(layout);
    if(policy==='handled')return true;
    if(policy!=='close')return false;
    this.close();this.options.onAction('close');return true;
  }
  private retireBackgroundPress(pointer:number){
    const claim=this.backgroundPress.get(pointer);
    queueMicrotask(()=>{if(this.backgroundPress.get(pointer)===claim)this.backgroundPress.delete(pointer);});
  }
  /** Unity raycastTarget graphics still block a background Button even without a click handler. */
  private hitsSourcePanel(global:Point):boolean {
    for(const view of [this.current,...this.extras]){
      if(!view)continue;
      const layout=this.viewLayouts.get(view);if(!layout)continue;
      let paths=this.raycastPaths.get(layout);if(!paths){paths=popupRaycastPaths(layout);this.raycastPaths.set(layout,paths);}
      for(const path of paths){
        const node=view.getNode(path),rect=view.getRect(path);
        if(!node||!rect||!node.worldVisible||node.destroyed||rect.width<=0||rect.height<=0)continue;
        const point=node.toLocal(global);
        if(point.x<0||point.y<0||point.x>rect.width||point.y>rect.height)continue;
        let clipped=false;
        for(let parent:Container|null=node;parent&&parent!==this;parent=parent.parent){
          const mask=parent.mask as any;
          if(mask&&typeof mask.containsPoint==='function'&&!mask.containsPoint(global)){clipped=true;break;}
        }
        if(!clipped)return true;
      }
    }
    return false;
  }
  async show(name: PopupName, model: PopupModel = {}): Promise<void> {
    this.close();
    if (this.dead) return;
    this.open = true;
    this.visible = true;
    this.popupName = popupKey(name);
    this.model = structuredClone(model);
    const revision = this.revision;
    const layout = this.options.data.layouts[this.popupName];
    if (!layout) {
      this.report("missing-popup-layout", { name });
      return;
    }
    this.drawDim(layout);
    try {
      if (this.popupName === "dialoguebranchslotnormal") {
        await this.showChoices(layout, revision);
        return;
      }
      const root = this.rootPath(layout),
        view = await PrefabView.create(
          { ...layout, runtimeLayout: true },
          this.manifest(),
          root,
          this.options.width,
          this.options.height,
        );
      if (!this.active(revision)) {
        view.destroy({ children: true });
        return;
      }
      this.viewLayouts.set(view, layout);
      this.current = view;
      this.addChild(view);
      this.soundLayout=layout;
      const popupSource=layout.components?.find(c=>c.path===root&&c.className.startsWith('PopupDialogue'))?.data;
      if(popupSource?.UseDim&&popupSource.EffectName)void this.particles?.show(String(popupSource.EffectName));
      this.popupSound('open');
      for (const [path, text] of Object.entries(model.texts ?? {}))
        view.setText(path, text);
      const texts = popupStoryTexts(this.popupName,root,model);
      for (const [path, text] of Object.entries(texts))
        if (!(path in (model.texts ?? {}))) view.setText(path, text);
      this.bind(view, root + "/HeaderGroup/CloseButton", () =>
        this.emitAction("close"),
      );
      this.bind(view, root + "/ButtonGroup/CancelButton", () =>
        this.emitAction("close"),
      );
      this.bind(view, root + "/ButtonGroup/SkipButton", () =>
        this.emitAction("skip"),
      );
      this.bind(view, root + "/ButtonGroup/CancelBtn", () =>
        this.emitAction("close"),
      );
      this.bind(view, root + "/ButtonGroup/AcceptBtn", () =>
        this.emitAction(this.model.hasNext ? "next" : "restart"),
      );
      this.bind(view, root + "/ButtonGroup/StayBtn", () =>
        this.emitAction("restart"),
      );
      view.setActive(root + "/ButtonGroup/AcceptBtn/LeftTime", false);
      if (this.popupName === "popupdialoguesetting") {
        view.batchUpdate(()=>{
          this.configureSettings(view, layout, root);
          view.applySourceStrings(Object.keys(model.texts??{}));
          this.refreshLanguages();
        });
        // Scroll bounds must be measured after the batched fitters have resolved hidden rows.
        const sound=root+'/ContentsGroup/SoundOptionPanel/List/Viewport';
        this.makeScroll(view,sound,sound+'/Content');
      }
      if (this.popupName === "popupdialoguelog")
        await this.showHistory(view, layout, root, revision);
      if(this.popupName==='popupdialogueend'||this.popupName==='popupdialoguenext')
        await this.showEpisodeCard(view,root,revision);
      if (!this.active(revision)) return;
      if(this.popupName!=='popupdialoguesetting')view.applySourceStrings(Object.keys(model.texts??{}));
      if (this.popupName === "popupdialogueskip") {
        const path = root + "/ContentsGroup/Scroll View/Viewport";
        this.makeScroll(view, path, path + "/Content");
      }
      const appear=layout.components?.find(c=>c.path===root&&c.className.startsWith('PopupDialogue'))?.data.AppearType;
      if(appear===4){
        const target=view.getNode(root),rect=view.getRect(root),source=layout.nodes.find(n=>n.path===root);
        if(target&&rect){
          const anchorY=target.y+(source?.transform.m_AnchoredPosition?.y??0);
          const motion=new PopupSlideMotion(popupBottomStartY(anchorY,rect.height,this.options.screenHeight??this.options.height),target.y);
          view.protectTransform(root,{position:true});
          target.y=motion.y;this.slideMotion={view,path:root,target,motion};
        }
      }else if(appear===5){
        const target=view.getNode(root);
        if(target){
          const motion=new PopupScaleMotion();
          view.protectTransform(root,{scale:true});
          target.scale.set(motion.scale);this.scaleMotion={view,path:root,target,motion};
        }
      }else if(appear===10){
        if(this.options.popupAnimations){
          const animation=new PopupAnimator(this.options.popupAnimations,layout,root);
          this.popupAnimator={view,animation,time:0};view.applyAnimation(animation.sample(0));
        }else this.report('popup-source-animator-pending',{name:this.popupName});
      }
    } catch (error) {
      if (this.active(revision))
        this.report("popup-load-failed", { name, message: String(error) });
    }
  }
  private manifest(): UIManifest {
    return {
      ...this.options.manifest,
      ui: { ...this.options.manifest.ui, ...this.options.data.ui },
    };
  }
  setLanguages(languages:LanguagePreferences,error=false){
    this.model.languages={...languages};this.refreshLanguages(error);
  }
  setCostumes(model:CostumePopupModel){
    const previous=this.model.costumes,same=previous?.catalogs===model.catalogs&&JSON.stringify(previous?.selected)===JSON.stringify(model.selected);
    this.model.costumes=model;
    if(same){this.refreshCostumeProgress();return;}
    this.current?.registerSprites(Object.assign({},...model.catalogs.map(c=>c.ui)));this.refreshCostumes();
  }
  relocalize(){
    if(!this.current)return;
    const offsets=this.scrolls.map(s=>[s,s.offset] as const);
    this.current.relocalize(Object.keys(this.model.texts??{}));
    this.refreshLanguages();
    for(const [scroll,offset] of offsets)this.scrollTo(scroll,offset);
  }
  private refreshLanguages(error=false){
    const view=this.current;if(!view||this.popupName!=='popupdialoguesetting')return;
    view.batchUpdate(()=>{
    const selected=this.model.languages??{ui:'zh-CN',story:'zh-CN',voice:'kor'},copy=languageCopy(selected.ui);
    view.setText('PopupDialogueSetting/HeaderGroup/PopupName',copy.settings);
    view.setText('PopupDialogueSetting/TabGroup/LanguageOptionButton/Text',copy.language);
    for(const kind of ['ui','story','voice'] as const){
      view.setText(LANGUAGE_ROOT+'/'+kind+'/Header/Text',copy[kind]);
      const choices=kind==='voice'?voiceLanguages:textLanguages;
      choices.forEach((option,i)=>{
        const path=LANGUAGE_ROOT+'/'+kind+'/ChangeBtn'+i;
        view.setText(path+'/Text',option.label);
        view.setActive(path,kind==='ui'||!this.model.availableLanguages||this.model.availableLanguages.some(p=>kind==='voice'?p.voice===option.value&&p.story===selected.story:p.story===option.value&&p.voice===selected.voice));
        view.setActive(path+'/Select',selected[kind]===option.value);
      });
    }
    view.setText(LANGUAGE_ROOT+'/Hint',error?copy.error:copy.hint);
    this.refreshCostumes();
    });
  }
  private refreshCostumes(){
    const view=this.current;if(!view||this.popupName!=='popupdialoguesetting')return;
    view.batchUpdate(()=>{
    const locale=this.model.languages?.ui??'zh-CN',copy=costumeCopy(locale),model=this.model.costumes,catalogs=model?.catalogs??[];
    view.setText('PopupDialogueSetting/TabGroup/CostumeOptionButton/Text',copy.tab);
    if(!catalogs.some(c=>c.unitUid===this.costumeHeroUid))this.costumeHeroUid=catalogs[0]?.unitUid;
    for(let i=0;i<7;i++){
      const path=COSTUME_ROOT+'/Person'+i,character=catalogs[i];view.setActive(path,Boolean(character));if(!character)continue;
      view.setRect(path,{m_AnchorMin:{x:(i+.5)/catalogs.length,y:1},m_AnchorMax:{x:(i+.5)/catalogs.length,y:1},m_AnchoredPosition:{x:0,y:-38},m_SizeDelta:{x:Math.min(420,1680/catalogs.length-20),y:70}});
      view.setText(path+'/Text',character.names[locale]);view.setActive(path+'/Select',character.unitUid===this.costumeHeroUid);
    }
    const character=catalogs.find(c=>c.unitUid===this.costumeHeroUid),selected=character?model?.selected[String(character.unitUid)]??0:0;
    view.setText(COSTUME_ROOT+'/Follow/Text',copy.follow);view.setActive(COSTUME_ROOT+'/Follow/Select',selected===0);
    view.setActive(COSTUME_ROOT+'/Follow',Boolean(character));
    view.setText(COSTUME_ROOT+'/Retry/Text',locale==='en'?'Retry':locale==='ja'?'再試行':locale==='zh-TW'?'重試':'重试');
    view.setActive(COSTUME_ROOT+'/Retry',!catalogs.length&&model?.status==='error');
    for(let i=0;i<4;i++){
      const path=COSTUME_ROOT+'/Card'+i,outfit=character?.outfits[i];view.setActive(path,Boolean(outfit));if(!outfit)continue;
      view.setText(path+'/Panel/InfoGroup/Text',outfit.names[locale]);
      view.setText(path+'/Panel/InfoGroup/Label/Image/Text',copy.equipped);
      view.setActive(path+'/Panel/InfoGroup/Label',selected===outfit.uid);
      view.setActive(path+'/Panel/BaseGroup/Outter/Outter_Select',selected===outfit.uid);
      view.setGraphicColor(path+'/Panel/BaseGroup/Inner',{r:.97,g:.99,b:.93,a:1});
      view.setGraphicColor(path+'/Panel/BaseGroup/Outter',selected===outfit.uid?{r:1,g:.77,b:.2,a:1}:{r:.68,g:.82,b:.52,a:1});
      void view.setSprite(path+'/Panel/Hero',outfit.portrait);
      const button=view.getNode(path);if(button)button.eventMode=model?.status==='loading'?'none':'static';
    }
    this.refreshCostumeProgress();
    });
  }
  private refreshCostumeProgress(){
    const view=this.current;if(!view||this.popupName!=='popupdialoguesetting')return;
    const copy=costumeCopy(this.model.languages?.ui??'zh-CN'),model=this.model.costumes,c=model?.catalogs.find(c=>c.unitUid===this.costumeHeroUid);
    for(let i=0;i<4;i++){const button=view.getNode(COSTUME_ROOT+'/Card'+i);if(button)button.eventMode=model?.status==='loading'?'none':'static';}
    view.setActive(COSTUME_ROOT+'/Retry',!(model?.catalogs.length)&&model?.status==='error');
    view.setText(COSTUME_ROOT+'/Hint',model?.status==='loading'?copy.loading+(model.file?' '+model.file:''):model?.status==='error'?copy.error:c?.outfits.length?copy.hint:copy.empty);
  }
  private active(revision: number) {
    return !this.dead && this.open && this.revision === revision;
  }
  private rootPath(layout: UILayout) {
    const root = layout.nodes.find((n) => !n.path.includes("/"));
    if (!root) throw Error("Popup root missing");
    return root.path;
  }
  private bind(view: PrefabView, path: string, action: () => void) {
    const node = view.getNode(path),
      rect = view.getRect(path);
    if (!node || !rect) return;
    node.eventMode = "static";
    node.interactiveChildren = false;
    node.cursor = "pointer";
    node.hitArea = new Rectangle(
      0,
      0,
      Math.max(0, rect.width),
      Math.max(0, rect.height),
    );
    const startDrag=(e:FederatedPointerEvent)=>{
      for (const scroll of this.scrolls) {
        let parent: Container | null = node;
        while (parent && parent !== scroll.viewport) parent = parent.parent;
        if (parent) {
          this.drag = {
            pointer: e.pointerId,
            global: new Point(e.global.x, e.global.y),
            start: new Point(e.global.x, e.global.y),
            scroll,
            offset: scroll.offset,
            moved: false,
          };
          break;
        }
      }
    };
    const layout=this.viewLayouts.get(view);
    if(layout)this.buttonBindings.bind(view,layout,path,action,()=>!this.drag?.moved,{onPress:startDrag,onEnd:pointer=>this.endDrag(pointer)});
  }
  private emitAction(action: PopupAction, value?: unknown) {
    if (!this.open || this.dead) return;
    this.options.onAction(action, value);
  }
  private makeScroll(
    view: PrefabView,
    viewportPath: string,
    contentPath: string,
    contentHeight?: number,
  ) {
    const viewport = view.getNode(viewportPath),
      content = view.getNode(contentPath),
      rect = view.getRect(viewportPath);
    if (!viewport || !content || !rect) return;
    const mask = new Graphics();
    viewport.addChild(mask);
    mask
      .beginFill(0xffffff)
      .drawRect(0, 0, Math.max(0, rect.width), Math.max(0, rect.height))
      .endFill();
    mask.eventMode = "none";
    viewport.mask = mask;
    viewport.eventMode = "static";
    viewport.hitArea = new Rectangle(
      0,
      0,
      Math.max(0, rect.width),
      Math.max(0, rect.height),
    );
    const s: ScrollArea = {
      viewport,
      content,
      mask,
      offset: 0,
      base: content.y,
      contentHeight: contentHeight ?? view.getRect(contentPath)?.height ?? 0,
      width: rect.width,
      height: rect.height,
      path: viewportPath,
      view,
    };
    this.scrolls.push(s);
    viewport.on("pointerdown", (e: FederatedPointerEvent) => {
      e.stopPropagation();
      this.drag = {
        pointer: e.pointerId,
        global: new Point(e.global.x, e.global.y),
        start: new Point(e.global.x, e.global.y),
        scroll: s,
        offset: s.offset,
        moved: false,
      };
    });
    return s;
  }
  private scrollTo(s: ScrollArea, offset: number) {
    s.offset = scrollOffset(offset, s.contentHeight, s.height);
    s.content.y = s.base + s.offset;
  }
  private endDrag(pointer: number) {
    if (this.drag?.pointer !== pointer) return;
    const drag = this.drag;
    queueMicrotask(() => {
      if (this.drag === drag) this.drag = undefined;
    });
  }
  private configureSettings(view: PrefabView, layout: UILayout, root: string) {
    // SoundOptionInit calls SetActiveBasicVolume(false) in the dialogue window.
    const soundRoot=root+'/ContentsGroup/SoundOptionPanel/List/Viewport/Content';
    view.setActive(soundRoot+'/BasicVolume',false);
    // UGUI Toggle/Slider drive their graphics at runtime; serialized editor Rects
    // (including zero-height Fill/Handle) are not the initialized control visuals.
    const referencePath=(id:unknown)=>layout.nodes.find(n=>n.components?.includes(String(id)))?.path;
    for(const component of layout.components??[]){
      if(component.className==='Toggle'&&component.path.includes('/SoundOptionPanel/')){
        const graphic=referencePath(component.data.graphic?.m_PathID);
        if(graphic)view.setActive(graphic,Boolean(component.data.m_IsOn));
      }
      if(component.className==='Slider'&&component.path.includes('/SoundOptionPanel/')){
        const fill=referencePath(component.data.m_FillRect?.m_PathID),handle=referencePath(component.data.m_HandleRect?.m_PathID);
        if(fill)view.setRect(fill,{m_AnchorMin:{x:0,y:0},m_AnchorMax:{x:1,y:1}});
        if(handle)view.setRect(handle,{m_AnchorMin:{x:1,y:0},m_AnchorMax:{x:1,y:1}});
      }
    }
    view.setText(
      root + "/HeaderGroup/PopupName",
      this.model.title ?? "回放设置",
    );
    const panes:Record<string,string> = {
      SpeedOptionButton: "SpeedOptionGroup",
      SoundOptionButton: "SoundOptionPanel",
      ModeOptionButton: "ModeOptionGroup",
      LanguageOptionButton: "LanguageOptionGroup",
    };
    if(layout.nodes.some(n=>n.path===COSTUME_ROOT))panes.CostumeOptionButton='CostumeOptionGroup';
    const previewPath=root+'/ContentsGroup/SpeedOptionGroup/SampleText/Desc';
    const restartPreview=()=>{
      const strings=this.options.manifest.strings??{},samples=[strings.Dialogue_Speed_Sample01,strings.Dialogue_Speed_Sample02].filter((s):s is string=>typeof s==='string');
      const clock=new SettingsPreview(samples,this.model.speed??1,this.model.changeSpeed??1);
      this.settingsPreview={view,path:previewPath,clock};view.setText(previewPath,clock.snapshot().text);view.setTextReveal(previewPath,0);
    };
    const showTab = (pane: string) => {
      view.batchUpdate(()=>{
      for (const name of Object.values(panes))
        view.setActive(root + "/ContentsGroup/" + name, name === pane);
      const selected = layout.images.find(
        (i) => i.path === root + "/TabGroup/SpeedOptionButton",
      )?.spriteKey;
      const unselected = layout.images.find(
        (i) => i.path === root + "/TabGroup/SoundOptionButton",
      )?.spriteKey;
      for (const [button, name] of Object.entries(panes)) {
        const key = name === pane ? selected : unselected;
        if (key) void view.setSprite(root + "/TabGroup/" + button, key);
      }
      if(pane==='SpeedOptionGroup')restartPreview();
      else this.settingsPreview=undefined;
      });
    };
    for (const [button, pane] of Object.entries(panes)) {
      this.bind(view, root + "/TabGroup/" + button, () => showTab(pane));
      view.setText(
        root + "/TabGroup/" + button + "/Text",
        button === "SpeedOptionButton"
          ? "速度"
          : button === "SoundOptionButton"
            ? "声音"
            : "模式",
      );
    }
    showTab("SpeedOptionGroup");
    for(let i=0;i<7;i++)this.bind(view,COSTUME_ROOT+'/Person'+i,()=>{const c=this.model.costumes?.catalogs[i];if(c){this.costumeHeroUid=c.unitUid;this.refreshCostumes();}});
    this.bind(view,COSTUME_ROOT+'/Follow',()=>{if(this.costumeHeroUid)this.emitAction('costume',{unitUid:this.costumeHeroUid,skinUid:0});});
    this.bind(view,COSTUME_ROOT+'/Retry',()=>this.emitAction('costumeReload'));
    for(let i=0;i<4;i++)this.bind(view,COSTUME_ROOT+'/Card'+i,()=>{
      const c=this.model.costumes?.catalogs.find(c=>c.unitUid===this.costumeHeroUid),outfit=c?.outfits[i];
      if(outfit&&this.model.costumes?.status!=='loading')this.emitAction('costume',{unitUid:c!.unitUid,skinUid:outfit.uid});
    });
    this.refreshCostumes();
    for(const kind of ['ui','story','voice'] as const){
      const choices=kind==='voice'?voiceLanguages:textLanguages;
      choices.forEach((option,i)=>this.bind(view,LANGUAGE_ROOT+'/'+kind+'/ChangeBtn'+i,()=>{
        this.emitAction('language',{kind,value:option.value});
      }));
    }
    const speeds = this.model.speedOptions ?? [
      { value: 1, label: "普通" },
      { value: 2, label: "快速" },
      { value: 3, label: "很快" },
    ];
    if (!this.model.speedOptions) this.report("popup-speed-presets-unverified");
    const updateSelections = () => {
      view.batchUpdate(() => {
        for (let i = 0; i < 3; i++)
          view.setActive(
            root +
              "/ContentsGroup/SpeedOptionGroup/TalkSpeed/TalkBtn" +
              i +
              "/Select",
            speeds[i] !== undefined &&
              Math.abs(speeds[i].value - (this.model.speed ?? 1)) < 1e-8,
          );
        for (let i = 0; i < 5; i++)
          view.setActive(
            root +
              "/ContentsGroup/SpeedOptionGroup/ChangeSpeed/ChangeBtn" +
              i +
              "/Select",
            this.model.changeSpeedOptions?.[i] !== undefined &&
              Math.abs(
                this.model.changeSpeedOptions[i].value -
                  (this.model.changeSpeed ?? 1),
              ) < 1e-8,
          );
      });
    };
    for (let i = 0; i < 3; i++) {
      const path =
        root + "/ContentsGroup/SpeedOptionGroup/TalkSpeed/TalkBtn" + i;
      const option = speeds[i];
      view.setText(path + "/Text", option?.label ?? "");
      this.bind(view, path, () => {
        if (option) {
          this.model.speed = option.value;
          updateSelections();
          restartPreview();
          this.emitAction("speed", option.value);
        }
      });
    }
    const change = this.model.changeSpeedOptions ?? [];
    for (let i = 0; i < 5; i++) {
      const path =
          root + "/ContentsGroup/SpeedOptionGroup/ChangeSpeed/ChangeBtn" + i,
        option = change[i];
      view.setText(path + "/Text", option?.label ?? "");
      if (option)
        this.bind(view, path, () => {
          this.model.changeSpeed = option.value;
          updateSelections();
          restartPreview();
          this.emitAction("changeSpeed", option.value);
        });
    }
    updateSelections();
    view.setText(
      root + "/ContentsGroup/SpeedOptionGroup/TalkSpeed/Header/Text",
      "文字速度",
    );
    view.setText(
      root + "/ContentsGroup/SpeedOptionGroup/ChangeSpeed/Header/Text",
      "自动播放间隔",
    );
    view.setText(
      root + "/ContentsGroup/SpeedOptionGroup/SampleText/Header/Text",
      "显示示例",
    );
    for (const t of layout.texts) {
      const path = t.path;
      if (path.includes("/Name/Text"))
        view.setText(
          path,
          path.includes("/BGM/")
            ? "背景音乐"
            : path.includes("/Voice/")
              ? "语音"
              : path.includes("/SFX/")
                ? "音效"
                : "音量",
        );
      if (path.includes("/ToggleMute/Label")) view.setText(path, "静音");
      if (path.includes("/Value/Text")) view.setText(path, "100");
    }
    for (const [group, label] of Object.entries({
      MasterVolume: "主音量",
      StoryVolume: "剧情",
      BasicVolume: "基本",
      VideoVolume: "视频",
    }))
      view.setText(
        root +
          "/ContentsGroup/SoundOptionPanel/List/Viewport/Content/" +
          group +
          "/Header/Text",
        label,
      );
    for (const {key,path} of soundVolumeControls) {
      const base = soundRoot + '/' + path;
      this.bindSlider(view, base + "/Slider", key, base);
    }
    view.setText(
      root + "/ContentsGroup/ModeOptionGroup/EpisodeAnother/Header/Text",
      "剧情显示",
    );
    view.setText(
      root + "/ContentsGroup/ModeOptionGroup/EpisodeAnother/Name/Text",
      this.model.episodeTitle ?? "",
    );
    const modePath=root+'/ContentsGroup/ModeOptionGroup/EpisodeAnother';
    const updateMode=()=>{
      view.batchUpdate(()=>{
        for(let i=0;i<2;i++)view.setActive(modePath+'/ModeBtn'+i+'/Select',Boolean(this.model.automaticChoice)===(i===1));
      });
    };
    for(let i=0;i<2;i++)this.bind(view,modePath+'/ModeBtn'+i,()=>{
      const value=i===1;if(Boolean(this.model.automaticChoice)===value)return;
      this.model.automaticChoice=value;updateMode();this.emitAction('mode',value);
    });
    updateMode();
    if(layout.nodes.some(n=>n.path===PERF_OPTION_ROOT)){
      const pc=perfCopy(this.model.languages?.ui??'zh-CN');
      view.setText(PERF_OPTION_ROOT+'/Header/Text',pc.sectionTitle);
      view.setText(PERF_OPTION_ROOT+'/Name/Text',pc.rowName);
      view.setText(PERF_OPTION_ROOT+'/ModeBtn0/Text',pc.off);
      view.setText(PERF_OPTION_ROOT+'/ModeBtn1/Text',pc.on);
      const updatePerf=()=>{
        view.batchUpdate(()=>{
          for(let i=0;i<2;i++)view.setActive(PERF_OPTION_ROOT+'/ModeBtn'+i+'/Select',Boolean(this.model.perfPanelEnabled)===(i===1));
        });
      };
      for(let i=0;i<2;i++)this.bind(view,PERF_OPTION_ROOT+'/ModeBtn'+i,()=>{
        const value=i===1;if(Boolean(this.model.perfPanelEnabled)===value)return;
        this.model.perfPanelEnabled=value;updatePerf();this.emitAction('perfPanel',value);
      });
      updatePerf();
    }
  }
  private bindSlider(
    view: PrefabView,
    path: string,
    key: SoundVolumeKey,
    base: string,
  ) {
    const node = view.getNode(path),
      rect = view.getRect(path);
    if (!node || !rect) return;
    const set = (value: number, emit: boolean) => {
      value = Math.max(0, Math.min(1, value));
      this.model.volumes = { ...this.model.volumes, [key]: value };
      view.batchUpdate(() => {
        view.setText(base + "/Value/Text", String(Math.round(value * 100)));
        const fill = path + "/Fill Area/Fill";
        view.setRect(fill, { m_AnchorMin:{x:0,y:0},m_AnchorMax: { x: value, y: 1 } });
        view.setRect(path + "/Handle Slide Area/Handle", {
          m_AnchorMin: { x: value, y: 0 },
          m_AnchorMax: { x: value, y: 1 },
        });
        view.setActive(base + "/ToggleMute/On", value === 0);
      });
      // TMP/Toggle/handle changes rebuild source Rects; retain ScrollRect's runtime position.
      for(const scroll of this.scrolls)if(scroll.view===view)this.scrollTo(scroll,scroll.offset);
      if (emit) this.emitAction("volume", { [key]: value });
    };
    const update = (global: Point) =>
      set(node.toLocal(global).x / Math.max(1, rect.width), true);
    node.eventMode = "static";
    node.interactiveChildren = false;
    node.hitArea = new Rectangle(
      0,
      0,
      Math.max(0, rect.width),
      Math.max(0, rect.height),
    );
    node.on("pointerdown", (e: FederatedPointerEvent) => {
      e.stopPropagation();
      this.drag = {
        pointer: e.pointerId,
        global: new Point(e.global.x, e.global.y),
        start: new Point(e.global.x, e.global.y),
        offset: 0,
        moved: false,
        slider: update,
      };
      update(e.global);
    });
    this.bind(view, base + "/ToggleMute", () =>
      set((this.model.volumes?.[key] ?? 1) > 0 ? 0 : 1, true),
    );
    set(this.model.volumes?.[key] ?? 1, false);
  }
  private async showHistory(
    view: PrefabView,
    _layout: UILayout,
    root: string,
    revision: number,
  ) {
    const rowLayout = this.options.data.layouts.dialoguelogslot;
    const contentPath = root + "/ContentsGroup/Viewport/Content";
    view.setActive(contentPath + "/DialogueLogCell", false);
    if (!rowLayout) {
      this.report("missing-dialogue-log-slot", { required: "dialoguelogslot" });
      return;
    }
    const content = view.getNode(contentPath);
    if (!content) return;
    const cellRoot = this.rootPath(rowLayout),
      template = this.options.data.layouts.popupdialoguelog.nodes.find((n) =>
        n.path.endsWith("/DialogueLogCell"),
      )?.transform;
    const sourceRoot = rowLayout.nodes.find((n) => n.path === cellRoot),
      height = sourceRoot?.transform.m_SizeDelta?.y ?? 272;
    const width =
      sourceRoot?.transform.m_SizeDelta?.x ??
      template?.m_SizeDelta?.x ??
      view.getRect(contentPath)?.width ??
      this.options.width;
    let y = 40;
    const rows = this.model.history ?? [];
    const rowManifest = this.manifest();
    const rowPrefabLayout = { ...rowLayout, runtimeLayout: true };
    const texts = rowLayout.texts;
    const sender = texts.find((t) =>
      /\/(Name|Sender|Speaker)(\/Text)?$/.test(t.path),
    );
    const body = texts.find(
      (t) => t !== sender && /\/(Text|Desc|Dialogue)$/.test(t.path),
    );
    const contentRectWidth = view.getRect(contentPath)?.width ?? width;
    const rowStep = Math.max(height, sourceRoot?.transform.m_SizeDelta?.y ?? height) + 40;
    const batchSize = 16;
    for (let start = 0; start < rows.length; start += batchSize) {
      const batch = rows.slice(start, start + batchSize);
      const created = await Promise.all(
        batch.map(async (row) => {
          const rowView = await PrefabView.create(
            rowPrefabLayout,
            rowManifest,
            cellRoot,
            width,
            height,
          );
          if (!this.active(revision)) {
            rowView.destroy({ children: true });
            return null;
          }
          const cell = rowView.getNode(cellRoot);
          rowView.batchUpdate(() => {
            if (cell)
              rowView.setRect(cellRoot, {
                m_AnchorMin: { x: 0, y: 1 },
                m_AnchorMax: { x: 0, y: 1 },
                m_AnchoredPosition: { x: 0, y: 0 },
                m_Pivot: { x: 0, y: 1 },
                m_SizeDelta: { x: width, y: height },
              });
            if (sender) rowView.setText(sender.path, row.sender ?? "");
            if (body) rowView.setText(body.path, row.text);
            rowView.setActive(cellRoot + "/ButtonGroup/MoveBtn", row.canSeek !== false);
            rowView.setActive(cellRoot + "/ButtonGroup/VoiceBtn", Boolean(row.voice));
          });
          if (body) await applyHistoryContent(rowView, cellRoot, body.path, row);
          await applyHistoryIdentity(rowView, cellRoot, row);
          if (!this.active(revision)) {
            rowView.destroy({ children: true });
            return null;
          }
          return { row, rowView };
        }),
      );
      if (!this.active(revision)) {
        for (const item of created) item?.rowView.destroy({ children: true });
        return;
      }
      for (const item of created) {
        if (!item) continue;
        const { row, rowView } = item;
        this.viewLayouts.set(rowView, rowLayout);
        this.extras.push(rowView);
        content.addChild(rowView);
        if (!body)
          this.report("missing-history-body-binding", {
            uid: row.uid,
            paths: texts.map((t) => t.path),
          });
        rowView.position.set(
          Math.max(0, (contentRectWidth - width) / 2),
          y,
        );
        if (row.canSeek !== false)
          this.bind(rowView, cellRoot + "/ButtonGroup/MoveBtn", () =>
            this.emitAction("seek", row.uid),
          );
        if (row.voice)
          this.bind(rowView, cellRoot + "/ButtonGroup/VoiceBtn", () =>
            this.emitAction("voice", row.uid),
          );
        this.extraPlacements.push({
          view: rowView,
          root: cellRoot,
          size: { width, height },
          x: rowView.x,
          y,
        });
        y += rowStep;
      }
    }
    const s = this.makeScroll(
      view,
      root + "/ContentsGroup/Viewport",
      contentPath,
      y,
    );
    if (s) this.scrollTo(s, -Math.max(0, y - s.height));
  }
  private async showEpisodeCard(parentView:PrefabView,popupRoot:string,revision:number){
    const layout=this.options.data.layouts.episodeslot,model=this.model.episodeCard;
    if(!layout||!model){this.report('episode-card-data-missing',{layout:!!layout,model:!!model});return;}
    const path=popupRoot+'/ContentsGroup/SlotPos',slot=parentView.getNode(path),rect=parentView.getRect(path);
    if(!slot||!rect){this.report('episode-card-parent-missing',{path});return;}
    const root=this.rootPath(layout);
    const view=await PrefabView.create({...layout,runtimeLayout:true},this.manifest(),root,rect.width,rect.height);
    if(!this.active(revision)){view.destroy({children:true});return;}
    this.viewLayouts.set(view,layout);this.extras.push(view);slot.addChild(view);
    view.eventMode='none';view.interactiveChildren=false;
    await applyEpisodeCard(view,root,model);
    view.applySourceStrings();
    if(!this.active(revision))return;
    if(model.forceOpenedNoReward===undefined&&model.displayState===undefined)this.report('episode-card-account-state-unverified');
    this.extraPlacements.push({view,root,size:{width:rect.width,height:rect.height},x:0,y:0});
  }
  private async showChoices(layout: UILayout, revision: number) {
    const root = this.rootPath(layout),
      choices = this.model.choices ?? [];
    const height = 160,
      gap = 24,
      width = Math.min(this.options.width - 160, 1420);
    const cells=this.options.sourceLayout?branchCells(this.options.sourceLayout,this.options.width,this.options.height,choices.length):undefined;
    this.branchAnimation=new PrefabAnimation(animationDataFromLayout({...layout,animations:layout.animations as PrefabClip[]}));
    if(!cells)this.report("branch-runtime-layout-needs-calibration", {
      height,
      gap,
      width,
    });
    for (let i = 0; i < choices.length; i++) {
      const choice = choices[i],
        view = await PrefabView.create(
          { ...layout, runtimeLayout: true },
          this.manifest(),
          root,
          this.options.width,
          this.options.height,
        );
      if (!this.active(revision)) {
        view.destroy({ children: true });
        return;
      }
      this.viewLayouts.set(view, layout);
      this.extras.push(view);
      this.branchViews.push(view);
      this.addChild(view);
      const cell=cells?.[i];
      const x = cell?cell.x+cell.width/2:this.options.width / 2,
        y = cell?cell.y+cell.height/2:
          this.options.height / 2 +
          (i - (choices.length - 1) / 2) * (height + gap);
      view.batchUpdate(() => {
        view.setRect(root, {
          m_AnchorMin: { x: 0, y: 1 },
          m_AnchorMax: { x: 0, y: 1 },
          m_AnchoredPosition: { x, y: -y },
          m_SizeDelta: { x: cell?.width??width, y: cell?.height??height },
          m_Pivot: { x: 0.5, y: 0.5 },
        });
        view.setText(root + "/Text", choice.text);
        view.setActive(root + "/DialogueBranchSlotAutoTimeSlot", false);
      });
      this.bind(view, root, () => this.selectBranch(view,choice.slot));
      this.extraPlacements.push({ view, root, size: { width:cell?.width??width, height:cell?.height??height }, x, y });
      if(this.options.branchController){
        const animation=new BranchAnimator(this.options.branchController,layout);
        this.branchAnimators.push({view,animation,time:0});view.applyAnimation(animation.sample(0));
      }else this.report('branch-source-controller-pending');
    }
  }
  resize(width: number, height: number, screenHeight?:number) {
    const oldHeight = this.options.height;
    this.options.width = width;
    this.options.height = height;
    this.particles?.resize(width,height);
    if(screenHeight!==undefined)this.options.screenHeight=screenHeight;
    if(this.open){const layout=this.options.data.layouts[this.popupName];if(layout)this.drawDim(layout);}
    this.hitArea = new Rectangle(0, 0, width, height);
    this.current?.resize(width, height);
    for (const p of this.extraPlacements) {
      if (p.root === "DialogueBranchSlotNormal") {
        p.view.resize(width, height);
        p.view.setRect(p.root, {
          m_AnchoredPosition: {
            x: width / 2,
            y: -(height / 2 + p.y - oldHeight / 2),
          },
        });
        p.y = height / 2 + p.y - oldHeight / 2;
      } else if(p.root==='EpisodeSlot'){
        const rect=this.current?.getRect(this.rootPath(this.options.data.layouts[this.popupName])+'/ContentsGroup/SlotPos');
        p.view.resize(rect?.width??p.size.width,rect?.height??p.size.height);
      } else {
        p.view.resize(p.size.width, p.size.height);
        const contentWidth =
          this.current?.getRect(
            "PopupDialogueLog/ContentsGroup/Viewport/Content",
          )?.width ?? width;
        p.view.x = Math.max(0, (contentWidth - p.size.width) / 2);
      }
    }
    for (const s of this.scrolls) {
      const r = s.view.getRect(s.path);
      if (r) {
        s.width = r.width;
        s.height = r.height;
        s.mask
          .clear()
          .beginFill(0xffffff)
          .drawRect(0, 0, Math.max(0, r.width), Math.max(0, r.height))
          .endFill();
        this.scrollTo(s, s.offset);
      }
    }
  }
  tick(dt: number) {
    if (this.dead || !Number.isFinite(dt) || dt<0) return;
    this.particles?.tick(dt);
    if(!this.open)return;
    if(this.settingsPreview){
      const {view,path,clock}=this.settingsPreview,previous=clock.snapshot();clock.tick(dt);const next=clock.snapshot();
      if(next.text!==previous.text)view.setText(path,next.text);
      view.setTextReveal(path,next.visible);
    }
    if(this.scaleMotion){const {view,path,target,motion}=this.scaleMotion;motion.tick(dt);target.scale.set(motion.scale);if(motion.done){view.protectTransform(path,null);this.scaleMotion=undefined;}}
    if(this.slideMotion){const {view,path,target,motion}=this.slideMotion;motion.tick(dt);target.y=motion.y;if(motion.done){view.protectTransform(path,null);this.slideMotion=undefined;}}
    if(this.popupAnimator){const motion=this.popupAnimator;motion.time+=dt;motion.view.applyAnimation(motion.animation.sample(motion.time),motion.time);}
    for(const motion of this.branchAnimators){motion.time+=dt;motion.view.applyAnimation(motion.animation.sample(motion.time),motion.time);}
    let selectedSlot:number|undefined;
    if(this.branchSelection){
      const {motion,slot}=this.branchSelection;
      if(motion.tick(dt))selectedSlot=slot;
      this.branchViews.forEach((view,index)=>{if(!this.branchAnimators.length)view.applyAnimation(this.branchAnimation!.sample(motion.clip(index),motion.time),motion.time);view.alpha=motion.alpha;});
    }
    this.buttonBindings.tick(dt);
    this.current?.tick(dt);
    for (const view of this.extras) view.tick(dt);
    if(selectedSlot!==undefined)this.emitAction('choose',selectedSlot);
  }
  private selectBranch(view:PrefabView,slot:number){
    if(this.branchSelection||!this.branchAnimation)return;
    const selected=this.branchViews.indexOf(view);if(selected<0)return;
    this.interactiveChildren=false;
    const motion=new BranchSelection(selected);this.branchSelection={motion,slot};
    if(this.branchAnimators.length)this.branchAnimators.forEach((item,index)=>item.animation.trigger(index===selected,item.time));
    else this.branchViews.forEach((view,index)=>view.applyAnimation(this.branchAnimation!.sample(motion.clip(index),0),0));
  }
  getDiagnostics() {
    return [
      ...structuredClone(this.diagnostics),
      ...this.buttonBindings.getDiagnostics(),
      ...(this.particles?.getDiagnostics()??[]),
      ...this.branchAnimators.flatMap(m=>m.animation.getDiagnostics()),
      ...(this.current?.getDiagnostics() ?? []),
      ...this.extras.flatMap((v) => v.getDiagnostics()),
    ];
  }
  getNode(path: string) {
    return (
      this.current?.getNode(path) ??
      this.extras.map((v) => v.getNode(path)).find(Boolean)
    );
  }
  close() {
    ++this.revision;
    if(this.open)this.popupSound('close');
    this.soundLayout=undefined;
    if(this.scaleMotion){this.scaleMotion.view.protectTransform(this.scaleMotion.path,null);this.scaleMotion.motion.cancel();this.scaleMotion=undefined;}
    if(this.slideMotion){this.slideMotion.view.protectTransform(this.slideMotion.path,null);this.slideMotion.motion.cancel();this.slideMotion=undefined;}
    this.popupAnimator=undefined;
    this.settingsPreview=undefined;
    this.branchViews=[];this.branchSelection=undefined;this.branchAnimation=undefined;this.branchAnimators=[];this.interactiveChildren=true;
    this.open = false;
    this.dim.clear();this.dim.visible=false;
    this.visible = false;
    this.particles?.hide();
    this.drag = undefined;
    this.backgroundPress.clear();
    this.scrolls = [];
    this.extraPlacements = [];
    this.buttonBindings.clear();
    this.current?.destroy({ children: true });
    this.current = undefined;
    for (const view of this.extras) view.destroy({ children: true });
    this.extras = [];
  }
  private popupSound(phase:'open'|'close'){
    const key=this.soundLayout&&resolvePopupSound(this.soundLayout,phase);
    if(key)try{this.options.onSound?.({key,phase,buttonId:this.popupName});}
    catch(error){this.report('popup-sound-callback-failed',{phase,message:String(error)});}
  }
  private drawDim(layout:UILayout){
    const color=resolvePopupDim(layout,this.options.chrome);this.dim.clear();this.dim.visible=!!color;
    if(color){const rgb=(Math.round(color.r*255)<<16)|(Math.round(color.g*255)<<8)|Math.round(color.b*255);this.dim.beginFill(rgb,color.a).drawRect(0,0,this.options.width,this.options.height).endFill();}
    else if(layout.components?.some(c=>c.className.startsWith('PopupDialogue')&&c.data.UseDim)&&!this.options.chrome)this.report('popup-dim-source-missing');
  }
  override destroy(options?: boolean | IDestroyOptions) {
    if (this.dead) return;
    this.dead = true;
    this.close();
    this.buttonBindings.destroy();
    this.dim.destroy();
    this.particles?.destroy({children:true});
    this.removeAllListeners();
    super.destroy(options);
  }
}
