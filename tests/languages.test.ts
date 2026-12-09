import test from 'node:test';
import assert from 'node:assert/strict';
import {LanguageSettings,uiStrings,normalizeLocale,normalizeLocalizedText,type TextLanguage} from '../src/engine/languages.ts';
import {StoryPlayer,buildEpisode} from '../src/engine/story.ts';
import {AudioDirector,type AudioPort} from '../src/engine/audio.ts';
import {readFileSync} from 'node:fs';
import {withLanguageSettings,LANGUAGE_ROOT} from '../src/ui/language-layout.ts';
import type {UILayout} from '../src/ui/prefab.ts';

test('independent persisted preferences reject unsupported values',()=>{
 const settings=new LanguageSettings(JSON.stringify({ui:'ja',story:'en',voice:'jpn'}));
 assert.deepEqual(settings.value,{ui:'ja',story:'en',voice:'jpn'});
 assert.deepEqual(new LanguageSettings('{bad').value,{ui:'zh-CN',story:'zh-CN',voice:'kor'});
 assert.equal(new LanguageSettings('{"voice":"zh-CN"}').value.voice,'kor');
 assert.equal(uiStrings('en',{}).Dialogue_Setting_Popup,'Playback settings');
});
test('localized line-break escapes become real newlines before layout',()=>{
 assert.equal(normalizeLocalizedText('第一行\\n第二行'),'第一行\n第二行');
 assert.equal(normalizeLocalizedText('a\\r\\nb'),'a\nb');
 assert.deepEqual(normalizeLocale({a:'x\\ny',b:'plain'}),{a:'x\ny',b:'plain'});
});
test('latest load wins; failure preserves committed selection',async()=>{
 const s=new LanguageSettings();const pending:Partial<Record<TextLanguage,(value:Record<string,string>)=>void>>={};
 const load=(locale:TextLanguage)=>new Promise<Record<string,string>>(resolve=>{pending[locale]=resolve;});
 const old=s.selectText('story','en',load),fresh=s.selectText('story','ja',load);
 pending.ja!({a:'日本語'});assert.deepEqual(await fresh,{a:'日本語'});
 pending.en!({a:'English'});assert.equal(await old,undefined);assert.equal(s.value.story,'ja');
 await assert.rejects(s.selectText('story','en',()=>Promise.reject(Error('offline'))));assert.equal(s.value.story,'ja');
});
test('story translation preserves graph, pause, history and presentation clock',()=>{
 const ep=buildEpisode({ChapterUid:1,episodes:{'1':{events:{'10':{Uid:10,EpisodeUid:1,NextEvent:20,TextType:9,TextIndex:'a'},'20':{Uid:20,EpisodeUid:1,NextEvent:0,TextType:9,TextIndex:'b',Branchs:[10],BranchTexts:['a']}},characters:{}}}},1,{a:'第一句',b:'第二句'});
 const p=new StoryPlayer(ep);p.start();p.completeText();p.advance();p.completeText();p.setPaused(true);const before=p.snapshot();
 p.setTexts({a:'First line',b:'Second line'});const after=p.snapshot();
 assert.equal(after.epoch,before.epoch);assert.equal(after.event?.Uid,20);assert.equal(after.elapsed,before.elapsed);assert.equal(after.paused,true);
 assert.equal(after.text,'Second line');assert.equal(after.visibleCharacters,after.totalCharacters);assert.equal(after.history[0].text,'First line');assert.equal(after.choices[0].text,'First line');
 assert.deepEqual(after.presentation,before.presentation);
});
class Sound extends EventTarget implements AudioPort{src='';volume=1;loop=false;currentTime=0;duration=10;paused=false;play(){this.paused=false;return Promise.resolve();}pause(){this.paused=true;}}
test('voice locale replaces one channel, never changes BGM, and supports native bidirectional fallback',()=>{
 const made:Sound[]=[];const a=new AudioDirector({v:'/kor.wav',onlyKor:'/only-kor.wav',bgm:'/music.wav'},()=>{const s=new Sound();made.push(s);return s;});
 a.enter({Voice:'v',BGM:'bgm'},1,()=>{});made[0].currentTime=4;
 a.setVoiceSources({v:'/jpn.wav',onlyJpn:'/only-jpn.wav'},{v:'/kor.wav',onlyKor:'/only-kor.wav'});assert.equal(made[1].paused,true);a.replayVoice('v');
 assert.equal(made[2].src,'/jpn.wav');assert.equal(made[0].currentTime,4);assert.equal(made[0].paused,false);
 // Native SoundMgr.LoadClipFallback (0x73d5324): JPN missing -> falls back to KOR.
 a.replayVoice('onlyKor');assert.equal(made[3].src,'/only-kor.wav');
 // KOR missing -> falls back to JPN.
 a.setVoiceSources(undefined,{v:'/jpn.wav',onlyJpn:'/only-jpn.wav'});
 a.replayVoice('onlyJpn');assert.equal(made[4].src,'/only-jpn.wav');
 // Explicit empty voiceSources with no fallback stays silent.
 a.setVoiceSources({});assert.equal(made[4].paused,true);assert.equal(a.replayVoice('v'),null);assert.equal(made.length,5);
});
test('voice switching preserves pending SFX and rejects stale duration metadata',()=>{
 const sounds:Sound[]=[],durations:number[]=[];const a=new AudioDirector({v:'/kr',sfx:'/fx'},()=>{const s=new Sound();sounds.push(s);return s;});
 a.enter({Voice:'v',SFX:['sfx'],SFXDelay:[1]},1,d=>durations.push(d));a.setVoiceSources({v:'/jp'});
 a.replayVoice('v',1,d=>durations.push(d));sounds[0].duration=50;sounds[0].dispatchEvent(new Event('loadedmetadata'));assert.deepEqual(durations,[]);
 sounds[1].duration=3;sounds[1].dispatchEvent(new Event('loadedmetadata'));assert.deepEqual(durations,[3]);
 a.tick(1);assert.equal(sounds[2].src,'/fx');assert.equal(sounds[2].loop,false);
});
test('interrupting a locale replay before metadata releases its pending wait',()=>{
 const sounds:Sound[]=[],durations:number[]=[];const a=new AudioDirector({v:'/voice',history:'/history'},()=>{const s=new Sound();sounds.push(s);return s;});
 a.replayVoice('v',1,d=>durations.push(d));a.replayVoice('history');assert.deepEqual(durations,[0]);
 sounds[0].duration=10;sounds[0].dispatchEvent(new Event('loadedmetadata'));assert.deepEqual(durations,[0]);
});
test('language page clones source controls without mutating IDs or collapsing stretched rows',()=>{
 const source=JSON.parse(readFileSync(new URL('../public/data/popups.json',import.meta.url),'utf8')).layouts.popupdialoguesetting as UILayout;
 const before=JSON.stringify(source),layout=withLanguageSettings(source);assert.equal(JSON.stringify(source),before);
 assert.equal(new Set(layout.nodes.map(n=>n.gameObjectId)).size,layout.nodes.length);
 assert.equal(layout.components?.some(c=>c.path===LANGUAGE_ROOT&&c.className.endsWith('LayoutGroup')),false);
 for(const [kind,count] of [['ui',4],['story',4],['voice',2]] as const){
  const row=layout.nodes.find(n=>n.path===LANGUAGE_ROOT+'/'+kind)!;
  assert.equal(row.transform.m_AnchorMax?.x,1);
  const buttons=layout.nodes.filter(n=>n.path.startsWith(row.path+'/ChangeBtn')&&n.path.split('/').length===5&&n.active);
  assert.equal(buttons.length,count);assert.equal(new Set(buttons.map(n=>n.transform.m_AnchorMin?.x)).size,count);
 }
 for(const c of layout.components??[])if(c.path.startsWith(LANGUAGE_ROOT))assert.notEqual(c.className,'StringBind');
 assert.equal(withLanguageSettings(layout).nodes.length,layout.nodes.length);
});
test('replayed voice waits for metadata then a fresh duration before auto can advance',()=>{
 const p=new StoryPlayer(buildEpisode({ChapterUid:1,episodes:{'1':{events:{'10':{Uid:10,EpisodeUid:1,NextEvent:20,TextType:0,TextIndex:'a'},'20':{Uid:20,EpisodeUid:1,NextEvent:0,TextType:0,TextIndex:'a'}},characters:{}}}},1,{a:'A'}));
 p.start();p.completeText();p.completeVisual(p.snapshot().epoch);for(let i=0;i<10;i++)p.tick(1);
 p.setAuto(true);p.tick(.5); // Existing auto countdown is already armed.
 const settle=p.waitForVoiceReplay(p.snapshot().epoch);p.tick(1);assert.equal(p.snapshot().event?.Uid,10);
 settle(5);for(let i=0;i<5;i++){p.tick(1);assert.equal(p.snapshot().event?.Uid,10);}
 p.tick(1);assert.equal(p.snapshot().event?.Uid,20);
 const newer=p.waitForVoiceReplay(p.snapshot().epoch);settle(100);newer(0);p.completeText();p.completeVisual(p.snapshot().epoch);p.tick(1);assert.equal(p.snapshot().phase,'ended');
});
