import {Assets, Container, Geometry, Graphics, Mesh, Program, Shader, type Texture, type IDestroyOptions, type Renderer} from 'pixi.js';
import {parseText, type TextSpan} from './model.ts';

export interface TmpGlyphMetrics {m_Width:number;m_Height:number;m_HorizontalBearingX:number;m_HorizontalBearingY:number;m_HorizontalAdvance:number}
export interface TmpGlyph {m_Index:number;m_Metrics:TmpGlyphMetrics;m_GlyphRect:{m_X:number;m_Y:number;m_Width:number;m_Height:number};m_Scale:number;m_AtlasIndex:number}
export interface TmpCharacter {m_Unicode:number;m_GlyphIndex:number;m_Scale:number}
interface Adjustment {m_GlyphIndex:number;m_GlyphValueRecord:{m_XPlacement:number;m_YPlacement:number;m_XAdvance:number;m_YAdvance:number}}
interface Pair {m_FirstAdjustmentRecord:Adjustment;m_SecondAdjustmentRecord:Adjustment;m_FeatureLookupFlags?:number}
export interface TmpMaterial {m_Name?:string;m_ValidKeywords?:string[];m_InvalidKeywords?:string[];m_SavedProperties?:{m_Floats?:[string,number][];m_Colors?:[string,{r:number;g:number;b:number;a:number}][]}}
export interface TmpFontRecord {
  objectKey?:string;
  data:{m_Name?:string;m_FaceInfo:{m_PointSize:number;m_Scale:number;m_LineHeight:number;m_AscentLine:number;m_DescentLine:number;m_TabWidth?:number};
    m_GlyphTable:TmpGlyph[];m_CharacterTable:TmpCharacter[];m_AtlasWidth:number;m_AtlasHeight:number;m_AtlasPadding:number;
    m_FallbackFontAssetTable?:unknown[];boldSpacing?:number;italicStyle?:number;m_FontFeatureTable?:{m_GlyphPairAdjustmentRecords?:Pair[]}};
  atlasUrls:string[];materialData?:TmpMaterial;
}
export interface TmpFontFile {fonts:Record<string,TmpFontRecord>;textMaterials?:Record<string,{data:TmpMaterial}>;fallbackOrder?:string[];fontAliases?:Record<string,string>;materialNameAliases?:Record<string,string>;materialFallbackKey?:string}
export interface TmpDiagnostic {code:string;message:string;codePoint?:number;fontName?:string}
export interface TmpTextOptions {
  width:number;fontSize:number;align?:'left'|'center'|'right';lineHeight?:number;color?:number;
  fontName?:string;fallbackOrder?:string[];kerning?:boolean;characterSpacing?:number;lineSpacing?:number;
}
export interface TmpVertexGradient {
  topLeft:[number,number,number,number];topRight:[number,number,number,number];
  bottomLeft:[number,number,number,number];bottomRight:[number,number,number,number];
}
export interface TmpTextBoxOptions extends Omit<TmpTextOptions,'width'|'fontSize'> {materialKey?:string;material?:TmpMaterial;vertexGradient?:TmpVertexGradient}
interface IndexedFont {record:TmpFontRecord;characters:Map<number,TmpCharacter>;glyphs:Map<number,TmpGlyph>;pairs:Map<string,Pair>}

const INDEXED_FONT_CACHE = new WeakMap<TmpFontRecord, IndexedFont>();
const GRAPHEME_SEGMENTER = new Intl.Segmenter(undefined, {granularity: 'grapheme'});

function indexFontRecord(record: TmpFontRecord): IndexedFont {
  let cached = INDEXED_FONT_CACHE.get(record);
  if (!cached) {
    cached = {
      record,
      characters: new Map(record.data.m_CharacterTable.map(c => [c.m_Unicode, c])),
      glyphs: new Map(record.data.m_GlyphTable.map(g => [g.m_Index, g])),
      pairs: new Map(
        (record.data.m_FontFeatureTable?.m_GlyphPairAdjustmentRecords ?? []).map(p => [
          `${p.m_FirstAdjustmentRecord.m_GlyphIndex}:${p.m_SecondAdjustmentRecord.m_GlyphIndex}`,
          p,
        ]),
      ),
    };
    INDEXED_FONT_CACHE.set(record, cached);
  }
  return cached;
}

