"""Incrementally prepare original button contracts and exact UI sounds; no product source edits."""
from pathlib import Path
import sys,json
sys.path.insert(0,str(Path(__file__).resolve().parent))
from prepare_assets import Preparer,ROOT,CURRENT,read_json,write_json,digest,ref_key,unity_key
from prepare_interactions import select_audio


def prepare_popup_animation(p):
 source='source/device/AssetBundles/Android/prefab/popup/commonanim_popup'
 p.bundles.pop(source,None);p.verify_bundle(source)
 rows=p.rows("select * from resources where source=? and type='AnimatorController'",(source,))
 if len(rows)!=1:raise ValueError('Missing/ambiguous original CommonAnim_Popup controller')
 obj=p.object(rows[0]);controller=obj.read_typetree();clips=[];sources={source}
 for pointer in controller['m_AnimationClips']:
  key=ref_key(obj.assets_file,pointer);row=p.by_key(key);sources.add(row['source']);p.bundles.pop(row['source'],None);p.verify_bundle(row['source'])
  clip_obj=p.object(row);clip=clip_obj.read_typetree();muscle=clip['m_MuscleClip'];data=muscle['m_Clip']['data'];stream=data['m_StreamedClip']
  clips.append(dict(name=clip['m_Name'],objectKey=unity_key(clip_obj),sourceBundle=row['source'],bundleSha256=p.bundles[row['source']]['deviceSha256'],
   sampleRate=clip['m_SampleRate'],duration=muscle['m_StopTime']-muscle['m_StartTime'],data=data,bindings=clip['m_ClipBindingConstant'],
   channelCount=stream['curveCount']+stream.get('discreteCurveCount',0)+data['m_DenseClip']['m_CurveCount']+len(data['m_ConstantClip']['data']),
   events=clip['m_Events'],sourceClip=clip))
 result=dict(controller=controller,controllerObjectKey=unity_key(obj),sourceBundle=source,bundleSha256=p.bundles[source]['deviceSha256'],animations=clips,
  animatorUpdateMode=2,resourceKey='Prefab/Popup/CommonAnim_Popup',
  notes=['Both controller layers and original clips are retained. Base Layer default state uses clip 0: CommonAnim_Popup_Entry, root localScale XYZ, 0.5 seconds, nonloop.',
   'New Layer default state uses clip 1: PopupAugmentCircle, loop enabled. Its child path bindings only affect matching descendants; do not apply its curves to the root.',
   'Native PopupBase APPEAR_TYPE.COMMONANI=10 creates the Animator when absent. No substituted or fitted easing.'])
 write_json(ROOT/'public/data/ui-popup-animations.json',result);write_json(ROOT/'docs/evidence/ui-popup-animations.json',result)
 return dict(url='/data/ui-popup-animations.json',controllerObjectKey=unity_key(obj),bundles={s:p.bundles[s] for s in sources},clips=[dict(name=c['name'],duration=c['duration'],channelCount=c['channelCount'],objectKey=c['objectKey']) for c in clips])


def prepare_branch_controller(p):
 source='source/device/AssetBundles/Android/prefab/slots/dialoguebranchslotnormal';p.bundles.pop(source,None);p.verify_bundle(source)
 animator=next(o for o in p.environment(source).objects if o.type.name=='Animator');tree=animator.read_typetree();key=ref_key(animator.assets_file,tree['m_Controller']);row=p.by_key(key)
 p.bundles.pop(row['source'],None);p.verify_bundle(row['source']);controller=p.object(row).read_typetree()
 record=dict(animator=tree,controller=controller,controllerObjectKey=key,sourceBundle=row['source'],bundleSha256=p.bundles[row['source']]['deviceSha256'],
  entry='Default state Start clip0 -> Idle clip1 at normalized exit time1, transition duration0; Idle loops.',
  select='AnyState Select trigger -> state3 clip3; Finish trigger -> state2 clip2. Both use fixed transition duration .25, no exit-time gate.',
  layerSelection='At SelectBranchNormal: selected PlaySelect, all others PlayFinish, null slot callbacks; CanvasGroup DOFade(0,.5). Layer coroutine waits .5 then calls WindowDialogue.SetDialogueData target, not the full Select duration.',
  animationEvents='Exit at .649999976 and Select at1.066666722 call OnAnimationEnd: isAnimationEnd=true, invoke and clear slot callback. Layer passes null here.',
  waitClock='DialogueClientExtensions.GetWaitForSeconds: WindowDialogue.IsInGame true -> reusable real-time wait; false -> reusable scaled-time wait.')
 write_json(ROOT/'public/data/ui-branch-controller.json',record);write_json(ROOT/'docs/evidence/ui-branch-controller.json',record)
 return dict(url='/data/ui-branch-controller.json',sourceBundle=row['source'],bundleSha256=p.bundles[row['source']]['deviceSha256'])


