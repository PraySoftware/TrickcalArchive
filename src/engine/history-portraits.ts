import type {HistoryEntry} from './story.ts';
import type {HistoryRow} from '../ui/history-row.ts';
import {canSeekHistory,isHistoryEvent,type HistoryEvent} from './history-policy.ts';
import {applyPlayerName} from './player-profile.ts';

export interface HistoryPortraits {
  units:Record<string,{defaultSprite?:string;defaultSkinUid?:number;displayName?:string;color?:string;[key:string]:unknown}>;
  skins:Record<string,{sprite:string;skinKey:string;unitUid:number}>;
}
interface HistoryContext {
  events:Record<string,HistoryEvent&{Uid:number;Sender?:number;SenderName?:string;Voice?:string}>;
  characters:Record<string,{Characters:number[];[key:string]:unknown}>;
  texts:Record<string,string>;
  portraits?:HistoryPortraits;
  playerName:string;
  charactersInfo?:Record<string,{displayName:string;color?:string}>;
  equippedSkins?:Record<string,number>;
}
/** Logs retain DialogueData identities; portraits are resolved when opening the log. */
export function resolveHistoryRows(entries:readonly HistoryEntry[],context:HistoryContext){
  const diagnostics:{kind:string;uid:number;sender:number}[]=[],rows:HistoryRow[]=[];
  let previous:{Sender?:number;SenderName?:string}|undefined;
  for(const entry of entries){
    const event=context.events[String(entry.uid)];
    if(!event){diagnostics.push({kind:'missing-history-event',uid:entry.uid,sender:0});continue;}
    if(!isHistoryEvent(event,entry.text))continue;
    const id=Number(event.Sender??0),name=event.SenderName??'',unit=context.portraits?.units[String(id)];
    const resolvedText=applyPlayerName(entry.text,context.playerName);
    const row:HistoryRow={uid:entry.uid,text:resolvedText,canSeek:canSeekHistory(event,resolvedText),isMind:event.DialogueEventType===1,
      sender:name==='Player'?context.playerName:context.texts[name]??context.texts[String(unit?.nameKey)]??unit?.displayName??context.charactersInfo?.[String(id)]?.displayName??'',
      sameSender:Boolean(previous&&Number(previous.Sender??0)===id&&(previous.SenderName??'')===name)};
    if(event.Voice)row.voice=event.Voice;
    const hex=unit?.color??context.charactersInfo?.[String(id)]?.color;
    if(hex&&/^#[a-f\d]{6}(?:[a-f\d]{2})?$/i.test(hex))row.identityColor={r:parseInt(hex.slice(1,3),16)/255,g:parseInt(hex.slice(3,5),16)/255,b:parseInt(hex.slice(5,7),16)/255,a:hex.length===9?parseInt(hex.slice(7,9),16)/255:1};
    if(id>0){
      const frame=context.characters[String(entry.uid)],slot=frame?.Characters.indexOf(id)??-1;
      const types=Array.isArray(frame?.CharacterTypes)?frame.CharacterTypes:[];
      // SkinKeys routes SkinInfo; Skins selects the standing skeleton's skin.
      const keys=Array.isArray(frame?.SkinKeys)?frame.SkinKeys:[];
      const skin=slot>=0?keys[slot]:undefined;
      const skins=context.portraits?.skins??{};
      const equipped=skins[String(context.equippedSkins?.[String(id)])];
      const requested=equipped?.unitUid===id?equipped:skin?Object.values(skins).find(s=>s.unitUid===id&&s.skinKey===skin):undefined;
      const defaultSkin=unit?.defaultSkinUid?skins[String(unit.defaultSkinUid)]:undefined;
      const sprite=requested?.sprite??(defaultSkin?.unitUid===id?defaultSkin.sprite:undefined)??unit?.defaultSprite;
      if(sprite)row.portrait={sprite,silhouette:slot>=0&&[2,3,5,7].includes(Number(types[slot]??0))};
      else diagnostics.push({kind:'missing-history-portrait',uid:entry.uid,sender:id});
    }
    rows.push(row);previous=event;
  }
  return {rows,diagnostics};
}