/** All metrics come from the shipped TMP tables. No canvas measurement or browser font fallback. */
export class TmpFontLibrary {
  readonly source:TmpFontFile;
  readonly fonts=new Map<string,IndexedFont>();
  constructor(source:TmpFontFile|TmpFontRecord){
    this.source='fonts' in source?source:{fonts:{[source.data.m_Name??'SystemFontOthers']:source}};
    for(const [name,record] of Object.entries(this.source.fonts))this.fonts.set(name,indexFontRecord(record));
    if(!this.fonts.size)throw new Error('TMP font data contains no fonts');
  }
  get defaultFont(){return this.fonts.has('SystemFontOthers')?'SystemFontOthers':this.fonts.keys().next().value!;}
  fontNameForKey(key:string|undefined){
    const name=key?[...this.fonts].find(([,font])=>font.record.objectKey===key)?.[0]:undefined;
    return name?this.source.fontAliases?.[name]??name:undefined;
  }
  materialForKey(key:string|undefined){
    const original=key?this.source.textMaterials?.[key]?.data:undefined;
    const replacement=this.source.materialNameAliases;
    if(!replacement)return original;
    const aliased=original?.m_Name?replacement[original.m_Name]:undefined;
    if(aliased)return this.source.textMaterials?.[aliased]?.data??original;
    if(original)return original;
    return this.source.materialFallbackKey?this.source.textMaterials?.[this.source.materialFallbackKey]?.data:undefined;
  }
  resolve(codePoint:number,preferred:string,fallback?:string[]){
    const order=[preferred,...(fallback??this.source.fallbackOrder??[this.defaultFont,'SystemFont','SystemFontJp'])];
    for(const entry of new Set(order)){
      const name=this.source.fontAliases?.[entry]??entry;
      const font=this.fonts.get(name),character=font?.characters.get(codePoint),glyph=character&&font?.glyphs.get(character.m_GlyphIndex);
      if(font&&character&&glyph)return {name,font,character,glyph};
    }
    return undefined;
  }
}

export interface TmpPlacedGlyph {
  text:string;codePoint:number;fontName:string;glyphIndex:number;atlasIndex:number;graphemeIndex:number;
  x:number;y:number;width:number;height:number;advance:number;scale:number;baseline:number;line:number;pointSize:number;
  uv:{left:number;top:number;right:number;bottom:number};color:number;alpha:number;bold:boolean;italic:boolean;
  underline?:boolean;strikethrough?:boolean;italicShear:number;missing:boolean;
}
export interface TmpLine {text:string;x:number;y:number;width:number;height:number;baseline:number}
export interface TmpLayout {glyphs:TmpPlacedGlyph[];lines:TmpLine[];measuredWidth:number;measuredHeight:number;graphemeCount:number;diagnostics:TmpDiagnostic[]}
interface Token {span:TextSpan;text:string;codePoint:number;graphemeIndex:number;resolved:ReturnType<TmpFontLibrary['resolve']>;scale:number;advance:number}
const closing=/^[\u3001\u3002\uff0c\uff0e\uff01\uff1f\uff1a\uff1b\u3009\u300b\u300d\u300f\u3011\u3015\u3017\u3019\u301b\uff09\u2019\u201d,.!?;:)\]}]/u;

function pairFor(library:TmpFontLibrary,a:Token|undefined,b:Token|undefined,enabled:boolean){
  if(!enabled||!a?.resolved||!b?.resolved||a.resolved.name!==b.resolved.name)return undefined;
  return library.fonts.get(a.resolved.name)?.pairs.get(`${a.resolved.glyph.m_Index}:${b.resolved.glyph.m_Index}`);
}
function tokenAdvance(library:TmpFontLibrary,line:Token[],index:number,kerning:boolean){
  const token=line[index],before=pairFor(library,line[index-1],token,kerning),after=pairFor(library,token,line[index+1],kerning);
  return token.advance+(before?.m_SecondAdjustmentRecord.m_GlyphValueRecord.m_XAdvance??0)*token.scale+
    (after?.m_FirstAdjustmentRecord.m_GlyphValueRecord.m_XAdvance??0)*token.scale;
}

