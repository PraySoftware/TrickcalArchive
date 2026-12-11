import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {InteractionAudio,previewAffinityLevel,reactionAudio,type InteractionData} from '../src/engine/interactions.ts';
const data=JSON.parse(readFileSync('public/data/interactions.json','utf8')) as InteractionData;

test('standalone preview defaults to affinity five for missing or invalid URL values',()=>{
 for(const raw of [undefined,null,'',' ','0','-1','Infinity','NaN','invalid']){
  assert.equal(previewAffinityLevel(raw),5,`URL affinity ${String(raw)}`);
 }
});

test('explicit positive finite URL affinity overrides preserve native selection gates',()=>{
 for(const [raw,expected] of [['1',1],['5',5],['20',20],['2.5',2.5]] as const){
  assert.equal(previewAffinityLevel(raw),expected);
 }
 assert.equal(reactionAudio(data,{heroUid:10006,reactionLevel:1,affinityLevel:previewAffinityLevel('1')},'smash','end').voice,undefined);
});
test('exact normal Erpin skin and actor select their own gated end voice',()=>{
 const row=reactionAudio(data,{heroUid:10016,reactionLevel:1,affinityLevel:1},'pinch','end');assert.equal(row.skinUid,1001601);assert.equal(row.voice,'Voice_Erpin_Touch1');
 assert.equal(reactionAudio(data,{heroUid:10016,reactionLevel:1,affinityLevel:0},'pinch','end').voice,undefined);
});
test('skin groups never cross actor identity and cancel produces no audio',()=>{
 assert.equal(reactionAudio(data,{heroUid:10006,skinUid:1001601,reactionLevel:3,affinityLevel:20},'pat','end').voice,undefined);
 assert.equal(reactionAudio(data,{heroUid:10016,reactionLevel:3,affinityLevel:20},'pinch','cancel').sfx,undefined);
 assert.equal(reactionAudio(data,{heroUid:10016,reactionLevel:3,affinityLevel:20},'pinch','end').voice,'Voice_Erpin_Touch1_2');
});

const smashCases=[
 {heroUid:10006,name:'Ner',minimumAffinity:5},
 {heroUid:10016,name:'Erpin',minimumAffinity:5},
 {heroUid:10018,name:'Ashur',minimumAffinity:5},
 {heroUid:10032,name:'Marie',minimumAffinity:5},
 {heroUid:10039,name:'Mayo',minimumAffinity:5},
 {heroUid:20002,name:'Youngchun',minimumAffinity:1},
];
function checkVoiceFile(url:string){
 const bytes=readFileSync('public'+url);
 if(url.endsWith('.wav')){
  assert.equal(bytes.toString('ascii',0,4),'RIFF');
  assert.equal(bytes.toString('ascii',8,12),'WAVE');
  assert.ok(bytes.length>44,url);
  return;
 }
 assert.ok(url.endsWith('.mp3'),url);
 let offset=0;
 if(bytes.toString('ascii',0,3)==='ID3'){
  const size=bytes.subarray(6,10);
  assert.ok(size.length===4&&size.every(n=>n<128),url);
  offset=10+size.reduce((n,b)=>128*n+b,0)+(bytes[5]&16?10:0);
 }
 const bitrateV1=[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320];
 const bitrateV2=[0,8,16,24,32,40,48,56,64,80,96,112,128,144,160];
 const sampleRates=[44100,48000,32000];
 // Check an actual Layer III frame and its successor, beyond any metadata tag.
 for(let frame=0;frame<2;frame++){
  assert.ok(offset+4<=bytes.length,url);
  const header=bytes.readUInt32BE(offset),version=(header>>>19)&3;
  const bitrateIndex=(header>>>12)&15,rateIndex=(header>>>10)&3;
  assert.equal(header>>>21,0x7ff,url);
  assert.equal((header>>>17)&3,1,url);
  assert.ok(version!==1&&bitrateIndex>0&&bitrateIndex<15&&rateIndex<3,url);
  const kbps=(version===3?bitrateV1:bitrateV2)[bitrateIndex];
  const rate=sampleRates[rateIndex]/(version===3?1:version===2?2:4);
  offset+=Math.floor((version===3?144000:72000)*kbps/rate)+((header>>>9)&1);
  assert.ok(offset<=bytes.length,url);
 }
}
for(const {heroUid,name,minimumAffinity} of smashCases){
 test(`${name} real smash rows keep the affinity gate and resolve both prepared voice files`,()=>{
  const context={heroUid,reactionLevel:1,affinityLevel:minimumAffinity};
  for(const [phase,suffix] of [['end','1'],['end2','2']] as const){
   assert.equal(reactionAudio(data,{...context,affinityLevel:minimumAffinity-1},'smash',phase).voice,undefined);
   const expected=`Voice_${name}_DutchRubEnd${suffix}`;
   assert.equal(reactionAudio(data,context,'smash',phase).voice,expected);
   checkVoiceFile(data.assets[expected].url);
   const japanese=data.audioLocales?.jpn?.[expected];
   if(japanese)checkVoiceFile(japanese);
  }
 });
 test(`${name} real smash End1 and End2 dispatch their own voices once`,()=>{
  const played:{key:string;channel:string}[]=[];
  const interaction=new InteractionAudio(data,(key,channel)=>{played.push({key,channel});return null;});
  const context={heroUid,reactionLevel:1,affinityLevel:previewAffinityLevel(undefined)};
  interaction.enter({slot:0,gesture:'smash',phase:'end'},context);
  interaction.enter({slot:0,gesture:'smash',phase:'end2'},context);
  interaction.tick();interaction.tick();
  assert.deepEqual(played,[
   {key:'SFX_DutchRub_Default',channel:'sfx'},
   {key:`Voice_${name}_DutchRubEnd1`,channel:'voice'},
   {key:`Voice_${name}_DutchRubEnd2`,channel:'voice'},
  ]);
 });
}
