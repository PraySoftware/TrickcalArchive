import hashlib,json,tempfile,unittest,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
from recovered_sources import RecoveredSources

class RecoveredSourceTests(unittest.TestCase):
    def test_verified_sources_promote_only_the_exact_recovered_episode_and_resource(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);source=root/'source.bundle';source.write_bytes(b'original-bundle')
            report={'episodes':[{'uid':123,'source_complete':True,'complete_voices':['jpn']}],
                    'files':[{'name':'audio/a','path':'source.bundle','status':'verified','bytes':source.stat().st_size,'sha1':hashlib.sha1(source.read_bytes()).hexdigest(),'sha256':hashlib.sha256(source.read_bytes()).hexdigest()}],
                    'resources':[{'kind':'Voice_jpn','key':'Exact','roots':['audio/a'],'bundles':['audio/a']}]}
            (root/'recovery.json').write_text(json.dumps(report),'utf8');r=RecoveredSources(root,root/'recovery.json')
            self.assertEqual(r.complete_voices('123'),['jpn']);self.assertIsNone(r.complete_voices('124'))
            self.assertEqual(r.paths('Voice_jpn','Exact'),[source]);self.assertIsNone(r.paths('Voice_jpn','Other'))
            source.write_bytes(b'changed');self.assertRaises(ValueError,r.verify_path,'audio/a')

    def test_unverified_bundle_status_is_never_promoted(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);(root/'recovery.json').write_text(json.dumps({'episodes':[],'resources':[],'files':[{'name':'a','status':'needs_acquisition'}]}),'utf8')
            r=RecoveredSources(root,root/'recovery.json');self.assertRaises(ValueError,r.verify_path,'a')
