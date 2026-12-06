"""Consume exact, independently verified recovery receipts without changing raw sources."""
import hashlib,json
from pathlib import Path


class RecoveredSources:
    def __init__(self, research_root, report):
        self.root=Path(research_root).resolve()
        self.report=json.loads(Path(report).read_text('utf-8-sig'))
        self.files={r['name']:r for r in self.report['files']}
        self.resources={(r['kind'],r['key']):r for r in self.report['resources']}
        self.episodes={str(r['uid']):r for r in self.report['episodes']}
        self.checked={}

    def complete_voices(self, uid):
        ep=self.episodes.get(str(uid))
        return list(ep['complete_voices']) if ep and ep.get('source_complete') else None

    def verify_path(self, name):
        row=self.files.get(name)
        if not row or row.get('status')!='verified':
            raise ValueError('Recovered bundle has no verified receipt: '+name)
        path=self.root/row['path']
        if not path.is_file():raise ValueError('Recovered bundle unavailable: '+name)
        stat=path.stat();identity=(stat.st_size,stat.st_mtime_ns)
        if self.checked.get(name)!=identity:
            data=path.read_bytes()
            if len(data)!=row['bytes'] or hashlib.sha1(data).hexdigest()!=row['sha1'] or hashlib.sha256(data).hexdigest()!=row['sha256']:
                raise ValueError('Recovered bundle identity differs: '+name)
            self.checked[name]=identity
        return path

    def paths(self, kind, key):
        row=self.resources.get((kind,key))
        if not row:return None
        if not row['roots'] or not row['bundles']:raise ValueError('Recovered resource has no source closure: '+key)
        return [self.verify_path(n) for n in row['bundles']]
