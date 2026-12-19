import test from 'node:test';import assert from 'node:assert/strict';
import {nativeChannelGains} from '../src/engine/audio-mix.ts';
test('channel gains apply 25% BGM, 50% voice, and 95% SFX factors',()=>{
 assert.deepEqual(nativeChannelGains({bgm:1,voice:1,sfx:1}),{bgm:.25,voice:.5,sfx:.95});
 assert.deepEqual(nativeChannelGains({bgm:.8,voice:.6,sfx:.4},.5),{bgm:.1,voice:.15,sfx:.19});
});
