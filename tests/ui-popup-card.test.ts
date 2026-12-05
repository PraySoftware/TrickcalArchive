import test from 'node:test';
import assert from 'node:assert/strict';
import {applyEpisodeCard,episodeNumberSprites} from '../src/ui/episode-card.ts';
test('EpisodeSlot digits use original Base and White sprites and hide unused source digit slots',()=>{
  assert.deepEqual(episodeNumberSprites(2),[{index:0,base:'Story_NumberFont_Base_2',white:'Story_NumberFont_White_2'}]);
  assert.deepEqual(episodeNumberSprites(12),[
    {index:0,base:'Story_NumberFont_Base_1',white:'Story_NumberFont_White_1'},
    {index:1,base:'Story_NumberFont_Base_2',white:'Story_NumberFont_White_2'},
  ]);
  assert.throws(()=>episodeNumberSprites(NaN));
  assert.throws(()=>episodeNumberSprites(-1));
  assert.throws(()=>episodeNumberSprites(123));
});
test('source forced-open EpisodeSlot assigns current title and hides lock/reward/new without inventing account rewards',async()=>{
  const active=new Map<string,boolean>(),text=new Map<string,string>(),sprites=new Map<string,string>();
  await applyEpisodeCard({setActive:(p,v)=>active.set(p,v),setText:(p,v)=>text.set(p,v),setSprite:async(p,v)=>{sprites.set(p,v)}},'EpisodeSlot',{title:'女王与圣团长',number:2,forceOpenedNoReward:true});
  assert.equal(text.get('EpisodeSlot/Axis/Text_Name'),'女王与圣团长');
  assert.equal(sprites.get('EpisodeSlot/Axis/NumberLayout/Number_Base0'),'Story_NumberFont_Base_2');
  assert.equal(sprites.get('EpisodeSlot/Axis/NumberLayout/Number_Base0/Number_White'),'Story_NumberFont_White_2');
  assert.equal(active.get('EpisodeSlot/Axis/NumberLayout/Number_Base1'),false);
  for(const child of ['Lock','New','Reward'])assert.equal(active.get('EpisodeSlot/Axis/'+child),false);
});