export function layoutTmpText(source:TmpFontLibrary|TmpFontFile|TmpFontRecord,raw:string,options:TmpTextOptions):TmpLayout {
  const library=source instanceof TmpFontLibrary?source:new TmpFontLibrary(source),requested=options.fontName??library.defaultFont,fontName=library.source.fontAliases?.[requested]??requested;
  const main=library.fonts.get(fontName);if(!main)throw new Error('Unknown TMP font '+fontName);
  const diagnostics:TmpDiagnostic[]=[],seen=new Set<string>();
  const diagnose=(d:TmpDiagnostic)=>{const key=d.code+':'+d.codePoint+':'+d.fontName;if(!seen.has(key)){diagnostics.push(d);seen.add(key);}};
  if(!options.fallbackOrder&&!library.source.fallbackOrder)diagnose({code:'fallback-chain-unverified',message:'Fallback order is an explicit web policy; serialized TMP fallback tables are empty.'});
  for(const match of raw.matchAll(/<\/?([\w-]+)[^>]*>/g))if(!['color','size','b','i','u','s','alpha','align','indent','br'].includes(match[1].toLowerCase()))diagnose({code:'unsupported-rich-text',message:'Unsupported TMP rich text tag: '+match[1]});
  const paragraphs:Token[][]=[[]];let graphemeCount=0;
  for(const span of parseText(raw,options.fontSize))for(const {segment} of GRAPHEME_SEGMENTER.segment(span.text)){
    if(segment==='\n'||segment==='\r\n'){paragraphs.push([]);continue;}
    const index=graphemeCount++;
    for(const char of segment){
      const codePoint=char.codePointAt(0)!,resolved=library.resolve(codePoint,fontName,options.fallbackOrder);
      if(!resolved)diagnose({code:'missing-glyph',message:`No source TMP glyph for U+${codePoint.toString(16).toUpperCase()}`,codePoint,fontName});
      const font=resolved?.font.record.data??main.record.data;
      const scale=options.fontSize*span.scale/font.m_FaceInfo.m_PointSize*font.m_FaceInfo.m_Scale*(resolved?.glyph.m_Scale??1)*(resolved?.character.m_Scale??1);
      const em=options.fontSize*span.scale*.01;
      const advance=resolved?resolved.glyph.m_Metrics.m_HorizontalAdvance*scale+((span.bold?font.boldSpacing??0:0)+(options.characterSpacing??0))*em:0;
      paragraphs.at(-1)!.push({span,text:char,codePoint,graphemeIndex:index,resolved,scale,advance});
    }
  }
  const kerning=options.kerning!==false,width=Math.max(1,options.width),wrapped:Token[][]=[];
  const charSpacing=options.characterSpacing??0;
  const lineWidth=(line:Token[])=>line.reduce((sum,_,i)=>sum+tokenAdvance(library,line,i,kerning),0)-
    (line.length?charSpacing*options.fontSize*line.at(-1)!.span.scale*.01:0);
  const rawAdvanceSum=(line:Token[])=>line.reduce((sum,_,i)=>sum+tokenAdvance(library,line,i,kerning),0);
  for(const paragraph of paragraphs){
    let line:Token[]=[];
    let rawSum=0;
    for(const token of paragraph){
      const prev=line.length?line[line.length-1]:undefined;
      const pair=prev?pairFor(library,prev,token,kerning):undefined;
      const kernDelta=pair
        ?(pair.m_FirstAdjustmentRecord.m_GlyphValueRecord.m_XAdvance??0)*prev!.scale+
          (pair.m_SecondAdjustmentRecord.m_GlyphValueRecord.m_XAdvance??0)*token.scale
        :0;
      const nextRawSum=rawSum+kernDelta+token.advance;
      const trialWidth=nextRawSum-charSpacing*options.fontSize*token.span.scale*.01;
      if(line.length&&token.graphemeIndex!==prev!.graphemeIndex&&trialWidth>width+1e-7){
        // CJK line-leading punctuation moves with its preceding character. Letting
        // it hang outside the box can keep a whole final sentence on one long line.
        let split=line.length;
        if(closing.test(token.text)){
          while(split>0&&closing.test(line[split-1].text))split--;
          if(split>0)split--;
        }
        if(split>0){
          wrapped.push(line.slice(0,split));
          line=line.slice(split);
          line.push(token);
          rawSum=rawAdvanceSum(line);
        }else if(!closing.test(token.text)){
          wrapped.push(line);
          line=[token];
          rawSum=token.advance;
        }else{
          line.push(token);
          rawSum=nextRawSum;
        }
      }else{
        line.push(token);
        rawSum=nextRawSum;
      }
    }
    wrapped.push(line);
  }
  const glyphs:TmpPlacedGlyph[]=[],lines:TmpLine[]=[];let y=0;
  for(const [lineIndex,line] of wrapped.entries()){
    const naturalScale=options.fontSize/main.record.data.m_FaceInfo.m_PointSize*main.record.data.m_FaceInfo.m_Scale;
    const ascent=Math.max(main.record.data.m_FaceInfo.m_AscentLine*naturalScale,...line.map(t=>(t.resolved?.font.record.data.m_FaceInfo.m_AscentLine??0)*t.scale));
    const naturalHeight=Math.max(main.record.data.m_FaceInfo.m_LineHeight*naturalScale,...line.map(t=>(t.resolved?.font.record.data.m_FaceInfo.m_LineHeight??0)*t.scale));
    const height=(options.lineHeight===undefined?naturalHeight:Math.max(options.fontSize,...line.map(t=>options.fontSize*t.span.scale))*options.lineHeight)+(lineIndex<wrapped.length-1?(options.lineSpacing??0)*options.fontSize*.01:0);
    const lineAlign=line.find(t=>t.span.align)?.span.align??options.align;
    const indentSpec=line.find(t=>t.span.indent)?.span.indent;
    const indentPx=indentSpec?(indentSpec.unit==='%'?width*indentSpec.value/100:indentSpec.unit==='em'?options.fontSize*indentSpec.value:indentSpec.value):0;
    const total=Math.max(0,lineWidth(line)),origin=(lineAlign==='center'?(width-total)/2:lineAlign==='right'?width-total:0)+indentPx,baseline=y+ascent;
    lines.push({text:line.map(t=>t.text).join(''),x:origin,y,width:total,height,baseline});let x=origin;
    for(const [i,token] of line.entries()){
      const {resolved,span,scale}=token,font=resolved?.font.record.data,metric=resolved?.glyph.m_Metrics,pad=font?.m_AtlasPadding??0;
      const rect=resolved?.glyph.m_GlyphRect??{m_X:0,m_Y:0,m_Width:0,m_Height:0};
      const before=pairFor(library,line[i-1],token,kerning)?.m_SecondAdjustmentRecord.m_GlyphValueRecord;
      const after=pairFor(library,token,line[i+1],kerning)?.m_FirstAdjustmentRecord.m_GlyphValueRecord;
      const dx=(before?.m_XPlacement??0)+(after?.m_XPlacement??0),dy=(before?.m_YPlacement??0)+(after?.m_YPlacement??0);
      const atlasWidth=font?.m_AtlasWidth??1,atlasHeight=font?.m_AtlasHeight??1,advance=tokenAdvance(library,line,i,kerning);
      glyphs.push({text:token.text,codePoint:token.codePoint,fontName:resolved?.name??fontName,glyphIndex:resolved?.glyph.m_Index??-1,atlasIndex:resolved?.glyph.m_AtlasIndex??0,
        graphemeIndex:token.graphemeIndex,x:x+((metric?.m_HorizontalBearingX??0)-pad+dx)*scale,
        y:baseline-((metric?.m_HorizontalBearingY??0)+pad+dy)*scale,width:metric?.m_Width?(metric.m_Width+2*pad)*scale:0,
        height:metric?.m_Height?(metric.m_Height+2*pad)*scale:0,advance,scale,baseline,line:lineIndex,pointSize:options.fontSize*span.scale,
        uv:{left:(rect.m_X-pad)/atlasWidth,top:(atlasHeight-rect.m_Y-rect.m_Height-pad)/atlasHeight,
          right:(rect.m_X+rect.m_Width+pad)/atlasWidth,bottom:(atlasHeight-rect.m_Y+pad)/atlasHeight},
        color:span.colorExplicit?span.color:(options.color??0x323232),alpha:span.alpha,bold:span.bold,italic:span.italic,
        underline:span.underline,strikethrough:span.strikethrough,
        italicShear:span.italic?(font?.italicStyle??0)/100:0,missing:!resolved});
      x+=advance;
    }
    y+=height;
  }
  return {glyphs,lines,measuredWidth:Math.max(0,...lines.map(line=>line.width)),measuredHeight:y,graphemeCount,diagnostics};
}

