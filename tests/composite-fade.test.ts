import test from 'node:test';import assert from 'node:assert/strict';import {Container} from 'pixi.js';
import {CompositeFade} from '../src/render/composite-fade.ts';
const create=()=>new CompositeFade(alpha=>({alpha,destroy(){}} as any));
test('live composite opacity is applied after grouped rendering and restored on release',()=>{
 const view=new Container();view.alpha=.4;const f=create();const port=f.acquire(0,view);
 assert.equal(port.alpha,.4);assert.equal(view.alpha,1);assert.equal(view.filters?.length,1);port.alpha=.25;assert.equal(view.alpha,1);assert.equal((view.filters![0] as any).alpha,.25);
 f.release(0,.2);assert.equal(view.alpha,.2);assert.equal(view.filters?.length??0,0);
});
test('reentry reuses the live target and clear removes it from the original actor',()=>{
 const a=new Container(),b=new Container();const f=create();const p=f.acquire(0,a,0);assert.equal(f.acquire(0,a),p);assert.equal(p.alpha,0);
 f.acquire(0,b,.5);assert.equal(a.filters?.length??0,0);f.clear();assert.equal(b.filters?.length??0,0);
});
