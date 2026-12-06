import hashlib
import importlib.util
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('prepare_movie', Path(__file__).parents[1] / 'tools/prepare_movie.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class PrepareMovieTest(unittest.TestCase):
    def test_exact_native_dialogue_directory_and_content_identity(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            path = root / 'source/device/AssetBundles/Android/Movies/Dialogue/Video_Preview.mp4'
            path.parent.mkdir(parents=True)
            content = b'\x00\x00\x00\x18ftypisom' + b'\x00' * 24
            path.write_bytes(content)
            identified = m.identify_movie(root, 'Video_Preview')
            self.assertEqual(identified['path'], path.resolve())
            self.assertEqual(identified['sha256'], hashlib.sha256(content).hexdigest())
            self.assertEqual(identified['bytes'], len(content))
            self.assertEqual(identified['source'], 'source/device/AssetBundles/Android/Movies/Dialogue/Video_Preview.mp4')

    def test_missing_invalid_or_similarly_named_movie_never_substitutes_another_location(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            other = root / 'source/device/AssetBundles/Android/Movies/PickUp/Video_Preview.mp4'
            other.parent.mkdir(parents=True)
            other.write_bytes(b'\x00\x00\x00\x18ftypisom')
            with self.assertRaisesRegex(ValueError, 'Missing'):
                m.identify_movie(root, 'Video_Preview')
            for key in ('', '../Video_Preview', 'foo/bar', 'foo\\bar'):
                with self.assertRaises(ValueError):
                    m.identify_movie(root, key)


if __name__ == '__main__':
    unittest.main()
