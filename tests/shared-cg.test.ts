import test from 'node:test';
import assert from 'node:assert/strict';
import {sharedCGAnimation} from '../src/render/shared-cg.ts';
test('native shared CG selects sender animation only when the exact sender base exists',()=>{
 const names=['CG_A_Idle','CG_A_Enter','CG_A_Sender_Ner'];
 assert.deepEqual(sharedCGAnimation('CG_A','Ner',names),{enter:undefined,loop:'CG_A_Sender_Ner'});
 assert.deepEqual(sharedCGAnimation('CG_A','Erpin',names),{enter:'CG_A_Enter',loop:'CG_A_Idle'});
});
test('shared CG accepts authored base without Idle suffix and does not invent a missing animation',()=>{
 assert.deepEqual(sharedCGAnimation('CG_A',undefined,['CG_A']),{enter:undefined,loop:'CG_A'});
 assert.throws(()=>sharedCGAnimation('CG_B',undefined,['CG_A_Idle']),/missing.*CG_B/i);
});
