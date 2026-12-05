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
for(const {heroUid,name,minimumAffinity} of smashCases){
 test(`${name} real smash rows keep the affinity gate and resolve both prepared voice files`,()=>{
  const context={heroUid,reactionLevel:1,affinityLevel:minimumAffinity};
  for(const [phase,suffix] of [['end','1'],['end2','2']] as const){
   assert.equal(reactionAudio(data,{...context,affinityLevel:minimumAffinity-1},'smash',phase).voice,undefined);
   const expected=`Voice_${name}_DutchRubEnd${suffix}`;
   assert.equal(reactionAudio(data,context,'smash',phase).voice,expected);
   const wave=readFileSync('public'+data.assets[expected].url);
   assert.equal(wave.toString('ascii',0,4),'RIFF');
   assert.equal(wave.toString('ascii',8,12),'WAVE');
   assert.ok(wave.length>44,'the selected source must contain audio data');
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
