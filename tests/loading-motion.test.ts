import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {LoadingMotion} from '../src/ui/loading-motion.ts';
import {PrefabAnimation,animationDataFromLayout} from '../src/render/prefab-animation.ts';
import {TmpFontLibrary} from '../src/render/tmp-text.ts';
test('loading keeps the source entry and complete phases and loops only while unfinished',()=>{
 const m=new LoadingMotion();m.tick(.84);assert.equal(m.state,'loading');m.tick(5);assert.ok(m.time<2);m.ready();assert.equal(m.state,'complete');m.tick(.99);assert.equal(m.state,'complete');m.tick(.01);assert.equal(m.state,'done');
});
test('a cached preparation completing during entry still follows the source entry before completion',()=>{
 const m=new LoadingMotion();m.ready();assert.equal(m.state,'entry');m.tick(.84);assert.equal(m.state,'complete');
});
test('all exported source loading clip bindings resolve through actual layout nodes',()=>{
 const d=JSON.parse(readFileSync(new URL('../public/data/loading-screen.json',import.meta.url),'utf8'));
 const animation=new PrefabAnimation(animationDataFromLayout(d.layout));
 for(const name of ['TransitionEntryAnim','TransitionLoadingAnim','TransitionCompleteAnim','TransitionExitAnim'])assert.ok(animation.sample(name,.2).length>0);
});
test('loading source builtin Outlined material retains its original white underlay',()=>{
 const d=JSON.parse(readFileSync(new URL('../public/data/loading-screen.json',import.meta.url),'utf8'));
 const material=new TmpFontLibrary(d.fonts).materialForKey('sharedassets0.assets:7');assert.ok(material?.m_ValidKeywords?.includes('UNDERLAY_ON'));
 assert.deepEqual(material?.m_SavedProperties?.m_Colors?.find(([name])=>name==='_UnderlayColor')?.[1],{r:1,g:1,b:1,a:1});
});
