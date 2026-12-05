import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveHistoryRows} from '../src/engine/history-portraits.ts';
const portraits={units:{'10016':{defaultSprite:'erpin/default',defaultSkinUid:110016,displayName:'埃尔芬'},'20003':{defaultSprite:'citizen',displayName:'居民'}},skins:{'110016':{sprite:'erpin/normal',skinKey:'Normal',unitUid:10016},'210016':{sprite:'erpin/event',skinKey:'Event_1',unitUid:10016}}};
const events:Record<string,any>={
 '50':{Uid:50,Sender:10016,SenderName:'Question'},'60':{Uid:60,Sender:10016,SenderName:'Question'},
 '70':{Uid:70,Sender:10016,SenderName:'SameTranslation'},'80':{Uid:80,Sender:0,SenderName:'Player'},
 '90':{Uid:90,Sender:0,SenderName:''},'100':{Uid:100,Sender:20003,SenderName:''},
};
const characters:Record<string,any>={'50':{Characters:[0,10016],CharacterTypes:[0,2]},'60':{Characters:[10016],CharacterTypes:[0]},'70':{Characters:[10016],CharacterTypes:[0],Skins:['Normal'],SkinKeys:['Event_1']}};
const entries=(uids:number[])=>uids.map(uid=>({uid,text:'台词',sender:events[uid].SenderName}));
const context={events,characters,texts:{Question:'？？？',SameTranslation:'？？？'},portraits,playerName:'自定义教主'};

test('Hidden log stays readable and replayable but has no scene-seek action; InfoText is not a log row',()=>{
 const {rows}=resolveHistoryRows([{uid:1,text:'心声',sender:''},{uid:2,text:'地点',sender:''}],{
  ...context,events:{1:{Uid:1,TextIndex:'a',TextType:7,DialogueEventType:1,Voice:'hidden_voice'},2:{Uid:2,TextIndex:'b',TextType:6}},characters:{}});
 assert.equal(rows.length,1);assert.equal(rows[0].voice,'hidden_voice');assert.equal(rows[0].canSeek,false);assert.equal(rows[0].isMind,true);
});
test('history uses Dialogue HeroHead skin portraits and source silhouette type',()=>{
 const {rows,diagnostics}=resolveHistoryRows(entries([50,60,70]),context);
 assert.deepEqual(rows[0].portrait,{sprite:'erpin/normal',silhouette:true});
 assert.equal(rows[0].sender,'？？？');assert.equal(rows[1].sameSender,true);
 assert.equal(rows[2].sameSender,false,'translated equal names must not collapse different source keys');
 assert.deepEqual(rows[2].portrait,{sprite:'erpin/event',silhouette:false});assert.deepEqual(diagnostics,[]);
});
test('Player/narration have no portrait and NPC resolves UnitInfo without a standing actor',()=>{
 const {rows}=resolveHistoryRows(entries([80,90,100]),context);
 assert.equal(rows[0].sender,'自定义教主');assert.equal(rows[0].portrait,undefined);
 assert.equal(rows[1].sender,'');assert.equal(rows[1].portrait,undefined);
 assert.equal(rows[2].sender,'居民');assert.equal(rows[2].portrait?.sprite,'citizen');
});
test('a wrong-unit skin cannot leak another hero portrait; missing identities are diagnosed',()=>{
 const {rows,diagnostics}=resolveHistoryRows([{uid:1,text:'台词',sender:''},{uid:2,text:'未知',sender:''}],{
  ...context,events:{'1':{Uid:1,Sender:20003},'2':{Uid:2,Sender:999}},characters:{'1':{Characters:[20003],SkinKeys:['Event_1']}}
 });
 assert.equal(rows[0].portrait?.sprite,'citizen');assert.equal(rows[1].portrait,undefined);
 assert.equal(diagnostics[0]?.kind,'missing-history-portrait');
});
test('voice replay remains available on repeated speakers and does not depend on portrait or asset availability',()=>{
 const {rows}=resolveHistoryRows([{uid:1,text:'一句',sender:''},{uid:2,text:'继续',sender:''},{uid:3,text:'无声',sender:''}],{
  ...context,events:{'1':{Uid:1,Sender:0,SenderName:'Player',Voice:'voice_a'},'2':{Uid:2,Sender:0,SenderName:'Player',Voice:'voice_b'},'3':{Uid:3,Sender:0,Voice:''}},characters:{}
 });
 assert.equal(rows[0].voice,'voice_a');assert.equal(rows[0].portrait,undefined);
 assert.equal(rows[1].voice,'voice_b');assert.equal(rows[1].sameSender,true);
 assert.equal(rows[2].voice,undefined);
});