def main():
 p=Preparer(incremental=True);sound_table=read_json(CURRENT/'decoded/tables/SoundList.json.gz');main=read_json(ROOT/'public/data/ui-layout.json');popups=read_json(ROOT/'public/data/popups.json');layouts={'WindowDialogue':main,**popups['layouts']}
 data=dict(schemaVersion=1,buttons={},stateHandlers={},popupSettings={},audio={},unresolved=[],native={
 'scale':dict(method='ButtonExtend.StartScaleAction.MoveNext@0x6ff9b6c',clock='unscaled',steps=10,pressWait=.009999999776482582,releaseWait=.004999999888241291,
 firstStep='OnDown/OnUp only change m_isDown. Following LateUpdate changes action; StartCoroutine synchronously resets Base (Press only), changes one step, then yields.',
 press='Set Base; subtract (Base-Pressed)/10 ten times, yielding .01 after each; resume after tenth wait then force Pressed.',
 release='Stop previous coroutine; from current scale add (Release-Pressed)/10 ten times yielding .005; force Release; same resume starts subtracting (Release-Base)/10 ten times yielding .005; force Base and state None.',
 noReleaseAction='Release immediately sets Base and state None, without yielding.',
 stateGate='Press starts only from None. Release starts only from Press. Same state is ignored. Accepted changes stop and clear previous coroutine.',
 reset='OnEnable/OnDisable call ResetBtnScale: clear action state, stop coroutine, clear reference, force cached Base. Does not clear m_isDown. ForcedResetBtnScale only forces Base.',
 cancel='LateUpdate down+IsOvered false clears m_isDown and requests Release; no separate OnPointerExit method.',ease='No tween or fitted easing: fixed vector increments; coroutine waits are frame-quantized.'),
 'audio':dict(defaultPress='SFX_Common_ButtonDown',defaultRelease='SFX_Common_ButtonUp',
 defaultGate='UseButtonSound && string.IsNullOrEmpty(ClickSoundName); custom PressDownSoundName/PressUpSoundName override default for that phase.',
 clickGate='Nonempty ClickSoundName plays via OnClick; OnClick does not itself check UseButtonSound.',
 arguments='PlaySFX(name,1,0f): play count 1, delay 0 seconds. Volume comes from SFX channel; 0 is not volume.',channel='sfx',sameNameOverlap='Default ButtonExtend name overload has no per-name dedup/count gate: allocates first unused SFX AudioSource; when pool is exhausted it reuses index 0. SkipLoadSound skips muted channel/master volume, not duplicate names. SoundList SameEx=4 is retained as source data but is not read on this native call path.'),
 'menu':dict(method='DialogueUILayer.UpdateOptionButton@0x798fd18',motion='Immediate GameObject activation; no animation/tween in this path.',actions=['MenuBtn=!open','CloseBtn=open','ScrollList=open','option blocker=open']),
 'popups':dict(openSound='SFX_Common_PopupOpen',closeSound='SFX_Common_PopupClose',custom='Nonempty PopupBase.OpenSound/CloseSound override defaults.',closeMotion='PopupBase.Close immediately disables its GameObject; Log/Setting overrides end by calling this base method.',
 appearance={'4':dict(enum='BOTTOM',owners=['PopupDialogueLog'],initialPosition='RectTransform.anchoredPosition: x=TargetPosition.x; y=-(RectTransform.rect.height/2 + Screen.height/2). Native does not divide screen pixels by Canvas.scaleFactor.',coordinateEvidence='/data/ui-popup-chrome.json',firstYield='WaitForEndOfFrame',motion='DOLocalMove(TargetPosition-(rect.anchoredPosition-transform.localPosition), 0.5).SetUpdate(true).SetEase(OutBack=27); local destination is cached BEFORE assigning the offscreen anchoredPosition.',coroutine='Clears isAppear immediately after scheduling tween; does not await tween completion.'),
 '5':dict(enum='CENTERSCALEXY',owners=['PopupDialogueSetting','PopupDialogueEnd'],initialScale=[.009999999776482582,.009999999776482582,1],firstYield='WaitForEndOfFrame',motion='DOScale(Vector3.one,0.30000001192092896).SetUpdate(true).SetEase(OutBack=27)',completionWait=.30000001192092896),
 '10':dict(enum='COMMONANI',owners=['PopupDialogueSkip','PopupDialogueNext'],motion='Add Animator if absent; updateMode=2; load and assign Prefab/Popup/CommonAnim_Popup. No coroutine wait for clip completion.')} )})
 names={'SFX_Common_ButtonDown','SFX_Common_ButtonUp','SFX_Common_PopupOpen','SFX_Common_PopupClose'}
 for owner,layout in layouts.items():
  nodes=layout['nodes'];by_component={str(cid):node['path'] for node in nodes for cid in node.get('components',[])}
  for c in layout['components']:
   path=c['path'];kind=c['className'];tree=c['data']
   if kind in ['Button','ButtonExtend','ButtonElastic']:
    item=data['buttons'].setdefault(path,dict(owner=owner,path=path,components={}))
    item['components'][kind]=dict(componentId=c['componentId'],data=tree,resolvedReferences=c.get('resolvedReferences',{}))
    if kind=='ButtonExtend':
     target=tree.get('m_targetTransform',{}).get('m_PathID','0');item['targetPath']=path if str(target)=='0' else by_component.get(str(target));item['targetTransformId']=str(target)
     if not item['targetPath']:data['unresolved'].append(dict(kind='button-target-path',path=path,pointer=str(target)))
     for key in ['ClickSoundName','PressDownSoundName','PressUpSoundName']:
      if tree.get(key):names.add(tree[key])
   if kind=='UIElementStateHandler':data['stateHandlers'][path]=c
   if kind.startswith('PopupDialogue'):
    data['popupSettings'][path]=dict(owner=owner,data=tree)
    names.update(tree.get(k) for k in ['OpenSound','CloseSound'] if tree.get(k))
 for name in sorted(names):
  try:
   sound_row=sound_table.get(name);resource_name=sound_row[1] if sound_row else name;rows=p.rows("select * from resources where type='AudioClip' and name=?",(resource_name,));row=select_audio(rows,'audio/sfx/'+resource_name.lower());p.bundles.pop(row['source'],None)
   url=p.export(row,'audio/ui',filename=name+'.wav',suffix='.wav');record=p.evidence['assets'][-1]
   data['audio'][name]=dict(url=url,requestedName=name,resourceName=resource_name,soundListRow=sound_row,objectKey=record['objectKey'],sha256=record['sha256'],bundle=row['source'],bundleSha256=p.bundles[row['source']]['deviceSha256'],containers=json.loads(row['containers']))
  except Exception as error:data['unresolved'].append(dict(kind='ui-sound',name=name,message=str(error)))
 manifest=read_json(ROOT/'public/data/manifest.json');manifest['audio'].update({name:a['url'] for name,a in data['audio'].items()});write_json(ROOT/'public/data/manifest.json',manifest)
 data['popupAnimation']=prepare_popup_animation(p)
 data['branchController']=prepare_branch_controller(p)
 data['native']['scale']['target']='m_targetTransform null falls back to this.transform and caches it (get_TargetTransform@0x6ff8adc).'
 data['native']['scale']['baseCache']='Start@0x6ff8bac forces serialized BaseScale XY/z1, then copies XY into +0x70/+0x74 cache. OnEnable only ResetBtnScale; it never captures current transform or overwrites serialized BaseScale. Ctor does not initialize this cache: native first OnEnable may write0 before Start restores serialized Base.'
 data['native']['audio']['mix']=dict(method='SoundMgr.UpdateVolume@0x73d5ab0; GetVolume@0x73d5fb4',masterOption=4,baseOptions=dict(bgm=5,sfx=6,voice=7),storyOptions=dict(bgm=40,sfx=41,voice=42),
  channelMultiplier=dict(bgm=.25,sfx=.5,voice=.5),formula='effectiveGain=(masterPercent/100)*(channelPercent/100)*channelMultiplier; BGM also multiplies current override ratio.',
  optionDefaultPercent=dict(value=100,status='assumed, not native-confirmed',reason='Protected option getter/default table was not recovered; no account preferences were read. Effective gains .25/.5/.5 are conditional on these percentages.'),
  sfxPool=dict(size=20,reuse='first unused; if all playing reuse index0'),sourceSameEx='SoundList SameEx retained raw. Default ButtonExtend does not call UISfxHandler.IsReachedLimit; do not impose global same-name deduplication.')
 data['bundles']={source:p.bundles[source] for source in {a['bundle'] for a in data['audio'].values()}}
 write_json(ROOT/'public/data/ui-interactions.json',data);write_json(ROOT/'docs/evidence/ui-interactions.json',data)
 evidence=read_json(ROOT/'docs/evidence/asset-manifest.json');evidence['uiInteractionAudio']=data['audio'];evidence['uiPopupAnimation']=data['popupAnimation'];evidence['bundles'].update(data['bundles']);evidence['bundles'].update(data['popupAnimation']['bundles']);write_json(ROOT/'docs/evidence/asset-manifest.json',evidence)
 print('PREPARED',len(data['buttons']),'button paths',len(data['audio']),'audio',len(data['unresolved']),'unresolved')

if __name__=='__main__':main()
