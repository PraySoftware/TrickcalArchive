/** Channel mix gains: BGM 25%, voice 50%, SFX 95% (compensating for quieter SFX mastering headroom). */
export function nativeChannelGains(options:{bgm:number;voice:number;sfx:number},master=1){
  const clamp=(v:number)=>Math.max(0,Math.min(1,v));
  const m=clamp(master);
  return {bgm:clamp(options.bgm)*m*.25,voice:clamp(options.voice)*m*.5,sfx:clamp(options.sfx)*m*.95};
}
