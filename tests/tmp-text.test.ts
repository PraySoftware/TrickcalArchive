import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {layoutTmpText, TmpFontLibrary, tmpFallbackMaterial, tmpMaterialParameters, tmpShaderSources, type TmpFontFile} from '../src/render/tmp-text.ts';
import {rgbaToHex, scenarioTextColor} from '../src/render/model.ts';

const data=JSON.parse(readFileSync(new URL('../public/data/fonts.json',import.meta.url),'utf8')) as TmpFontFile;
const fonts=new TmpFontLibrary(data);

test('source InfoText custom preset supplies the near-white underlay seen on the original location banner',()=>{
 const key='CAB-9e7283230d9f2cdbf3524a1cd9212b1d:5922731209819882089';
 const chosen=data.textMaterials![key].data;
 assert.equal(chosen?.m_Name,'SystemFont_Z_WindowDialogue_InfoText');
 assert.equal(tmpMaterialParameters(chosen!).underlayEnabled,true);
});

test('fallback atlas parameters replace primary atlas fields while retaining the selected preset style',()=>{
 const result=tmpFallbackMaterial({m_Name:'Outlined',m_SavedProperties:{m_Floats:[['_GradientScale',4],['_WeightBold',.2],['_OutlineWidth',.3]]}},
  {m_SavedProperties:{m_Floats:[['_GradientScale',5],['_TextureWidth',4096],['_WeightBold',.75],['_OutlineWidth',0]]}});
 const values=new Map(result.m_SavedProperties!.m_Floats);
 assert.equal(values.get('_GradientScale'),5);assert.equal(values.get('_TextureWidth'),4096);
 assert.equal(values.get('_WeightBold'),.75);assert.equal(values.get('_OutlineWidth'),.3);
});

test('Bili runtime replacement matches the old material name and falls back to the built-in default',()=>{
 const runtime=new TmpFontLibrary({...data,textMaterials:{...data.textMaterials,
  nativeDefault:{data:{m_Name:'Builtin_SystemFont Material'}},nativeOutline:{data:{m_Name:'Builtin_SystemFont_Outlined'}}},
  materialNameAliases:{SystemFont_Outlined:'nativeOutline'},materialFallbackKey:'nativeDefault'});
 const old=Object.entries(data.textMaterials!).find(([,v])=>v.data.m_Name==='SystemFont_Outlined')![0];
 assert.equal(runtime.materialForKey(old)?.m_Name,'Builtin_SystemFont_Outlined');
 assert.equal(runtime.materialForKey('missing')?.m_Name,'Builtin_SystemFont Material');
 assert.equal(fonts.materialForKey(old)?.m_Name,'SystemFont_Outlined');
});
test('serialized TMP asset identities select the original font before its fallback glyphs',()=>{
 assert.equal(fonts.fontNameForKey(data.fonts.SystemFont.objectKey),'SystemFont');
 assert.equal(fonts.fontNameForKey(data.fonts.SystemFontOthers.objectKey),'SystemFontOthers');
});
test('a supplied runtime fallback list controls duplicate glyphs instead of the web default order',()=>{
 const runtime=new TmpFontLibrary({...data,fallbackOrder:['SystemFontJp','SystemFontOthers']});
 const result=layoutTmpText(runtime,'！',{fontName:'SystemFont',width:100,fontSize:52});
 assert.equal(result.glyphs[0].fontName,'SystemFontJp');
 assert.equal(result.glyphs[0].advance,52);
 assert.ok(!result.diagnostics.some(d=>d.code==='fallback-chain-unverified'));
});
test('native TMP spacing uses hundredths of an em, independently of the fallback atlas point size',()=>{
 const base=layoutTmpText(fonts,'序章',{width:1000,fontSize:52});
 const spaced=layoutTmpText(fonts,'序章',{width:1000,fontSize:52,characterSpacing:-2});
 assert.ok(Math.abs((base.measuredWidth-spaced.measuredWidth)-1.04)<1e-6);
 const two=layoutTmpText(fonts,'序\n章',{width:1000,fontSize:52,lineSpacing:4});
 const plain=layoutTmpText(fonts,'序\n章',{width:1000,fontSize:52});
 assert.ok(Math.abs(two.glyphs[1].baseline-plain.glyphs[1].baseline-2.08)<1e-6);
});

