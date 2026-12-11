import test from 'node:test';import assert from 'node:assert/strict';
import {AudioDirector,type AudioPort} from '../src/engine/audio.ts';
import {costumeReactionGroup,InteractionAudio,reactionAudio,type InteractionData} from '../src/engine/interactions.ts';
class Sound extends EventTarget implements AudioPort {src='';volume=1;loop=false;currentTime=0;duration=3;paused=false;ended=false;play(){this.paused=false;return Promise.resolve();}pause(){this.paused=true;}}
const context={heroUid:1,affinityLevel:5,reactionLevel:1};
function fixture(){
 const row=(Uid:number,Reaction:number,StateType:number,Voice:string,AffinityLv=1,ReactionLv=1,HeroSwapSlotOrder=0)=>({Uid,SkinUid:11,HeroUid:1,Reaction,StateType,Voice,AffinityLv,ReactionLv,HeroSwapSlotOrder,audioKey:Voice});
 const rows=[row(1,2,0,'start'),row(2,2,1,'during'),row(3,2,2,'end'),row(4,3,2,'smash1',5),row(5,3,3,'smash2',5)];
 const assets=Object.fromEntries(['start','during','end','smash1','smash2','tickle','hit','max','history'].map(k=>[k,{url:'/'+k}]));
 const data:InteractionData={reactionTypes:{tickle:2,smash:3,pinch:0,pat:1},stateTypes:{start:0,during:1,end1:2,end2:3},sfx:{tickle:{start:'tickle'},smash:{}},groups:{11:{rows}},characters:{1:{defaultSkinUid:11,skinUids:[11]}},assets,
 smash:{grades:[{grade:1,minimumStack:0,maximumStack:2,sfxKey:'hit',effectId:'star1'},{grade:2,minimumStack:3,maximumStack:6,sfxKey:'hit',effectId:'star2'},{grade:3,minimumStack:7,maximumStack:10,sfxKey:'hit',effectId:'star3'},{grade:4,minimumStack:11,maximumStack:null,sfxKey:'max',effectId:'star4'}],effects:{}}};
 let now=0;const sounds:Sound[]=[],played:{key:string;channel:string}[]=[],fx:string[]=[],order:string[]=[];
 const audio=new AudioDirector(Object.fromEntries(Object.entries(assets).map(([k,v])=>[k,v.url])),()=>{const s=new Sound();sounds.push(s);return s;});
 const interaction=new InteractionAudio(data,(key,channel)=>{played.push({key,channel});order.push(channel+':'+key);return audio.playCue(key,channel);},s=>audio.stopCue(s),{clock:()=>now,onEffect:e=>{fx.push(e.effectId);order.push('effect:'+e.effectId);}});
 return {data,interaction,audio,sounds,played,fx,order,time:(t:number)=>{now=t;interaction.tick();}};
}
test('tickle During replaces Start at the gesture threshold, never on voice-ended and never loops',()=>{
 const f=fixture();f.interaction.enter({slot:0,gesture:'tickle',phase:'start'},context);const first=f.sounds.at(-1)!;
 f.interaction.enter({slot:0,gesture:'tickle',phase:'during'},context);
 assert.equal(first.paused,true);assert.equal(f.played.at(-1)?.key,'during');
 first.dispatchEvent(new Event('ended'));f.sounds.at(-1)!.dispatchEvent(new Event('ended'));
 assert.deepEqual(f.played.filter(p=>p.channel==='voice').map(p=>p.key),['start','during']);
});
test('tickle release waits for the current voice deadline, applies once, and clear invalidates the old callback',()=>{
 const f=fixture();let ended=0;f.interaction.enter({slot:0,gesture:'tickle',phase:'start'},context);
 f.time(.2);f.interaction.enter({slot:0,gesture:'tickle',phase:'during'},context);
 assert.equal(f.interaction.deferEnd(0,()=>{ended++;f.interaction.enter({slot:0,gesture:'tickle',phase:'end'},context);}),true);
 f.time(3.19);assert.equal(ended,0);f.time(3.2);assert.equal(ended,1);f.time(20);assert.equal(ended,1);
 f.interaction.enter({slot:0,gesture:'tickle',phase:'start'},context);f.interaction.deferEnd(0,()=>ended++);
 f.interaction.clear();f.time(40);assert.equal(ended,1);
});
test('a new history voice cannot be interrupted later by an old deferred interaction voice',()=>{
 const f=fixture();f.interaction.enter({slot:0,gesture:'tickle',phase:'start'},context);
 f.interaction.deferEnd(0,()=>f.interaction.enter({slot:0,gesture:'tickle',phase:'end'},context));
 const history=f.audio.replayVoice('history')!;f.time(10);
 assert.equal(history.paused,false);assert.equal(f.played.filter(p=>p.channel==='voice').length,1);
});
test('browser metadata precedes playback: release deadline starts on playing, not loading',()=>{
 const f=fixture();f.interaction.enter({slot:0,gesture:'tickle',phase:'start'},context);
 const sound=f.sounds.at(-1)! as Sound&{readyState:number};sound.readyState=1;
 // Start a fresh state whose HTML media element has not started playback yet.
 const play=(f.audio as any).factory;(f.audio as any).factory=()=>{const s=play();s.readyState=1;return s;};
 f.interaction.enter({slot:0,gesture:'tickle',phase:'during'},context);const loading=f.sounds.at(-1)! as Sound&{readyState:number};
 let ended=0;loading.dispatchEvent(new Event('loadedmetadata'));f.interaction.deferEnd(0,()=>ended++);f.time(10);assert.equal(ended,0);
 loading.readyState=4;loading.dispatchEvent(new Event('playing'));f.time(12.99);assert.equal(ended,0);f.time(13);assert.equal(ended,1);
});
test('head taps select all four source grades per actor, reset after one second, and End2 does not add a hit',()=>{
 const f=fixture();for(let i=0;i<11;i++){f.time(i*.05);f.interaction.enter({slot:0,gesture:'smash',phase:'end'},context);}
 assert.deepEqual(f.order.slice(0,3),['sfx:hit','voice:smash1','effect:star1']);
 assert.deepEqual(f.fx,['star1','star1','star2','star2','star2','star2','star3','star3','star3','star3','star4']);
 assert.equal(f.played.filter(p=>p.channel==='sfx').at(-1)?.key,'max');
 f.interaction.enter({slot:0,gesture:'smash',phase:'end2'},context);assert.equal(f.played.at(-1)?.key,'smash2');assert.equal(f.fx.length,11);
 f.time(1.5);f.interaction.enter({slot:0,gesture:'smash',phase:'end'},context);assert.equal(f.fx.at(-1),'star1');
});
test('ordinary native voice selection preserves row order and slot/affinity gates without an extra ReactionLv ceiling',()=>{
 const f=fixture(),rows=f.data.groups['11'].rows;
 rows.push({...rows[0],Uid:6,AffinityLv:5,ReactionLv:9,Voice:'during',audioKey:'during'});
 assert.equal(reactionAudio(f.data,context,'tickle','start').voice,'during');
 assert.equal(reactionAudio(f.data,{...context,affinityLevel:1},'smash','end').voice,undefined);
 assert.equal(reactionAudio(f.data,{...context,swapSlotOrder:1},'tickle','start').voice,undefined);
});

test('an equipped alternate unit uses its native skin reactions only for its own cast identity',()=>{
 const {data}=fixture();
 const rows=data.groups['11'].rows;
 data.groups['11']=costumeReactionGroup(12101,11,rows);
 const alternate={...context,heroUid:12101,skinUid:11};
 assert.equal(reactionAudio(data,alternate,'tickle','start').voice,'start');
 assert.equal(reactionAudio(data,{...alternate,heroUid:1},'tickle','start').voice,undefined);
 assert.equal(reactionAudio(data,{...alternate,heroUid:12102},'tickle','start').voice,undefined);
 data.groups['11']=costumeReactionGroup(12101,11,[...rows,{...rows[0],HeroUid:2}]);
 assert.equal(reactionAudio(data,alternate,'tickle','start').voice,undefined);
});
