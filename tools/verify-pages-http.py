#!/usr/bin/env python3
"""HTTP acceptance for an already deployed Pages release; no credentials needed."""
import argparse,hashlib,json,urllib.request,urllib.error,http.client,time
from pathlib import Path
if not __debug__:raise RuntimeError('Acceptance requires Python without optimization')
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args):return None

def run(args):
 base=args.url.rstrip('/')+'/';origin=base.removesuffix('trickcal/');opener=urllib.request.build_opener(NoRedirect)
 def fetch(url,method='GET',headers=None):
  for attempt in range(3):
   try:
    try:response=opener.open(urllib.request.Request(url,method=method,headers={'User-Agent':'PSS-Acceptance/1.0',**(headers or {})}),timeout=120)
    except urllib.error.HTTPError as error:response=error
    with response:return response.status,response.headers,response.read()
   except (urllib.error.URLError,OSError,http.client.IncompleteRead):
    if method not in ('GET','HEAD') or attempt==2:raise
    time.sleep(.5*(attempt+1))
 status,headers,_=fetch(base.rstrip('/')+'?probe=1');assert status==308 and headers['Location'].endswith('/trickcal/?probe=1'),('redirect',status,headers.get('Location'))
 assert fetch(base)[0]==200
 assert fetch(base+'player.html')[0]==200
 assert fetch(base+'data/does-not-exist.json')[0]==404
 status,headers,body=fetch(base+'data/test-catalog.json');catalog=json.loads(body);audit=json.loads((args.pack/'audit/verification.json').read_text(encoding='utf-8'));assert status==200 and 'application/json' in headers['Content-Type'] and len(catalog['episodes'])==audit['accepted']
 manifest=json.loads(args.manifest.read_text(encoding='utf-8'));selected=[]
 audio_suffix=next((s for s in ('.mp3','.wav') if any(p.endswith(s) for p in manifest['files'])),'.wav')
 for suffix in ['.png',audio_suffix,'.skel','.atlas','.ttf']:
  path=next(path for path in manifest['files'] if path.endswith(suffix));entry=manifest['files'][path];url=origin.rstrip('/')+path
  status,headers,body=fetch(url);assert status==200 and hashlib.sha256(body).hexdigest()==entry['sha256'];assert headers.get('Content-Type')==entry['type'];assert headers.get('Set-Cookie') is None and headers.get('Content-Disposition') is None;assert headers.get('Cache-Control','').startswith('private,') and headers.get('CDN-Cache-Control')=='no-store';assert headers.get('CF-Cache-Status') not in ('HIT','STALE','UPDATING')
  assert fetch(url,'HEAD')[1]['Content-Length']==str(entry['size'])
  assert fetch(url,headers={'If-None-Match':headers['ETag']})[0]==304
  if suffix in ('.wav','.mp3'):
   status,rh,part=fetch(url,headers={'Range':'bytes=0-1023'});assert status==206 and part==body[:1024] and rh['Content-Range']==f'bytes 0-1023/{entry["size"]}'
   assert fetch(url,headers={'Range':'bytes=999999999999-'})[0]==416
  selected.append(path)
 sample=origin.rstrip('/')+selected[0]
 assert fetch(sample,'POST')[0]==405
 assert fetch(sample,headers={'Sec-Fetch-Site':'cross-site'})[0]==403
 assert fetch(sample+'?url=https://example.com')[0]==404
 assert fetch(base+'media/not-published.wav')[0]==404
 assert fetch(base+'media/%2e%2e/config.json')[0] in (400,404)
 result={'passed':True,'episodes':len(catalog['episodes']),'mime_hash_samples':selected,'range206':True,'conditional304':True,'missing_json404':True,'read_only_and_cross_site_checks':True};print(json.dumps(result),flush=True)
 if args.report:args.report.write_text(json.dumps(result,indent=2),encoding='utf-8')
if __name__=='__main__':
 parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--url',required=True);parser.add_argument('--pack',required=True,type=Path);parser.add_argument('--manifest',required=True,type=Path);parser.add_argument('--report',type=Path);run(parser.parse_args())
