import test from 'node:test';
import assert from 'node:assert/strict';
import {AudioDirector,VOICE_INTERRUPTED_EVENT,WebAudioSfxPool,type AudioPort,type SfxAudioContextLike,type SfxBufferSourceLike,type SfxGainNodeLike} from '../src/engine/audio.ts';
import {storePreparedAudio} from '../src/engine/prepared-media.ts';

class Sound extends EventTarget implements AudioPort {
  src='';volume=1;loop=true;currentTime=0;duration=1;paused=true;ended=false;plays=0;
  play(){this.plays++;this.paused=false;return Promise.resolve();}
  pause(){this.paused=true;}
  finish(){this.ended=true;this.paused=true;this.dispatchEvent(new Event('ended'));}
}
function fixture(){
  const sounds:Sound[]=[];
  const audio=new AudioDirector({music:'/music',effect:'/effect',other:'/other',voice:'/voice',history:'/history',interaction:'/interaction'},()=>{const sound=new Sound();sounds.push(sound);return sound;});
  return {audio,sounds};
}

test('event SFX play once even when SFXLoop requests looping, while BGM loops',()=>{
  const {audio,sounds}=fixture();
  audio.enter({BGM:'music',SFX:['effect','other'],SFXLoop:[true,1]},1,()=>{});
  assert.deepEqual(sounds.map(sound=>sound.loop),[true,false,false]);
  assert.deepEqual(sounds.map(sound=>sound.plays),[1,1,1]);
});

test('monitor scrub resumes an event sound from its own onset and keeps reaction on its source',()=>{
  const {audio,sounds}=fixture();
  audio.pause();
  audio.enter({Voice:'voice',SFX:['effect','other'],SFXDelay:[0,.5]},1,()=>{});
  audio.playReaction('interaction');audio.tick(.75);audio.seekMonitor(.75,0);audio.resume();
  assert.deepEqual(sounds.map(s=>[s.src,s.currentTime,s.plays]),[
    ['/voice',.75,1],['/effect',.75,1],['/interaction',.75,1],['/other',.25,1]]);
});

test('music fades on the stage clock, uses a single source and continues across an inherited event',()=>{
  const {audio,sounds}=fixture();
  audio.enter({BGM:'music',BGMFadeTime:2},1,()=>{});
  assert.equal(sounds[0].volume,0);
  audio.tick(.5);assert.equal(sounds[0].volume,.0625);
  audio.enter({},2,()=>{});audio.tick(1.5);assert.equal(sounds[0].volume,.25);
  audio.enter({BGM:'other',BGMFadeTime:1},3,()=>{});
  assert.equal(sounds[0].paused,true);assert.equal(sounds[1].volume,0);
  audio.tick(.5);assert.equal(sounds[1].volume,.125);
});

test('delayed SFX ignore loop flags and start once across later ticks',()=>{
  const {audio,sounds}=fixture();
  audio.enter({SFX:['effect'],SFXLoop:[true],SFXDelay:[.5],SFXVolume:[.4]},1,()=>{});
  audio.tick(.25);assert.equal(sounds.length,0);
  audio.tick(.25);assert.equal(sounds.length,1);
  assert.equal(sounds[0].loop,false);assert.equal(sounds[0].volume,.2);
  sounds[0].finish();audio.tick(10);audio.tick(10);
  assert.equal(sounds.length,1);assert.equal(sounds[0].plays,1);
});

test('entering a new event cancels stale delayed SFX and stops the old active effect',()=>{
  const {audio,sounds}=fixture();
  audio.enter({BGM:'music',SFX:['effect','other'],SFXLoop:[true,true],SFXDelay:[0,1]},1,()=>{});
  sounds[0].currentTime=4;
  audio.enter({BGM:'music',SFX:['effect'],SFXLoop:[true],SFXDelay:[.5]},2,()=>{});
  assert.equal(sounds[1].paused,true);
  audio.tick(2);audio.tick(2);
  assert.deepEqual(sounds.map(sound=>sound.src),['/music','/effect','/effect']);
  assert.deepEqual(sounds.map(sound=>sound.loop),[true,false,false]);
  assert.equal(sounds[0].currentTime,4);assert.equal(sounds[0].plays,1);
});

test('stop cancels delayed SFX before they can create another sound',()=>{
  const {audio,sounds}=fixture();
  audio.enter({SFX:['effect'],SFXLoop:[true],SFXDelay:[1]},1,()=>{});
  audio.stop();audio.tick(2);audio.pause();audio.resume();audio.unlock();
  assert.equal(sounds.length,0);
});

