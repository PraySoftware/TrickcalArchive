import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioDirector, type AudioPort } from '../src/engine/audio.ts';
class FakeAudio extends EventTarget implements AudioPort {
  src='';volume=1;loop=false;currentTime=0;duration=10;paused=false;
  play(){this.paused=false;return Promise.resolve();}
  pause(){this.paused=true;}
}
test('late voice metadata from an old event cannot change the current wait',()=>{
  const made:FakeAudio[]=[];const waits:number[]=[];
  const audio=new AudioDirector({voice:'/voice.wav'},()=>{const a=new FakeAudio();made.push(a);return a;});
  audio.enter({Voice:'voice'},1,d=>waits.push(d));audio.enter({},2,d=>waits.push(d));
  made[0].dispatchEvent(new Event('loadedmetadata'));assert.deepEqual(waits,[]);assert.equal(made[0].paused,true);
});
test('continuing the same BGM does not restart its playback',()=>{
  const made:FakeAudio[]=[];
  const audio=new AudioDirector({music:'/music.wav'},()=>{const a=new FakeAudio();made.push(a);return a;});
  audio.enter({BGM:'music'},1,()=>{});made[0].currentTime=3;
  audio.enter({BGM:'music'},2,()=>{});assert.equal(made.length,1);assert.equal(made[0].currentTime,3);
});
