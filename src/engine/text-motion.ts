/** Source: CN 1.7 DialogueClientExtensions.GetBubbleMoveType (0x6f03394). */
export function getBubbleMoveType(textType:number,rawBubbleMove=0):number {
  if([4,5,6,13,14,15,16,19].includes(textType))return 1;
  return rawBubbleMove!==0?rawBubbleMove:textType===8?2:1;
}

export type BubbleMotion='fade'|'bounce';
export type OrdinaryTextKind='normal'|'anime'|'clear';
export const textMotionTiming=Object.freeze({
  normalIntro:0.30000001192092896,normalOutro:0.20000000298023224,
  animeIntro:0.30000001192092896,animeOutro:0.10000000149011612,
  clearIntro:.5,clearOutro:0.20000000298023224,
});

/** Source DialogueText subclasses mapped to verified intro/outro state-machine kinds. */
export function getTextMotion(textType:number,rawBubbleMove=0):{kind:OrdinaryTextKind;moveType:number}|undefined {
  if([3,13,14,15].includes(textType))return {kind:'anime',moveType:getBubbleMoveType(textType,rawBubbleMove)};
  if(textType===7)return {kind:'clear',moveType:getBubbleMoveType(textType,rawBubbleMove)};
  if([0,1,2,8,9,10,11].includes(textType))return {kind:'normal',moveType:getBubbleMoveType(textType,rawBubbleMove)};
  return undefined;
}
