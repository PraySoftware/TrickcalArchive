import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from prepare_history_portraits import exact_hero_head


class HistoryPortraitIdentityTests(unittest.TestCase):
    def test_dialogue_head_wins_over_same_name_hero_icon(self):
        wrong = dict(object_key='hero:1', containers=json.dumps(['assets/02.resources/addressableresources/rawsprites/heroicons/erpin.png']))
        right = dict(object_key='dialogue:2', containers=json.dumps(['Assets/02.Resources/AddressableResources/RawSprites/Dialogue/HeroHead/Erpin.png']))
        self.assertEqual(exact_hero_head([wrong, right], 'Erpin'), right)

    def test_missing_or_ambiguous_exact_heads_fail_instead_of_substituting(self):
        with self.assertRaisesRegex(ValueError, 'missing'):
            exact_hero_head([], 'Erpin')
        containers=json.dumps(['assets/02.resources/addressableresources/rawsprites/dialogue/herohead/erpin.png'])
        with self.assertRaisesRegex(ValueError, 'ambiguous'):
            exact_hero_head([dict(object_key='a:1', containers=containers), dict(object_key='b:1', containers=containers)], 'Erpin')


if __name__ == '__main__':
    unittest.main()
