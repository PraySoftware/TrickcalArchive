import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveScriptReaction,ScriptReactionDirector} from '../src/engine/script-reactions.ts';
import type {AudioPort} from '../src/engine/audio.ts';

const speakers={heroes:{'10':'Erpin','20':'Ner'},npcs:[10,30]};
test('scripted Reaction is an exact Sender voice path, with HeroInfo taking precedence over NPCInfo',()=>{
 assert.deepEqual(resolveScriptReaction({Sender:10,Reaction:'Voice_Erpin_Surprise2',VoiceVolume:.4},speakers),{
  key:'Audio/Voice/Hero/Erpin/Voice_Erpin_Surprise2',sender:10,name:'Voice_Erpin_Surprise2',kind:'hero',fromLast:1,gain:.4,
 });
});
test('NPC reactions use NPC category without a resource-name directory or a visible-actor requirement',()=>{
 assert.deepEqual(resolveScriptReaction({Sender:30,Reaction:'NPC_Line',VoiceVolume:2},speakers),{
  key:'Audio/Voice/NPC/NPC_Line',sender:30,name:'NPC_Line',kind:'npc',fromLast:1,gain:1,
 });
 assert.equal(resolveScriptReaction({Sender:20,Reaction:'Pat'},speakers)?.key,'Audio/Voice/Hero/Ner/Pat');
 for(const event of [{Sender:0,Reaction:'a'},{Sender:-1,Reaction:'a'},{Sender:999,Reaction:'a'},{Sender:10,Reaction:''},{Sender:10,Reaction:'   '},{Sender:10,Reaction:1}])assert.equal(resolveScriptReaction(event,speakers),null);
 assert.equal(resolveScriptReaction({Sender:10,Reaction:' Line ',VoiceVolume:-1},speakers)?.name,' Line ');
});

class Sound extends EventTarget implements AudioPort {
 src='';volume=1;loop=false;currentTime=0;duration=2;paused=false;ended=false;
 play(){this.paused=false;return Promise.resolve();}pause(){this.paused=true;}
}
function fixture(browser=false){
 const sounds:Sound[]=[],requests:string[]=[];
 const director=new ScriptReactionDirector(request=>{
  requests.push(request.key);const s=new Sound();if(browser)Object.assign(s,{readyState:1});sounds.push(s);return s;
 },sound=>sound.pause());
 return {director,sounds,requests,enter:(Reaction:unknown='Line')=>director.enter({Sender:10,Reaction},speakers)};
}
test('script reaction uses its own fixed channel and blocks auto until the native duration wait finishes',()=>{
 const f=fixture();f.enter();assert.equal(f.requests[0],'Audio/Voice/Hero/Erpin/Line');
 assert.equal(f.director.isEndEffect({auto:true}),false);
 assert.equal(f.director.isEndEffect({auto:false}),true);
 assert.equal(f.director.isEndEffect({auto:false,forceAuto:1}),false);
 assert.equal(f.director.isEndEffect({auto:false,forceAuto:2}),true);
 assert.equal(f.director.isEndEffect({auto:false,forceAuto:3}),false);
 assert.equal(f.director.isEndEffect({auto:false,forceAuto:4}),true);
 assert.equal(f.director.isEndEffect({auto:false,forceAuto:5}),false);
 f.sounds[0].dispatchEvent(new Event('ended'));f.director.tick(1.999);assert.equal(f.director.isEndEffect({auto:true}),false);
 f.director.tick(.001);assert.equal(f.director.isEndEffect({auto:true}),true);
 assert.equal(f.director.isEndEffect({auto:false,continueVoice:true}),false);
});
test('browser loading and autoplay blocking do not consume the native playback-duration wait',()=>{
 const f=fixture(true);f.enter();const sound=f.sounds[0];
 sound.dispatchEvent(new Event('loadedmetadata'));f.director.tick(10);assert.equal(f.director.isEndEffect({auto:true}),false);
 sound.dispatchEvent(new Event('playing'));f.director.tick(1);assert.equal(f.director.isEndEffect({auto:true}),false);
 sound.dispatchEvent(new Event('playing'));f.director.tick(1);assert.equal(f.director.isEndEffect({auto:true}),true);
});
test('Complete cancels the coroutine without stopping the fixed source; clear invalidates late loads and stops it',()=>{
 const f=fixture(true);f.enter();const first=f.sounds[0];f.director.complete();
 assert.equal(first.paused,false);assert.equal(f.director.isEndEffect({auto:true}),true);
 first.dispatchEvent(new Event('playing'));assert.equal(f.director.isEndEffect({auto:true}),true);
 f.enter();const second=f.sounds[1];f.director.clear();assert.equal(second.paused,true);
 second.dispatchEvent(new Event('playing'));f.director.tick(10);assert.equal(f.director.isEndEffect({auto:true}),true);
});
test('a new row cancels the previous coroutine; empty Reaction leaves existing fixed audio playing',()=>{
 const f=fixture(true);f.enter();const old=f.sounds[0];f.enter('');
 assert.equal(f.requests.length,1);assert.equal(old.paused,false);assert.equal(f.director.isEndEffect({auto:true}),true);
 f.enter('New');old.dispatchEvent(new Event('error'));old.dispatchEvent(new Event('playing'));
 assert.equal(f.director.isEndEffect({auto:true}),false);
 f.sounds[1].dispatchEvent(new Event('error'));assert.equal(f.director.isEndEffect({auto:true}),true);
});