test('Chinese advances and bearings come from the shipped KN TMP glyph metrics',()=>{
  const result=layoutTmpText(fonts,'序章',{width:1000,fontSize:56,align:'left'});
  assert.equal(result.measuredWidth,112);
  assert.equal(result.glyphs[0].fontName,'SystemFontOthers');
  assert.equal(result.glyphs[0].advance,56);
  assert.equal(result.glyphs[0].x,(1.484375-4)*2);
  assert.equal(result.glyphs[0].y,56-(21.59375+4)*2);
  assert.equal(result.glyphs[1].x,56+(1.375-4)*2);
});

test('bottom-origin TMP atlas rectangles become top-origin Pixi UVs with SDF padding',()=>{
  const glyph=layoutTmpText(fonts,'序',{width:500,fontSize:28}).glyphs[0];
  assert.equal(glyph.uv.left,(2665-4)/4096);
  assert.equal(glyph.uv.top,(4096-2077-24-4)/4096);
  assert.equal(glyph.uv.bottom,(4096-2077+4)/4096);
});

test('rich text changes size/color while preserving the authored newline and reveal grapheme index',()=>{
  const result=layoutTmpText(fonts,'序<color=#ff0000><size=200%>章</size></color>\n乙',{width:500,fontSize:28});
  assert.equal(result.lines.length,2);
  assert.equal(result.glyphs[1].color,0xff0000);
  assert.equal(result.glyphs[1].advance,56);
  assert.deepEqual(result.glyphs.map(g=>g.graphemeIndex),[0,1,2]);
});

test('wrapping uses source advances and center alignment uses the completed line width',()=>{
  const result=layoutTmpText(fonts,'序章乙',{width:60,fontSize:28,align:'center'});
  assert.deepEqual(result.lines.map(l=>l.text),['序章','乙']);
  assert.equal(result.lines[0].x,2);
  assert.equal(result.lines[1].x,16);
});

test('closing CJK punctuation stays with the preceding character',()=>{
  const result=layoutTmpText(fonts,'序章。乙',{width:56,fontSize:28});
  assert.deepEqual(result.lines.map(l=>l.text),['序','章。','乙']);
});

test('the native e1170 bubble fits punctuation inside its maximum text width in two lines',()=>{
 const result=layoutTmpText(fonts,'你没骗我们？！你真的是人类啊？！',{width:714,fontSize:52,characterSpacing:-2});
 assert.equal(result.lines.length,2);
 assert.ok(result.lines.every(line=>line.width<=714+1e-8));
 assert.ok(result.lines.every(line=>! /^[？！，。！]/u.test(line.text)));
});
test('preferred-size floating point roundoff does not wrap the final title character',()=>{
 const options={fontSize:32,characterSpacing:-4,lineSpacing:-26};
 const preferred=layoutTmpText(fonts,'女王与圣团长',{...options,width:1e8});
 const result=layoutTmpText(fonts,'女王与圣团长',{...options,width:preferred.measuredWidth-1e-12});
 assert.equal(result.lines.length,1);
});

test('fallbacks and missing source glyphs are reported without inventing a system-font glyph',()=>{
  const result=layoutTmpText(fonts,'序🌳',{width:500,fontSize:28,fontName:'SystemFont'});
  assert.equal(result.glyphs[0].fontName,'SystemFontOthers');
  assert.ok(result.diagnostics.some(d=>d.code==='fallback-chain-unverified'));
  assert.ok(result.diagnostics.some(d=>d.code==='missing-glyph'&&d.codePoint===0x1f333));
  assert.equal(result.glyphs[1].missing,true);
  assert.equal(result.glyphs[1].advance,0);
});

test('native material underlay/outline settings are preserved',()=>{
  const key=Object.entries(data.textMaterials??{}).find(([,record])=>record.data.m_Name==='SystemFont_Outlined')![0];
  const material=tmpMaterialParameters(data.textMaterials![key].data);
  assert.equal(material.underlayEnabled,true);
  assert.ok(Math.abs(material.underlayDilate-.817)<.00001);
  assert.equal(material.gradientScale,5);
});

