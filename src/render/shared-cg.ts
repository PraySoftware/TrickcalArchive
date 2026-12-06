/** DialogueFullCG.GetSpineAnimationName and SetAnimation, CN 1.7.0.
 * Exact sender base is preferred; _Idle/_Enter suffixes are independently optional.
 */
export function sharedCGAnimation(key:string,senderResource:string|undefined,names:readonly string[]):{enter:string|undefined;loop:string} {
 const available=new Set(names),sender=senderResource?key+'_Sender_'+senderResource:'';
 const base=sender&&available.has(sender)?sender:key;
 const loop=available.has(base+'_Idle')?base+'_Idle':base;
 if(!available.has(loop))throw Error('Shared CG animation missing: '+key);
 return {enter:available.has(base+'_Enter')?base+'_Enter':undefined,loop};
}
