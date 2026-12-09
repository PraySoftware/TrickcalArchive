export interface CameraState {x:number;y:number;scaleX:number;scaleY:number;rotation:number}
/** CN1.7 GetScenarioTextColor: Hidden wins over the text-style default. */
export function scenarioTextColor(dialogueEventType:number,ordinaryColor:number):number{return dialogueEventType===1?0xed8bfc:ordinaryColor;}
export function rgbaToHex(color?:{r?:number;g?:number;b?:number},fallback=0x333333):number{
  if(!color||!Number.isFinite(color.r)||!Number.isFinite(color.g)||!Number.isFinite(color.b))return fallback;
  const ch=(v:number)=>Math.round(Math.max(0,Math.min(1,v))*255);
  return (ch(color.r!)<<16)|(ch(color.g!)<<8)|ch(color.b!);
}
const zooms:Record<number,number>={5:1.5,6:2,7:2.25,8:2.75,9:3};
export function cameraTarget(previous:CameraState,type:number,x:number,y:number,value=0):CameraState {
  const out={...previous};
  if(type===0)return out;
  if(type===1||type===2){out.y+=(type===1?1:-1)*121*out.scaleY*(y||1);return out;}
  if(type===3||type===4){out.x+=(type===3?1:-1)*382*out.scaleX*(x||1);return out;}
  if(type===14)return {x:-382*x,y:-121*y,scaleX:1,scaleY:1,rotation:0};
  if(type in zooms||type===21){
    const k=type===21?(value>0?value:1.5):zooms[type];
    const tx=-382*x,ty=-121*y;
    if(tx*tx+ty*ty<1e-10){out.x*=k/out.scaleX;out.y*=k/out.scaleX;}
    else{out.x=tx*k;out.y=ty*k;}
    out.scaleX=out.scaleY=k;return out;
  }
  if(type===19){out.x*=x/out.scaleX;out.y*=y/out.scaleY;out.scaleX=x;out.scaleY=y;return out;}
  if(type===17||type===16){
    const tx=382*x*out.scaleX,ty=-121*y*out.scaleY;
    out.x=(type===16?out.x:0)+tx;out.y=(type===16?out.y:0)+ty;return out;
  }
  if(type===18){out.x=x;out.y=y;return out;}
  if(type===15){out.rotation=x*Math.PI/180;return out;}
  // Shake/Spin/Bounce are time-varying and handled by the scene animator.
  if([11,12,13,20].includes(type))return out;
  return out;
}
export function characterTransform(slot:number,id:number,options:{x?:number;y?:number;scale?:number;flip?:boolean}){
  const positions=[-764,-382,0,382,764,1361.25,-1361.25];
  const s=(Math.abs(options.scale??0)<1e-6?1:options.scale!)*1.5;
  return {x:Math.abs(options.x??0)<1e-6?(positions[slot]??0):options.x!,
    y:Math.abs(options.y??0)<1e-6?(id===20002?-10:-605):options.y!,
    scaleX:s*(options.flip?-1:1),scaleY:s};
}
export interface TextSpan {
  text:string;color:number;colorExplicit?:boolean;scale:number;alpha:number;
  bold:boolean;italic:boolean;underline?:boolean;strikethrough?:boolean;
  align?:'left'|'center'|'right';indent?:{value:number;unit:'px'|'%'|'em'};
}
const TMP_NAMED_COLORS:Record<string,string>={
  red:'ff0000',green:'008000',blue:'0000ff',white:'ffffff',black:'000000',yellow:'ffff00',
  cyan:'00ffff',aqua:'00ffff',magenta:'ff00ff',fuchsia:'ff00ff',gray:'808080',grey:'808080',
  orange:'ffa500',purple:'800080',lightblue:'add8e6',silver:'c0c0c0',maroon:'800000',
  olive:'808000',lime:'00ff00',teal:'008080',navy:'000080',
};
function parseTmpColor(raw:string):{color:number;alpha?:number}|undefined{
  const trimmed=raw.trim();
  const named=TMP_NAMED_COLORS[trimmed.toLowerCase()];
  let hex=named??trimmed.replace(/^#/,'');
  if(/^[a-f\d]{3,4}$/i.test(hex))hex=[...hex].map(c=>c+c).join('');
  if(!/^[a-f\d]{6}(?:[a-f\d]{2})?$/i.test(hex))return undefined;
  return {color:parseInt(hex.slice(0,6),16),alpha:hex.length===8?parseInt(hex.slice(6),16)/255:undefined};
}
function parseTmpLength(raw:string):{value:number;unit:'px'|'%'|'em'}|undefined{
  const m=/^\s*(-?\d+(?:\.\d+)?)\s*(%|em|px)?\s*$/i.exec(raw);
  if(!m)return undefined;
  const value=parseFloat(m[1]);
  if(!Number.isFinite(value))return undefined;
  const unit=(m[2]?.toLowerCase() as 'px'|'%'|'em'|undefined)??'px';
  return {value,unit};
}
export function parseText(raw:string,baseSize=52):TextSpan[]{
  const normalized=raw.replace(/\\r\\n|\\n/g,'\n').replace(/\\t/g,'\t');
  const defaults:Omit<TextSpan,'text'>={color:0x323232,colorExplicit:false,scale:1,alpha:1,bold:false,italic:false,underline:false,strikethrough:false,align:undefined,indent:undefined};
  let style:Omit<TextSpan,'text'>={...defaults};const stack:{tag:string;style:Omit<TextSpan,'text'>}[]=[];const result:TextSpan[]=[];
  const regex=/<[^>]*>|[^<]+/g;
  for(const match of normalized.matchAll(regex)){
    const part=match[0];
    if(!part.startsWith('<')){result.push({...style,text:part});continue;}
    if(/^<br\s*\/?\s*>$/i.test(part)){result.push({...style,text:'\n'});continue;}
    // TMP shorthand hex color tag: <#RRGGBB> or <#RRGGBBAA>
    const shortColor=/^<(#?[a-f\d]{3,8})>$/i.exec(part);
    if(shortColor&&shortColor[1].startsWith('#')){
      const parsed=parseTmpColor(shortColor[1]);
      if(parsed){stack.push({tag:'color',style:{...style}});style.color=parsed.color;style.colorExplicit=true;if(parsed.alpha!==undefined)style.alpha=parsed.alpha;}
      continue;
    }
    const close=/^<\/(\w+)/.exec(part);
    if(close){const index=stack.findLastIndex(x=>x.tag===close[1].toLowerCase());if(index>=0){style=stack[index].style;stack.splice(index);}continue;}
    const open=/^<(\w+)(?:\s*=\s*["']?([^>"']+))?/.exec(part);if(!open)continue;
    const tag=open[1].toLowerCase(),value=(open[2]??'').trim();
    if(!['color','size','b','i','u','s','alpha','align','indent'].includes(tag))continue;
    stack.push({tag,style:{...style}});
    if(tag==='color'){
      const parsed=parseTmpColor(value);
      if(parsed){style.color=parsed.color;style.colorExplicit=true;if(parsed.alpha!==undefined)style.alpha=parsed.alpha;}
    }else if(tag==='size'){
      const n=parseFloat(value);
      if(Number.isFinite(n)&&n>0)style.scale=value.endsWith('%')?n/100:value.toLowerCase().endsWith('em')?n:n/baseSize;
    }else if(tag==='alpha'){
      const a=parseInt(value.replace('#',''),16);
      if(Number.isFinite(a))style.alpha=Math.max(0,Math.min(1,a/255));
    }else if(tag==='b')style.bold=true;
    else if(tag==='i')style.italic=true;
    else if(tag==='u')style.underline=true;
    else if(tag==='s')style.strikethrough=true;
    else if(tag==='align'){
      const dir=value.toLowerCase();
      if(dir==='left'||dir==='center'||dir==='right')style.align=dir;
    }else if(tag==='indent'){
      const len=parseTmpLength(value);
      if(len)style.indent=len;
    }
  }
  return result;
}
export interface Glyph extends TextSpan {width:number}
export function wrapGlyphs(spans:TextSpan[],width:number,measure:(glyph:TextSpan)=>number):Glyph[][] {
  const lines:Glyph[][]=[[]];let used=0;
  for(const span of spans){
    for(const {segment} of new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(span.text)){
      if(segment==='\n'){lines.push([]);used=0;continue;}
      const glyph={...span,text:segment},w=measure(glyph);
      if(used+w>width&&lines.at(-1)!.length){lines.push([]);used=0;}
      lines.at(-1)!.push({...glyph,width:w});used+=w;
    }
  }
  return lines;
}
