import test from 'node:test';
import assert from 'node:assert/strict';
import {assetURL,rebaseAssetData,setAssetBase,isResourceURL} from '../src/engine/asset-mount.ts';
import {launchOptions} from '../src/engine/launch-options.ts';
import {
  adjacentEpisodes,
  browserPreferences,
  buildDirectoryModel,
  episodeSecondaryTitle,
  matchesSearch,
  playerURL,
  sanitizeDisplayText,
  selectPlayback,
  storyDirectoryEpisodes,
  voiceAvailability,
  type SiteEpisode,
} from '../src/test-site/model.ts';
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

test('story directory excludes untitled interaction family even if it was given a plausible display name',()=>{
 const rows=[{uid:1,category:105,title:'辅助生成的名称'},{uid:2,category:107,title:'活动标题'}] as any;
 assert.deepEqual(storyDirectoryEpisodes(rows).map(e=>e.uid),[2]);
});
test('official affinity stories retain their authored title and native category identity',()=>{
 const source={uid:1,category:104,categoryTitle:'使徒剧情',title:'正式篇名',kind:'affinity-story',officialTitleKey:'title_key'} as any;
 const [row]=storyDirectoryEpisodes([source]);assert.equal(row.categoryTitle,'亲密度剧情');assert.equal(row.nativeCategoryTitle,'使徒剧情');assert.equal(row.title,'正式篇名');assert.equal(row.category,104);assert.equal(source.categoryTitle,'使徒剧情');
});

test('native titled affinity metadata takes precedence over the legacy interaction family number',()=>{
 const row={uid:1,category:105,categoryTitle:'原始分类',title:'正式篇名',kind:'affinity-story',officialTitleKey:'native_title'} as any;
 assert.equal(storyDirectoryEpisodes([row]).length,1);
 assert.equal(storyDirectoryEpisodes([row])[0].categoryTitle,'亲密度剧情');
});

function sampleEpisode(overrides: Partial<SiteEpisode> & {uid: number}): SiteEpisode {
  return {
    chapterUid: 101001,
    title: '序章',
    titles: {'zh-CN': '序章', 'zh-TW': '序章', en: 'Prologue', ja: 'プロローグ'},
    chapterTitle: '抹上最少的果酱',
    category: 101,
    categoryTitle: '主线剧情',
    order: 1001,
    languages: [
      {story: 'zh-CN', voice: 'kor'},
      {story: 'zh-CN', voice: 'jpn'},
    ],
    catalog: '/data/entries/1/catalog.json',
    manifest: '/data/entries/1/manifest.json',
    ...overrides,
  };
}

test('sanitizeDisplayText removes Unity rich-text markup and line breaks cleanly', () => {
  assert.equal(sanitizeDisplayText('<size=90%>活动关卡</size>\\n为谁而祈祷'), '活动关卡 · 为谁而祈祷');
  assert.equal(sanitizeDisplayText('<color=#fff>标题</color>\n副标题'), '标题 · 副标题');
  assert.equal(sanitizeDisplayText('  普通标题  '), '普通标题');
});

test('buildDirectoryModel orders categories, merges same-title chapters, and chooses adaptive layouts', () => {
  const rows: SiteEpisode[] = [
    sampleEpisode({uid: 114001001, category: 114, categoryTitle: '冒险协会', chapterUid: 114001, chapterTitle: '璀璨的晚宴', title: '璀璨的晚宴', order: 1001}),
    sampleEpisode({uid: 114002001, category: 114, categoryTitle: '冒险协会', chapterUid: 114002, chapterTitle: '共享的温暖', title: '共享的温暖', order: 1001}),
    sampleEpisode({uid: 107004001, category: 107, categoryTitle: '活动剧情', chapterUid: 107004, chapterTitle: '艾利亚斯奥德赛', title: '英雄的最后一件宝物', order: 1001}),
    sampleEpisode({uid: 107003001, category: 107, categoryTitle: '活动剧情', chapterUid: 107003, chapterTitle: '艾利亚斯奥德赛', title: '预告', order: 1001}),
    sampleEpisode({uid: 101001002, category: 101, categoryTitle: '主线剧情', chapterUid: 101001, chapterTitle: '抹上最少的果酱', title: '女王与圣团长', order: 1002}),
    sampleEpisode({uid: 101001001, category: 101, categoryTitle: '主线剧情', chapterUid: 101001, chapterTitle: '抹上最少的果酱', title: '序章', order: 1001}),
  ];

  const model = buildDirectoryModel(rows, 'zh-CN');
  assert.deepEqual(model.map(c => c.category), [101, 107, 114]);
  assert.equal(model[0].layout, 'chapters');
  assert.deepEqual(model[0].chapters[0].episodes.map(e => e.uid), [101001001, 101001002]);
  assert.equal(model[1].layout, 'chapters');
  assert.equal(model[1].chapters.length, 1);
  assert.deepEqual(model[1].chapters[0].chapterUids, [107003, 107004]);
  assert.deepEqual(model[1].chapters[0].episodes.map(e => e.uid), [107003001, 107004001]);
  assert.equal(model[2].layout, 'grid');
});

test('matchesSearch supports multi-token queries across titles, localized titles, chapters, and UIDs', () => {
  const ep = sampleEpisode({uid: 101001001, chapterTitle: '抹上最少的果酱', title: '序章'});
  assert.equal(matchesSearch(ep, '果酱 prologue', 'zh-CN'), true);
  assert.equal(matchesSearch(ep, '101001001', 'en'), true);
  assert.equal(matchesSearch(ep, '主线 序章', 'zh-CN'), true);
  assert.equal(matchesSearch(ep, '果酱 不存在', 'zh-CN'), false);
});

test('adjacentEpisodes steps within multi-episode chapters and across grid categories', () => {
  const rows: SiteEpisode[] = [
    sampleEpisode({uid: 101001001, category: 101, chapterUid: 101001, chapterTitle: '第一章', order: 1001}),
    sampleEpisode({uid: 101001002, category: 101, chapterUid: 101001, chapterTitle: '第一章', order: 1002}),
    sampleEpisode({uid: 114001001, category: 114, chapterUid: 114001, chapterTitle: '冒险A', order: 1001}),
    sampleEpisode({uid: 114002001, category: 114, chapterUid: 114002, chapterTitle: '冒险B', order: 1001}),
  ];
  const model = buildDirectoryModel(rows, 'zh-CN');
  const first = adjacentEpisodes(model, 101001001)!;
  assert.equal(first.prev, null);
  assert.equal(first.next?.uid, 101001002);
  const gridSecond = adjacentEpisodes(model, 114002001)!;
  assert.equal(gridSecond.prev?.uid, 114001001);
  assert.equal(gridSecond.next, null);
});

test('voiceAvailability and episodeSecondaryTitle report single-voice and cross-language metadata', () => {
  const jpnOnly = sampleEpisode({uid: 1, languages: [{story: 'zh-CN', voice: 'jpn'}]});
  const both = sampleEpisode({uid: 2});
  assert.equal(voiceAvailability(jpnOnly), 'jpn');
  assert.equal(voiceAvailability(both), 'both');
  assert.equal(episodeSecondaryTitle(both, 'zh-CN', 'ja'), 'プロローグ');
  assert.equal(episodeSecondaryTitle(both, 'zh-CN', 'zh-CN'), null);
});
