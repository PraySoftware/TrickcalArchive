async (page) => {
 await page.goto('http://127.0.0.1:5180');await page.waitForFunction(()=>window.audioPlayer&&!window.audioPlayer.engine.snapshot().loading);
 await page.getByRole('button',{name:'播放',exact:true}).click();
 const result=await page.evaluate(async()=>{
  const {engine:e,library}=window.audioPlayer;e.pause();e.setVolume(0);e.setLoop('off');
  const samples=3840,rate=48000,bytes=new ArrayBuffer(44+samples*2),v=new DataView(bytes);
  const str=(at,s)=>{for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i));};
  str(0,'RIFF');v.setUint32(4,36+samples*2,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,samples*2,true);for(let i=0;i<samples;i++)v.setInt16(44+i*2,5000+Math.round(1000*Math.sin(i*.1)),true);
  const url=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));
  await e.load({...library.tracks[0],id:'finite-fixture',url,duration:.08,bytes:bytes.byteLength},true,3);
  const player=e.player,source=[...player._activeSources][0],duration=source._stopTime-source._startTime;
  await new Promise(r=>setTimeout(r,145));const same=player===e.player;
  await new Promise(r=>setTimeout(r,250));const next=e.snapshot().track.id;
  e.pause();URL.revokeObjectURL(url);return {duration,same,next};
 });
 if(Math.abs(result.duration-.24)>1e-6||!result.same||result.next==='finite-fixture')throw Error('Finite whole-track playback failed: '+JSON.stringify(result));
 const offline=await page.evaluate(async()=>{
  const url=performance.getEntriesByType('resource').find(x=>/deps\/tone\.js/.test(x.name)).name,Tone=await import(url);let expected;
  const out=await Tone.Offline(c=>{const b=c.createBuffer(1,4800,48000);expected=b.getChannelData(0);for(let i=0;i<4800;i++)expected[i]=.2+.05*Math.sin(i*.03);new Tone.Player({url:b,loop:true,loopStart:0,loopEnd:.1,fadeIn:0,fadeOut:0}).toDestination().start(0,0,.3);},.5,1,48000);
  const a=out.getChannelData(0);let error=0,tail=0;for(let i=0;i<14400;i++)error=Math.max(error,Math.abs(a[i]-expected[i%4800]));for(let i=14400;i<a.length;i++)tail=Math.max(tail,Math.abs(a[i]));return {error,tail,loopSamples:14400,totalSamples:a.length};
 });
 if(offline.error>1e-6||offline.tail!==0)throw Error('Finite loop samples mismatched');
 return {wholeTrack:result,offline};
}
