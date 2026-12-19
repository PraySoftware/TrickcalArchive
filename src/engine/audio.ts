import {preparedAudioBlob,preparedAudioBytes,preparedAudioURL} from './prepared-media.ts';
export interface AudioPort extends EventTarget {
  src:string;volume:number;loop:boolean;currentTime:number;duration:number;
  sourceKey?:string;sourceUrl?:string;
  readonly paused?:boolean;readonly ended?:boolean;
  readonly readyState?:number;
  play():Promise<void>;pause():void;
}
export interface SfxAudioBufferLike {
  readonly duration:number;
  readonly sampleRate?:number;
  readonly numberOfChannels?:number;
  getChannelData?(channel:number):Float32Array;
}
export interface SfxGainNodeLike { gain:{value:number}; connect(dest:unknown):void; disconnect():void; }
export interface SfxBufferSourceLike {
  buffer:SfxAudioBufferLike|null; loop:boolean; loopStart?:number; loopEnd?:number; onended:(()=>void)|null;
  connect(dest:unknown):void; disconnect():void;
  start(when?:number,offset?:number):void; stop():void;
}
export interface SfxAudioContextLike {
  readonly state:string; readonly currentTime:number; readonly destination:unknown;
  onstatechange?:(()=>void)|null;
  addEventListener?(type:string,listener:()=>void):void;
  resume():Promise<void>;
  decodeAudioData(data:ArrayBuffer):Promise<SfxAudioBufferLike>;
  createBufferSource():SfxBufferSourceLike;
  createGain():SfxGainNodeLike;
}
/** Trim MP3 encoder priming/padding silence (capped conservatively) for gapless WebAudio BGM loops. */
export function detectGaplessLoopBounds(buffer:SfxAudioBufferLike):{start:number;end:number}{
  const duration=buffer.duration;
  if(!Number.isFinite(duration)||duration<=0)return {start:0,end:0};
  const sr=buffer.sampleRate,channels=buffer.numberOfChannels;
  if(!sr||!channels||typeof buffer.getChannelData!=='function')return {start:0,end:duration};
  const arrays:Float32Array[]=[];
  for(let c=0;c<channels;c++)arrays.push(buffer.getChannelData(c));
  const len=arrays[0]?.length??0;
  if(!len)return {start:0,end:duration};
  const threshold=1e-4;
  const maxLead=Math.min(Math.floor(sr*0.08),Math.floor(len/4));
  const maxTrail=Math.min(Math.floor(sr*0.12),Math.floor(len/4));
  let first=0;
  for(let i=0;i<maxLead;i++){
    let audible=false;
    for(let c=0;c<arrays.length;c++)if(Math.abs(arrays[c][i])>=threshold){audible=true;break;}
    if(audible){first=i;break;}
  }
  let last=len-1;
  for(let i=len-1;i>=len-maxTrail;i--){
    let audible=false;
    for(let c=0;c<arrays.length;c++)if(Math.abs(arrays[c][i])>=threshold){audible=true;break;}
    if(audible){last=i;break;}
  }
  const start=first/sr,end=(last+1)/sr;
  return end-start>0.05?{start,end}:{start:0,end:duration};
}
/** Decodes each SFX/BGM clip once into an AudioBuffer for zero-fetch polyphonic SFX and gapless BGM loops. */
export class WebAudioSfxPool {
  private ctx:SfxAudioContextLike|null=null;
  private decoded=new Map<string,SfxAudioBufferLike>();
  private loopBounds=new WeakMap<SfxAudioBufferLike,{start:number;end:number}>();
  private decoding=new Map<string,Promise<SfxAudioBufferLike>>();
  private activePorts=new Set<WebAudioSfxPort>();
  private interrupted=false;
  private createContext:()=>SfxAudioContextLike|null;
  private fetchBytes?:(url:string)=>Promise<ArrayBuffer>;
  constructor(createContext:()=>SfxAudioContextLike|null,fetchBytes?:(url:string)=>Promise<ArrayBuffer>){
    this.createContext=createContext;this.fetchBytes=fetchBytes;
  }
  context():SfxAudioContextLike|null{
    if(!this.ctx){
      this.ctx=this.createContext();
      if(this.ctx){
        const onState=()=>{
          const state=this.ctx?.state;
          if(state==='suspended'||state==='interrupted')this.interrupted=true;
          else if(state==='running'&&this.interrupted){
            this.interrupted=false;
            for(const port of this.activePorts)if(port.loop)void port.recover(true);
          }
        };
        if(typeof this.ctx.addEventListener==='function')this.ctx.addEventListener('statechange',onState);
        else this.ctx.onstatechange=onState;
      }
    }
    return this.ctx;
  }
  unlock(){
    const ctx=this.context();
    if(ctx&&(ctx.state==='suspended'||ctx.state==='interrupted'))void ctx.resume().catch(()=>{});
  }
  async recover(forceRestartLoop=false){
    const ctx=this.context();
    if(!ctx)return;
    const wasStopped=this.interrupted||ctx.state==='suspended'||ctx.state==='interrupted';
    if(ctx.state==='suspended'||ctx.state==='interrupted'){
      try{await ctx.resume();}catch{return;}
    }
    this.interrupted=false;
    if(wasStopped||forceRestartLoop){
      for(const port of [...this.activePorts])if(port.loop)void port.recover(true);
    }
  }
  registerPort(port:WebAudioSfxPort){this.activePorts.add(port);}
  unregisterPort(port:WebAudioSfxPort){this.activePorts.delete(port);}
  getLoopBounds(buffer:SfxAudioBufferLike){
    let bounds=this.loopBounds.get(buffer);
    if(!bounds){bounds=detectGaplessLoopBounds(buffer);this.loopBounds.set(buffer,bounds);}
    return bounds;
  }
  getCached(url:string){return this.decoded.get(url);}
  decode(url:string):Promise<SfxAudioBufferLike>{
    const hit=this.decoded.get(url);if(hit)return Promise.resolve(hit);
    const pending=this.decoding.get(url);if(pending)return pending;
    const ctx=this.context();if(!ctx)return Promise.reject(new Error('AudioContext unavailable'));
    const task=(async()=>{
      const bytes=await this.loadBytes(url);
      const buffer=await ctx.decodeAudioData(bytes);
      this.decoded.set(url,buffer);
      return buffer;
    })();
    this.decoding.set(url,task);
    void task.catch(()=>{if(this.decoding.get(url)===task)this.decoding.delete(url);});
    return task;
  }
  private async loadBytes(url:string):Promise<ArrayBuffer>{
    const cached=preparedAudioBytes(url);if(cached)return cached.slice(0);
    const blob=preparedAudioBlob(url);if(blob)return blob.arrayBuffer();
    if(this.fetchBytes)return this.fetchBytes(url);
    const response=await fetch(url);if(!response.ok)throw new Error('HTTP '+response.status);
    return response.arrayBuffer();
  }
  createPort(url:string):AudioPort{return new WebAudioSfxPort(this,url);}
}
class WebAudioSfxPort extends EventTarget implements AudioPort {
  src:string;
  private _volume=1;
  loop=false;
  private _currentTime=0;
  duration=0;
  paused=true;
  ended=false;
  readyState=0;
  private source:SfxBufferSourceLike|null=null;
  private gainNode:SfxGainNodeLike|null=null;
  private startedAt=0;
  private offset=0;
  private loopStart=0;
  private loopEnd=0;
  private playToken=0;
  private pool:WebAudioSfxPool;
  constructor(pool:WebAudioSfxPool,url:string){super();this.pool=pool;this.src=url;}
  get currentTime(){
    const ctx=this.pool.context();
    if(!this.paused&&this.source&&ctx){
      const elapsed=Math.max(0,ctx.currentTime-this.startedAt);
      if(this.loop&&this.loopEnd>this.loopStart){
        const span=this.loopEnd-this.loopStart;
        return this.loopStart+((Math.max(0,this.offset-this.loopStart)+elapsed)%span);
      }
      return Math.min(this.duration||Infinity,this.offset+elapsed);
    }
    return this._currentTime;
  }
  set currentTime(seconds:number){this.offset=this._currentTime=Math.max(0,seconds);}
  seekPaused(seconds:number){this.offset=this._currentTime=Math.max(0,seconds);}
  get volume(){return this._volume;}
  set volume(value:number){this._volume=value;if(this.gainNode)this.gainNode.gain.value=value;}
  private detach(){
    if(this.source){const s=this.source;this.source=null;s.onended=null;try{s.stop();}catch{/* already stopped */}try{s.disconnect();}catch{/* ignore */}}
    if(this.gainNode){try{this.gainNode.disconnect();}catch{/* ignore */}this.gainNode=null;}
  }
  private startBuffer(ctx:SfxAudioContextLike,buffer:SfxAudioBufferLike,token:number){
    if(token!==this.playToken||this.paused||this.ended)return;
    this.duration=buffer.duration;this.readyState=4;
    if(!this.loop&&this.offset>=buffer.duration){
      this.ended=true;this.paused=true;this._currentTime=buffer.duration;this.pool.unregisterPort(this);this.dispatchEvent(new Event('ended'));return;
    }
    this.detach();
    const source=ctx.createBufferSource();
    const gain=ctx.createGain();
    source.buffer=buffer;source.loop=this.loop;
    let startOffset=this.offset;
    if(this.loop){
      const bounds=this.pool.getLoopBounds(buffer);
      this.loopStart=bounds.start;this.loopEnd=bounds.end;
      source.loopStart=bounds.start;source.loopEnd=bounds.end;
      const span=bounds.end-bounds.start;
      startOffset=span>0?bounds.start+(Math.max(0,this.offset-bounds.start)%span):bounds.start;
      this.offset=this._currentTime=startOffset;
    }
    gain.gain.value=this._volume;
    source.connect(gain);gain.connect(ctx.destination);
    this.source=source;this.gainNode=gain;this.startedAt=ctx.currentTime;
    this.pool.registerPort(this);
    source.onended=()=>{
      if(this.source!==source)return;
      this.source=null;
      try{gain.disconnect();}catch{/* ignore */}
      if(this.gainNode===gain)this.gainNode=null;
      if(!this.paused&&!this.ended&&!this.loop){
        this.ended=true;this.paused=true;this._currentTime=this.duration;
        this.pool.unregisterPort(this);
        this.dispatchEvent(new Event('ended'));
      }
    };
    source.start(0,startOffset);
  }
  async recover(forceRestart=false){
    if(this.paused||this.ended)return;
    const ctx=this.pool.context();
    if(!ctx)return;
    if(ctx.state==='suspended'||ctx.state==='interrupted'){
      try{await ctx.resume();}catch{return;}
    }
    if(this.paused||this.ended)return;
    if(forceRestart||!this.source){
      this.offset=this._currentTime=this.currentTime;
      const token=++this.playToken;
      const cached=this.pool.getCached(this.src);
      const buffer=cached??await this.pool.decode(this.src).catch(()=>null);
      if(!buffer||token!==this.playToken||this.paused||this.ended)return;
      this.startBuffer(ctx,buffer,token);
    }
  }
  play():Promise<void>{
    if(this.ended)return Promise.resolve();
    const ctx=this.pool.context();
    if(!ctx)return Promise.reject(new Error('AudioContext unavailable'));
    this.paused=false;
    const token=++this.playToken;
    const cached=this.pool.getCached(this.src);
    if(cached&&ctx.state==='running'){
      this.startBuffer(ctx,cached,token);
      return Promise.resolve();
    }
    return (async()=>{
      const buffer=cached??await this.pool.decode(this.src);
      if(token!==this.playToken||this.paused||this.ended)return;
      if(ctx.state==='suspended'||ctx.state==='interrupted')await ctx.resume();
      this.startBuffer(ctx,buffer,token);
    })();
  }
  pause(){
    this.playToken++;
    if(!this.paused&&this.source){
      this.offset=this._currentTime=this.currentTime;
    }
    this.paused=true;
    this.pool.unregisterPort(this);
    this.detach();
  }
}
let sharedSfxPool:WebAudioSfxPool|null|undefined;
function defaultWebAudioSfxPool():WebAudioSfxPool|null{
  if(sharedSfxPool!==undefined)return sharedSfxPool;
  const Ctor=(globalThis as {AudioContext?:new()=>SfxAudioContextLike;webkitAudioContext?:new()=>SfxAudioContextLike}).AudioContext
    ??(globalThis as {webkitAudioContext?:new()=>SfxAudioContextLike}).webkitAudioContext;
  sharedSfxPool=Ctor?new WebAudioSfxPool(()=>new Ctor()):null;
  return sharedSfxPool;
}
type Pending={remaining:number;run:()=>void};
export const VOICE_INTERRUPTED_EVENT='voice-interrupted';
export class AudioDirector {
  private sources:Record<string,string>;
  private voiceSources?:Record<string,string>;
  private voiceFallback?:Record<string,string>;
  private factory:()=>AudioPort;
  private sfxPool:WebAudioSfxPool|null;
  private bgm:AudioPort|null=null;
  private bgmName='';
  private musicFade?:{from:number;to:number;duration:number;elapsed:number};
  private voice:AudioPort|null=null;
  private reaction:AudioPort|null=null;
  private effects:AudioPort[]=[];
  private pending:Pending[]=[];
  private generation=0;
  private volumes={bgm:.25,voice:.5,sfx:.5};
  private gains=new WeakMap<AudioPort,{channel:'bgm'|'voice'|'sfx';gain:number}>();
  private finished=new WeakSet<AudioPort>();
  private resumeSounds=new Set<AudioPort>();
  private blocked=new Set<AudioPort>();
  private active=new Set<AudioPort>();
  private suspended=false;
  private monitorOffsets=new WeakMap<AudioPort,number>();
  private effectStarts=new WeakMap<AudioPort,number>();
  readonly diagnostics:string[]=[];
  constructor(sources:Record<string,string>,factory?:()=>AudioPort,sfxPool?:WebAudioSfxPool|null){
    this.sources=sources;
    this.factory=factory??(()=>new Audio());
    this.sfxPool=sfxPool!==undefined?sfxPool:(factory?null:defaultWebAudioSfxPool());
  }
  /** Native SoundMgr.LoadClipFallback (CN 1.7.0 0x73d5324): preferred language falls back to alternate language. */
  resolveVoiceUrl(name:string):string|undefined {
    const primary=this.voiceSources??this.sources;
    return primary[name]??this.voiceFallback?.[name];
  }
  private make(name:string,channel:'bgm'|'voice'|'sfx',gain=1):AudioPort|null {
    const url=channel==='voice'?this.resolveVoiceUrl(name):this.sources[name];if(!url){this.diagnostics.push(`缺少音频：${name}`);return null;}
    // SFX and BGM both use WebAudio buffers when available (polyphonic SFX + gapless BGM looping).
    const useBuffer=(channel==='sfx'||channel==='bgm')&&Boolean(this.sfxPool);
    const sound=useBuffer?this.sfxPool!.createPort(url):this.factory();
    sound.sourceKey=name;sound.sourceUrl=url;
    if(!useBuffer)sound.src=preparedAudioURL(url);
    const maxVol=useBuffer?2:1;
    sound.volume=Math.max(0,Math.min(maxVol,this.volumes[channel]*gain));sound.loop=channel==='bgm';
    this.active.add(sound);this.gains.set(sound,{channel,gain});sound.addEventListener('ended',()=>{this.finished.add(sound);this.active.delete(sound);this.resumeSounds.delete(sound);this.blocked.delete(sound);this.effects=this.effects.filter(s=>s!==sound);},{once:true});
    if(this.suspended)this.resumeSounds.add(sound);else void sound.play().catch(e=>{if(!this.active.has(sound)||e?.name==='AbortError')return;this.blocked.add(sound);this.diagnostics.push(`音频播放受阻：${name} ${String(e)}`);});return sound;
  }
  enter(event:Record<string,unknown>,_epoch:number,onDuration:(seconds:number)=>void){
    const generation=++this.generation;this.pending=[];
    if(this.voice)this.stopCue(this.voice);this.voice=null;
    for(const sound of this.effects){this.active.delete(sound);sound.pause();this.resumeSounds.delete(sound);this.blocked.delete(sound);}this.effects=[];
    const bgm=String(event.BGM??'');
    const targetGain=Number(event.BGMVolume??1),fadeTime=Number(event.BGMFadeTime??0);
    if(bgm&&bgm!==this.bgmName){
      if(this.bgm)this.stopCue(this.bgm);
      this.musicFade=undefined;this.bgm=this.make(bgm,'bgm',fadeTime>0?0:targetGain);this.bgmName=bgm;
    }
    if(this.bgm&&this.musicFade?.to!==targetGain){
      const from=this.gains.get(this.bgm)?.gain??targetGain;
      this.musicFade=fadeTime>0&&from!==targetGain?{from,to:targetGain,duration:fadeTime,elapsed:0}:undefined;
      if(!this.musicFade)this.setMusicGain(targetGain);
    }
    const voice=String(event.Voice??'');
    if(voice){
      this.voice=this.make(voice,'voice',Number(event.VoiceVolume??1));
      const audio=this.voice;
      audio?.addEventListener('loadedmetadata',()=>{if(this.generation===generation&&this.voice===audio&&Number.isFinite(audio.duration))onDuration(audio.duration);},{once:true});
    }
    const sfx=Array.isArray(event.SFX)?event.SFX:[];
    const delays=Array.isArray(event.SFXDelay)?event.SFXDelay:[];
    const volumes=Array.isArray(event.SFXVolume)?event.SFXVolume:[];
    sfx.forEach((name,index)=>{
      if(typeof name!=='string'||!name)return;
      const delay=Number(delays[index]??0);
      const run=()=>{
        if(this.generation!==generation)return;
        const sound=this.make(name,'sfx',Number(volumes[index]??1));
        if(sound){this.effects.push(sound);this.effectStarts.set(sound,Math.max(0,delay));}
      };
      if(delay>0)this.pending.push({remaining:delay,run});else run();
    });
  }
  private setMusicGain(gain:number){
    if(!this.bgm)return;
    this.gains.set(this.bgm,{channel:'bgm',gain});
    this.bgm.volume=Math.max(0,Math.min(1,this.volumes.bgm*gain));
  }
  tick(dt:number){
    if(this.musicFade){
      const fade=this.musicFade;fade.elapsed=Math.min(fade.duration,fade.elapsed+dt);
      this.setMusicGain(fade.from+(fade.to-fade.from)*fade.elapsed/fade.duration);
      if(fade.elapsed===fade.duration)this.musicFade=undefined;
    }
    const due:Pending[]=[];this.pending=this.pending.filter(p=>{p.remaining-=dt;if(p.remaining<=0){due.push(p);return false;}return true;});
    for(const p of due)p.run();
  }
  playCue(key:string,channel:'sfx'|'voice'='sfx'){if(channel==='voice')return this.replayVoice(key);const sound=this.make(key,channel);if(sound)this.effects.push(sound);return sound;}
  /** Voice replay shares the native voice channel without restarting the event/BGM. */
  replayVoice(key:string,gain=1,onDuration?:(seconds:number)=>void):AudioPort|null {
    if(!this.resolveVoiceUrl(key)){this.diagnostics.push(`缺少音频：${key}`);return null;}
    if(this.voice){this.stopCue(this.voice);this.voice=null;}
    this.voice=this.make(key,'voice',Number.isFinite(gain)?Math.max(0,Math.min(1,gain)):1);
    const sound=this.voice;if(sound&&onDuration)sound.addEventListener('loadedmetadata',()=>{if(this.voice===sound&&Number.isFinite(sound.duration))onDuration(sound.duration);},{once:true});
    if(sound&&onDuration)sound.addEventListener('error',()=>{if(this.voice===sound)onDuration(0);},{once:true});
    if(sound&&onDuration)sound.addEventListener(VOICE_INTERRUPTED_EVENT,()=>onDuration(0),{once:true});
    return sound;
  }
  setVoiceSources(sources?:Record<string,string>,fallback?:Record<string,string>){
    if(this.voice)this.stopCue(this.voice);this.stopReaction();this.voiceSources=sources;this.voiceFallback=fallback;
  }
  /** Native fromLast=1 fixed source: independent from dialogue/history (fromLast=0). */
  playReaction(key:string,gain=1):AudioPort|null {
    this.stopReaction();this.reaction=this.make(key,'voice',Number.isFinite(gain)?Math.max(0,Math.min(1,gain)):1);return this.reaction;
  }
  stopReaction(){if(this.reaction)this.stopCue(this.reaction);this.reaction=null;}
  addSources(sources:Record<string,string>){Object.assign(this.sources,sources);}
  stopCue(sound:AudioPort){const wasActive=this.active.delete(sound);if(this.voice===sound)this.voice=null;if(this.reaction===sound)this.reaction=null;this.resumeSounds.delete(sound);this.blocked.delete(sound);this.effects=this.effects.filter(s=>s!==sound);sound.pause();if(wasActive&&this.gains.get(sound)?.channel==='voice')sound.dispatchEvent(new Event(VOICE_INTERRUPTED_EVENT));}
  setVolumes(volumes:Partial<typeof this.volumes>){for(const key of ['bgm','voice','sfx'] as const)if(Number.isFinite(volumes[key]))this.volumes[key]=Math.max(0,Math.min(1,volumes[key]!));for(const sound of this.active){const gain=this.gains.get(sound);if(gain){const maxVol=sound instanceof WebAudioSfxPort?2:1;sound.volume=Math.max(0,Math.min(maxVol,this.volumes[gain.channel]*gain.gain));}}}
  pause(){if(this.suspended)return;this.suspended=true;for(const sound of this.active){if(!sound.paused&&!sound.ended&&!this.finished.has(sound))this.resumeSounds.add(sound);sound.pause();}}
  resume(){if(!this.suspended)return;this.suspended=false;for(const sound of this.resumeSounds)if(this.active.has(sound)&&!sound.ended&&!this.finished.has(sound))void sound.play().catch(error=>{if(this.active.has(sound)&&error?.name!=='AbortError')this.blocked.add(sound);});this.resumeSounds.clear();}
  unlock(){this.sfxPool?.unlock();if(this.suspended)return;for(const sound of this.blocked)if(!this.finished.has(sound))void sound.play().then(()=>this.blocked.delete(sound)).catch(()=>{});}
  /** Recover BGM & AudioContext after Android screen lock or headphone disconnect/reconnect. */
  recoverPlayback(options?:{forceRestartLoop?:boolean}){
    if(this.suspended)return;
    void this.sfxPool?.recover(Boolean(options?.forceRestartLoop));
    for(const sound of this.blocked)if(!this.finished.has(sound))void sound.play().then(()=>this.blocked.delete(sound)).catch(()=>{});
    const bgm=this.bgm;
    if(bgm&&this.active.has(bgm)&&!this.finished.has(bgm)){
      if(bgm instanceof WebAudioSfxPort){
        if(!this.sfxPool)void bgm.recover(Boolean(options?.forceRestartLoop));
      }else if(bgm.paused||options?.forceRestartLoop){
        void bgm.play().then(()=>this.blocked.delete(bgm)).catch(e=>{if(this.active.has(bgm)&&e?.name!=='AbortError')this.blocked.add(bgm);});
      }
    }
  }
  get monitorMusicTime(){return this.bgm?.currentTime??0;}
  clearMusic(){
    if(this.bgm)this.stopCue(this.bgm);
    this.bgm=null;this.bgmName='';this.musicFade=undefined;
  }
  seekMonitor(voiceTime:number,musicTime:number){
    const seek=(sound:AudioPort|null,time:number,loop:boolean)=>{
      if(!sound)return;
      if(sound instanceof WebAudioSfxPort){
        sound.seekPaused(time);return;
      }
      const update=()=>{
        const requested=this.monitorOffsets.get(sound);
        if(requested===undefined||!this.active.has(sound)||!Number.isFinite(sound.duration)||sound.duration<=0)return;
        this.monitorOffsets.delete(sound);
        if(loop)sound.currentTime=requested%sound.duration;
        else if(requested<sound.duration)sound.currentTime=requested;
        else this.stopCue(sound);
      };
      if(!this.monitorOffsets.has(sound)&&!Number.isFinite(sound.duration))sound.addEventListener('loadedmetadata',update,{once:true});
      this.monitorOffsets.set(sound,Math.max(0,time));update();
    };
    for(const sound of [...this.effects]){
      const start=this.effectStarts.get(sound);
      if(start===undefined)this.stopCue(sound);else seek(sound,voiceTime-start,false);
    }
    seek(this.voice,voiceTime,false);seek(this.reaction,voiceTime,false);seek(this.bgm,musicTime,true);
  }
  getActivePlayback():{bgm?:string;voice?:string;reaction?:string;effects:string[]}{
    const keyOf=(sound:AudioPort|null)=>sound&&this.active.has(sound)?sound.sourceKey:undefined;
    return {
      ...(keyOf(this.bgm)?{bgm:keyOf(this.bgm)}:{}),
      ...(keyOf(this.voice)?{voice:keyOf(this.voice)}:{}),
      ...(keyOf(this.reaction)?{reaction:keyOf(this.reaction)}:{}),
      effects:this.effects.filter(s=>this.active.has(s)&&s.sourceKey).map(s=>s.sourceKey!),
    };
  }
  stop(){this.generation++;this.pending=[];if(this.voice)this.stopCue(this.voice);this.stopReaction();this.pause();this.active.clear();this.resumeSounds.clear();this.blocked.clear();this.suspended=false;this.bgm=null;this.musicFade=undefined;this.voice=null;this.effects=[];this.bgmName='';}
}
