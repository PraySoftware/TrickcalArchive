import test from 'node:test';
import assert from 'node:assert/strict';
import {StoryPlayer,type StoryEpisode} from '../src/engine/story.ts';

const intro=0.30000001192092896;
const normalOutro=0.20000000298023224;
const animeOutro=0.10000000149011612;
function make(type:number,raw=0,text='甲乙丙丁戊己庚辛壬癸'){
  const episode:StoryEpisode={uid:1,chapterUid:1,title:'',characters:{},texts:{a:text,b:'下一句'},events:{
    10:{Uid:10,EpisodeUid:1,NextEvent:20,TextType:type,TextIndex:'a',BubbleMove:raw},
    20:{Uid:20,EpisodeUid:1,NextEvent:0,TextType:0,TextIndex:'b'},
  }};
  const player=new StoryPlayer(episode);player.start();return player;
}
const presentation=(p:StoryPlayer)=>p.snapshot().presentation as unknown as {kind:string;phase:string;time:number;moveType:number;duration:number}|undefined;
const retiring=(p:StoryPlayer)=>p.snapshot().retiringPresentation as unknown as {kind:string;motion:string;duration:number;time:number;epoch:number}|undefined;

test('normal and anime cards finish their native intro before typing starts',()=>{
  for(const type of [8,9,13]){
    const p=make(type);assert.equal(presentation(p)?.kind,type===13?'anime':'normal');
    p.tick(intro-.001);assert.equal(p.snapshot().visibleCharacters,0);assert.equal(presentation(p)?.phase,'intro');
    p.tick(.001);assert.equal(presentation(p)?.phase,'body');assert.equal(p.snapshot().visibleCharacters,0);
    p.tick(.03);assert.equal(p.snapshot().visibleCharacters,1);
  }
});
test('default blast bounce, normal fade and forced anime fade preserve native move types',()=>{
  assert.equal(presentation(make(8))?.moveType,2);
  assert.equal(presentation(make(9))?.moveType,1);
  assert.equal(presentation(make(9,2))?.moveType,2);
  assert.equal(presentation(make(9,3))?.moveType,3);
  assert.equal(presentation(make(9,4))?.moveType,4);
  assert.equal(presentation(make(13,2))?.moveType,1);
  assert.equal(presentation(make(13,3))?.moveType,1);
});
test('a tick crossing entry completion spends only its remaining time on typing',()=>{
  for(const type of [8,9,13]){
    const p=make(type);p.episode.events[10].TextSpeed=2;p.tick(intro+.061);
    assert.equal(p.snapshot().visibleCharacters,4);
  }
});
test('manual completion finishes intro and text before a separate press retires the card',()=>{
  for(const type of [8,9,13]){
    const p=make(type),epoch=p.snapshot().epoch;p.tick(.1);p.advance();
    assert.equal(p.snapshot().event?.Uid,10);assert.equal(presentation(p)?.phase,'body');
    assert.equal(p.snapshot().visibleCharacters,p.snapshot().totalCharacters);
    p.advance();assert.equal(p.snapshot().event?.Uid,20);
    assert.deepEqual(retiring(p),{kind:type===13?'anime':'normal',motion:type===13?'fade':'bounce',phase:'outro',time:0,duration:type===13?animeOutro:normalOutro,eventUid:10,epoch});
    p.tick((type===13?animeOutro:normalOutro)/2);assert.ok(retiring(p));
    p.tick((type===13?animeOutro:normalOutro)/2);assert.equal(retiring(p),undefined);
  }
});
test('automatic advance waits for native intro, full text and other visual completion',()=>{
  const p=make(9,3,'甲');p.setAuto(true);p.setAutoDelay(.2);
  p.tick(intro+.03);p.tick(.3);assert.equal(p.snapshot().event?.Uid,10);
  p.completeVisual(p.snapshot().epoch);p.tick(.199);assert.equal(p.snapshot().event?.Uid,10);
  p.tick(.002);assert.equal(p.snapshot().event?.Uid,20);assert.equal(retiring(p)?.motion,'bounce');
});
test('pause freezes intro and retirement, while seek discards stale retirement',()=>{
  const p=make(13);p.tick(.1);p.setPaused(true);p.tick(1);p.advance();assert.equal(presentation(p)?.time,.1);
  p.setPaused(false);p.completeText();p.advance();p.tick(animeOutro/2);const before=retiring(p);
  p.setPaused(true);p.tick(1);assert.deepEqual(retiring(p),before);
  p.setPaused(false);p.seek(10);assert.equal(retiring(p),undefined);assert.equal(presentation(p)?.time,0);
});
test('empty normal card still finishes its intro before automatic event advance',()=>{
  const p=make(8,0,'');p.completeVisual(p.snapshot().epoch);p.tick(intro-.001);assert.equal(p.snapshot().event?.Uid,10);
  p.tick(.001);assert.equal(p.snapshot().event?.Uid,10);p.tick(.041);assert.equal(p.snapshot().event?.Uid,20);
});
test('Clear text uses its separate half-second intro before the same typing flow',()=>{
  const p=make(7);assert.equal(presentation(p)?.kind,'clear');assert.equal(presentation(p)?.moveType,1);
  p.tick(.499);assert.equal(p.snapshot().visibleCharacters,0);assert.equal(presentation(p)?.phase,'intro');
  p.tick(.001);assert.equal(presentation(p)?.phase,'body');assert.equal(p.snapshot().visibleCharacters,0);
  p.tick(.03);assert.equal(p.snapshot().visibleCharacters,1);
});
test('Clear text retires with source Bounce2 for .2 seconds independently of entry mode',()=>{
  for(const raw of [0,1,2,3,4]){
    const p=make(7,raw);p.completeText();const epoch=p.snapshot().epoch;p.advance();
    assert.equal(p.snapshot().event?.Uid,20);
    assert.deepEqual(retiring(p),{kind:'clear',motion:'bounce',phase:'outro',time:0,duration:normalOutro,eventUid:10,epoch});
    p.tick(normalOutro-.001);assert.ok(retiring(p));p.tick(.001);assert.equal(retiring(p),undefined);
  }
});
test('multi-card retiring queue retains overlapping rapid advances without dropping earlier cards',()=>{
  const episode:StoryEpisode={uid:1,chapterUid:1,title:'',characters:{},texts:{a:'一',b:'二',c:'三'},events:{
    10:{Uid:10,EpisodeUid:1,NextEvent:20,TextType:1,TextIndex:'a'},
    20:{Uid:20,EpisodeUid:1,NextEvent:30,TextType:3,TextIndex:'b'},
    30:{Uid:30,EpisodeUid:1,NextEvent:0,TextType:15,TextIndex:'c'},
  }};
  const p=new StoryPlayer(episode);p.start();
  p.completeText();p.advance(); // 10 retires (0.2s)
  p.tick(.05);
  p.completeText();p.advance(); // 20 retires (0.1s) while 10 still has 0.15s left
  const queue=p.snapshot().retiringPresentations??[];
  assert.equal(queue.length,2,'both overlapping cards remain in the retiring queue');
  assert.deepEqual(queue.map(q=>q.eventUid),[10,20]);
  p.tick(.11);
  assert.deepEqual((p.snapshot().retiringPresentations??[]).map(q=>q.eventUid),[10],'shorter anime outro finishes first');
  p.tick(.05);
  assert.equal(p.snapshot().retiringPresentations,undefined);
});
