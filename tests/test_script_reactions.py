import importlib.util
import json
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('script_reactions', Path(__file__).parents[1] / 'tools/prepare_script_reactions.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class ScriptReactionExportTest(unittest.TestCase):
    def test_source_sender_selects_hero_resource_or_npc_category(self):
        hero = [None] * 33
        hero[32] = 'Erpin'
        speakers = m.build_script_reaction_speakers({'10': hero}, {'10': [], '20': []})
        self.assertEqual(speakers, {'heroes': {'10': 'Erpin'}, 'npcs': [10, 20]})
        self.assertEqual(m.script_reaction_path({'Sender': 10, 'Reaction': 'Line'}, speakers), 'Audio/Voice/Hero/Erpin/Line')
        self.assertEqual(m.script_reaction_path({'Sender': 20, 'Reaction': 'Line'}, speakers), 'Audio/Voice/NPC/Line')
        self.assertIsNone(m.script_reaction_path({'Sender': 0, 'Reaction': 'Line'}, speakers))
        self.assertIsNone(m.script_reaction_path({'Sender': 30, 'Reaction': 'Line'}, speakers))
        self.assertIsNone(m.script_reaction_path({'Sender': 10, 'Reaction': '   '}, speakers))

    def test_exact_language_and_category_reject_name_aliases_and_ambiguous_objects(self):
        prefix = 'assets/02.resources/addressableresources/'
        rows = [dict(object_key='kor', containers=json.dumps([prefix + 'audio/kor/voice/hero/erpin/line.ogg'])),
                dict(object_key='jpn', containers=json.dumps([prefix + 'audio/jpn/voice/hero/erpin/line.ogg'])),
                dict(object_key='npc', containers=json.dumps([prefix + 'audio/kor/voice/npc/line.ogg']))]
        self.assertEqual(m.select_script_reaction_asset(rows, 'Audio/Voice/Hero/Erpin/Line', 'kor')['object_key'], 'kor')
        self.assertEqual(m.select_script_reaction_asset(rows, 'Audio/Voice/NPC/Line', 'kor')['object_key'], 'npc')
        with self.assertRaisesRegex(ValueError, 'missing'):
            m.select_script_reaction_asset(rows, 'Audio/Voice/Hero/Ner/Line', 'kor')
        with self.assertRaisesRegex(ValueError, 'ambiguous'):
            m.select_script_reaction_asset(rows + [dict(rows[0], object_key='collision')], 'Audio/Voice/Hero/Erpin/Line', 'kor')


if __name__ == '__main__':
    unittest.main()
