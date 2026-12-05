"""Export Mind's exact current fullscreen particles, entirely from verified local caches.

Never contacts a device. Cached deviceSha256 is rechecked against the local bytes.
Run: python tools/prepare_mind_effects.py
"""
import hashlib
import json
import lz4.block
import zipfile
from prepare_assets import Preparer, ROOT, SOURCE, unity_key, ref_key, digest, write_json
from prepare_filters import json_finite

PREFIX = 'WindowDialogue/Mind/Mind/FX_UI_Mind_BG'


class OfflinePreparer(Preparer):
    def verify_bundle(self, source):
        record = self.bundles.get(source)
        if not record or not record.get('deviceSha256'):
            raise ValueError('No existing verified local bundle: ' + source)
        path = ROOT / record['currentLocalPath'] if record.get('currentLocalPath') else SOURCE / source
        if digest(path) != record['deviceSha256']:
            raise ValueError('Cached bundle hash differs: ' + str(path))
        return record


def main():
    p = OfflinePreparer(incremental=True)
    source = 'source/device/AssetBundles/Android/prefab/window/windowdialogue'
    env = p.environment(source)
    entries = {str(o.path_id): (o, o.read_typetree()) for o in env.objects
               if o.type.name in ['GameObject','Transform','RectTransform','MonoBehaviour','ParticleSystem','ParticleSystemRenderer']}
    gos = {pid:t for pid,(o,t) in entries.items() if o.type.name=='GameObject'}
    transforms = {pid:t for pid,(o,t) in entries.items() if o.type.name in ['Transform','RectTransform']}
    gt = {str(t['m_GameObject']['m_PathID']):pid for pid,t in transforms.items()}
    def chain(gid):
        t=transforms[gt[gid]]; parent=transforms.get(str(t['m_Father']['m_PathID']))
        parents=chain(str(parent['m_GameObject']['m_PathID'])) if parent else []
        path=(parents[-1]['path']+'/' if parents else '')+gos[gid]['m_Name']
        return parents+[dict(path=path,active=bool(gos[gid]['m_IsActive']),transform=t)]
    order={}
    def walk(pid):
        t=transforms[pid]; order[str(t['m_GameObject']['m_PathID'])]=len(order)
        for c in t['m_Children']:walk(str(c['m_PathID']))
    for pid,t in transforms.items():
        if not t['m_Father']['m_PathID']:walk(pid)
    renderers={str(t['m_GameObject']['m_PathID']):(o,t) for o,t in entries.values() if o.type.name=='ParticleSystemRenderer'}
    ui={str(r['m_PathID']):t for o,t in entries.values() if o.type.name=='MonoBehaviour' and 'm_Particles' in t for r in t['m_Particles']}
    used={source}; local={unity_key(o):(source,o) for o in env.objects}; exported={}; materials={}; meshes={}; builtin_evidence={}
    def load(key, owner_source=None):
        if key in local:
            src,obj=local[key]
            return dict(source=src,name=obj.read_typetree().get('m_Name')),obj
        if key.startswith('unity default resources:'):
            import UnityPy
            apk=SOURCE/'reports/story_research/device_current/base-1.7.0.apk'
            expected='510ec853f27e588a724eec2e0adc6a02ab2fe2501d059ef7afb6dfa9f858f3ec'
            with apk.open('rb') as stream: actual=hashlib.file_digest(stream,'sha256').hexdigest()
            if actual!=expected:raise ValueError('Current APK hash mismatch')
            member='assets/bin/Data/Resources/unity default resources'
            with zipfile.ZipFile(apk) as archive:raw=archive.read(member)
            builtins=UnityPy.load(raw)
            # UnityPy names an in-memory SerializedFile after the memory stream;
            # external PPtrs retain the exact built-in archive member identity.
            local.update({'unity default resources:'+str(o.path_id):(str(apk)+'!'+member,o) for o in builtins.objects})
            builtin_evidence.update(apkSha256=actual,member=member,memberSha256=hashlib.sha256(raw).hexdigest())
            return load(key)
        rows=p.rows('select * from resources where object_key=?',(key,))
        if rows:
            row=rows[0]; used.add(row['source']); obj=p.object(row)
            local.update({unity_key(o):(row['source'],o) for o in p.environment(row['source']).objects})
            return row,obj
        if owner_source:
            objects=[o for o in p.environment(owner_source).objects if unity_key(o)==key]
            if len(objects)==1:return dict(source=owner_source,name=objects[0].read_typetree().get('m_Name')),objects[0]
        raise ValueError('Exact reference not found: '+key)
    def texture(key, owner_source):
        if key not in exported:
            row,obj=load(key,owner_source); image=obj.read().image
            name=hashlib.sha256(key.encode()).hexdigest()[:20]+'.png'; target=ROOT/'public/media/mind'/name
            target.parent.mkdir(parents=True,exist_ok=True); image.save(target)
            tree=obj.read_typetree()
            exported[key]=dict(objectKey=unity_key(obj),name=row['name'],url='/media/mind/'+name,
                sha256=digest(target),width=image.width,height=image.height,source=row['source'],
                textureSettings=tree.get('m_TextureSettings'),colorSpace=tree.get('m_ColorSpace'))
        return exported[key]
    emitters=[]
    for pid,(obj,particle) in entries.items():
        if obj.type.name!='ParticleSystem':continue
        gid=str(particle['m_GameObject']['m_PathID']);hierarchy=chain(gid)
        if not hierarchy[-1]['path'].startswith(PREFIX):continue
        hierarchy=[x for x in hierarchy if x['path'].startswith(PREFIX)]
        if not particle['EmissionModule']['enabled']:continue
        ro,renderer=renderers[gid];key=ref_key(ro.assets_file,renderer['m_Materials'][0])
        mesh_key=ref_key(ro.assets_file,renderer.get('m_Mesh',{}))
        if mesh_key and mesh_key not in meshes:
            from UnityPy.helpers.MeshHelper import MeshHandler
            mr,mo=load(mesh_key);handler=MeshHandler(mo.read());handler.process()
            meshes[mesh_key]=dict(objectKey=mesh_key,name=mr['name'],vertices=handler.m_Vertices,uv0=handler.m_UV0,
                normals=handler.m_Normals,triangles=handler.get_triangles())
        if key not in materials:
            row,mo=load(key);material=mo.read_typetree(); tex={}
            for prop,data in material['m_SavedProperties']['m_TexEnvs']:
                tk=ref_key(mo.assets_file,data['m_Texture'])
                if tk:tex[prop]=dict(texture(tk,row['source']),transform=data)
            sk=ref_key(mo.assets_file,material['m_Shader']);sr,so=load(sk,row['source']);st=so.read_typetree();shader=st['m_ParsedForm']
            blob=bytes(st['compressedBlob']);raw=lz4.block.decompress(blob,uncompressed_size=st['decompressedLengths'][0][0])
            programs=[]
            for part in raw.split(b'\0'):
                start=part.find(b'#version')
                if start>=0:
                    code=part[start:].decode('utf8')
                    if code not in programs:programs.append(code)
            shader_file=ROOT/'docs/evidence/mind-effects/shader-source.json'
            write_json(shader_file,dict(objectKey=sk,name=shader['m_Name'],compressedSha256=hashlib.sha256(blob).hexdigest(),
                programs=programs,properties=shader['m_PropInfo'],subShaders=shader['m_SubShaders']))
            materials[key]=dict(objectKey=key,source=row['source'],data=material,textures=tex,textureUrl=tex.get('_Main_Tex',{}).get('url'),
                shaderKey=sk,shaderName=shader['m_Name'],shaderProperties=[v['m_Name'] for v in shader['m_PropInfo']['m_Props']],
                blend=shader['m_SubShaders'][0]['m_Passes'][0]['m_State']['rtBlend0'])
        emitters.append(dict(objectKey=unity_key(obj),path=hierarchy[-1]['path'],phase='Loop',group='background',order=order[gid],particle=particle,
            renderer=renderer,transform=transforms[gt[gid]],hierarchy=hierarchy,activeInHierarchy=all(x['active'] for x in hierarchy),
            uiParticle=ui.get(pid),pixelScale=1,material=materials[key],sprites=[],meshKey=mesh_key))
    result=json_finite(dict(id='FX_UI_Mind_BG',kind='UnityParticleFilter',source=source,sourceSha256=p.bundles[source]['deviceSha256'],
        seed=0x4D494E44,phaseDurations={},emitters=sorted(emitters,key=lambda e:e['order']),meshes=meshes,materials=materials,textures=exported,
        sourceRoot=PREFIX,referenceSize=dict(width=2560,height=1440),
        randomPolicy='Explicit deterministic Web seed, not the original Unity random stream.',
        objects=[dict(objectKey=unity_key(o),type=o.type.name,data=t) for o,t in entries.values()
            if str(t.get('m_GameObject',{}).get('m_PathID')) in gt and chain(str(t['m_GameObject']['m_PathID']))[-1]['path'].startswith(PREFIX)]))
    write_json(ROOT/'public/data/mind-effects.runtime.json',result)
    report=dict(source=source,sourceSha256=result['sourceSha256'],bundles={s:p.verify_bundle(s) for s in sorted(used)},textures=exported,
        builtins=builtin_evidence,emitterCount=len(emitters),dataUrl='/data/mind-effects.runtime.json')
    write_json(ROOT/'docs/evidence/mind-effects/source.json',report)
    print(json.dumps(report,ensure_ascii=False),flush=True)


if __name__=='__main__':main()
