/** Native InfoText inserts the original first-character style around UTF-16 index 0. */
export function formatInfoText(text:string):string{
  return text?'<color=#237526><size=135%>'+text.slice(0,1)+'</color></size>'+text.slice(1):'';
}
