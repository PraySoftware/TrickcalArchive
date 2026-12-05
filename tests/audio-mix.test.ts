import test from 'node:test';import assert from 'node:assert/strict';
import {nativeChannelGains} from '../src/engine/audio-mix.ts';
test('native channel gains retain the source 25% BGM and 50% voice/SFX factors',()=>{
 assert.deepEqual(nativeChannelGains({bgm:1,voice:1,sfx:1}),{bgm:.25,voice:.5,sfx:.5});
 assert.deepEqual(nativeChannelGains({bgm:.8,voice:.6,sfx:.4},.5),{bgm:.1,voice:.15,sfx:.1});
});
