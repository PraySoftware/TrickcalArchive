import test from 'node:test';
import assert from 'node:assert/strict';
import {applyHistoryIdentity,applyHistoryContent,type HistoryRow} from '../src/ui/history-row.ts';

function view(){
 const active=new Map<string,boolean>(),sprites=new Map<string,string>(),colors=new Map<string,unknown>();
 return {active,sprites,colors,setActive:(p:string,v:boolean)=>{active.set(p,v);},setSprite:async(p:string,v:string)=>{sprites.set(p,v);},setGraphicModulation:(p:string,v:unknown)=>{colors.set(p,v);return true;},setGraphicColor:(p:string,v:unknown)=>{colors.set(p,v);return true;}};
}
test('history assigns the exact source portrait on Icon and preserves the source background',async()=>{
 const v=view(),row:HistoryRow={uid:100,text:'台词',sender:'？？？',portrait:{sprite:'skin/ner',silhouette:true}};
 await applyHistoryIdentity(v,'DialogueLogSlot',row);
 assert.equal(v.sprites.get('DialogueLogSlot/CharIcon/Icon'),'skin/ner');
 assert.equal(v.active.get('DialogueLogSlot/CharIcon'),true);
 assert.equal(v.active.get('DialogueLogSlot/CharName'),true);
 assert.deepEqual(v.colors.get('DialogueLogSlot/CharIcon/Icon'),{r:0,g:0,b:0,a:1});
 assert.equal(v.colors.has('DialogueLogSlot/CharIcon/HeroIconBg'),false);
});
test('identity color assigns the native hero key color only to the name and portrait backgrounds',async()=>{
 const v=view(),color={r:.5,g:.6,b:.7,a:1};
 await applyHistoryIdentity(v,'Slot',{uid:1,text:'台词',sender:'名字',identityColor:color,portrait:{sprite:'ner',silhouette:false}});
 assert.deepEqual(v.colors.get('Slot/CharName'),color);assert.deepEqual(v.colors.get('Slot/CharIcon/HeroIconBg'),color);
 assert.deepEqual(v.colors.get('Slot/CharIcon/Icon'),{r:1,g:1,b:1,a:1});
});
test('Player and narration never leave an empty avatar frame; a named Player keeps its name',async()=>{
 const player=view();await applyHistoryIdentity(player,'Slot',{uid:1,text:'是我',sender:'教主'});
 assert.equal(player.active.get('Slot/CharIcon'),false);assert.equal(player.active.get('Slot/CharName'),true);
 const narration=view();await applyHistoryIdentity(narration,'Slot',{uid:2,text:'旁白',sender:''});
 assert.equal(narration.active.get('Slot/CharIcon'),false);assert.equal(narration.active.get('Slot/CharName'),false);
});
test('native same-sender rows hide both identity elements without loading an unused portrait',async()=>{
 const v=view();await applyHistoryIdentity(v,'Slot',{uid:2,text:'继续',sender:'埃尔芬',sameSender:true,portrait:{sprite:'skin/erpin',silhouette:false}});
 assert.equal(v.active.get('Slot/CharIcon'),false);assert.equal(v.active.get('Slot/CharName'),false);assert.equal(v.sprites.size,0);
});

test('Hidden log uses its original purple Sprite and pink Desc without changing identity or TMP material',async()=>{
 const v=view(),textColors=new Map<string,unknown>();
 await applyHistoryContent({...v,setTextColor:(p:string,c:unknown)=>{textColors.set(p,c);}},'Slot','Slot/Desc',{uid:2,text:'心声',isMind:true});
 assert.equal(v.sprites.get('Slot/TextBox/Base'),'Dialogue_TextBox_Behind');
 assert.deepEqual(textColors.get('Slot/Desc'),{r:237/255,g:139/255,b:252/255,a:1});
 assert.equal(v.active.size,0,'identity and source button layout have separate source gates');
});
