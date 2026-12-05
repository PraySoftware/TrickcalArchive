export interface AudioPort extends EventTarget {
  src:string;volume:number;loop:boolean;currentTime:number;duration:number;
  readonly paused?:boolean;readonly ended?:boolean;
  readonly readyState?:number;
  play():Promise<void>;pause():void;
}
export const VOICE_INTERRUPTED_EVENT='voice-interrupted';
