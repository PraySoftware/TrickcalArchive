import test from 'node:test';
import assert from 'node:assert/strict';
import {dialogueVoiceKey} from '../src/engine/dialogue-voice.ts';
test('ordinary dialogue selects the Sender resource rather than a colliding voice basename',()=>{
 const speakers={heroes:{'1':'Kommy','2':'KommySwim'},npcs:[20001]};
 assert.equal(dialogueVoiceKey({Sender:1,Voice:'Voice_Kommy_Anger2'},speakers),'Audio/Voice/Hero/Kommy/Voice_Kommy_Anger2');
 assert.equal(dialogueVoiceKey({Sender:2,Voice:'Voice_Kommy_Anger2'},speakers),'Audio/Voice/Hero/KommySwim/Voice_Kommy_Anger2');
 assert.equal(dialogueVoiceKey({Sender:20001,Voice:'Hello'},speakers),'Audio/Voice/NPC/Hello');
 assert.equal(dialogueVoiceKey({Sender:0,Voice:'Hello'},speakers),undefined);
 assert.equal(dialogueVoiceKey({Sender:999,Voice:'Hello'},speakers),undefined);
 assert.equal(dialogueVoiceKey({Voice:'Legacy'}),'Legacy');
});