/** TMP_MaterialManager.GetFallbackMaterial keeps the preset style, replacing atlas-specific floats. The glyph supplies _MainTex itself. */
export function tmpFallbackMaterial(preset:TmpMaterial={},target:TmpMaterial={}):TmpMaterial {
 const floats=new Map(preset.m_SavedProperties?.m_Floats??[]);
 const atlasFields=new Set(['_GradientScale','_TextureWidth','_TextureHeight','_WeightNormal','_WeightBold']);
 for(const [key,value] of target.m_SavedProperties?.m_Floats??[])if(atlasFields.has(key))floats.set(key,value);
 return {...preset,m_SavedProperties:{...preset.m_SavedProperties,m_Floats:[...floats]}};
}

export function tmpMaterialParameters(material:TmpMaterial={}){
  const floats=new Map(material.m_SavedProperties?.m_Floats??[]),colors=new Map(material.m_SavedProperties?.m_Colors??[]);
  const number=(key:string,value:number)=>floats.get(key)??value;
  const color=(key:string,value:number[])=>{const c=colors.get(key);return c?[c.r,c.g,c.b,c.a]:value;};
  const keywords=material.m_ValidKeywords??[];
  const underlayInner=keywords.includes('UNDERLAY_INNER');
  const underlayEnabled=keywords.includes('UNDERLAY_ON')||underlayInner;
  const glowEnabled=keywords.includes('GLOW_ON');
  return {
    faceColor:color('_FaceColor',[1,1,1,1]),outlineColor:color('_OutlineColor',[0,0,0,1]),
    underlayColor:color('_UnderlayColor',[0,0,0,.5]),glowColor:color('_GlowColor',[0,1,0,.5]),
    faceDilate:number('_FaceDilate',0),outlineWidth:keywords.includes('OUTLINE_ON')?number('_OutlineWidth',0):0,outlineSoftness:number('_OutlineSoftness',0),
    weightNormal:number('_WeightNormal',0),weightBold:number('_WeightBold',.75),gradientScale:number('_GradientScale',5),
    ratioA:number('_ScaleRatioA',1),ratioB:number('_ScaleRatioB',1),ratioC:number('_ScaleRatioC',1),
    underlayEnabled,underlayInner,
    underlayDilate:number('_UnderlayDilate',0),underlaySoftness:number('_UnderlaySoftness',0),underlayOffsetX:number('_UnderlayOffsetX',0),underlayOffsetY:number('_UnderlayOffsetY',0),
    glowEnabled,glowOffset:number('_GlowOffset',0),glowInner:number('_GlowInner',.05),glowOuter:number('_GlowOuter',.05),glowPower:number('_GlowPower',.75),
    unsupportedKeywords:keywords.filter(k=>!['UNDERLAY_ON','UNDERLAY_INNER','OUTLINE_ON','GLOW_ON'].includes(k)),
  };
}

