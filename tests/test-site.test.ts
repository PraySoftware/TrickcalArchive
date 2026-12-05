import test from 'node:test';
import assert from 'node:assert/strict';
import {assetURL,rebaseAssetData,setAssetBase,isResourceURL} from '../src/engine/asset-mount.ts';
import {launchOptions} from '../src/engine/launch-options.ts';
import {browserPreferences,selectPlayback,playerURL} from '../src/test-site/model.ts';
test('asset mount rebases nested URLs exactly once without touching source keys or external URLs',()=>{
 setAssetBase('/trickcal/');
 assert.equal(isResourceURL('/sdcard/Android/data/game/spine/a.atlas'),false);
 assert.equal(isResourceURL('/trickcal/data/a.json'),true);
 assert.equal(assetURL('/media/a%20b.png'),'/trickcal/media/a%20b.png');
 assert.equal(assetURL('/trickcal/media/a.png'),'/trickcal/media/a.png');
 assert.equal(assetURL('https://example.com/a.png'),'https://example.com/a.png');
 assert.deepEqual(rebaseAssetData({key:'ChapterName_Interlude',files:['/data/a.json','/media/a.atlas']}),{key:'ChapterName_Interlude',files:['/trickcal/data/a.json','/trickcal/media/a.atlas']});setAssetBase('/');
});
test('player accepts explicit preferences and data locations without navigator detection',()=>{
 const o=launchOptions(new URLSearchParams('episode=123&ui=ja&story=zh-TW&voice=jpn&manifest=/data/replay/123/manifest.json'));
 assert.equal(o.languages.ui,'ja');assert.equal(o.languages.story,'zh-TW');assert.equal(o.languages.voice,'jpn');assert.equal(o.manifest,'/data/replay/123/manifest.json');
 assert.deepEqual(launchOptions(new URLSearchParams('ui=evil&voice=en&catalog=https://evil.invalid/a.json')).languages,{});
 assert.equal(launchOptions(new URLSearchParams('catalog=https://evil.invalid/a.json')).catalog,'/data/catalog.json');
});
test('wrapper chooses browser languages, supports scripts and falls back to English',()=>{
 assert.deepEqual(browserPreferences(['ja-JP']),{ui:'ja',story:'ja',voice:'jpn'});
 assert.equal(browserPreferences(['zh-HK']).story,'zh-TW');assert.equal(browserPreferences(['zh-Hans-SG']).story,'zh-CN');assert.equal(browserPreferences(['de-DE','en-GB']).story,'en');assert.equal(browserPreferences(['ko-KR']).voice,'kor');
});
test('wrapper uses only checked language combinations and explicit player inputs',()=>{
 const e={uid:123,languages:[{story:'zh-CN',voice:'kor'},{story:'ja',voice:'jpn'}],catalog:'/data/replay/123/catalog.json',manifest:'/data/replay/123/manifest.json'} as any;
 assert.deepEqual(selectPlayback(e,{ui:'en',story:'en',voice:'jpn'}),{ui:'en',story:'zh-CN',voice:'kor'});
 const u=playerURL('/trickcal/',e,{ui:'ja',story:'ja',voice:'jpn'});
 assert.ok(u.startsWith('/trickcal/player.html?'));const p=new URL(u,'https://test.local').searchParams;assert.equal(p.get('episode'),'123');assert.equal(p.get('voice'),'jpn');assert.equal(p.get('manifest'),e.manifest);
});
