import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeLocale,normalizeLocalizedText} from '../src/engine/languages.ts';

test('localized line-break escapes become real newlines before layout',()=>{
  assert.equal(normalizeLocalizedText('第一行\\n第二行'),'第一行\n第二行');
  assert.equal(normalizeLocalizedText('a\\r\\nb'),'a\nb');
  assert.deepEqual(normalizeLocale({a:'x\\ny',b:'plain'}),{a:'x\ny',b:'plain'});
});
