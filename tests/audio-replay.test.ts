import test from 'node:test';
import assert from 'node:assert/strict';
import {AudioDirector,type AudioPort} from '../src/engine/audio.ts';
class Sound extends EventTarget implements AudioPort {
 src='';volume=1;loop=false;currentTime=0;duration=10;paused=false;plays=0;
 play(){this.plays++;this.paused=false;return Promise.resolve();}pause(){this.paused=true;}
}
test('history replays replace the voice channel while preserving BGM and effects',()=>{
 const sounds:Sound[]=[],audio=new AudioDirector({music:'/music',voice:'/voice',replay:'/replay',effect:'/effect'},()=>{const a=new Sound();sounds.push(a);return a;});
 const waits:number[]=[];audio.enter({BGM:'music',Voice:'voice',SFX:['effect']},1,d=>waits.push(d));sounds[0].currentTime=5;
 const first=audio.replayVoice('replay',.8);assert.equal(first,sounds[3]);assert.equal(sounds[1].paused,true);
 assert.equal(sounds[0].paused,false);assert.equal(sounds[0].currentTime,5);assert.equal(sounds[2].paused,false);
 assert.equal(sounds[3].volume,.4);assert.equal(sounds[3].currentTime,0);
 sounds[1].dispatchEvent(new Event('loadedmetadata'));assert.deepEqual(waits,[],'replay must not complete or retime the current dialogue');
 audio.replayVoice('voice');assert.equal(sounds[3].paused,true);assert.equal(sounds[4].plays,1);
 audio.setVolumes({voice:.2});assert.equal(sounds[4].volume,.2);
 audio.replayVoice('voice',2);assert.equal(sounds[5].volume,.2,'native clamps event VoiceVolume before the voice channel gain');
 const interaction=audio.playCue('voice','voice');assert.equal(sounds[5].paused,true,'interaction voice must interrupt history voice');
 assert.equal(interaction,sounds[6]);const latest=audio.replayVoice('replay')!;assert.equal(sounds[6].paused,true,'history voice must interrupt interaction voice');
 assert.equal(audio.replayVoice('missing'),null);assert.equal(latest.paused,false,'a missing clip must not erase the current fixed-source voice');
});