test('source kerning changes actual advances when the font supplies a pair',()=>{
  const record=data.fonts.SystemFont;
  const pair=record.data.m_FontFeatureTable!.m_GlyphPairAdjustmentRecords![0];
  const first=record.data.m_CharacterTable.find(c=>c.m_GlyphIndex===pair.m_FirstAdjustmentRecord.m_GlyphIndex)!;
  const second=record.data.m_CharacterTable.find(c=>c.m_GlyphIndex===pair.m_SecondAdjustmentRecord.m_GlyphIndex)!;
  const raw=String.fromCodePoint(first.m_Unicode,second.m_Unicode);
  const withKern=layoutTmpText(fonts,raw,{width:500,fontSize:30,fontName:'SystemFont',kerning:true});
  const without=layoutTmpText(fonts,raw,{width:500,fontSize:30,fontName:'SystemFont',kerning:false});
  assert.equal(withKern.measuredWidth-without.measuredWidth,-.5625);
});

test('shader sources avoid Pixi precision injection and use native WebGL2 derivatives',()=>{
  const gl2=tmpShaderSources(2);
  assert.ok(gl2.fragment.startsWith('#version 300 es\n'));
  assert.ok(!gl2.fragment.includes('#extension'));
  assert.ok(!gl2.fragment.includes('texture2D('));
  assert.ok(!gl2.fragment.includes('gl_FragColor'));
  assert.ok(!gl2.vertex.includes('attribute '));
  const gl1=tmpShaderSources(1);
  assert.ok(gl1.fragment.indexOf('#extension')<gl1.fragment.indexOf('precision'));
});

test('bold spacing and italic slant use the serialized font style values',()=>{
  const result=layoutTmpText(fonts,'<b>序</b><i>章</i>',{width:500,fontSize:28});
  assert.equal(result.glyphs[0].advance,28*1.07);
  assert.equal(result.glyphs[1].italicShear,.35);
});

test('unaliased dialogue materials keep their native underlay presets under builtin runtime aliases',()=>{
  const dialogueBlackKey=Object.entries(data.textMaterials!).find(([,v])=>v.data.m_Name==='SystemFont_Z_Dialogue_Black')?.[0];
  assert.ok(dialogueBlackKey);
  const runtime=new TmpFontLibrary({...data,textMaterials:{...data.textMaterials,
    nativeDefault:{data:{m_Name:'Builtin_SystemFont Material',m_ValidKeywords:[]}},
    nativeOutline:{data:{m_Name:'Builtin_SystemFont_Outlined',m_ValidKeywords:['UNDERLAY_ON']}}},
    materialNameAliases:{SystemFont_Outlined:'nativeOutline'},materialFallbackKey:'nativeDefault'});
  const preserved=runtime.materialForKey(dialogueBlackKey);
  assert.equal(preserved?.m_Name,'SystemFont_Z_Dialogue_Black');
  assert.equal(tmpMaterialParameters(preserved!).underlayEnabled,true);
  assert.equal(runtime.materialForKey('missing')?.m_Name,'Builtin_SystemFont Material');
});

test('explicit #323232 rich-text color is preserved even when the default style color is white',()=>{
  const result=layoutTmpText(fonts,'白<color=#323232>深</color>白',{width:500,fontSize:28,color:0xffffff});
  assert.deepEqual(result.glyphs.map(g=>g.color),[0xffffff,0x323232,0xffffff]);
});

test('outline width is gated by the TMP OUTLINE_ON keyword',()=>{
  assert.equal(tmpMaterialParameters({m_ValidKeywords:[],m_SavedProperties:{m_Floats:[['_OutlineWidth',.3]]}}).outlineWidth,0);
  assert.equal(tmpMaterialParameters({m_ValidKeywords:['OUTLINE_ON'],m_SavedProperties:{m_Floats:[['_OutlineWidth',.3]]}}).outlineWidth,.3);
});

test('source prefab m_fontColor converts to exact dialogue colors and Hidden still overrides it',()=>{
  const narration=rgbaToHex({r:0.8313725590705872,g:0.8313725590705872,b:0.8313725590705872});
  assert.equal(narration,0xd4d4d4);
  assert.equal(scenarioTextColor(0,narration),0xd4d4d4);
  assert.equal(scenarioTextColor(1,narration),0xed8bfc);
});
