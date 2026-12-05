/** Prepared audio bytes keep playback on the same single voice channel without a
 * second request at the instant an animation/event starts. Page lifetime cache. */
const audio=new Map<string,string>();
export const preparedAudioURL=(url:string)=>audio.get(url)??url;
export function storePreparedAudio(url:string,blob:Blob){if(!audio.has(url))audio.set(url,URL.createObjectURL(blob));}
export const hasPreparedAudio=(url:string)=>audio.has(url);
