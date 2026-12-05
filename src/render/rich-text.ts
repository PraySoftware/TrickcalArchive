import {Container,Text,TextMetrics,TextStyle,type IDestroyOptions} from 'pixi.js';
import {parseText,wrapGlyphs,type TextSpan} from './model.ts';

export const FONT_FAMILY=['KN Bobohei','ONE Mobile POP','DFP-Pop1-W9'];
export class RichTextBox extends Container {
  private glyphs:Text[]=[];
  private last='';
  private sequence:string[]=[];
  measuredWidth=0;measuredHeight=0;
  setText(raw:string,width:number,fontSize=52,align:'left'|'center'|'right'='center',lineHeight=1.1,color=0x323232){
    const key=JSON.stringify([raw,width,fontSize,align,lineHeight,color]);if(key===this.last)return;
    this.last=key;for(const glyph of this.glyphs)glyph.destroy({texture:true,baseTexture:true});this.glyphs=[];this.removeChildren();
    const styleFor=(span:TextSpan)=>new TextStyle({fontFamily:FONT_FAMILY,fontSize:fontSize*span.scale,fontWeight:span.bold?'bold':'normal',fontStyle:span.italic?'italic':'normal',fill:span.color,padding:4});
    const spans=parseText(raw,fontSize).map(s=>({...s,color:s.color===0x323232?color:s.color}));
    this.sequence=[...new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(spans.map(s=>s.text).join(''))].map(s=>s.segment);
    const lines=wrapGlyphs(spans,Math.max(1,width),g=>TextMetrics.measureText(g.text,styleFor(g)).width);
    this.measuredWidth=Math.max(0,...lines.map(l=>l.reduce((s,g)=>s+g.width,0)));
    let y=0;
    for(const line of lines){
      const total=line.reduce((sum,g)=>sum+g.width,0),h=Math.max(fontSize,...line.map(g=>fontSize*g.scale))*lineHeight;
      let x=align==='center'?(width-total)/2:align==='right'?width-total:0;
      for(const glyph of line){const text=new Text(glyph.text,styleFor(glyph));text.alpha=glyph.alpha;text.position.set(x,y);text.eventMode='none';this.addChild(text);this.glyphs.push(text);x+=glyph.width;}
      y+=h;
    }
    this.measuredHeight=y;
  }
  reveal(count:number){const visible=this.sequence.slice(0,count).filter(g=>g!=='\n').length;this.glyphs.forEach((g,i)=>g.visible=i<visible);}
  override destroy(options?:boolean|IDestroyOptions){for(const glyph of this.glyphs)glyph.destroy({texture:true,baseTexture:true});this.glyphs=[];super.destroy(options);}
}
