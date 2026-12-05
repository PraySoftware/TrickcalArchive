import importlib.util,json,pathlib,unittest
SPEC=importlib.util.spec_from_file_location('interactions',pathlib.Path(__file__).parents[1]/'tools/prepare_interactions.py')
m=importlib.util.module_from_spec(SPEC);SPEC.loader.exec_module(m)
class InteractionSelectionTest(unittest.TestCase):
 def test_exact_group_never_uses_fake_or_other_skin(self):
  groups={'1001601':[[1,1001601,10016,1,0,1,'Voice_Erpin_Touch1',2,0,0]],'210021':[[2,210021,10016,1,0,0,'wrong',2,0,0]]}
  self.assertEqual(m.select_reactions(groups,1001601,10016)[0]['Voice'],'Voice_Erpin_Touch1')
  self.assertEqual(m.select_reactions(groups,1001601,21002),[])
  self.assertEqual(m.select_reactions(groups,777,10016),[])
 def test_levels_are_preserved_not_converted_to_weights(self):
  row=m.decode_reaction([9,1,2,3,0,20,'Voice',2,10,0]);self.assertEqual(row['ReactionLv'],3);self.assertEqual(row['AffinityLv'],20);self.assertNotIn('weight',row)
 def test_exact_path_and_language_exclude_same_name_elsewhere(self):
  rows=[dict(object_key='kor',containers=json.dumps(['assets/02.resources/addressableresources/audio/kor/voice/hero/erpin/voice.ogg'])),dict(object_key='jpn',containers=json.dumps(['assets/02.resources/addressableresources/audio/jpn/voice/hero/erpin/voice.ogg']))]
  self.assertEqual(m.select_audio(rows,'audio/kor/voice/hero/erpin/voice')['object_key'],'kor')
  with self.assertRaises(ValueError):m.select_audio(rows,'audio/kor/voice/hero/ner/voice')
 def test_ambiguous_exact_audio_and_unknown_row_fail_closed(self):
  row=dict(object_key='a',containers=json.dumps(['assets/02.resources/addressableresources/audio/sfx/beep.ogg']))
  with self.assertRaises(ValueError):m.select_audio([row,dict(row,object_key='b')],'audio/sfx/beep')
  with self.assertRaises(ValueError):m.decode_reaction([1,2])
if __name__=='__main__':unittest.main()
