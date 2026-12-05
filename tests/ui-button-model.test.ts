import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveButtonSource,ButtonTapClaims} from '../src/ui/button-model.ts';
const layout={nodes:[{path:'root/button',components:['9223372036854775806']},{path:'root/art',components:['9223372036854775807']}],components:[{path:'root/button',className:'ButtonExtend',data:{m_targetTransform:{m_PathID:'9223372036854775807'},UseScaled:1}}]};
test('target resolution preserves 64-bit component IDs and never applies effects to buttons without ButtonExtend',()=>{
 assert.equal(resolveButtonSource(layout,'root/button')?.targetPath,'root/art');assert.equal(resolveButtonSource(layout,'root/art'),undefined);
});
test('native null target falls back to self; missing nonnull target stays unresolved',()=>{
 const l=structuredClone(layout);l.components[0].data.m_targetTransform.m_PathID='0';assert.equal(resolveButtonSource(l,'root/button')?.targetPath,'root/button');
 l.components[0].data.m_targetTransform.m_PathID='unknown';assert.equal(resolveButtonSource(l,'root/button')?.targetPath,undefined);
});
test('UI press claims block only their derived tap; next ordinary press clears the old claim',()=>{
 const claims=new ButtonTapClaims<object>(),node={};claims.begin(1,node);assert.equal(claims.blocks(1,node),false);assert.equal(claims.blocks(1,{}),true);claims.newPointer(1);assert.equal(claims.blocks(1,{}),false);
});
test('two UI pointers retain independent claims, including a source removed before pointertap',()=>{
 const claims=new ButtonTapClaims<object>(),a={},b={};claims.begin(1,a);claims.begin(2,b);assert.equal(claims.blocks(1,b),true);assert.equal(claims.blocks(2,b),false);claims.clear();assert.equal(claims.blocks(1,{}),false);
});
import {resolvePopupSound} from '../src/ui/button-model.ts';
test('PopupBase sound defaults and source custom sounds; branches have no PopupBase sounds',()=>{
 const l={nodes:[],components:[{path:'PopupDialogueSetting',className:'PopupDialogueSetting',data:{OpenSound:'',CloseSound:'customClose'}}]};
 assert.equal(resolvePopupSound(l,'open'),'SFX_Common_PopupOpen');assert.equal(resolvePopupSound(l,'close'),'customClose');assert.equal(resolvePopupSound({nodes:[],components:[]},'open'),undefined);
});
test('retiring the old native event cannot remove a newer press on the same button',()=>{
 const claims=new ButtonTapClaims<object>(),node={};claims.begin(1,node);const old=claims.ticket(1);claims.begin(1,node);claims.retire(1,old);assert.equal(claims.get(1),node);claims.retire(1,claims.ticket(1));assert.equal(claims.get(1),undefined);
});
import {resolvePopupDim} from '../src/ui/button-model.ts';
test('source Dim uses exact Image color for UseDim popup and adds nothing to branches',()=>{
 const chrome={color:{r:0,g:0,b:0,a:.3921568691730499}},layout={nodes:[],components:[{path:'PopupDialogueSkip',className:'PopupDialogueSkip',data:{UseDim:1}}]};
 assert.deepEqual(resolvePopupDim(layout,chrome),chrome.color);layout.components[0].data.UseDim=0;assert.equal(resolvePopupDim(layout,chrome),undefined);assert.equal(resolvePopupDim({nodes:[],components:[]},chrome),undefined);assert.equal(resolvePopupDim(layout,undefined),undefined);
});
import {popupEscapePolicy,popupRaycastPaths} from '../src/ui/button-model.ts';
test('escape skips CloseType1, handles without closing type2, and closes type0; branches have no policy',()=>{
 const l={nodes:[],components:[{path:'PopupDialogueLog',className:'PopupDialogueLog',data:{CloseType:0}}]};assert.equal(popupEscapePolicy(l),'close');l.components[0].data.CloseType=1;assert.equal(popupEscapePolicy(l),'skip');l.components[0].data.CloseType=2;assert.equal(popupEscapePolicy(l),'handled');assert.equal(popupEscapePolicy({nodes:[],components:[]}),'none');
});
test('panel hit candidates use original image and TMP raycast flags, excluding disabled components',()=>{
 const l={nodes:[],images:[{path:'panel',image:{m_RaycastTarget:1,m_Enabled:1}},{path:'decor',image:{m_RaycastTarget:0}},{path:'disabled',image:{m_RaycastTarget:1,m_Enabled:0}}],texts:[{path:'text',style:{m_RaycastTarget:1}},{path:'passthrough',style:{m_RaycastTarget:0}}]};assert.deepEqual(popupRaycastPaths(l),['panel','text']);
});
