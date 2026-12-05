import test from 'node:test';import assert from 'node:assert/strict';
import {StoryPlayer,type StoryEpisode} from '../src/engine/story.ts';
import {formatInfoText} from '../src/engine/info-text.ts';
import {parseText} from '../src/render/model.ts';
test('source InfoText first character is enlarged green and following characters retain the base style',()=>{
 const raw=formatInfoText('仙灵村庄小巷'),spans=parseText(raw,70);
 assert.deepEqual(spans.map(s=>[s.text,s.color,s.scale]),[['仙',0x237526,1.35],['灵村庄小巷',0x323232,1]]);
 assert.equal(formatInfoText(''),'');
});
function player(){const ep:StoryEpisode={uid:1,chapterUid:1,title:'',characters:{},texts:{a:'仙灵村庄小巷',b:'next'},events:{11:{Uid:11,EpisodeUid:1,NextEvent:15,TextType:6,TextIndex:'a'},15:{Uid:15,EpisodeUid:1,NextEvent:0,TextType:0,TextIndex:'b'}}};const p=new StoryPlayer(ep);p.start();p.completeVisual(p.snapshot().epoch);return p;}
test('InfoText has no typewriter or wait-touch and runs its source Start/End clips automatically',()=>{
 const p=player();assert.equal(p.snapshot().phase,'waiting');assert.equal(p.snapshot().visibleCharacters,6);assert.equal(p.snapshot().presentation?.kind,'info');
 p.tick(1);p.tick(.666667);assert.equal(p.snapshot().presentation?.clip,'End');assert.equal(p.snapshot().event?.Uid,11);
 p.tick(.349);assert.equal(p.snapshot().event?.Uid,11);p.tick(.002);assert.equal(p.snapshot().event?.Uid,15);
});