const vertex=`#version 100
precision highp float;
attribute vec2 aVertexPosition;attribute vec2 aTextureCoord;attribute vec4 aVertexColor;
uniform mat3 translationMatrix;uniform mat3 projectionMatrix;
varying vec2 vTextureCoord;varying vec4 vVertexColor;
void main(){vTextureCoord=aTextureCoord;vVertexColor=aVertexColor;gl_Position=vec4((projectionMatrix*translationMatrix*vec3(aVertexPosition,1.0)).xy,0.0,1.0);}`;
const fragment=`#version 100
#extension GL_OES_standard_derivatives : enable
precision mediump float;
varying vec2 vTextureCoord;varying vec4 vVertexColor;uniform sampler2D uSampler;
uniform vec4 uTextColor;uniform vec4 uFaceColor;uniform vec4 uOutlineColor;uniform vec4 uUnderlayColor;uniform vec4 uGlowColor;
uniform vec2 uUnderlayOffset;uniform float uFaceThreshold;uniform float uOutlineWidth;uniform float uSoftness;
uniform float uUnderlayThreshold;uniform float uUnderlaySoftness;uniform float uUnderlayMode;
uniform float uGlowEnabled;uniform float uGlowOffset;uniform float uGlowInner;uniform float uGlowOuter;uniform float uGlowPower;
uniform float uWorldAlpha;
float coverage(float d,float threshold,float softness){
  float fw=max(fwidth(d),0.0001);
  return clamp((d-threshold)/(fw+softness*0.5)+0.5,0.0,1.0);
}
void main(){
  float d=texture2D(uSampler,vTextureCoord).a;
  vec4 tint=uTextColor*vVertexColor;
  float face=coverage(d,uFaceThreshold,uSoftness),outline=coverage(d,uFaceThreshold-uOutlineWidth,uSoftness);
  vec4 fill=vec4(uFaceColor.rgb*tint.rgb,uFaceColor.a*tint.a);
  vec4 edge=vec4(uOutlineColor.rgb,uOutlineColor.a*tint.a);
  float fa=face*fill.a,ea=max(0.0,outline-face)*edge.a;
  vec4 result=vec4(fill.rgb*fa+edge.rgb*ea,fa+ea);
  if(uUnderlayMode>0.5&&uUnderlayMode<1.5){
    float ud=texture2D(uSampler,vTextureCoord-uUnderlayOffset).a;
    float ua=coverage(ud,uUnderlayThreshold,uUnderlaySoftness)*uUnderlayColor.a*tint.a;
    result+=vec4(uUnderlayColor.rgb*ua,ua)*(1.0-result.a);
  }else if(uUnderlayMode>1.5){
    float ud=texture2D(uSampler,vTextureCoord-uUnderlayOffset).a;
    float ia=(1.0-coverage(ud,uUnderlayThreshold,uUnderlaySoftness))*face*uUnderlayColor.a*tint.a;
    result.rgb=mix(result.rgb,uUnderlayColor.rgb*result.a,ia);
  }
  if(uGlowEnabled>0.5){
    float gd=d-(0.5+uGlowOffset);
    float ge=gd<0.0?max(uGlowOuter,0.0001):max(uGlowInner,0.0001);
    float ga=pow(clamp(1.0-abs(gd)/ge,0.0,1.0),max(uGlowPower,0.001))*uGlowColor.a*tint.a;
    result+=vec4(uGlowColor.rgb*ga,ga)*(1.0-result.a);
  }
  gl_FragColor=result*uWorldAlpha;
}`;

