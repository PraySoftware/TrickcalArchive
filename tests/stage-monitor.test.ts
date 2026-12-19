import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {Texture} from 'pixi.js';
import {StoryPlayer} from '../src/engine/story.ts';
import {installStageMonitor} from '../src/engine/stage-monitor.ts';

const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
type Message={type:string;token?:number;phase?:string;runPreview?:boolean};

// Drive the real monitor protocol, clock and text presentation, replacing only
// the DOM, render surface and audio devices.
function monitor(t:TestContext){
  const origin='http://127.0.0.1:5500',messages:Message[]=[];
  const parent={postMessage:(message:Message)=>messages.push(message)};
  let receive:(e:object)=>void,frame:()=>void;
  const window={parent,addEventListener(type:string,fn:typeof receive){if(type==='message')receive=fn;}};
  const white=Object.getOwnPropertyDescriptor(Texture,'WHITE')!;
  Object.defineProperty(Texture,'WHITE',{value:Texture.EMPTY,configurable:true});
  Object.defineProperty(globalThis,'window',{value:window,configurable:true});
  t.after(()=>{Reflect.deleteProperty(globalThis,'window');Object.defineProperty(Texture,'WHITE',white);});
  const row={Uid:1040,EpisodeUid:1,NextEvent:1050,TextType:13,Sender:0,SenderName:'Player',
    TextIndex:'original',SpecialEvent:'TutorialNameCheck',Voice:'voice',Reaction:'reaction',
    ForceAuto:1,SFX:['sound'],Branchs:[1050],BranchTexts:['end']};
  const events={1040:row,1050:{...row,Uid:1050,NextEvent:0,TextIndex:'end'}};
  const texts={original:'正文',end:'结尾',__dialogue_preview_0:'existing'};
  const player=new StoryPlayer({uid:1,chapterUid:1,title:'',characters:{},events,texts});
  player.start();
  const app={stage:{addChild(){}},view:{addEventListener(){}},render(){},
    ticker:{deltaMS:1000/60,add(fn:typeof frame){frame=fn;}}};
  const scene={
    audio:{pause(){},resume(){assert.fail('preview resumed audio');},seekMonitor(){}},
    controlsVisible:true,text:false,
    setMonitorDisplay(value:{text:boolean}){this.text=value.text;this.controlsVisible=false;},
    setMonitorPaused(paused:boolean){assert.ok(paused);},
    get eventTime(){return player.snapshot().elapsed;},
    whenReady:()=>Promise.resolve(),getDiagnostics:()=>({ready:true}),
    prepareMonitorSeek(){},seekMonitorMovie(){},tickUI(){},
    tick(dt:number,hold:boolean){assert.equal(hold,true);player.tick(dt,hold);},
  };
  installStageMonitor(origin,{app,scene,player,manifest:{actors:{}},closePopup(){scene.controlsVisible=true;},
    setManual(value:boolean){assert.ok(value);}} as unknown as Parameters<typeof installStageMonitor>[1]);
  const send=(data:object)=>receive({source:parent,origin,data:{channel:'story-stage',...data}});
  const seek=(data:object)=>send({type:'seek',event:1040,time:0,...data});
  const preview=(token:number,values:object={},still=false)=>seek({dialoguePreview:{token,values,still}});
  const phases=()=>messages.filter(m=>m.type==='dialogue-preview').map(m=>[m.token,m.phase]);
  return {player,scene,events,texts,send,seek,preview,phases,messages,tick(n:number){for(let i=0;i<n;i++)frame();}};
}

test('dialogue previews keep Auto/Menu hidden after popup cleanup, including while loading',async t=>{
  const {scene,preview,seek,tick}=monitor(t);
  const initialControls=scene.controlsVisible;
  assert.equal(initialControls,false);
  preview(1,{TextType:13});
  assert.equal(scene.controlsVisible,false);
  await flush();tick(120);assert.equal(scene.controlsVisible,false);
  preview(2,{TextType:5},true);await flush();assert.equal(scene.controlsVisible,false);
  preview(3,{TextType:4});await flush();assert.equal(scene.controlsVisible,false);
  seek({runPreview:null});await flush();assert.equal(scene.controlsVisible,initialControls);
});

