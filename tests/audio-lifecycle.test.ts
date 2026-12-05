import test from 'node:test';
import assert from 'node:assert/strict';
import {AudioDirector,type AudioPort} from '../src/engine/audio.ts';
class Sound extends EventTarget implements AudioPort {
 src='';volume=1;loop=false;currentTime=0;duration=10;paused=false;ended=false;plays=0;
 play(){this.plays++;this.paused=false;return Promise.resolve();}pause(){this.paused=true;}
}
test('changing SFX volume updates a currently playing one-shot effect with its event gain',()=>{
 const sounds:Sound[]=[];const audio=new AudioDirector({fire:'/fire'},()=>{const a=new Sound();sounds.push(a);return a;});
 audio.enter({SFX:['fire'],SFXLoop:[1],SFXVolume:[.5]},1,()=>{});
 assert.equal(sounds[0].loop,false);
 audio.setVolumes({sfx:.2});assert.equal(sounds[0].volume,.1);
 audio.setVolumes({sfx:0});assert.equal(sounds[0].volume,0);
});
test('closing a menu resumes active audio without replaying completed voice and effects',()=>{
 const sounds:Sound[]=[];const audio=new AudioDirector({music:'/music',voice:'/voice',sfx:'/sfx'},()=>{const a=new Sound();sounds.push(a);return a;});
 audio.enter({BGM:'music',Voice:'voice',SFX:['sfx']},1,()=>{});
 sounds[1].ended=true;sounds[1].paused=true;sounds[1].dispatchEvent(new Event('ended'));
 sounds[2].ended=true;sounds[2].paused=true;sounds[2].dispatchEvent(new Event('ended'));
 audio.pause();audio.pause();audio.resume();assert.deepEqual(sounds.map(a=>a.plays),[2,1,1]);
});
test('a rejected play promise from a canceled voice cannot be unlocked later',async()=>{
 let reject!: (reason:unknown)=>void;
 const old=new Sound();old.play=()=>{old.plays++;return new Promise<void>((_,fail)=>{reject=fail;});};
 const audio=new AudioDirector({voice:'/voice'},()=>old);
 audio.enter({Voice:'voice'},1,()=>{});audio.enter({},2,()=>{});
 reject(new Error('old play rejected'));await Promise.resolve();audio.unlock();
 assert.equal(old.plays,1);
});
