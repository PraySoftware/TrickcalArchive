"""Export the exact InfoText controller clips from its prefab-referenced local bundle."""
from pathlib import Path
import hashlib,json,os,sys,zlib
ROOT=Path(__file__).resolve().parents[1]
SOURCE=Path(os.environ.get('TRICKCAL_RESEARCH_ROOT', ROOT.parent/'TrickcalRevive'))
sys.path.insert(0,str(SOURCE/'reports/story_research/python'))
import UnityPy
from prepare_text_animation import safe,object_key

def main():
    layout=json.loads((ROOT/'public/data/ui-layout.json').read_text(encoding='utf-8'))
    root='WindowDialogue/FixText/InfoText'
    animator=next(c for c in layout['components'] if c['path']==root and c['className']=='Animator')
    source=SOURCE/'source/device/AssetBundles/Android/animation/windowdialogue'
    env=UnityPy.load(str(source))
    controller=next(o for o in env.objects if o.type.name=='AnimatorController' and object_key(o)==animator['resolvedReferences']['/m_Controller'])
    data=controller.read_typetree();objects={o.path_id:o for o in env.objects}
    clips=[]
    for ref in data['m_AnimationClips']:
        if ref['m_FileID']!=0:raise ValueError('Info controller external clip requires resolution')
        o=objects[ref['m_PathID']];d=o.read_typetree();m=d['m_MuscleClip']
        clips.append(dict(name=d['m_Name'],rootPath=root,duration=m['m_StopTime']-m['m_StartTime'],data=m['m_Clip']['data'],bindings=d['m_ClipBindingConstant'],objectKey=object_key(o),sourceClip=d))
    properties=['m_AnchoredPosition.x','m_AnchoredPosition.y','m_AnchoredPosition.z','m_Pivot.x','m_Pivot.y','m_Enabled','IsFinished','m_fontColor.a','Amplitude']
    output=safe(dict(rootPath=root,animations=clips,bindingPaths={str(zlib.crc32((n['path'][len(root)+1:] if n['path']!=root else '').encode())):n['path'] for n in layout['nodes'] if n['path']==root or n['path'].startswith(root+'/')},bindingProperties={str(zlib.crc32(p.encode())):p for p in properties},controller=data,source=dict(bundle=str(source.relative_to(SOURCE)),sha256=hashlib.sha256(source.read_bytes()).hexdigest(),controller=object_key(controller),prefabController=animator['resolvedReferences']['/m_Controller'])))
    encoded=json.dumps(output,ensure_ascii=False,separators=(',',':'))
    for path in ['public/data/info-animation.json','docs/evidence/info-animation.json']:(ROOT/path).write_text(encoded,encoding='utf-8')
    print([(c['name'],c['duration']) for c in clips])
if __name__=='__main__':main()
