#!/usr/bin/env python3
"""Assemble an immutable Pages artifact. Private resources and audits stay outside Git."""
import argparse,json,shutil
from pathlib import Path

def build(dist,pack,out):
 dist,pack,out=map(Path,(dist,pack,out))
 if out.exists():raise FileExistsError('Release output already exists')
 if not dist.is_dir() or not (pack/'data').is_dir() or not (pack/'audit').is_dir():raise ValueError('Build and verified pack directories are required')
 if any(not (dist/name).is_file() for name in ['index.html','player.html','asset-probe.html']):raise ValueError('Frontend HTML entrypoints are missing')
 catalog=json.loads((pack/'data/test-catalog.json').read_text(encoding='utf-8'))
 audit=json.loads((pack/'audit/verification.json').read_text(encoding='utf-8'))
 if not catalog.get('episodes') or len(catalog['episodes'])!=audit.get('accepted') or catalog.get('status')=='checking':raise ValueError('Catalog does not match admitted episodes')
 files=[]
 has_split_locales=(pack/'data/locales/ui').is_dir() and (pack/'data/locales/chapters').is_dir()
 monolithic_locales={'zh-CN.json','zh-TW.json','en.json','ja.json'}
 for source,prefix in [(dist,Path('trickcal')),(pack/'data',Path('trickcal/data'))]:
  for f in source.rglob('*'):
   if f.is_symlink():raise ValueError('Symlink is not a publishable file')
   if not f.is_file():continue
   rel=f.relative_to(source)
   if source==dist and rel.parts[0] in ('data','media','audit'):raise ValueError('dist contains unexpected private resources')
   if source!=dist and has_split_locales and len(rel.parts)==2 and rel.parts[0]=='locales' and rel.parts[1] in monolithic_locales:continue
   if f.stat().st_size>25*1024*1024:raise ValueError('Asset exceeds Pages file size limit')
   files.append((f,prefix/rel))
 if len(files)+4>20000:raise ValueError('Pages Free file count exceeded')
 out.mkdir(parents=True)
 for source,destination in files:
  target=out/destination;target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(source,target)
 (out/'404.html').write_text('<!doctype html><meta charset="utf-8"><title>404</title><h1>Not found</h1>',encoding='utf-8')
 (out/'_redirects').write_text('/ /trickcal/ 308\n/trickcal /trickcal/ 308\n/trickcal/player.html /trickcal/player 200\n/trickcal/asset-probe.html /trickcal/asset-probe 200\n',encoding='utf-8')
 (out/'_headers').write_text("/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  Content-Security-Policy: frame-ancestors 'self'; object-src 'none'; base-uri 'self'\n/trickcal/\n  Cache-Control: no-cache\n/trickcal/sw.js\n  Cache-Control: no-cache\n/trickcal/player*\n  Cache-Control: no-cache\n/trickcal/asset-probe*\n  Cache-Control: no-cache\n/trickcal/data/*\n  Cache-Control: no-cache\n/trickcal/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n",encoding='utf-8')
 (out/'_routes.json').write_text(json.dumps({'version':1,'include':['/trickcal/media/*'],'exclude':[]}),encoding='utf-8')
 return {'files':len(files),'episodes':len(catalog['episodes'])}

if __name__=='__main__':
 parser=argparse.ArgumentParser(description=__doc__)
 for name in ['dist','pack','out']:parser.add_argument('--'+name,type=Path,required=True)
 args=parser.parse_args();print(json.dumps(build(args.dist,args.pack,args.out)))
