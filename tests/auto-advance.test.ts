import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {StoryPlayer,buildEpisode,type StoryEpisode} from '../src/engine/story.ts';
import {textMotionTiming} from '../src/engine/text-motion.ts';

function make(type=9){
  const ep:StoryEpisode={uid:1,chapterUid:1,title:'',characters:{},texts:{a:'甲',b:'乙'},events:{
    10:{Uid:10,EpisodeUid:1,NextEvent:20,TextType:type,TextIndex:'a'},
    20:{Uid:20,EpisodeUid:1,NextEvent:0,TextType:9,TextIndex:'b'},
  }};
  const p=new StoryPlayer(ep);p.start();p.setAutoDelay(.5);return p;
}
const uid=(p:StoryPlayer)=>p.snapshot().event?.Uid;
const ready=(p:StoryPlayer)=>{p.completeText();p.completeVisual(p.snapshot().epoch);};

test('turning Auto off after arming preserves exactly one pending advance for this epoch',()=>{
  const p=make();ready(p);p.setAuto(true);p.tick(.2);p.setAuto(false);
  p.tick(.299);assert.equal(uid(p),10);p.tick(.001);assert.equal(uid(p),20);assert.equal(p.snapshot().auto,false);
  ready(p);p.tick(1);assert.equal(uid(p),20);
});
test('ordinary Auto cannot arm before all visual effects complete',()=>{
  const p=make(0);p.completeText();p.setAuto(true);p.tick(.8);p.setAuto(false);
  p.completeVisual(p.snapshot().epoch);p.tick(.6);assert.equal(uid(p),10);
});
test('changing speed settings or toggling Auto does not retime an already armed delay',()=>{
  const p=make();ready(p);p.setAuto(true);p.tick(.2);
  p.setAutoDelay(.01);p.setSpeed(2);p.setAuto(false);p.setAuto(true);p.setAuto(false);
  p.tick(.1);assert.equal(uid(p),10);p.tick(.2);assert.equal(uid(p),20);
});
test('explicit pause freezes a pending advance and resume continues its remaining time',()=>{
  const p=make();ready(p);p.setAuto(true);p.tick(.2);p.setAuto(false);p.setPaused(true);
  p.tick(1);assert.equal(uid(p),10);p.setPaused(false);p.tick(.299);assert.equal(uid(p),10);p.tick(.001);assert.equal(uid(p),20);
});
test('seek, replay, and manual event changes cancel pending work from the old epoch',()=>{
  for(const change of [(p:StoryPlayer)=>p.seek(20),(p:StoryPlayer)=>p.start(),(p:StoryPlayer)=>p.advance()]){
    const p=make();ready(p);p.setAuto(true);p.tick(.2);p.setAuto(false);const old=p.snapshot().epoch;change(p);
    assert.ok(p.snapshot().epoch>old);ready(p);const current=uid(p);p.tick(.9);assert.equal(uid(p),current);
  }
});
test('normal entry and typing must finish before an Auto delay can be armed',()=>{
  const p=make();p.completeVisual(p.snapshot().epoch);p.setAuto(true);
  p.tick(textMotionTiming.normalIntro+.029);p.setAuto(false);p.tick(.8);assert.equal(uid(p),10);
});
test('narration and title voice gates prevent arming until the event voice has finished',()=>{
  for(const type of [9,12,5]){
    const p=make(type);p.completeVisual(p.snapshot().epoch);p.setVoiceDuration(4,p.snapshot().epoch);p.setAuto(true);
    if(type!==5)p.completeText();else p.episode.events[10].AutoDelay=.5;
    p.tick(1);p.tick(1);p.tick(1);p.setAuto(false);p.tick(.9);assert.equal(uid(p),10);
    if(type!==5){p.tick(.7);assert.equal(uid(p),10);}
    else{p.tick(.59);assert.equal(uid(p),10);p.tick(.02);assert.equal(uid(p),20);}
  }
});
test('a first-chapter Settings open stops Auto while the previously armed line advances once',()=>{
  const chapter=JSON.parse(readFileSync('public/data/chapters/101001.json','utf8'));
  const texts=JSON.parse(readFileSync('public/data/locales/zh-CN.json','utf8'));
  const p=new StoryPlayer(buildEpisode(chapter,101001001,texts));p.start();p.seek(50);p.setAutoDelay(.5);ready(p);p.setAuto(true);
  p.tick(.2);p.setAuto(false); // Settings.OnOpen, without pausing the simulation clock.
  p.tick(.3);assert.equal(uid(p),60);assert.equal(p.snapshot().auto,false);
  ready(p);p.tick(1);assert.equal(uid(p),60);
});
