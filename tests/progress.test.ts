import test from 'node:test';
import assert from 'node:assert/strict';
import {progressEndUid,dialogueProgress} from '../src/engine/progress.ts';

test('native progress follows the first nonloop branch and includes a final hidden event, ignoring orphan maximum UIDs',()=>{
 const events={10:{Uid:10,NextEvent:0,Branchs:[20,30],BranchTexts:['repeat','continue']},20:{Uid:20,NextEvent:10},30:{Uid:30,NextEvent:40},40:{Uid:40,NextEvent:0,HiddenEvent:45},45:{Uid:45,NextEvent:0},999:{Uid:999,NextEvent:0}};
 assert.equal(progressEndUid(events),45);
 assert.equal(dialogueProgress(30,45),2/3);
 assert.equal(dialogueProgress(100,45),1);
 assert.equal(dialogueProgress(10,0),0);
});

test('native progress loop detection stops at the next branch and traversal itself terminates cycles',()=>{
 const events={10:{Uid:10,NextEvent:0,Branchs:[20],BranchTexts:['nested']},20:{Uid:20,NextEvent:0,Branchs:[10],BranchTexts:['back']}};
 assert.equal(progressEndUid(events),20);
 assert.equal(progressEndUid({30:{Uid:30,NextEvent:0}}),0);
});

test('source IsContainsBranch ignores unlabelled targets except for explicit BranchType7',()=>{
 assert.equal(progressEndUid({10:{Uid:10,NextEvent:20,Branchs:[30],BranchTexts:['']},20:{Uid:20,NextEvent:0},30:{Uid:30,NextEvent:0}}),20);
 assert.equal(progressEndUid({10:{Uid:10,NextEvent:20,BranchType:7,Branchs:[30],BranchTexts:['']},20:{Uid:20,NextEvent:0}}),10);
});
