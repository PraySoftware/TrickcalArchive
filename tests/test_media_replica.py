import importlib.util,tempfile,unittest,json,hashlib
from pathlib import Path
spec=importlib.util.spec_from_file_location('replica',Path(__file__).parents[1]/'tools/build-media-replica.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
class ReplicaTests(unittest.TestCase):
 def fixture(self):
  tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup);r=Path(tmp.name);pack=r/'pack';(pack/'media').mkdir(parents=True);(pack/'media/a.png').write_bytes(b'pixels');m=r/'manifest.json';m.write_text(json.dumps({'release':'unit-v1','files':{'/trickcal/media/a.png':{'size':6,'sha256':hashlib.sha256(b'pixels').hexdigest()}}}));return pack,m,r/'out'
 def test_only_manifest_bytes_are_published_under_immutable_release(self):
  pack,m,out=self.fixture();(pack/'private').write_text('private');module.build(pack,m,out);self.assertEqual((out/'unit-v1/media/a.png').read_bytes(),b'pixels');self.assertFalse((out/'private').exists());self.assertTrue((out/'404.html').exists())
 def test_mismatched_content_never_creates_replica(self):
  pack,m,out=self.fixture();(pack/'media/a.png').write_bytes(b'WRONG!');self.assertRaises(ValueError,module.build,pack,m,out);self.assertFalse(out.exists())
 def test_release_cannot_escape_output(self):
  pack,m,out=self.fixture();d=json.loads(m.read_text());d['release']='../escape';m.write_text(json.dumps(d));self.assertRaises(ValueError,module.build,pack,m,out);self.assertFalse(out.exists())
if __name__=='__main__':unittest.main()