/** #version keeps Pixi 7 from inserting precision before an ESSL1 extension directive. */
export function tmpShaderSources(version:1|2){
  if(version===1)return {vertex,fragment};
  return {vertex:vertex.replace('#version 100','#version 300 es').replaceAll('attribute ','in ').replaceAll('varying ','out '),
    fragment:fragment.replace('#version 100\n#extension GL_OES_standard_derivatives : enable','#version 300 es')
      .replace('precision mediump float;','precision mediump float;\nout vec4 fragmentColor;')
      .replaceAll('varying ','in ').replaceAll('texture2D(','texture(').replaceAll('gl_FragColor','fragmentColor')};
}

class TmpSdfShader extends Shader {
  alpha=1;
  update(){this.uniforms.uWorldAlpha=this.alpha;}
}

const tmpProgramCache:Partial<Record<1|2,Program>>={};

class TmpGlyphMesh extends Mesh<TmpSdfShader> {
  private contextVersion=0;
  override _render(renderer:Renderer){
    const version=renderer.context.webGLVersion===2?2:1;
    if(version===1)renderer.gl.getExtension('OES_standard_derivatives');
    if(this.contextVersion!==version){
      let program=tmpProgramCache[version];
      if(!program){const source=tmpShaderSources(version);program=Program.from(source.vertex,source.fragment);tmpProgramCache[version]=program;}
      this.shader.program=program;this.contextVersion=version;
    }
    super._render(renderer);
  }
}

