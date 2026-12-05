import importlib.util
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('prepare_assets', Path(__file__).resolve().parents[1] / 'tools/prepare_assets.py')
assets = importlib.util.module_from_spec(spec)
spec.loader.exec_module(assets)


class AssetSafetyTests(unittest.TestCase):
    def test_duplicate_names_require_exact_identity(self):
        rows = [{'object_key': 'a:1', 'name': 'Icon'}, {'object_key': 'b:1', 'name': 'Icon'}]
        with self.assertRaisesRegex(ValueError, 'ambiguous'):
            assets.select_resource(rows)
        self.assertEqual(assets.select_resource(rows, object_key='b:1')['object_key'], 'b:1')

    def test_missing_output_does_not_create_placeholder(self):
        with tempfile.TemporaryDirectory() as folder:
            with self.assertRaises(FileNotFoundError):
                assets.existing_output(Path(folder), {'outputs': ['missing.png']})
            self.assertEqual(list(Path(folder).iterdir()), [])

    def test_snapshot_reuse_requires_matching_device_digest(self):
        with self.assertRaisesRegex(ValueError, 'version mismatch'):
            assets.require_same_digest('111', '222')
        with self.assertRaisesRegex(ValueError, 'unverified'):
            assets.require_same_digest('111', '')
        assets.require_same_digest('111', '111')

    def test_language_selection_cannot_choose_japanese_for_korean(self):
        rows = [{'object_key': 'jp:1', 'source': '/audio/voice/jp/x'}, {'object_key': 'kor:1', 'source': '/audio/voice/kor/x'}]
        self.assertEqual(assets.select_resource(rows, language='kor')['object_key'], 'kor:1')

    def test_spine_model_uses_standing_not_build_duplicate(self):
        standard = {'source': 'source/device/AssetBundles/Android/spine/standing/youngchun/youngchun_standing'}
        duplicate = {'source': 'source/device/AssetBundles/Android/includebuildresources/spine/standing/youngchun/youngchun_standing'}
        self.assertEqual(assets.select_spine([duplicate, standard], 'Youngchun_Standing'), standard)

    def test_pet_model_is_selected_from_pet_reference_chain(self):
        pet = {'source': 'source/device/AssetBundles/Android/spine/outgame/pet/shibadog/shibadog_skeletondata'}
        self.assertEqual(assets.select_spine([pet], 'Shibadog', pet=True), pet)

    def test_unity_pointer_ids_preserve_javascript_precision(self):
        value = {'ref': {'m_FileID': 1, 'm_PathID': 7871727461126291508}, 'size': 400}
        result = assets.stringify_pointer_ids(value)
        self.assertEqual(result['ref']['m_PathID'], '7871727461126291508')
        self.assertEqual(result['size'], 400)


if __name__ == '__main__':
    unittest.main()
