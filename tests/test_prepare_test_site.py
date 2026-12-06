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


if __name__ == '__main__':
    unittest.main()
