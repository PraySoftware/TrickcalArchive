import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {ButtonColor} from '../src/ui/button-color.ts';import {resolveButtonColorSource} from '../src/ui/button-model.ts';
const white={r:1,g:1,b:1,a:1};const colors={m_NormalColor:white,m_HighlightedColor:{r:.96,g:.96,b:.96,a:1},m_PressedColor:{r:.78,g:.78,b:.78,a:1},m_SelectedColor:{r:.95,g:.95,b:.95,a:1},m_DisabledColor:{r:.8,g:.8,b:.8,a:.5},m_ColorMultiplier:1,m_FadeDuration:.1};
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);
test('6000.3 source ColorTween is linear RGBA and its synchronous first step uses unscaled frame delta',()=>{const m=new ButtonColor(colors);m.update({pressed:true},.02);near(m.value.r,.956);m.tick(.03);near(m.value.r,.89);m.tick(.05);assert.deepEqual(m.value,colors.m_PressedColor);m.update({interactable:false},0);m.tick(.05);near(m.value.a,.75);near(m.value.r,.79);});
test('state priority retains Pressed outside, then Selected after Up until deselected',()=>{const m=new ButtonColor(colors);m.update({hover:true,selected:true,pressed:true});m.tick(.1);assert.equal(m.state,'Pressed');m.update({hover:false});m.tick(.1);assert.equal(m.state,'Pressed');m.update({pressed:false});m.tick(.1);assert.deepEqual(m.value,colors.m_SelectedColor);m.update({selected:false});m.tick(.1);assert.deepEqual(m.value,white);});
test('retargeting begins from current renderer modulation, without multiplying the old tint again',()=>{const m=new ButtonColor(colors);m.update({hover:true});m.tick(.05);near(m.value.r,.98);m.update({pressed:true});m.tick(.05);near(m.value.r,.88);});
test('multiplier affects RGBA and OnDisable stops the tween and instantly clears to white',()=>{const m=new ButtonColor({...colors,m_ColorMultiplier:.5});near(m.value.a,.5);m.update({pressed:true});m.tick(.02);m.update({active:false});assert.deepEqual(m.value,white);m.tick(1);assert.deepEqual(m.value,white);m.update({active:true});near(m.value.r,.5);});
test('released Button components resolve their exact ColorTint TargetGraphic, and uniform states remain inert',()=>{
  const main=JSON.parse(readFileSync(new URL('../public/data/ui-layout.json',import.meta.url),'utf8'));
  const popups=JSON.parse(readFileSync(new URL('../public/data/popups.json',import.meta.url),'utf8'));
  const expected:Record<string,string>={
    'WindowDialogue/UI/CinematicUI/UIOnBtn':'-2427682204870485240',
    'WindowDialogue/UI/CinematicUI/UIOffBtn':'-4179403713236074938',
    'PopupDialogueLog/HeaderGroup/CloseButton':'635905458216315943',
    'PopupDialogueSkip/HeaderGroup/CloseButton':'-2280350262027038374',
    'PopupDialogueEnd/HeaderGroup/CloseButton':'-3322437270896026881',
    'DialogueLogSlot/ButtonGroup/MoveBtn':'-7836551324409070535',
    'DialogueLogSlot/ButtonGroup/VoiceBtn':'-2006898965472559265',
    'EpisodeSlot':'9016431015121288266',
  };
  if(popups.layouts.heroskinslot)expected['HeroSkinSlot/Panel/Button_Popup']='8986573834649990980';
  const resolved:Record<string,string>={};
  for(const layout of [main,...Object.values(popups.layouts)]){
    for(const {path,className,data} of layout.components){
      if(className!=='Button')continue;
      const result=resolveButtonColorSource(layout,path);
      if(!Object.hasOwn(expected,path)){assert.equal(result,undefined,path);continue;}
      assert.ok(result,path);
      const targetPath=path==='EpisodeSlot'?'EpisodeSlot/Axis/BaseGroup':path;
      assert.equal(result.targetPath,targetPath,path);
      if(path!=='EpisodeSlot'&&!path.endsWith('/VoiceBtn'))assert.notDeepEqual(data.m_Colors.m_NormalColor,data.m_Colors.m_PressedColor,path);
      assert.equal(result.targetId,data.m_TargetGraphic.m_PathID,path);
      assert.ok(layout.nodes.find((n:{path:string})=>n.path===targetPath)?.components.includes(result.targetId),path);
      resolved[path]=result.targetId;
    }
  }
  assert.deepEqual(resolved,expected);
});
