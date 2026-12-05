from pathlib import Path
import sys,unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
from story_listing import classify_story

class StoryListingTests(unittest.TestCase):
    def fixture(self):
        return ({'uid':104,'name':'使徒剧情'},
                {'storyUid':104,'metadataPresent':True,'active':True,'heroUid':10001},
                {'metadataPresent':True,'active':True,'titleKey':'character_title','name':'片段1','unlockTypes':[1,4],'unlockValues':[100,3]},
                {'zh-CN':{'character_title':'正式篇名'}})

    def test_authored_title_and_native_affinity_unlock_form_the_story(self):
        result=classify_story(*self.fixture())
        self.assertTrue(result['listed']);self.assertEqual(result['kind'],'affinity-story');self.assertEqual(result['title'],'正式篇名');self.assertEqual(result['affinityLevel'],3)
        self.assertEqual(result['nativeCategoryTitle'],'使徒剧情')

    def test_untitled_short_dialogue_is_not_rescued_by_a_friendly_or_generated_name(self):
        c,ch,e,l=self.fixture();c['uid']=105;ch['storyUid']=105;e.update(titleKey='',name='看起来像正式标题',unlockTypes=[0,0],unlockValues=[0,0])
        result=classify_story(c,ch,e,l)
        self.assertFalse(result['listed']);self.assertEqual(result['kind'],'interaction-short')

    def test_localized_preset_without_a_native_chapter_is_not_an_official_entry(self):
        c,ch,e,l=self.fixture();ch['metadataPresent']=False
        self.assertFalse(classify_story(c,ch,e,l)['listed'])
        ch['metadataPresent']=True;e['active']=False
        self.assertFalse(classify_story(c,ch,e,l)['listed'])

    def test_first_story_can_unlock_by_owning_the_native_chapter_character(self):
        c,ch,e,l=self.fixture();e.update(unlockTypes=[3,0],unlockValues=[10001,0])
        result=classify_story(c,ch,e,l);self.assertTrue(result['listed']);self.assertIsNone(result['affinityLevel'])
        e['unlockValues']=[10002,0];self.assertFalse(classify_story(c,ch,e,l)['listed'])

    def test_title_must_come_from_the_declared_episode_name_key(self):
        c,ch,e,l=self.fixture();e['titleKey']='missing';e['name']='正文里提取的标题'
        self.assertFalse(classify_story(c,ch,e,l)['listed'])

    def test_other_story_categories_are_preserved(self):
        c,ch,e,l=self.fixture();c={'uid':107,'name':'活动剧情'}
        self.assertTrue(classify_story(c,ch,e,l)['listed'])

    def test_native_title_and_unlock_can_override_a_family_number_assumption(self):
        c,ch,e,l=self.fixture();c['uid']=105;ch['storyUid']=105
        self.assertTrue(classify_story(c,ch,e,l)['listed'])
