"""Read-only current prefab evidence for the story interaction controller's instance values."""
from prepare_assets import Preparer, ROOT, read_json, write_json, unity_key, ref_key


def actor_scales(p):
    """Resolve published assets through exported binary identity plus their exact UI binding."""
    records, diagnostics, updates = {}, [], {}
    refreshed = set()
    for aid, asset in p.manifest['actors'].items():
        try:
            binary_keys = {row['objectKey'] for row in p.evidence['assets']
                           if row.get('url') == asset['skeletonUrl'] and row.get('objectKey')}
            if len(binary_keys) != 1:
                raise ValueError('published skeleton lacks one exact export identity')
            matches = [s for s in p.spines if s['skeleton_key'] in binary_keys]
            ui_keys = {binding['skeletonDataKey'] for binding in p.manifest.get('uiSpines', {}).values()
                       if binding.get('id') == aid and binding.get('skeletonDataKey')}
            if ui_keys:
                exact = [s for s in matches if s['skeleton_data'] in ui_keys]
                matches = exact or [s for s in matches if ui_keys.intersection(s.get('skeleton_data_aliases', []))]
            else:
                # Same rule as select_spine: the source /standing/ asset, never its build duplicate.
                matches = [s for s in matches if '/includebuildresources/' not in s['source']]
            if len(matches) != 1:
                raise ValueError('missing/ambiguous exact SkeletonDataAsset: ' + str(len(matches)))
            spine = matches[0]
            for key in [spine['skeleton_data'], spine['skeleton_key']]:
                source = p.by_key(key)['source']
                if source not in refreshed:
                    p.bundles.pop(source, None)
                    p.verify_bundle(source)
                    refreshed.add(source)
            record = p.skeleton_scale_evidence(spine)
            record.update(skeletonUrl=asset['skeletonUrl'], selection='exported binary object identity + exact UI SkeletonDataAsset binding when present')
            records[aid] = record
            updates[aid] = record['scale']
        except Exception as exc:
            diagnostics.append(dict(assetId=aid, error=str(exc)))
    # Merge only our field into the latest manifest to preserve concurrent incremental exports.
    manifest = read_json(ROOT / 'public/data/manifest.json')
    for aid, scale in updates.items():
        manifest['actors'][aid]['unitySkeletonScale'] = scale
    write_json(ROOT / 'public/data/manifest.json', manifest)
    evidence = read_json(ROOT / 'docs/evidence/asset-manifest.json')
    evidence['bundles'].update(p.bundles)
    evidence['unitySkeletonScales'] = records
    write_json(ROOT / 'docs/evidence/asset-manifest.json', evidence)
    return dict(actors=records, unresolved=diagnostics,
                conversion='Unity local bone delta / unitySkeletonScale = raw exported Spine bone delta. Do not multiply SkeletonGraphic meshScale into the bone.',
                nativeEvidence='../TrickcalRevive/reports/storyteller_reference/camera_analysis/interaction_graphic_scale_17.json',
                nativeChain=dict(assetScale='GetSkeletonData 0xd720190 -> ReadSkeletonData 0xd722974 -> reader.Scale setter 0xd6f58a0; binary 0xd6e0404/414 multiplies raw BoneData.x/y.',
                                 graphicScale='CurrentMeshScale 0xd72ebf8 uses Canvas.referencePixelsPerUnit (fallback 100). UpdateMeshSingle 0xd733170 -> 0xd7473d4 multiplies vertex XYZ, not Bone.x/y.'))


def main():
    p = Preparer(incremental=True)
    records = []
    for source in [
        'source/device/AssetBundles/Android/prefab/prefabdialogueresources/dialogue/dialoguehero',
        'source/device/AssetBundles/Android/prefab/prefabdialogueresources/dialoguehero/dialoguehero',
    ]:
        p.bundles.pop(source, None)
        p.verify_bundle(source)
        env = p.environment(source)
        scripts = {unity_key(o): o.read_typetree().get('m_ClassName') for o in env.objects if o.type.name == 'MonoScript'}
        for obj in env.objects:
            if obj.type.name != 'MonoBehaviour':
                continue
            tree = obj.read_typetree()
            if 'm_mixDuringTime' in tree:
                records.append(dict(source=source, bundle=p.bundles[source], objectKey=unity_key(obj),
                                    className=scripts.get(ref_key(obj.assets_file, tree['m_Script'])), data=tree))
    selected = [r for r in records if r['className'] == 'SkeletonBoneController_Dialogue']
    if len(selected) != 1:
        raise ValueError('Expected one current story-specific controller instance')
    result = dict(selected=selected[0], otherCandidates=[r for r in records if r is not selected[0]],
        native=dict(magnitudeGetter='SkeletonBoneControllerBase.get_Magnitude@0x71ff0ac: ordinary unpatched native branch reads float this+0x100 directly.',
                    input='GetInputPosition@0x71fef18: UI coordinates -> actor.InverseTransformPoint -> divide XYZ by Magnitude.',
                    values={key:selected[0]['data'][key] for key in ['m_magnitude','m_maxDistance','m_targetCenterX','m_mixDuringTime','m_returnPrevAnimation','m_useBounce']}),
        notes=['These are exact serialized current instances, not decoded protected constructor defaults.',
               'The similar path without /dialogue/ uses SkeletonBoneController_Raycast, not the story-specific component.',
               'No live process inspection/injection or device writes. Runtime setter/IFix overrides have not been sampled.'])
    result['sourceUnits'] = actor_scales(p)
    write_json(ROOT / 'docs/evidence/interaction-instance.json', result)
    print('VERIFIED', selected[0]['className'], result['native']['values'], selected[0]['bundle']['deviceSha256'])
    print('ACTOR SCALES', len(result['sourceUnits']['actors']), 'UNRESOLVED', result['sourceUnits']['unresolved'])


if __name__ == '__main__':
    main()
