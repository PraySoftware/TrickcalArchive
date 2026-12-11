export interface MoviePort extends EventTarget {
 src:string;currentTime:number;readonly duration:number;volume:number;loop:boolean;preload:string;playsInline:boolean;
 play():Promise<void>;pause():void;load():void;removeAttribute(name:string):void;
}
export interface MovieRequest {key:string;url:string;epoch:number;sender?:number;discontinuous?:boolean}
export interface MovieOptions {
 createVideo?:()=>MoviePort;
 transition?:(type:3|4,signal:AbortSignal)=>Promise<void>;
 onVideo?:(video:MoviePort|null)=>void;
 onComplete?:(epoch:number)=>void;
 onError?:(error:unknown,epoch:number)=>void;
}
export class DialogueMovie {
 private options:MovieOptions;
 private revision=0;
 private controller=new AbortController();
 private request:MovieRequest|null=null;
 private media:MoviePort|null=null;
 private status:'idle'|'entering'|'loading'|'playing'|'blocked'|'leaving'|'complete'|'error'='idle';
 private remaining:number|null=null;
 private hasStarted=false;
 private paused=false;
 private volume=1;
 private showUI=true;
 private detach?:()=>void;
 private skipSerial=0;
 private pendingSkip:number|null=null;
 private monitorTime:number|undefined;
 constructor(options:MovieOptions={}){this.options=options;}
 get phase(){return this.status;}
 get video(){return this.media;}
 get uiVisible(){return this.showUI;}
 get isEndEffect(){return this.status==='idle'||this.status==='complete';}
 /** Native same CGType/key/Sender rows retain playback. Seek explicitly invalidates it. */
 async start(request:MovieRequest){
  if(!request.discontinuous&&this.request?.key===request.key&&this.request.url===request.url&&this.request.sender===request.sender){
   this.request={...request};this.pendingSkip=null;return;
  }
  this.clear();this.request={...request};this.showUI=true;this.status='entering';
  const revision=this.revision;
  try{
   await this.transition(4);
   if(this.revision!==revision)return;
   const video=this.options.createVideo?.()??document.createElement('video');
   this.media=video;this.status='loading';video.loop=false;video.preload='auto';video.playsInline=true;video.volume=this.volume;
   const playing=()=>{
    if(this.revision!==revision||this.status==='error'||this.status==='leaving'||this.paused)return;
    this.status='playing';
    if(!this.hasStarted){this.hasStarted=true;this.options.onVideo?.(video);}
    if(this.remaining===null&&Number.isFinite(video.duration)&&video.duration>=0)this.remaining=video.duration;
   };
   const metadata=()=>{if(this.monitorTime!==undefined)this.applyMonitorTime();else if(this.hasStarted)playing();};
   const error=()=>{if(this.revision===revision)this.fail(new Error('Movie media failed: '+request.key));};
   video.addEventListener('playing',playing);video.addEventListener('loadedmetadata',metadata);video.addEventListener('error',error);
   this.detach=()=>{video.removeEventListener('playing',playing);video.removeEventListener('loadedmetadata',metadata);video.removeEventListener('error',error);};
   video.src=request.url;video.currentTime=0;video.load();
   if(!this.paused)void this.resume();
   await this.transition(3);
  }catch(error){if(this.revision===revision)this.fail(error);}
 }
 /** Native normal movie waits clip length after Play; browser ended is not its event gate. */
 tick(dt:number){
  if(this.status!=='playing'||this.paused||this.remaining===null||!Number.isFinite(dt)||dt<0)return;
  this.remaining-=dt;if(this.remaining<=1e-12)void this.finish();
 }
 /** DialogueCgLayerBase.Complete 0x7979ccc is deliberately empty. */
 complete(){}
 /** Native OnClickSkip opens a confirmation popup; obtaining a token never skips. */
 requestSkip():number|null{
  if(this.isEndEffect||this.status==='leaving'||this.pendingSkip!==null)return null;
  return this.pendingSkip=++this.skipSerial;
 }
 resolveSkip(token:number,accepted:boolean){
  if(this.pendingSkip!==token)return;this.pendingSkip=null;if(accepted)void this.finish();
 }
 setUIVisible(value:boolean){this.showUI=value;}
 seekMonitor(time:number){this.monitorTime=Math.max(0,time);this.applyMonitorTime();}
 private applyMonitorTime(){
  const video=this.media;
  if(this.monitorTime===undefined||!video||!Number.isFinite(video.duration)||video.duration<=0)return;
  const time=Math.min(this.monitorTime,Math.max(0,video.duration-.001));
  video.currentTime=time;this.remaining=video.duration-time;
  if(!this.hasStarted){this.hasStarted=true;this.options.onVideo?.(video);}
 }
 setVolume(value:number){if(!Number.isFinite(value))return;this.volume=Math.max(0,Math.min(1,value));if(this.media)this.media.volume=this.volume;}
 setPaused(value:boolean){
  if(this.paused===value)return;this.paused=value;
  if(value)this.media?.pause();else if(!this.isEndEffect&&this.status!=='error'&&this.status!=='leaving')void this.resume();
 }
 async resume(){
  const video=this.media,revision=this.revision;if(!video||this.paused||this.isEndEffect||this.status==='leaving'||this.status==='error')return;
  try{await video.play();}catch(error){
   if(this.revision!==revision)return;
   if((error as {name?:string})?.name==='NotAllowedError')this.status='blocked';
   else if((error as {name?:string})?.name!=='AbortError')this.fail(error);
  }
 }
 private transition(type:3|4){return this.options.transition?.(type,this.controller.signal)??Promise.resolve();}
 private releaseVideo(){
  this.detach?.();this.detach=undefined;this.options.onVideo?.(null);
  const video=this.media;this.media=null;
  if(video){video.pause();video.removeAttribute('src');video.load();}
 }
 private fail(error:unknown){
  this.status='error';this.remaining=null;this.pendingSkip=null;this.releaseVideo();this.options.onError?.(error,this.request?.epoch??0);
 }
 private async finish(){
  if(this.isEndEffect||this.status==='leaving')return;
  this.status='leaving';this.pendingSkip=null;this.remaining=null;
  const revision=this.revision;
  try{
   await this.transition(4);if(this.revision!==revision)return;
   this.releaseVideo();this.status='complete';this.options.onComplete?.(this.request!.epoch);
  }catch(error){if(this.revision===revision)this.fail(error);}
 }
 clear(){
  this.revision++;this.controller.abort();this.controller=new AbortController();this.pendingSkip=null;this.remaining=null;this.hasStarted=false;this.monitorTime=undefined;
  this.releaseVideo();this.request=null;this.status='idle';
 }
}
