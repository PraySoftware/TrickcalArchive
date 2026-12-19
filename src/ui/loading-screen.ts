import {Assets,Container,Sprite,Texture,Rectangle,type Application} from 'pixi.js';
import {useAtlasDimensions} from '../actors/atlas-size.ts';
import {Spine} from '@esotericsoftware/spine-pixi';
import {PrefabView,type UILayout,type UISprite} from './prefab.ts';
import {PrefabAnimation,animationDataFromLayout,type PrefabClip} from '../render/prefab-animation.ts';
import {canvasViewport} from '../render/scene-layout.ts';
import type {TmpFontFile} from '../render/tmp-text.ts';
import {languageFontFallback,type TextLanguage} from '../engine/languages.ts';
import {LoadingMotion} from './loading-motion.ts';
import {selectLoadingHero,loadingAnimationName,applyLoadingSkin,type LoadingHero} from './loading-heroes.ts';

export interface LoadingScreenData {
 layout:UILayout&{animations:PrefabClip[]};ui:Record<string,UISprite>;fonts:TmpFontFile;
 heroes:LoadingHero[];
 source:{displayScale:number};
}
export type LoadingPhase='configuration'|'inventory'|'resources'|'scene'|'complete'|'error';
const labels={
 'zh-CN':{configuration:'读取回放配置',inventory:'整理资源清单',resources:'加载资源文件',scene:'构建回放画面',complete:'加载完成',error:'加载失败',retry:'重试'},
 'zh-TW':{configuration:'讀取回放設定',inventory:'整理資源清單',resources:'載入資源檔案',scene:'建立回放畫面',complete:'載入完成',error:'載入失敗',retry:'重試'},
 en:{configuration:'Reading playback settings',inventory:'Collecting required files',resources:'Loading resources',scene:'Preparing the scene',complete:'Ready',error:'Loading failed',retry:'Retry'},
 ja:{configuration:'再生設定を読み込み中',inventory:'必要なファイルを確認中',resources:'リソースを読み込み中',scene:'画面を準備中',complete:'読み込み完了',error:'読み込み失敗',retry:'再試行'},
};
const ROOT='Transition',HERO=ROOT+'/Loading/LoadingHero',MASK=HERO+'/Mask',FILL=ROOT+'/ProgressInfo/Slider/Fill Area/Fill';
/** Native Transition source layout, curves and ordinary random standing pool. */
export class LoadingScreen {
 readonly root=new Container();private view?:PrefabView;private spine?:Spine;private animation?:PrefabAnimation;
 private motion=new LoadingMotion();private resolveFinish?:()=>void;private mask?:Sprite;
 private footer:HTMLDivElement;private phaseLabel:HTMLDivElement;private fileLabel:HTMLDivElement;private retry:HTMLButtonElement;
 private data?:LoadingScreenData;private locale:TextLanguage='zh-CN';private value=0;private phase:LoadingPhase='configuration';private current:string[]=[];
 private hero?:LoadingHero;
 private phaseAnimations?:{loading:string;complete:string};
 private drawnValue=-1;private drawnPercent=-1;
 private bgTime=0;private bgIcons:{node:Container;base:number;animated:boolean}[]=[];private bgPosition={x:0,y:0};private bgOrigin?:{x:number;y:number};
 private bgDirection=Math.random()*Math.PI*2;private bgSpeed=200+Math.random()*300;private bgAccelerating=Math.random()<.5;
 constructor(private app:Application,host:HTMLElement,onRetry:()=>void){
  this.root.name='native-stage-loading';this.root.eventMode='static';this.root.interactiveChildren=false;
  // Consume every pointer sequence while files are being prepared.
  for(const event of ['pointerdown','pointerup','pointertap'] as const)this.root.on(event,e=>e.stopImmediatePropagation());
  this.app.stage.addChild(this.root);
  this.footer=document.createElement('div');this.footer.className='loading-files';this.footer.setAttribute('role','status');
  this.phaseLabel=document.createElement('div');this.phaseLabel.className='loading-phase';this.phaseLabel.setAttribute('role','progressbar');this.phaseLabel.setAttribute('aria-valuemin','0');this.phaseLabel.setAttribute('aria-valuemax','100');
  this.fileLabel=document.createElement('div');this.fileLabel.className='loading-current-files';
  this.retry=document.createElement('button');this.retry.type='button';this.retry.hidden=true;this.retry.onclick=onRetry;
  this.footer.append(this.phaseLabel,this.fileLabel,this.retry);host.append(this.footer);this.update(0,'configuration');
 }
 async load(data:LoadingScreenData){
  this.view?.destroy({children:true});this.view=undefined;this.spine=undefined;this.mask=undefined;this.bgIcons=[];this.bgOrigin=undefined;
  this.data=data;data.fonts.fallbackOrder=languageFontFallback(this.locale);
  const viewport=canvasViewport(this.app.screen.width,this.app.screen.height);
  this.view=await PrefabView.create(data.layout,{ui:data.ui,tmpFonts:data.fonts},ROOT,viewport.width,viewport.height);this.root.addChild(this.view);
  this.animation=new PrefabAnimation(animationDataFromLayout(data.layout));
  for(const p of [ROOT+'/LoadingBackground',ROOT+'/Loading',ROOT+'/ProgressInfo'])this.view.getNode(p)!.visible=true;
  for(const p of [HERO+'/Border_Default',MASK+'/Default'])this.view.setActive(p,true);
  for(const p of [HERO+'/Border_SoloEnd',MASK+'/SoloEnd',ROOT+'/Loading/HeroName/SoloEnd_Deco'])this.view.setActive(p,false);
  const bg=data.layout.components?.find(c=>c.className==='MoveBG')?.data.BGProperties[0];
  if(bg)this.view.setGraphicColor(ROOT+'/LoadingBackground/BackImage',bg.BaseColor);
  const circle={r:233/255,g:1,b:173/255,a:1};
  this.view.setGraphicColor(MASK+'/Default',circle);this.view.setGraphicColor(HERO+'/Border_Default',circle);
  const tasks:Promise<void>[]=[];
  for(const n of data.layout.nodes.filter(n=>n.path.includes('/BackImage/')&&/\/Image0[1-4]$/.test(n.path))){
   const index=Number(n.path.at(-1))-1,corner=['LT','RT','LB','RB'][index],meta=Object.entries(data.ui).find(([,s])=>s.name===bg?.[corner+'_ImgaeName']);
   if(meta){tasks.push(this.view.setSprite(n.path,meta[0]).then(()=>{this.view!.setRect(n.path,{m_SizeDelta:{x:meta[1].width,y:meta[1].height}});this.view!.setGraphicColor(n.path,bg[corner+'_ImageColor']);}));const node=this.view.getNode(n.path)!;this.bgIcons.push({node,base:node.rotation,animated:bg[corner+'_AniType']===3});}
  }
  await Promise.all(tasks);
  const missing=this.view.getDiagnostics().find(d=>/failed|missing/.test(d.kind));if(missing)throw Error('Loading screen resource: '+JSON.stringify(missing));
  const holder=this.view.getNode(MASK+'/Spine')!;
  const maskImage=data.layout.images.find(i=>i.path===MASK)!,texture=await Assets.load<Texture>(data.ui[maskImage.spriteKey].url);
  this.mask=new Sprite(texture);this.view.getNode(MASK)!.addChild(this.mask);holder.mask=this.mask;
  await this.randomizeHero();
  this.relocalize(this.locale);this.resize();this.update(this.value,this.phase,this.current);this.sample();
 }
 async randomizeHero(uid=0){
  if(!this.data||!this.view)return;
  const hero=selectLoadingHero(this.data.heroes,uid),{skeletonUrl,atlasUrl}=hero.actor;
  this.update(this.value,'configuration',[skeletonUrl]);await Assets.load([skeletonUrl,atlasUrl]);
  useAtlasDimensions(Assets.get(atlasUrl));
  const spine=Spine.from(skeletonUrl,atlasUrl,{autoUpdate:false});
  applyLoadingSkin(spine.skeleton,hero);
  const animations=spine.skeleton.data.animations;
  const phases={loading:loadingAnimationName(hero.loadingAnimation,animations),complete:loadingAnimationName(hero.completeAnimation,animations)};
  const holder=this.view.getNode(MASK+'/Spine')!,rect=this.view.getRect(MASK+'/Spine')!;
  // The source RectTransform already carries displayScale=2; each hero supplies its own offset.
  this.view.setRect(MASK+'/Spine',{m_AnchoredPosition:{x:hero.position[0],y:hero.position[1]}});
  spine.position.set(rect.width/2,rect.height/2);this.spine?.destroy({children:true,texture:false,baseTexture:false});holder.addChild(spine);
  this.spine=spine;this.hero=hero;this.phaseAnimations=phases;spine.state.setAnimation(0,phases.loading,true);spine.update(0);this.relocalize(this.locale);
 }
 begin(locale:TextLanguage){this.resolveFinish?.();this.resolveFinish=undefined;this.motion=new LoadingMotion();this.value=0;this.root.visible=true;this.footer.hidden=false;this.retry.hidden=true;this.relocalize(locale);this.app.stage.addChild(this.root);if(this.spine)this.spine.state.setAnimation(0,this.phaseAnimations!.loading,true);this.update(0,'configuration');this.sample();}
 relocalize(locale:TextLanguage){this.locale=locale;if(this.data&&this.view&&this.hero){this.data.fonts.fallbackOrder=languageFontFallback(locale);const s=this.hero.locales[locale];this.view.setText(ROOT+'/Loading/HeroName/Text',s.name);this.view.setText(ROOT+'/Loading/HeroTitle/Text',s.title);
  // Native TextBox/Text has m_parseCtrlCharacters=1. These system strings contain escaped line breaks.
  this.view.setText(ROOT+'/Loading/TextBox/Text',s.quote.replace(/\\r\\n|\\n|\\r/g,'\n'));}this.paintStatus();}
 update(value:number,phase:LoadingPhase,files:string[]=[],_completed?:number,_total?:number){this.value=Math.max(this.value,Math.max(0,Math.min(1,value)));this.phase=phase;this.current=files;this.paintStatus();}
 private paintStatus(){
  const phase=labels[this.locale][this.phase];this.phaseLabel.textContent=phase;this.phaseLabel.setAttribute('aria-valuenow',String(Math.floor(this.value*100)));this.phaseLabel.setAttribute('aria-valuetext',`${phase} ${Math.floor(this.value*100)}%`);
  const current=this.current.at(-1)??'',path=current.match(/(?:https?:\/\/|\/(?:data|media)\/)[^\s"'<>]+/)?.[0]??current;
  let name=(path.split(/[\\/]/).at(-1)??'').split(/[?#]/)[0].replace(/[.:,;)]+$/,'');try{name=decodeURIComponent(name);}catch{/* Retain a malformed filename without exposing the parent path. */}
  this.fileLabel.textContent=name;this.fileLabel.title=name;this.retry.textContent=labels[this.locale].retry;
 }
 fail(error:unknown){this.phase='error';this.current=[error instanceof Error?error.message:String(error)];this.retry.hidden=false;this.paintStatus();}
 dismiss(){this.root.visible=false;this.footer.hidden=true;const done=this.resolveFinish;this.resolveFinish=undefined;done?.();}
 finish(){this.update(1,'complete');this.motion.ready();if(this.spine)this.spine.state.setAnimation(0,this.phaseAnimations!.complete,true);return new Promise<void>(resolve=>{this.resolveFinish=resolve;});}
 private sample(){if(!this.animation||!this.view)return;const name=this.motion.state==='entry'?'TransitionEntryAnim':this.motion.state==='loading'?'TransitionLoadingAnim':'TransitionCompleteAnim';this.view.applyAnimation(this.animation.sample(name,this.motion.time),this.bgTime);
  if(this.drawnValue!==this.value){this.view.setRect(FILL,{m_AnchorMax:{x:this.value,y:1}});this.drawnValue=this.value;}
  const percent=Math.floor(this.value*100);if(percent!==this.drawnPercent){this.view.setText(ROOT+'/ProgressInfo/Slider/Percent Text (TMP)',percent+'%');this.drawnPercent=percent;}
 }
 tick(dt:number){if(!this.root.visible)return;this.bgTime+=dt;this.motion.tick(dt);this.sample();this.spine?.update(dt);
  const bg=this.view?.getNode(ROOT+'/LoadingBackground/BackImage');if(bg){
   this.bgOrigin??={x:bg.x,y:bg.y};this.bgDirection+=dt*5*Math.PI/180;
   this.bgSpeed+=dt*30*(this.bgAccelerating?1:-1);
   if(this.bgSpeed>=500){this.bgSpeed=500;this.bgAccelerating=false;}else if(this.bgSpeed<=200){this.bgSpeed=200;this.bgAccelerating=true;}
   this.bgPosition.x+=Math.cos(this.bgDirection)*this.bgSpeed*dt;this.bgPosition.y+=Math.sin(this.bgDirection)*this.bgSpeed*dt;
   for(const axis of ['x','y'] as const){if(this.bgPosition[axis]>500)this.bgPosition[axis]-=1000;else if(this.bgPosition[axis]<-500)this.bgPosition[axis]+=1000;}
   bg.position.set(this.bgOrigin.x+this.bgPosition.x,this.bgOrigin.y-this.bgPosition.y);
  }
  for(const i of this.bgIcons)if(i.animated)i.node.rotation=i.base+(Math.floor(this.bgTime/.5)%2?Math.PI/12:-Math.PI/12);
  if(this.motion.state==='done'&&this.resolveFinish){const done=this.resolveFinish;this.resolveFinish=undefined;this.root.visible=false;this.footer.hidden=true;done();}
 }
 resize(){const v=canvasViewport(this.app.screen.width,this.app.screen.height);this.root.scale.set(v.scale);this.root.hitArea=new Rectangle(0,0,v.width,v.height);this.view?.resize(v.width,v.height);this.bgOrigin=undefined;if(this.mask&&this.view){const r=this.view.getRect(MASK)!;this.mask.width=r.width;this.mask.height=r.height;}
  const percent=this.view?.getNode(ROOT+'/ProgressInfo/Slider/Percent Text (TMP)')?.getBounds();this.footer.style.bottom=Math.max(v.scale*80+8,percent?this.app.screen.height-percent.y+8:0)+'px';
 }
 geometry(){
  const fill=this.view?.getNode(FILL)?.getBounds(),parent=FILL.slice(0,FILL.lastIndexOf('/')),track=this.view?.getNode(parent),rect=this.view?.getRect(parent),percent=this.view?.getNode(ROOT+'/ProgressInfo/Slider/Percent Text (TMP)')?.getBounds();
  const left=track?.toGlobal({x:0,y:0}),right=track&&rect?track.toGlobal({x:rect.width,y:0}):undefined;
  return {fill,trackWidth:left&&right?right.x-left.x:undefined,trackLeft:left?.x,percent,footer:this.footer.getBoundingClientRect().toJSON()};
 }
 snapshot(){return{visible:this.root.visible,phase:this.phase,progress:this.value,files:[...this.current],state:this.motion.state,heroUid:this.hero?.uid,heroCount:this.data?.heroes.length,animations:this.phaseAnimations,diagnostics:this.view?.getDiagnostics()??[]};}
}
