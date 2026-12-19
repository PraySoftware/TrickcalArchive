#!/usr/bin/env python3
"""Run on PSS to import a previously transferred release through its loopback API.
Reads the existing server config, never prints credentials, resumes a private JSONL journal.
"""
import argparse,hashlib,http.client,json,os,re,time
from pathlib import Path

TYPES={'.png':'image/png','.wav':'audio/wav','.mp3':'audio/mpeg','.mp4':'video/mp4','.ttf':'font/ttf','.skel':'application/octet-stream','.atlas':'text/plain; charset=utf-8','.txt':'text/plain; charset=utf-8'}

def run(args):
 root=args.resources.resolve();inventory=json.loads(args.inventory.read_text(encoding='utf-8'));config=json.loads(args.config.read_text());key=next(k['token'] for k in config['keys'] if k['id']=='trickcal-gateway');host,port=config['listen'].rsplit(':',1)
 connection=http.client.HTTPConnection(host,int(port),timeout=120)
 def request(method,path,body=None,headers=None):
  connection.request(method,path,body=body,headers={'Authorization':'Bearer '+key,**(headers or {})});r=connection.getresponse();data=r.read()
  if r.status not in (200,201):raise RuntimeError('Storage API failed with HTTP '+str(r.status))
  return json.loads(data)
 journal=args.output.with_suffix('.jsonl');existing={};dedup={};args.output.parent.mkdir(parents=True,exist_ok=True)
 if journal.exists():
  with journal.open(encoding='utf-8') as source:
   for line in source:
    try:row=json.loads(line)
    except json.JSONDecodeError:raise RuntimeError('Invalid import journal; inspect before resuming')
    existing[row['path']]=row
 files={};started=time.monotonic()
 with journal.open('a',encoding='utf-8') as log:
  os.chmod(journal,0o600)
  for index,item in enumerate(inventory,1):
   rel=item['path'];source=(root/rel).resolve()
   if not source.is_relative_to(root) or source.is_symlink() or not rel.startswith('media/'):raise ValueError('Invalid resource path')
   media_type=TYPES.get(source.suffix.lower())
   if not media_type:raise ValueError('Unreviewed media type')
   data=source.read_bytes();digest=hashlib.sha256(data).hexdigest()
   if len(data)!=item['size'] or digest!=item['sha256']:raise ValueError('Transferred resource hash mismatch: '+rel)
   identity=digest+'|'+media_type
   if rel in existing:
    row=existing[rel]
    if row['sha256']!=digest or row['size']!=len(data) or row['type']!=media_type or not re.fullmatch('[a-f0-9]{32}',row['id']):raise ValueError('Journal identity mismatch: '+rel)
    metadata=request('GET','/v1/files/'+row['id']+'/metadata')
    if metadata.get('id')!=row['id'] or metadata.get('sha256')!=digest or metadata.get('size')!=len(data):raise ValueError('Existing storage object identity mismatch: '+rel)
   elif identity in dedup:row={**dedup[identity],'path':rel}
   else:
    boundary='PSSStoryMediaImportBoundary';name=digest+source.suffix.lower();body=(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: {media_type}\r\n\r\n').encode()+data+f'\r\n--{boundary}--\r\n'.encode()
    metadata=request('POST','/v1/files',body,{'Content-Type':'multipart/form-data; boundary='+boundary,'Idempotency-Key':'story-'+args.release+'-'+hashlib.sha256(identity.encode()).hexdigest()})
    if not re.fullmatch('[a-f0-9]{32}',str(metadata.get('id',''))) or metadata.get('sha256')!=digest or metadata.get('size')!=len(data):raise ValueError('Uploaded storage object identity mismatch: '+rel)
    row={'path':rel,'id':metadata['id'],'sha256':digest,'size':len(data),'type':media_type}
   if rel not in existing:log.write(json.dumps(row)+'\n');log.flush()
   dedup[identity]=row;files['/trickcal/'+rel]={k:row[k] for k in ['id','sha256','size','type']}
   if index%500==0:
    os.fsync(log.fileno());print(json.dumps({'imported_paths':index,'unique_objects':len(dedup),'seconds':round(time.monotonic()-started)}),flush=True)
  os.fsync(log.fileno())
 manifest={'release':args.release,'files':files};temp=args.output.with_suffix('.tmp');temp.write_text(json.dumps(manifest,separators=(',',':')),encoding='utf-8');temp.chmod(0o600);temp.replace(args.output)
 print(json.dumps({'import_complete':True,'paths':len(files),'unique_objects':len(dedup),'seconds':round(time.monotonic()-started)}),flush=True)

if __name__=='__main__':
 parser=argparse.ArgumentParser(description=__doc__)
 parser.add_argument('--resources',type=Path,required=True);parser.add_argument('--inventory',type=Path,required=True);parser.add_argument('--output',type=Path,required=True);parser.add_argument('--release',required=True);parser.add_argument('--config',type=Path,default=Path('/home/PSS/file-service/config.json'));run(parser.parse_args())
