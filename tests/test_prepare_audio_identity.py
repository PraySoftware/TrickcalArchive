import importlib.util
import json
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('prepare_audio_identity', Path(__file__).parents[1] / 'tools/prepare_audio_identity.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

PREFIX = 'assets/02.resources/addressableresources/'


def row(pid, extension, source='bundle'):
    return dict(object_key='CAB:' + str(pid), source=source, type='AudioClip', name='Walk',
                containers=json.dumps([PREFIX + 'audio/sfx/scenario/walk.' + extension]))


def bundle(entries, flags=7):
    return {'m_PathFlags': flags, 'm_Container': [[PREFIX + 'audio/sfx/scenario/walk.' + ext,
            {'preloadIndex': preload, 'preloadSize': 1, 'asset': {'m_FileID': 0, 'm_PathID': pid}}]
            for pid, ext, preload in entries], '_types': {str(pid): 'AudioClip' for pid, _, _ in entries}}


class NativeAudioIdentityTest(unittest.TestCase):
    def test_voice_uses_sender_hero_resource_name_or_npc_category_without_a_costume_alias(self):
        hero = [None] * 33
        hero[32] = 'Kommy'
        heroes = {'10': hero}
        self.assertEqual(m.native_dialogue_voice_path({'Sender': 10, 'Voice': 'Voice_Kommy_Anger2'}, heroes, {}, 'jpn'),
                         'Audio/JPN/Voice/Hero/Kommy/Voice_Kommy_Anger2')
        self.assertEqual(m.native_dialogue_voice_path({'Sender': 20, 'Voice': 'Line'}, heroes, {'20': []}), 'Audio/KOR/Voice/NPC/Line')
        self.assertIsNone(m.native_dialogue_voice_path({'Sender': 0, 'Voice': 'Line'}, heroes, {}))
        self.assertIsNone(m.native_dialogue_voice_path({'Sender': 10, 'Voice': ' '}, heroes, {}))

    def test_same_bundle_collision_follows_native_full_container_order_not_rows_or_preload_order(self):
        rows = [row(1, 'wav'), row(2, 'ogg')]
        metadata = bundle([(1, 'wav', 0), (2, 'ogg', 1)])
        self.assertEqual(m.select_audio_identity(rows, 'Audio/SFX/Scenario/Walk', metadata)['object_key'], 'CAB:2')
        self.assertEqual(m.select_audio_identity(list(reversed(rows)), 'Audio/SFX/Scenario/Walk', metadata)['object_key'], 'CAB:2')

    def test_lexical_lookup_has_no_ogg_preference_and_explicit_extension_uses_filename_map(self):
        rows = [row(1, 'wav'), row(2, 'ogg'), row(3, 'aif')]
        metadata = bundle([(1, 'wav', 0), (2, 'ogg', 1), (3, 'aif', 2)])
        self.assertEqual(m.select_audio_identity(rows, 'Audio/SFX/Scenario/Walk', metadata)['object_key'], 'CAB:3')
        self.assertEqual(m.select_audio_identity(rows, 'Audio/SFX/Scenario/Walk.wav', metadata)['object_key'], 'CAB:1')
        self.assertEqual(m.select_audio_identity(rows, 'Audio/SFX/Scenario/Walk', dict(metadata, m_PathFlags=1))['object_key'], 'CAB:3')

    def test_exact_voice_directory_eliminates_other_hero_bundles(self):
        base = dict(object_key='normal', source='normal', type='AudioClip', containers=[PREFIX + 'audio/jpn/voice/hero/kommy/line.ogg'])
        swim = dict(base, object_key='swim', source='swim', containers=[PREFIX + 'audio/jpn/voice/hero/kommyswim/line.ogg'])
        self.assertEqual(m.select_audio_identity([swim, base], 'Audio/JPN/Voice/Hero/Kommy/Line')['object_key'], 'normal')

    def test_unsupported_flags_missing_native_object_or_multiple_bundles_fail_closed(self):
        rows = [row(1, 'wav'), row(2, 'ogg')]
        for metadata in (None, bundle([(1, 'wav', 0), (2, 'ogg', 1)], flags=2), bundle([(99, 'aif', 2), (1, 'wav', 0), (2, 'ogg', 1)])):
            with self.assertRaises(ValueError):
                m.select_audio_identity(rows, 'Audio/SFX/Scenario/Walk', metadata)
        with self.assertRaisesRegex(ValueError, 'bundle'):
            m.select_audio_identity([row(1, 'wav', 'a'), row(2, 'ogg', 'b')], 'Audio/SFX/Scenario/Walk', bundle([(1, 'wav', 0), (2, 'ogg', 1)]))

    def test_event_resolved_roots_drop_same_named_clips_in_other_bundles(self):
        prefix = 'source/device/AssetBundles/Android/'
        rows = [
            dict(object_key='CAB:1', source=prefix + 'audio/sfx/scenario/sfx_crepe_walk'),
            dict(object_key='CAB:2', source=prefix + 'audio/sfx/sfx_crepe_walk'),
        ]
        self.assertEqual(
            [r['object_key'] for r in m.narrow_audio_rows(rows, ['audio/sfx/scenario/sfx_crepe_walk'], 'SFX')],
            ['CAB:1'])
        # A resolution containing both roots keeps the native scenario bundle.
        self.assertEqual(
            [r['object_key'] for r in m.narrow_audio_rows(rows, ['audio/sfx/scenario/sfx_crepe_walk', 'audio/sfx/sfx_crepe_walk'], 'SFX')],
            ['CAB:1'])
        self.assertEqual(
            [r['object_key'] for r in m.narrow_audio_rows(rows, ['audio/sfx/sfx_crepe_walk'], 'SFX')],
            ['CAB:2'])


if __name__ == '__main__':
    unittest.main()