test('completed event and cue SFX are not replayed by pause, resume, unlock or ticks',()=>{
  const {audio,sounds}=fixture();
  audio.enter({BGM:'music',SFX:['effect'],SFXLoop:[1]},1,()=>{});
  audio.playCue('other');
  assert.deepEqual(sounds.map(sound=>sound.loop),[true,false,false]);
  sounds[1].finish();sounds[2].finish();
  audio.pause();audio.resume();audio.unlock();audio.tick(10);
  audio.pause();audio.resume();
  assert.deepEqual(sounds.map(sound=>sound.plays),[3,1,1]);
});

test('SFX created while paused wait for resume and still play once',()=>{
  const {audio,sounds}=fixture();
  audio.pause();
  audio.enter({SFX:['effect'],SFXLoop:[true],SFXDelay:[.5]},1,()=>{});
  audio.tick(.5);audio.playCue('other');
  assert.deepEqual(sounds.map(sound=>sound.plays),[0,0]);
  assert.deepEqual(sounds.map(sound=>sound.loop),[false,false]);
  audio.resume();audio.resume();
  assert.deepEqual(sounds.map(sound=>sound.plays),[1,1]);
});

test('story, history and interaction voices mutually interrupt without stopping BGM or SFX',()=>{
  const {audio,sounds}=fixture();
  audio.enter({BGM:'music',Voice:'voice',SFX:['effect']},1,()=>{});
  let interrupted=0;
  sounds[1].addEventListener(VOICE_INTERRUPTED_EVENT,()=>interrupted++);
  const history=audio.replayVoice('history')!;
  history.addEventListener(VOICE_INTERRUPTED_EVENT,()=>interrupted++);
  const interaction=audio.playCue('interaction','voice')!;
  interaction.addEventListener(VOICE_INTERRUPTED_EVENT,()=>interrupted++);
  audio.enter({BGM:'music',Voice:'voice',SFX:['other']},2,()=>{});
  assert.equal(interrupted,3);
  assert.deepEqual([sounds[1].paused,history.paused,interaction.paused],[true,true,true]);
  assert.equal(sounds[0].plays,1);assert.equal(sounds[0].loop,true);
  assert.deepEqual(sounds.filter(sound=>!sound.paused).map(sound=>sound.src),['/music','/voice','/other']);
  assert.ok(sounds.filter(sound=>sound.src!=='/music').every(sound=>!sound.loop));
});

test('WebAudioSfxPool decodes each prepared SFX once and replays with zero extra fetches or media elements',async()=>{
  let decodes=0,fetches=0,fallbackCreates=0;
  const started:{volume:number;stopped:boolean;finish:()=>void;gain:SfxGainNodeLike}[]=[];
  const ctx:SfxAudioContextLike={
    state:'running',currentTime:0,destination:{},
    async resume(){},
    async decodeAudioData(data:ArrayBuffer){decodes++;assert.ok(data.byteLength===4);return {duration:0.25};},
    createGain(){const g:SfxGainNodeLike={gain:{value:1},connect(){},disconnect(){}};return g;},
    createBufferSource(){
      let gainRef:SfxGainNodeLike={gain:{value:1},connect(){},disconnect(){}};
      const entry={volume:1,stopped:false,gain:gainRef,finish(){source.onended?.();}};
      const source:SfxBufferSourceLike={
        buffer:null,loop:false,onended:null,
        connect(dest){gainRef=dest as SfxGainNodeLike;entry.gain=gainRef;},
        disconnect(){},
        start(){entry.volume=gainRef.gain.value;started.push(entry);},
        stop(){entry.stopped=true;}
      };
      return source;
    }
  };
  const bytes=new Uint8Array([1,2,3,4]).buffer;
  storePreparedAudio('/ui-click.wav',new Blob([bytes]),bytes);
  const pool=new WebAudioSfxPool(()=>ctx,async()=>{fetches++;return bytes.slice(0);});
  const audio=new AudioDirector({click:'/ui-click.wav',music:'/bgm.wav'},()=>{fallbackCreates++;return new Sound();},pool);
  for(let i=0;i<10;i++)audio.playCue('click','sfx');
  await new Promise(r=>setTimeout(r,0));
  assert.equal(fetches,0,'prepared SFX bytes must decode in memory without any fetch');
  assert.equal(decodes,1,'repeated UI clicks must decode the WAV only once');
  assert.equal(fallbackCreates,0,'SFX must not allocate HTMLAudioElement when WebAudioSfxPool is active');
  assert.equal(started.length,10,'all 10 rapid clicks should play polyphonically');
  audio.setVolumes({sfx:0.2});
  assert.equal(started[9].gain.gain.value,0.2,'live SFX volume updates active GainNodes');
  started[0].finish();
  audio.enter({BGM:'music'},1,()=>{});
  await new Promise(r=>setTimeout(r,0));
  assert.equal(fallbackCreates,0,'BGM also uses WebAudioSfxPool for gapless looping when available');
  assert.equal(started.length,11,'BGM starts through WebAudioSfxPool');
});
