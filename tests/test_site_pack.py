import importlib.util
import sys
from pathlib import Path
import json, math, tempfile, unittest, wave
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
SPEC = importlib.util.spec_from_file_location('site_pack', Path(__file__).resolve().parents[1] / 'tools/prepare-test-site.py')
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class SitePackTests(unittest.TestCase):
    def test_dependency_urls_do_not_treat_device_evidence_as_a_web_resource(self):
        self.assertEqual(MODULE.urls({'source': '/sdcard/Android/data/game/a.atlas', 'items': ['/media/a.png', '/data/a.json']}), {'/media/a.png', '/data/a.json'})

    def test_invalid_json_does_not_replace_the_previous_catalog(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / 'catalog.json'
            MODULE.write(target, {'version': 1})
            with self.assertRaises(ValueError):
                MODULE.write(target, {'progress': math.inf})
            self.assertEqual(json.loads(target.read_text('utf-8')), {'version': 1})

    def test_pool_deduplicates_equal_content_and_rejects_empty_audio(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            builder = MODULE.Builder.__new__(MODULE.Builder)
            builder.out = root / 'out'
            a, b = root / 'a.txt', root / 'b.txt'
            a.write_text('synthetic equal bytes', 'utf-8')
            b.write_bytes(a.read_bytes())
            self.assertEqual(builder.pool(a), builder.pool(b))
            self.assertEqual(len(list((builder.out / 'media/pool').iterdir())), 1)
            audio = root / 'empty.wav'
            with wave.open(str(audio), 'wb') as sound:
                sound.setnchannels(1)
                sound.setsampwidth(2)
                sound.setframerate(44100)
            with self.assertRaisesRegex(ValueError, 'Empty audio'):
                builder.pool(audio)
