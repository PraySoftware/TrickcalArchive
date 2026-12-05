import os
"""Export the exact local 1.7 legacy MindRevert icon clip. No device/runtime access."""
from pathlib import Path
import hashlib,json
import UnityPy

ROOT=Path(__file__).resolve().parents[1]
SOURCE=(Path(os.environ.get('TRICKCAL_RESEARCH_ROOT', '../TrickcalRevive')).resolve() / 'source/device/AssetBundles/Android/animation/dialogue/dialogue_mindrevertbtn')
KEY='CAB-2df5c8b1371e1b245f4ab1e945050ebb:-2519582970819892275'
objects=[o for o in UnityPy.load(str(SOURCE)).objects if o.type.name=='AnimationClip' and str(o.path_id)=='-2519582970819892275']
assert len(objects)==1
data=objects[0].read_typetree()
assert data['m_Name']=='Dialogue_MindRevertBtn' and data['m_Legacy'] and data['m_WrapMode']==2
assert len(data['m_RotationCurves'])==1 and len(data['m_FloatCurves'])==1
assert not any(data[k] for k in ['m_PositionCurves','m_ScaleCurves','m_PPtrCurves','m_EulerCurves','m_Events'])
assert all(k.get('weightedMode',0)==0 for c in data['m_RotationCurves']+data['m_FloatCurves'] for k in c['curve']['m_Curve'])
result=dict(objectKey=KEY,sourceBundle=str(SOURCE),sha256=hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
 name=data['m_Name'],duration=max(k['time'] for c in data['m_RotationCurves']+data['m_FloatCurves'] for k in c['curve']['m_Curve']),wrapMode=data['m_WrapMode'],
 rootPath='WindowDialogue/UI/DefaultUI/MindRevertButton/BehindBtnRight',
 rotationCurves=data['m_RotationCurves'],floatCurves=data['m_FloatCurves'])
for target in [ROOT/'docs/evidence/mind-button-animation.json',ROOT/'public/data/mind-button-animation.json']:
 target.parent.mkdir(parents=True,exist_ok=True);target.write_text(json.dumps(result,ensure_ascii=False,separators=(',',':')),encoding='utf8')
print(result['name'],result['duration'],result['sha256'])
