import test from 'node:test';
import assert from 'node:assert/strict';
import {AudioDirector,type AudioPort} from '../src/engine/audio.ts';
class Sound extends EventTarget implements AudioPort {
 src='';volume=1;loop=true;currentTime=0;duration=1;paused=true;
 play(){this.paused=false;return Promise.resolve();}pause(){this.paused=true;}
}
function fixture(){const sounds:Sound[]=[];const audio=new AudioDirector({line:'/line',reaction:'/reaction',next:'/next'},()=>{const s=new Sound();sounds.push(s);return s;});return{audio,sounds};}
test('script reaction uses its own fixed voice source and never interrupts dialogue or history voice',()=>{
 const {audio,sounds}=fixture();audio.enter({Voice:'line'},1,()=>{});audio.playReaction('reaction',.4);
 assert.equal(sounds[0].paused,false);assert.equal(sounds[1].loop,false);assert.equal(sounds[1].volume,.2);
 audio.replayVoice('line');assert.equal(sounds[1].paused,false);
 audio.playReaction('next');assert.equal(sounds[1].paused,true);assert.equal(sounds[2].paused,false);
 audio.stopReaction();assert.equal(sounds[3].paused,true);assert.equal(sounds[2].paused,false);
});
test('reaction follows voice gain, suspension and language/scene cleanup',()=>{
 const {audio,sounds}=fixture();audio.playReaction('reaction',.8);audio.setVolumes({voice:.25});
 assert.equal(sounds[0].volume,.2);audio.pause();assert.equal(sounds[0].paused,true);audio.resume();assert.equal(sounds[0].paused,false);
 audio.setVoiceSources({reaction:'/ja-reaction'});assert.equal(sounds[0].paused,true);audio.playReaction('reaction');assert.equal(sounds[1].src,'/ja-reaction');audio.stop();assert.equal(sounds[1].paused,true);
});