/** SDF alpha is sampled directly: these Unity Alpha8 atlases have black RGB. */
export class TmpTextBox extends Container {
  readonly library:TmpFontLibrary;
  readonly ready:Promise<void>;
  measuredWidth=0;measuredHeight=0;graphemeCount=0;
  diagnostics:TmpDiagnostic[]=[];
  layout?:TmpLayout;
  private options:TmpTextBoxOptions;
  private textures=new Map<string,Texture>();
  private meshes:{mesh:Mesh<TmpSdfShader>;shader:TmpSdfShader;geometry:Geometry;index:number;baseColor:number[];pointSize:number}[]=[];
  private decorations:{graphic:Graphics;index:number}[]=[];
  private revealCount=Infinity;
  private lastKey='';
  private dead=false;
  constructor(data:TmpFontLibrary|TmpFontFile|TmpFontRecord,options:TmpTextBoxOptions={}){
    super();this.library=data instanceof TmpFontLibrary?data:new TmpFontLibrary(data);this.options=options;this.eventMode='none';
    this.ready=Promise.all([...this.library.fonts].filter(([name])=>!this.library.source.fontAliases?.[name]).flatMap(([,font])=>font.record.atlasUrls).map(async url=>{
      const texture=await Assets.load<Texture>(url);if(!this.dead)this.textures.set(url,texture);
    })).then(()=>{if(!this.dead)this.renderGlyphs();});
  }
  setText(raw:string,width:number,fontSize=52,align:'left'|'center'|'right'='center',lineHeight?:number,color=0x323232){
    if(this.dead)return;
    const key=JSON.stringify([raw,width,fontSize,align,lineHeight,color,this.options]);if(key===this.lastKey)return;this.lastKey=key;
    this.layout=layoutTmpText(this.library,raw,{...this.options,width,fontSize,align,lineHeight,color});
    this.measuredWidth=this.layout.measuredWidth;this.measuredHeight=this.layout.measuredHeight;this.graphemeCount=this.layout.graphemeCount;
    this.diagnostics=[...this.layout.diagnostics];this.renderGlyphs();
  }
  setTypography(options:Pick<TmpTextBoxOptions,'fontName'|'characterSpacing'|'lineSpacing'|'kerning'>){
    Object.assign(this.options,options);
  }
  setMaterial(material:TmpMaterial|string|undefined){    if(typeof material==='string'){this.options.materialKey=material;this.options.material=undefined;}
    else{this.options.material=material;this.options.materialKey=undefined;}
    this.lastKey='';this.renderGlyphs();
  }
  reveal(count:number){
    this.revealCount=Math.max(0,count);
    for(const glyph of this.meshes)glyph.mesh.visible=glyph.index<this.revealCount;
    for(const dec of this.decorations)dec.graphic.visible=dec.index<this.revealCount;
  }
  modulateGlyphs(sample:(index:number,count:number,pointSize:number)=>{color:readonly number[];offsetY?:number}){
    for(const glyph of this.meshes){const v=sample(glyph.index,this.graphemeCount,glyph.pointSize);
      glyph.shader.uniforms.uTextColor=glyph.baseColor.map((c,i)=>c*v.color[i]);glyph.mesh.y=v.offsetY??0;
    }
  }
  private clearGlyphs(){
    for(const entry of this.meshes){entry.mesh.destroy();entry.geometry.destroy();entry.shader.destroy();}
    for(const dec of this.decorations)dec.graphic.destroy();
    this.meshes=[];this.decorations=[];
  }
  private renderGlyphs(){
    this.clearGlyphs();if(!this.layout||this.dead)return;
    const vg=this.options.vertexGradient;
    const cornerColors=vg
      ?new Float32Array([...vg.topLeft,...vg.topRight,...vg.bottomRight,...vg.bottomLeft])
      :new Float32Array([1,1,1,1, 1,1,1,1, 1,1,1,1, 1,1,1,1]);
    for(const glyph of this.layout.glyphs){
      if(glyph.missing||!glyph.width||!glyph.height)continue;
      const font=this.library.fonts.get(glyph.fontName)!,url=font.record.atlasUrls[glyph.atlasIndex],texture=this.textures.get(url);
      if(!texture)continue;
      const preset=this.options.material??this.library.materialForKey(this.options.materialKey)??font.record.materialData;
      const material=preset&&font.record.materialData&&preset!==font.record.materialData?tmpFallbackMaterial(preset,font.record.materialData):preset;
      const params=tmpMaterialParameters(material);
      for(const keyword of params.unsupportedKeywords)if(!this.diagnostics.some(d=>d.code==='unsupported-material-'+keyword))this.diagnostics.push({code:'unsupported-material-'+keyword,message:'TMP material keyword has no renderer implementation: '+keyword});
      const weight=(glyph.bold?params.weightBold:params.weightNormal)/4;
      const textColor=[((glyph.color>>16)&255)/255,((glyph.color>>8)&255)/255,(glyph.color&255)/255,glyph.alpha];
      const underlayMode=params.underlayInner?2:params.underlayEnabled?1:0;
      const shader=new TmpSdfShader(Program.from(vertex,fragment),{
        uSampler:texture,uTextColor:textColor,uFaceColor:params.faceColor,uOutlineColor:params.outlineColor,
        uUnderlayColor:params.underlayColor,uGlowColor:params.glowColor,
        uFaceThreshold:.5-(params.faceDilate+weight)*params.ratioA*.5,uOutlineWidth:params.outlineWidth*params.ratioA*.5,
        uSoftness:params.outlineSoftness*params.ratioA,
        uUnderlayThreshold:.5-(params.underlayDilate*params.ratioC+weight*params.ratioA)*.5,
        uUnderlaySoftness:params.underlaySoftness*params.ratioC,uUnderlayMode:underlayMode,
        uGlowEnabled:params.glowEnabled?1:0,uGlowOffset:params.glowOffset*params.ratioB*.5,
        uGlowInner:params.glowInner*params.ratioB*.5,uGlowOuter:params.glowOuter*params.ratioB*.5,uGlowPower:params.glowPower,
        uWorldAlpha:1,
        uUnderlayOffset:[params.underlayOffsetX*params.ratioC*params.gradientScale/font.record.data.m_AtlasWidth,-params.underlayOffsetY*params.ratioC*params.gradientScale/font.record.data.m_AtlasHeight],
      });
      const {x,y,width,height,uv}=glyph,topShear=(glyph.baseline-y)*glyph.italicShear,bottomShear=(glyph.baseline-y-height)*glyph.italicShear;
      const geometry=new Geometry().addAttribute('aVertexPosition',new Float32Array([x+topShear,y,x+width+topShear,y,x+width+bottomShear,y+height,x+bottomShear,y+height]),2)
        .addAttribute('aTextureCoord',new Float32Array([uv.left,uv.top,uv.right,uv.top,uv.right,uv.bottom,uv.left,uv.bottom]),2)
        .addAttribute('aVertexColor',cornerColors,4).addIndex([0,1,2,0,2,3]);
      const mesh=new TmpGlyphMesh(geometry,shader);mesh.eventMode='none';mesh.visible=glyph.graphemeIndex<this.revealCount;this.addChild(mesh);
      this.meshes.push({mesh,shader,geometry,index:glyph.graphemeIndex,baseColor:textColor,pointSize:glyph.pointSize});
      if(glyph.underline||glyph.strikethrough){
        const thickness=Math.max(1.5,glyph.pointSize*.065);
        const g=new Graphics();g.eventMode='none';g.beginFill(glyph.color,glyph.alpha);
        if(glyph.underline)g.drawRect(x,glyph.baseline+thickness*1.2,Math.max(glyph.advance,width),thickness);
        if(glyph.strikethrough)g.drawRect(x,glyph.baseline-glyph.pointSize*.32,Math.max(glyph.advance,width),thickness);
        g.endFill();g.visible=glyph.graphemeIndex<this.revealCount;this.addChild(g);
        this.decorations.push({graphic:g,index:glyph.graphemeIndex});
      }
    }
  }
  override destroy(options?:boolean|IDestroyOptions){this.dead=true;this.clearGlyphs();this.textures.clear();super.destroy(options);}
}



