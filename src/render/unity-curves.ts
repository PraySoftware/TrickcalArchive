type Segment={time:number;c:number[]};
export type Curve=Segment[];
export function crc32(text:string){let crc=0xffffffff;for(const byte of new TextEncoder().encode(text)){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return(crc^0xffffffff)>>>0;}
/** Unity streamed keys store a cubic in seconds since the key, not Hermite tangents. */
export function decodeCurves(data:any):Curve[]{
  const stream=data?.m_StreamedClip??{data:[],curveCount:0},dense=data?.m_DenseClip??{m_CurveCount:0},constants=data?.m_ConstantClip?.data??[];
  const streamedCount=stream.curveCount+(stream.discreteCurveCount??0);
  const curves:Curve[]=Array.from({length:streamedCount+dense.m_CurveCount+constants.length},()=>[]);
  const words=stream.data as number[],buffer=new ArrayBuffer(words.length*4),view=new DataView(buffer);words.forEach((v,i)=>view.setUint32(i*4,v,true));
  let at=0;while(at+8<=buffer.byteLength){const time=view.getFloat32(at,true),count=view.getUint32(at+4,true);at+=8;if(count>100000)throw Error('Invalid Unity streamed curve frame');
    for(let i=0;i<count&&at+20<=buffer.byteLength;i++){const index=view.getUint32(at,true),c=Array.from({length:4},(_,j)=>view.getFloat32(at+4+j*4,true));at+=20;
      if(index>=curves.length)throw Error('Invalid Unity curve index');if(time===-Infinity)curves[index].push({time:-Infinity,c:[0,0,0,c[3]]});else if(Number.isFinite(time))curves[index].push({time,c});}
  }
  for(let channel=0;channel<dense.m_CurveCount;channel++)for(let frame=0;frame<dense.m_FrameCount;frame++){
    const value=dense.m_SampleArray[frame*dense.m_CurveCount+channel],next=dense.m_SampleArray[(frame+1)*dense.m_CurveCount+channel]??value;
    curves[streamedCount+channel].push({time:dense.m_BeginTime+frame/dense.m_SampleRate,c:[0,0,(next-value)*dense.m_SampleRate,value]});
  }
  constants.forEach((value:number,i:number)=>curves[streamedCount+dense.m_CurveCount+i].push({time:-Infinity,c:[0,0,0,value]}));return curves;
}
export function evaluateCurve(curve:Curve|undefined,time:number){if(!curve?.length)return 0;let key=curve[0];for(const next of curve){if(next.time>time)break;key=next;}const dt=Number.isFinite(key.time)?Math.max(0,time-key.time):0;return((key.c[0]*dt+key.c[1])*dt+key.c[2])*dt+key.c[3];}
