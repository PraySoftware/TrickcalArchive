#!/usr/bin/env python3
"""Build a versioned static Pages CDN replica; publish only checksum-verified manifest files."""
import argparse,hashlib,json,os,re,shutil
from pathlib import Path

def replica_shard(sha256,shards):
 if shards<=1:return 1
 return (int(sha256[:8],16)%shards)+1

def build(pack,manifest_path,out,shard=1,shards=1):
 pack,out=Path(pack).resolve(),Path(out)
 if shards<1 or shard<1 or shard>shards:raise ValueError('Invalid shard specification')
 if out.exists():raise FileExistsError('Replica output already exists')
 manifest=json.loads(Path(manifest_path).read_text(encoding='utf-8'));release=manifest['release'];rows=[]
 if not re.fullmatch('[A-Za-z0-9][A-Za-z0-9_-]{0,79}',release):raise ValueError('Invalid immutable release name')
 if not manifest.get('files'):raise ValueError('Replica manifest has no files')
 for url,item in manifest['files'].items():
  if not url.startswith('/trickcal/media/'):raise ValueError('Unexpected resource namespace')
  rel=Path(url[len('/trickcal/'):]);source=pack/rel
  if '..' in rel.parts or source.is_symlink() or not source.resolve().is_relative_to(pack):raise ValueError('Resource leaves immutable pack')
  if item['size']>25*1024*1024:raise ValueError('Replica asset exceeds Pages limit')
  with source.open('rb') as stream:digest=hashlib.file_digest(stream,'sha256').hexdigest()
  if source.stat().st_size!=item['size'] or digest!=item['sha256']:raise ValueError('Replica differs from imported object')
  assigned=item.get('replica_shard') or replica_shard(digest,shards)
  if assigned==shard:rows.append((source,rel))
 if not rows or len(rows)+2>20000:raise ValueError('Replica file count outside Pages Free limits')
 out.mkdir(parents=True)
 for source,rel in rows:
  target=out/release/rel;target.parent.mkdir(parents=True,exist_ok=True)
  try:os.link(source,target)
  except OSError:shutil.copyfile(source,target)
 (out/'404.html').write_text('<!doctype html><title>404</title>Not found',encoding='utf-8')
 (out/'_headers').write_text('/*\n  X-Content-Type-Options: nosniff\n  X-Robots-Tag: noindex\n  Cross-Origin-Resource-Policy: same-origin\n/'+release+'/media/*\n  Cache-Control: public, max-age=31536000, immutable\n',encoding='utf-8')
 return len(rows)
if __name__=='__main__':
 parser=argparse.ArgumentParser(description=__doc__)
 for arg in ['pack','manifest','out']:parser.add_argument('--'+arg,type=Path,required=True)
 parser.add_argument('--shard',type=int,default=1)
 parser.add_argument('--shards',type=int,default=1)
 args=parser.parse_args();print('Replica files:',build(args.pack,args.manifest,args.out,args.shard,args.shards))
