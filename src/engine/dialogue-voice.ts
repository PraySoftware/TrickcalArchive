import {resolveScriptReaction,type ScriptReactionSpeakers} from './script-reactions.ts';

/** Native dialogue and Reaction use the same Sender resource path, on separate sources. */
export function dialogueVoiceKey(event:Record<string,unknown>,speakers?:ScriptReactionSpeakers):string|undefined {
 if(!event.Voice)return;
 if(!speakers)return String(event.Voice);
 return resolveScriptReaction({...event,Reaction:event.Voice},speakers)?.key;
}
