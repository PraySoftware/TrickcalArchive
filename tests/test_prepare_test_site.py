import importlib.util
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).parents[1] / 'tools'))

spec = importlib.util.spec_from_file_location('prepare_test_site', Path(__file__).parents[1] / 'tools/prepare-test-site.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class PrepareTestSiteTest(unittest.TestCase):
    def test_blending_accepts_raw_grouped_and_normalized_rows(self):
        raw = {'1008506': [[1, 1008506, 'Angry_1', 0, 100856001, 10085]]}
        self.assertEqual(m.flatten_blending(raw), [{'Uid': 1, 'SkinUid': 1008506, 'Ani': 'Angry_1', 'TrackIndex': 0, 'GroupUid': 100856001}])
        normalized = [{'Uid': 1, 'SkinUid': 1008506, 'Ani': 'Angry_1', 'TrackIndex': 0, 'GroupUid': 100856001}]
        self.assertEqual(m.flatten_blending(normalized), normalized)
        self.assertEqual(m.flatten_blending({}), [])

    def test_audio_logical_path_follows_resolved_bundle_and_bgm_from_sfx(self):
        prefix = 'source/device/AssetBundles/Android/'
        scenario = [{'source': prefix + 'audio/sfx/scenario/sfx_crepe_walk'}]
        general = [{'source': prefix + 'audio/sfx/sfx_dooropen'}]
        bgm = [{'source': prefix + 'audio/bgm/bgm_story_loop'}]
        self.assertEqual(m.audio_logical_path(scenario, 'SFX', 'SFX_Crepe_Walk'), 'Audio/SFX/Scenario/SFX_Crepe_Walk')
        self.assertEqual(m.audio_logical_path(general, 'SFX', 'SFX_DoorOpen'), 'Audio/SFX/SFX_DoorOpen')
        self.assertEqual(m.audio_logical_path(bgm, 'SFX', 'BGM_Story_Loop'), 'Audio/BGM/BGM_Story_Loop')
        self.assertEqual(m.audio_logical_path(bgm, 'BGM', 'BGM_Story_Loop'), 'Audio/BGM/BGM_Story_Loop')

    def test_native_skin_default_covers_battle_standing_monster_types(self):
        self.assertEqual(m.native_skin_default(0), 'Normal')
        self.assertEqual(m.native_skin_default(1), 'Shadow_Off')
        self.assertEqual(m.native_skin_default(2), 'Normal')
        self.assertEqual(m.native_skin_default(3), 'Shadow_Off')
        self.assertEqual(m.native_skin_default(4), 'Skin_None')
        self.assertEqual(m.native_skin_default(5), 'Skin_None')
        self.assertEqual(m.native_skin_default(4, {'SpineBattleSkinName': 'Skin_Cool'}), 'Skin_Cool')

    def test_dialogue_voice_and_script_reaction_follow_native_fallback_and_silent_skip(self):
        b = object.__new__(m.Builder)
        hero = [None] * 33
        hero[32] = 'Velvet'
        b.heroes = {'10010': hero}
        b.npcs = {}
        b.reaction_speakers = {'heroes': {'10010': 'Velvet'}, 'npcs': []}
        b.missing_reactions = []
        b.voice_fallbacks = []
        available = {
            'Audio/JPN/Voice/Hero/Velvet/Side2_Line': '/media/pool/jpn.wav',
        }
        def fake_native_audio(logical, rows=None):
            if logical in available:
                return available[logical]
            raise ValueError('Missing exact audio path: ' + logical)
        b.native_audio = fake_native_audio
        manifest = {'audio': {}, 'audioLocales': {'jpn': {}}}
        # JPN-only dialogue voice succeeds without mislabeling JPN as KOR.
        b.dialogue_voice({'EpisodeUid': 101011007, 'Uid': 30, 'Sender': 10010, 'Voice': 'Side2_Line'}, manifest, ['kor', 'jpn'])
        self.assertNotIn('Audio/Voice/Hero/Velvet/Side2_Line', manifest['audio'])
        self.assertEqual(manifest['audioLocales']['jpn']['Audio/Voice/Hero/Velvet/Side2_Line'], '/media/pool/jpn.wav')
        self.assertEqual(len(b.voice_fallbacks), 1)
        # Missing Reaction audio skips silently without cross-character borrowing.
        b.script_reaction({'EpisodeUid': 104020106, 'Uid': 440, 'Sender': 10010, 'Reaction': 'Voice_Fricle_Anger5'}, manifest, ['kor', 'jpn'])
        self.assertEqual(len(b.missing_reactions), 1)
        self.assertEqual(b.missing_reactions[0]['key'], 'Audio/Voice/Hero/Velvet/Voice_Fricle_Anger5')


if __name__ == '__main__':
    unittest.main()
