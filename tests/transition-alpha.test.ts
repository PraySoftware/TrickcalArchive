import test from 'node:test';
import assert from 'node:assert/strict';
import {Container} from 'pixi.js';
import {TransitionLayer} from '../src/render/transitions.ts';
import {PrefabView} from '../src/ui/prefab.ts';

test('fade-out animates an initially transparent Image independently from its CanvasGroup', () => {
  const layer=new TransitionLayer({width:320,height:180,data:{layouts:{},ui:{}},manifest:{ui:{}}});
  const node=new Container(),image=node.addChild(new Container());
  image.alpha=0;
  const path='FadeOut/Image';
  const view=Object.assign(Object.create(PrefabView.prototype), {
    entries:new Map([[path,{view:node,image}]])
  });
  Object.assign(layer,{view,running:true,sourceDuration:1,duration:1,bindings:[
    {path,property:'m_Alpha',curve:[{time:0,c:[0,0,0,.8]}]},
    {path,property:'m_Color.a',curve:[{time:0,c:[-2,3,0,0]}]},
  ]});
  layer.tick(.5);
  assert.equal(image.alpha,.5);
  assert.equal(node.alpha,.8);
  layer.tick(.25);
  assert.equal(image.alpha,.84375);
  assert.equal(node.alpha,.8);
  layer.destroy();
  node.destroy({children:true});
});
