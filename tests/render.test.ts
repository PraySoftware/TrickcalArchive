import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraTarget, characterTransform, parseText, rgbaToHex, scenarioTextColor, wrapGlyphs } from '../src/render/model.ts';
import { tmpMaterialParameters, tmpShaderSources } from '../src/render/tmp-text.ts';

test('eye zoom uses the native presets and logical target units',()=>{
  const result=cameraTarget({x:0,y:0,scaleX:1,scaleY:1,rotation:0},9,1.5,1);
  assert.equal(result.x,-1719);assert.equal(result.y,-363);assert.equal(result.scaleX,3);
});
test('zero zoom target preserves the previous center',()=>{
  const result=cameraTarget({x:-100,y:-200,scaleX:2,scaleY:2,rotation:.2},9,0,0);
  assert.deepEqual(result,{x:-150,y:-300,scaleX:3,scaleY:3,rotation:.2});
});
test('character positions replace defaults rather than add to them',()=>{
  assert.deepEqual(characterTransform(2,10016,{x:0,y:-400,scale:.75,flip:true}),{x:0,y:-400,scaleX:-1.125,scaleY:1.125});
  assert.equal(characterTransform(1,10006,{}).x,-382);
  assert.equal(characterTransform(2,20002,{}).y,-10);
});
test('rich text preserves nested color and relative size without displaying tags',()=>{
  const spans=parseText('甲<color=#ff0000>红<size=150%>大</size></color>乙');
  assert.equal(spans.map(x=>x.text).join(''),'甲红大乙');
  assert.equal(spans[2].color,0xff0000);assert.equal(spans[2].scale,1.5);assert.equal(spans[3].color,0x323232);
});
test('authored angles around and inside color runs remain visible and preserve color',()=>{
  const reply=parseText('<<color=#6EA00A>天才精灵</color>的回复>\\n<点点头。>');
  assert.deepEqual(reply.map(s=>[s.text,s.colorExplicit]),[['<',false],['天才精灵',true],['的回复>\n<点点头。>',false]]);
  assert.equal(reply[1].color,0x6ea00a);
  const mars=parseText('<color=#6EA00A><火星></color>');
  assert.deepEqual(mars.map(s=>[s.text,s.color]),[['<火星>',0x6ea00a]]);
  assert.equal(parseText('<Eye of Soul> & 1 < 2 <').map(s=>s.text).join(''),'<Eye of Soul> & 1 < 2 <');
});
test('TMP styles and escaped breaks work inside literal angle brackets',()=>{
  const spans=parseText('<<COLOR = "red"><b><i>甲</i></b><#0f08>乙</color><alpha=#80>丙</alpha></color>><br />丁');
  assert.equal(spans.map(s=>s.text).join(''),'<甲乙丙>\n丁');
  const [a,b,c]=spans.slice(1,4);
  assert.equal(a.color,0xff0000);assert.ok(a.bold&&a.italic);
  assert.equal(b.color,0x00ff00);assert.equal(b.alpha,0x88/255);
  assert.equal(c.color,0xff0000);assert.equal(c.alpha,0x80/255);
});
test('line layout keeps graphemes intact and respects authored and escaped newlines',()=>{
  const lines=wrapGlyphs(parseText('甲🌳乙\n丙'),2,()=>1);
  assert.deepEqual(lines.map(l=>l.map(g=>g.text).join('')),['甲🌳','乙','丙']);
  const escaped=wrapGlyphs(parseText('第一行，\\n第二行'),10,()=>1);
  assert.deepEqual(escaped.map(l=>l.map(g=>g.text).join('')),['第一行，','第二行']);
});
test('TMP rich text supports extended named colors, shorthand hex, u/s/align/indent and explicit color flag',()=>{
  const spans=parseText('<color=orange>橙</color><#0f0>绿</color><u>底</u><s>删</s><align=right><indent=15%>右</indent></align><color=#323232>灰</color>');
  assert.equal(spans[0].color,0xffa500);assert.equal(spans[0].colorExplicit,true);
  assert.equal(spans[1].color,0x00ff00);assert.equal(spans[1].colorExplicit,true);
  assert.equal(spans[2].underline,true);
  assert.equal(spans[3].strikethrough,true);
  assert.equal(spans[4].align,'right');assert.deepEqual(spans[4].indent,{value:15,unit:'%'});
  assert.equal(spans[5].color,0x323232);assert.equal(spans[5].colorExplicit,true);
  assert.equal(scenarioTextColor(0,rgbaToHex({r:0.831,g:0.831,b:0.831})),0xd4d4d4);
  assert.equal(scenarioTextColor(1,0xd4d4d4),0xed8bfc);
});
test('TMP material parameters support OUTLINE_ON, UNDERLAY_ON, UNDERLAY_INNER, and GLOW_ON with WebGL1/2 shaders',()=>{
  const glow=tmpMaterialParameters({
    m_ValidKeywords:['UNDERLAY_INNER','GLOW_ON','OUTLINE_ON'],
    m_SavedProperties:{m_Floats:[['_OutlineWidth',0.2],['_GlowPower',0.5],['_GlowOuter',0.3]]},
  });
  assert.equal(glow.underlayEnabled,true);assert.equal(glow.underlayInner,true);
  assert.equal(glow.glowEnabled,true);assert.equal(glow.outlineWidth,0.2);
  assert.deepEqual(glow.unsupportedKeywords,[]);
  const noOut=tmpMaterialParameters({m_ValidKeywords:['UNDERLAY_ON'],m_SavedProperties:{m_Floats:[['_OutlineWidth',0.3]]}});
  assert.equal(noOut.outlineWidth,0);
  const s1=tmpShaderSources(1),s2=tmpShaderSources(2);
  assert.ok(s1.fragment.includes('uGlowEnabled')&&s2.fragment.includes('in vec4 vVertexColor'));
});
