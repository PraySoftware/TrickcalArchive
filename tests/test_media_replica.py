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
 def test_sharded_replica_partitions_manifest_deterministically(self):
  tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup);r=Path(tmp.name);pack=r/'pack';(pack/'media').mkdir(parents=True)
  files={}
  for i in range(10):
   data=f'payload-{i}'.encode();(pack/f'media/f{i}.mp3').write_bytes(data);files[f'/trickcal/media/f{i}.mp3']={'size':len(data),'sha256':hashlib.sha256(data).hexdigest()}
  m=r/'manifest.json';m.write_text(json.dumps({'release':'unit-v2','files':files}))
  c1=module.build(pack,m,r/'s1',shard=1,shards=2);c2=module.build(pack,m,r/'s2',shard=2,shards=2)
  self.assertEqual(c1+c2,10);self.assertGreater(c1,0);self.assertGreater(c2,0)
if __name__=='__main__':unittest.main()