test('text preview finishes the real line without dispatching authored effects or advancing',async t=>{
  const {player,scene,events,texts,send,seek,preview,phases,messages,tick}=monitor(t);
  send({type:'display',display:{actors:'all',slots:Array(7).fill(true),effects:false,text:false}});
  messages.length=0;
  const line='演出预览'.repeat(25);
  preview(1,{LineText:line,NameplateText:'草稿',TextSpeed:'1',SpecialEvent:'QTEEvent',NextEvent:0});
  await flush();tick(12);
  const {event,visibleCharacters,text}=player.snapshot();
  assert.equal(text,line);assert.equal(visibleCharacters,0);
  assert.equal(texts.__dialogue_preview_0,'existing');
  assert.equal(player.episode.texts[event!.SenderName!],'草稿');
  assert.equal(event!.SpecialEvent,'');assert.equal(event!.Voice,'');assert.equal(event!.Reaction,'');
  assert.deepEqual(event!.SFX,[]);assert.deepEqual(player.snapshot().choices,[]);
  assert.equal(event!.NextEvent,1050);assert.equal(scene.text,true);
  tick(90);assert.deepEqual(phases(),[[1,'playing']]);
  assert.ok(player.snapshot().visibleCharacters>0&&player.snapshot().visibleCharacters<line.length);
  tick(180);assert.equal(player.snapshot().visibleCharacters,line.length);
  assert.deepEqual(phases(),[[1,'playing'],[1,'done']]);
  assert.ok(messages.filter(m=>m.type==='state').every(m=>m.runPreview));
  assert.equal(player.snapshot().event?.Uid,1040);
  const held=scene.eventTime;tick(60);assert.equal(scene.eventTime,held);
  seek({runPreview:null,time:0.75});await flush();
  assert.equal(player.episode.events,events);assert.equal(player.episode.texts,texts);
  assert.equal(player.snapshot().event,events[1040]);assert.equal(player.snapshot().text,'正文');
  assert.deepEqual(Object.getOwnPropertyNames(texts),['original','end','__dialogue_preview_0']);
  assert.equal(scene.text,false);assert.ok(Math.abs(scene.eventTime-.75)<1e-6);
});

test('still preview preserves player names, holds titles and info, and hides stale choice text',async t=>{
  const {player,scene,preview,phases,tick}=monitor(t);
  preview(1,{TextType:9,LineText:'上一次'},true);await flush();
  assert.equal(player.snapshot().visibleCharacters,3);
  assert.equal(player.snapshot().event?.SenderName,'Player');
  preview(2,{TextType:4});await flush();assert.equal(scene.text,false);
  preview(3,{TextType:5},true);await flush();
  assert.equal(scene.text,true);assert.equal(player.snapshot().text,'正文');
  assert.equal(player.snapshot().presentation?.clip,'Start');assert.ok(scene.eventTime>1.8);
  preview(4,{TextType:6});await flush();tick(180);
  assert.equal(player.snapshot().presentation?.clip,'Start');assert.ok(scene.eventTime>1.5);
  assert.deepEqual(phases(),[[1,'done'],[2,'done'],[3,'done'],[4,'playing'],[4,'done']]);
});

test('only the newest pending preview publishes status and a committed patch always wins',async t=>{
  const {player,scene,events,texts,seek,preview,phases,tick}=monitor(t);
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  scene.whenReady=()=>gate;
  preview(1,{LineText:'临时第一条'});preview(2,{LineText:'临时第二条'});preview(3,{TextType:1},true);
  release();await flush();
  assert.deepEqual(phases(),[[3,'done']]);assert.equal(player.snapshot().text,'正文');
  preview(4,{LineText:'未保存'});
  const nextTexts={...texts,original:'已提交'};
  seek({patch:{episode:{events,characters:{}},clips:{},texts:nextTexts}});
  await flush();tick(60);
  assert.equal(player.snapshot().text,'已提交');assert.equal(player.episode.texts,nextTexts);
  assert.deepEqual(phases(),[[3,'done']]);
  assert.deepEqual(Object.getOwnPropertyNames(texts),['original','end','__dialogue_preview_0']);
});
