import importlib.util,json,tempfile,unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location('pages',Path(__file__).parents[1]/'tools/build-pages-release.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
class PagesReleaseTests(unittest.TestCase):
 def fixture(self):
  tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup);r=Path(tmp.name);dist=r/'dist';pack=r/'pack';dist.mkdir();(pack/'data').mkdir(parents=True);(pack/'audit').mkdir();(dist/'index.html').write_text('<html>site</html>');(dist/'player.html').write_text('player');(dist/'asset-probe.html').write_text('probe');(pack/'data/test-catalog.json').write_text(json.dumps({'episodes':[{'uid':1}]}));(pack/'audit/verification.json').write_text(json.dumps({'accepted':1}));return dist,pack,r/'pages'
 def test_layout_and_private_audit_exclusion(self):
  dist,pack,out=self.fixture();module.build(dist,pack,out);self.assertTrue((out/'trickcal/index.html').exists());self.assertTrue((out/'trickcal/data/test-catalog.json').exists());self.assertFalse((out/'audit').exists());self.assertTrue((out/'404.html').exists());self.assertIn('/trickcal /trickcal/ 308',(out/'_redirects').read_text());self.assertIn('/trickcal/player.html /trickcal/player 200',(out/'_redirects').read_text())
 def test_catalog_count_must_match_admission(self):
  dist,pack,out=self.fixture();(pack/'audit/verification.json').write_text('{"accepted":2}');self.assertRaises(ValueError,module.build,dist,pack,out);self.assertFalse(out.exists())
 def test_symlink_resource_is_rejected(self):
  dist,pack,out=self.fixture();link=pack/'data/link.json'
  try:link.symlink_to(pack/'audit/verification.json')
  except OSError:self.skipTest('symlink permission absent')
  self.assertRaises(ValueError,module.build,dist,pack,out)
 def test_missing_build_never_creates_release(self):
  dist,pack,out=self.fixture();self.assertRaises(ValueError,module.build,dist/'missing',pack,out);self.assertFalse(out.exists())
 def test_missing_player_never_creates_release(self):
  dist,pack,out=self.fixture();(dist/'player.html').unlink();self.assertRaises(ValueError,module.build,dist,pack,out);self.assertFalse(out.exists())
 def test_existing_release_is_never_overwritten(self):
  dist,pack,out=self.fixture();out.mkdir();(out/'keep').write_text('old');self.assertRaises(FileExistsError,module.build,dist,pack,out);self.assertEqual((out/'keep').read_text(),'old')
if __name__=='__main__':unittest.main()
