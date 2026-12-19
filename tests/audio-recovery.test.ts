import test from 'node:test';
import assert from 'node:assert/strict';
import {AudioDirector,WebAudioSfxPool,detectGaplessLoopBounds,type AudioPort,type SfxAudioBufferLike,type SfxAudioContextLike,type SfxBufferSourceLike,type SfxGainNodeLike} from '../src/engine/audio.ts';
import {inheritPresentation} from '../src/engine/story.ts';

test('detectGaplessLoopBounds trims MP3 encoder priming and trailing padding silence',()=>{
  const sr=1000;
  const pcm=new Float32Array(2000);
  // 30ms leading silence, audible middle, 45ms trailing silence
  for(let i=30;i<1955;i++)pcm[i]=0.5;
  const buf:SfxAudioBufferLike={duration:2.0,sampleRate:sr,numberOfChannels:1,getChannelData:()=>pcm};
  const bounds=detectGaplessLoopBounds(buf);
  assert.ok(Math.abs(bounds.start-0.03)<1e-6,'expected start=0.03, got '+bounds.start);
  assert.ok(Math.abs(bounds.end-1.955)<1e-6,'expected end=1.955, got '+bounds.end);
});

test('WebAudio BGM loops gaplessly with trimmed bounds and recovers after Android lock/disconnect',async()=>{
  let state:'running'|'suspended'|'interrupted'='running';
  let resumes=0;
  let clock=0;
  const starts:{loop:boolean;loopStart?:number;loopEnd?:number;offset?:number;stopped:boolean}[]=[];
  const listeners=new Map<string,(()=>void)[]>();
  const pcm=new Float32Array(1000);
  for(let i=20;i<960;i++)pcm[i]=0.25;
  const ctx:SfxAudioContextLike={
    get state(){return state;},
    get currentTime(){return clock;},
    destination:{},
    addEventListener(type,fn){listeners.set(type,[...(listeners.get(type)??[]),fn]);},
    async resume(){resumes++;state='running';},
    async decodeAudioData(){return {duration:1.0,sampleRate:1000,numberOfChannels:1,getChannelData:()=>pcm};},
    createGain():SfxGainNodeLike{return {gain:{value:1},connect(){},disconnect(){}};},
    createBufferSource():SfxBufferSourceLike{
      const rec:{loop:boolean;loopStart?:number;loopEnd?:number;offset?:number;stopped:boolean}={loop:false,stopped:false};
      const src:SfxBufferSourceLike={
        buffer:null,loop:false,onended:null,
        connect(){},disconnect(){},
        start(_when,offset){rec.loop=src.loop;rec.loopStart=src.loopStart;rec.loopEnd=src.loopEnd;rec.offset=offset;starts.push(rec);},
        stop(){rec.stopped=true;},
      };
      return src;
    },
  };
  const bytes=new Uint8Array([9,8,7,6]).buffer;
  const pool=new WebAudioSfxPool(()=>ctx,async()=>bytes.slice(0));
  const audio=new AudioDirector({bgm:'/bgm.mp3'},undefined,pool);
  audio.enter({BGM:'bgm'},1,()=>{});
  await new Promise(r=>setTimeout(r,0));
  assert.equal(starts.length,1);
  assert.equal(starts[0].loop,true);
  assert.ok(Math.abs((starts[0].loopStart??0)-0.02)<1e-6);
  assert.ok(Math.abs((starts[0].loopEnd??0)-0.96)<1e-6);

  // Simulate Android screen lock / headphone unplug -> AudioContext suspended
  clock=0.4;
  state='interrupted';
  for(const fn of listeners.get('statechange')??[])fn();
  // User unlocks / reconnects headphones -> recoverPlayback()
  audio.recoverPlayback({forceRestartLoop:true});
  await new Promise(r=>setTimeout(r,0));
  assert.equal(resumes>=1,true,'AudioContext must be resumed');
  assert.equal(starts.length,2,'Looping BGM restarts seamlessly on recovery');
  assert.equal(starts[0].stopped,true,'Previous stalled source is stopped');
  assert.ok((starts[1].offset??0)>=0.4,'Recovered BGM resumes near prior position');
});

test('recoverPlayback resumes externally paused HTMLAudio BGM after OS pause',async()=>{
  class FakeAudio extends EventTarget implements AudioPort {
    src='';volume=1;loop=false;currentTime=0;duration=10;paused=true;ended=false;plays=0;
    play(){this.plays++;this.paused=false;return Promise.resolve();}
    pause(){this.paused=true;}
  }
  const created:FakeAudio[]=[];
  const audio=new AudioDirector({bgm:'/bgm.mp3'},()=>{const a=new FakeAudio();created.push(a);return a;},null);
  audio.enter({BGM:'bgm'},1,()=>{});
  assert.equal(created[0].plays,1);
  // OS externally pauses audio on headphone disconnect
  created[0].paused=true;
  audio.recoverPlayback();
  assert.equal(created[0].plays,2);
  assert.equal(created[0].paused,false);
});

test('inheritPresentation preserves BGType when subsequent event omits BG',()=>{
  const first=inheritPresentation({Uid:360,EpisodeUid:1,NextEvent:370,TextType:7,TextIndex:'',BG:['#0000CD',null],BGType:[5,0]});
  const second=inheritPresentation({Uid:370,EpisodeUid:1,NextEvent:380,TextType:7,TextIndex:'',BG:[null,null],BGType:[0,0]},first);
  assert.deepEqual(second.BG,['#0000CD',null]);
  assert.deepEqual(second.BGType,[5,0]);
  const third=inheritPresentation({Uid:380,EpisodeUid:1,NextEvent:0,TextType:7,TextIndex:'',BG:['Fairy_square',null],BGType:[0,0]},second);
  assert.deepEqual(third.BG,['Fairy_square',null]);
  assert.deepEqual(third.BGType,[0,0]);
});
