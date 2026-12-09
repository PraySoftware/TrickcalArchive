/** Prepared audio bytes keep playback on the same single voice channel without a
 * second request at the instant an animation/event starts. Page lifetime cache. */
const audio=new Map<string,string>();
const audioBlobs=new Map<string,Blob>();
const audioBytes=new Map<string,ArrayBuffer>();
export const preparedAudioURL=(url:string)=>audio.get(url)??url;
export const preparedAudioBlob=(url:string)=>audioBlobs.get(url);
export const preparedAudioBytes=(url:string)=>audioBytes.get(url);
export function storePreparedAudio(url:string,blob:Blob,bytes?:ArrayBuffer){
  if(!audio.has(url))audio.set(url,URL.createObjectURL(blob));
  if(!audioBlobs.has(url))audioBlobs.set(url,blob);
  if(bytes&&!audioBytes.has(url))audioBytes.set(url,bytes);
}
export const hasPreparedAudio=(url:string)=>audio.has(url);
