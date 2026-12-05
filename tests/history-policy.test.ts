import test from 'node:test';import assert from 'node:assert/strict';
import {isHistoryEvent,canSeekHistory} from '../src/engine/history-policy.ts';
const normal={TextIndex:'source-key',TextType:7,CGType:0,SpecialEvent:'',ForceAuto:0,DialogueEventType:0};
test('native log filters skip non-dialogue labels, cinematic CG and exact QTE marker',()=>{
 assert.equal(isHistoryEvent(normal),true);
 for(const TextType of [4,5,6,16])assert.equal(isHistoryEvent({...normal,TextType}),false);
 for(const CGType of [4,8])assert.equal(isHistoryEvent({...normal,CGType}),false);
 assert.equal(isHistoryEvent({...normal,TextIndex:''}),false);
 assert.equal(isHistoryEvent({...normal,SpecialEvent:'QTEEvent'}),false);
 assert.equal(isHistoryEvent({...normal,SpecialEvent:'QTEEvent-extra'}),true);
});
test('Hidden and force-auto-five rows remain readable but cannot be scene-seek destinations',()=>{
 for(const delta of [{DialogueEventType:1},{ForceAuto:5}]){assert.equal(isHistoryEvent({...normal,...delta}),true);assert.equal(canSeekHistory({...normal,...delta}),false);}
 assert.equal(canSeekHistory(normal),true);
});
