import contextlib,hashlib,importlib.util,io,json,tempfile,threading,unittest
from http.server import BaseHTTPRequestHandler,HTTPServer
from pathlib import Path
from types import SimpleNamespace
spec=importlib.util.spec_from_file_location('import_media',Path(__file__).parents[1]/'tools/import-pages-media.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
class ImportTests(unittest.TestCase):
 def fixture(self,bad_digest=False):
  tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup);root=Path(tmp.name);resources=root/'resources';(resources/'media').mkdir(parents=True);data=b'unit bytes';digest=hashlib.sha256(data).hexdigest();inventory=[]
  for name in ['a.png','b.png']:
   (resources/'media'/name).write_bytes(data);inventory.append({'path':'media/'+name,'size':len(data),'sha256':digest})
  state={'posts':0,'gets':0}
  class Handler(BaseHTTPRequestHandler):
   def log_message(self,*args):pass
   def answer(self):
    self.send_response(200);self.send_header('Content-Type','application/json');self.end_headers();self.wfile.write(json.dumps({'id':'a'*32,'sha256':'0'*64 if bad_digest else digest,'size':len(data)}).encode())
   def do_POST(self):
    assert self.headers['Authorization']=='Bearer unit-key';assert self.headers['Idempotency-Key'].startswith('story-unit-');self.rfile.read(int(self.headers['Content-Length']));state['posts']+=1;self.answer()
   def do_GET(self):state['gets']+=1;self.answer()
  server=HTTPServer(('127.0.0.1',0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start();self.addCleanup(server.server_close);self.addCleanup(server.shutdown)
  config=root/'config.json';config.write_text(json.dumps({'listen':'127.0.0.1:'+str(server.server_port),'keys':[{'id':'trickcal-gateway','token':'unit-key'}]}));inv=root/'inventory.json';inv.write_text(json.dumps(inventory));args=SimpleNamespace(resources=resources,inventory=inv,config=config,output=root/'manifest.json',release='unit');return args,state
 def run_import(self,args):
  with contextlib.redirect_stdout(io.StringIO()):module.run(args)
 def test_dedup_resume_and_digest_checked_mapping(self):
  args,state=self.fixture();self.run_import(args);self.assertEqual(state['posts'],1);d=json.loads(args.output.read_text());self.assertEqual(len(d['files']),2);self.run_import(args);self.assertEqual(state['posts'],1);self.assertEqual(state['gets'],2)
 def test_changed_transfer_stops_before_upload(self):
  args,state=self.fixture();(args.resources/'media/a.png').write_bytes(b'corrupt');self.assertRaises(ValueError,self.run_import,args);self.assertEqual(state['posts'],0);self.assertFalse(args.output.exists())
 def test_wrong_storage_digest_never_publishes_manifest(self):
  args,state=self.fixture(True);self.assertRaises(ValueError,self.run_import,args);self.assertFalse(args.output.exists())
if __name__=='__main__':unittest.main()
