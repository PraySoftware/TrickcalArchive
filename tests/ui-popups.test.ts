import test from "node:test";
import assert from "node:assert/strict";
import { popupKey, scrollOffset, popupStoryTexts, branchCells, SettingsPreview, soundVolumeControls } from "../src/ui/popup-model.ts";
import {readFileSync} from 'node:fs';
import {distributeMainAxis} from '../src/ui/runtime-layout.ts';

test('every visible source sound Slider and Toggle has a matching volume binding',()=>{
  const layout=JSON.parse(readFileSync(new URL('../public/data/popups.json',import.meta.url),'utf8')).layouts.popupdialoguesetting;
  const prefix='PopupDialogueSetting/ContentsGroup/SoundOptionPanel/List/Viewport/Content/';
  for(const [type,suffix]of [['Slider','/Slider'],['Toggle','/ToggleMute']]){
    const source=layout.components.filter((c:{className:string;path:string})=>c.className===type&&c.path.startsWith(prefix)&&!c.path.startsWith(prefix+'BasicVolume/')).map((c:{path:string})=>c.path.slice(prefix.length)).sort();
    assert.deepEqual(soundVolumeControls.map(c=>c.path+suffix).sort(),source,'a visible source control must not be decorative-only');
  }
  assert.equal(new Set(soundVolumeControls.map(c=>c.key)).size,5);
});
test("popup action names select exact source prefab keys", () => {
  assert.equal(popupKey("history"), "popupdialoguelog");
  assert.equal(popupKey("choices"), "dialoguebranchslotnormal");
  assert.equal(popupKey("popupdialogueskip"), "popupdialogueskip");
});
test("scroll content is clamped at both ends, and short content cannot scroll", () => {
  assert.equal(scrollOffset(-250, 500, 200), -250);
  assert.equal(scrollOffset(-999, 500, 200), -300);
  assert.equal(scrollOffset(50, 500, 200), 0);
  assert.equal(scrollOffset(-10, 100, 200), 0);
});
test("invalid scroll inputs never produce nonfinite transforms", () => {
  assert.equal(scrollOffset(NaN, 500, 200), 0);
});
test('skip binds current episode identity and its source Summary, independently of chapter title',()=>{
  const texts=popupStoryTexts('popupdialogueskip','PopupDialogueSkip',{
    episodeTitle:'女王与圣团长',episodeLabel:'章节1 - 片段2',
    chapterTitle:'抹上最少的果酱',chapterLabel:'章节1',summary:'原表的剧情简介。'
  });
  assert.equal(texts['PopupDialogueSkip/ContentsGroup/EpisodeInfo/EpisodeName/Text'],'女王与圣团长');
  assert.equal(texts['PopupDialogueSkip/ContentsGroup/EpisodeInfo/Number'],'章节1 - 片段2');
  assert.equal(texts['PopupDialogueSkip/ContentsGroup/Scroll View/Viewport/Content/Text'],'原表的剧情简介。');
});
test('end and next bind source ChapterInfo to the chapter rather than the episode card title',()=>{
  for(const [key,root] of [['popupdialogueend','PopupDialogueEnd'],['popupdialoguenext','PopupDialogueNext']]){
    const texts=popupStoryTexts(key,root,{episodeTitle:'女王与圣团长',chapterTitle:'抹上最少的果酱',chapterLabel:'章节1',summary:'此简介仅用于skip'});
    assert.equal(texts[root+'/ContentsGroup/ChapterInfo/Name'],'抹上最少的果酱');
    assert.equal(texts[root+'/ContentsGroup/ChapterInfo/Number'],'章节1');
    assert.equal(texts[root+'/ContentsGroup/Info/Text'],'');
  }
});
test('source BranchList Grid preserves 1422x104, gap40 and anchoredY170 for one/three choices',()=>{
  const layout=JSON.parse(readFileSync(new URL('../public/data/ui-layout.json',import.meta.url),'utf8'));
  const one=branchCells(layout,2560,1706,1),three=branchCells(layout,2560,1706,3);
  assert.deepEqual(one,[{x:569,y:631,width:1422,height:104}]);
  assert.deepEqual(three.map(c=>c.y),[487,631,775]);
  assert.deepEqual(branchCells(layout,2560,1440,1)[0],{x:569,y:498,width:1422,height:104});
});
test('source sound Header70/Grid410 are not divided into equal-height cells by forceExpand',()=>{
  const children=[{min:70,preferred:70,flexible:1},{min:410,preferred:410,flexible:1}];
  assert.deepEqual(distributeMainAxis(480,children),[70,410]);
  assert.deepEqual(distributeMainAxis(580,children),[120,460]);
  assert.deepEqual(distributeMainAxis(400,children),[70,410]);
});
test('settings preview alternates both source samples only after typing and configured change delay',()=>{
  const p=new SettingsPreview(['甲乙','丙丁戊'],1,.5);
  assert.deepEqual(p.snapshot(),{text:'甲乙',visible:0,index:0});
  p.tick(.03);assert.equal(p.snapshot().visible,1);
  p.tick(.03);assert.equal(p.snapshot().visible,2);
  p.tick(.49);assert.equal(p.snapshot().index,0);
  p.tick(.01);assert.deepEqual(p.snapshot(),{text:'丙丁戊',visible:0,index:1});
  p.tick(.59);assert.deepEqual(p.snapshot(),{text:'甲乙',visible:0,index:0});
});
test('changing either speed restarts the source preview at its first sample',()=>{
  const p=new SettingsPreview(['甲乙丙','丁'],1,.5);p.tick(.59);
  p.restart(2,.1);assert.equal(p.snapshot().index,0);
  p.tick(.015);assert.equal(p.snapshot().visible,1);
  p.tick(NaN);assert.equal(p.snapshot().visible,1);
});
