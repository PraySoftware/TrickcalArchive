# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4"]
# ///
"""Export verified CN 1.7.0 ClearText clips from local current_bundles only.

Run: python tools/prepare_text_animation.py --source-root ../TrickcalRevive
Writes public/data/ui-text-animations.json and docs/evidence/clear-text-animation.json.
Never accesses a device, downloads assets, or modifies product source.
"""

from pathlib import Path
import argparse
import os
import hashlib
import json
import sys
import zlib


ROOT = Path(__file__).resolve().parents[1]
ROOT_PATH = "WindowDialogue/FixText/ClearText"
PREFAB_SHA256 = "3770001b783caeac34f060afb3ee681fb8302af0ea006130308921f837bf051d"
CONTROLLER_KEY = "CAB-bb9f3a5ca7a79dcd3fce719120084b4f:3348297355597715899"
BUNDLES = (
    {
        "name": "dialogue_cleartext_entry",
        "sha256": "9e73c822a9c1269f50b738b16ce5a792223fb1aa420d85bc643764f1bd9477b3",
        "clipName": "Dialogue_ClearText_Entry",
        "clipKey": "CAB-bb9f3a5ca7a79dcd3fce719120084b4f:-2053255580312355568",
        "duration": 0.6333333253860474,
    },
    {
        "name": "dialogue_cleartext_reentry",
        "sha256": "1759f5bbd27a9e5658e1de8e77760879e1d52078434abe928fb38926322c2cbd",
        "clipName": "Dialogue_ClearText_ReEntry",
        "clipKey": "CAB-9c555dfb98b9ec35184e4c756a272fea:-7343862429019053120",
        "duration": 0.38333332538604736,
    },
)


def safe(value):
    """Keep Unity object IDs exact when the JSON is read by JavaScript."""
    if isinstance(value, dict):
        return {
            key: str(child) if key in ("m_PathID", "path_id") else safe(child)
            for key, child in value.items()
        }
    if isinstance(value, list):
        return [safe(child) for child in value]
    return value


def object_key(obj):
    return f"{obj.assets_file.name}:{obj.path_id}"


def reference_key(obj, pointer):
    file_id = pointer["m_FileID"]
    asset_name = obj.assets_file.name
    if file_id:
        external = obj.assets_file.externals[file_id - 1].path
        asset_name = external.replace("\\", "/").rsplit("/", 1)[-1]
    return f"{asset_name}:{pointer['m_PathID']}"


def playback_contract():
    return {
        "default": "Animator enable enters default Entry clip0",
        "trigger": "ReEntry hash from native cctor; b24_1/2/3 all use it",
        "stageSelection": {
            "2": "current.DialogueEventType==1",
            "3": "otherwise previous.DialogueEventType==1 and same TextType",
            "1": "otherwise same previous TextType and previous TextIndex nonempty",
            "0": "otherwise",
        },
        "triggerTiming": "Clear SettingSequence stages1/2/3 AppendCallback(ReEntry) at sequence0; stage0 no trigger",
        "stage1SequenceWait": 0.6000000238418579,
        "EntryDuration": BUNDLES[0]["duration"],
        "ReEntryDuration": BUNDLES[1]["duration"],
        "initialStateReset": {
            "caller": "SetData0x79a9f04 at0x79aa1c0",
            "normal": "EventType!=1 -> ResetAnimation(0,2): Base alpha1 position0; Behind alpha0 position(-30,-20); Base.SetAsLastSibling",
            "connected": "EventType1 -> ResetAnimation(0,3): Base alpha0 position(-30,-20); Behind alpha1 position0; Behind.SetAsLastSibling",
            "scope": "Source images Graphic.alpha, separate from clip.",
        },
        "namePlateLayout": {
            "path": ROOT_PATH + "/HeroHead/NamePlate",
            "horizontalFit": 2,
            "verticalFit": 0,
            "padding": [40, 40, 20, 0],
            "spacing": 0,
            "controlWidth": True,
            "controlHeight": False,
            "forceExpandWidth": False,
            "forceExpandHeight": False,
            "width": "TMP sender preferredWidth+80",
            "height": 84,
            "fontSize": 36,
            "characterSpacing": -4,
            "tailLayoutPreferredWidth": 0,
        },
    }


def prepare(source_root, layout_path):
    sys.path.insert(0, str(source_root / "reports/story_research/python"))
    import UnityPy

    layout_bytes = layout_path.read_bytes()
    layout = json.loads(layout_bytes)
    if layout.get("sourceVersion") != "1.7.0" or layout.get("sha256") != PREFAB_SHA256:
        raise ValueError("Current 1.7.0 WindowDialogue prefab evidence changed")
    animators = [
        c for c in layout["components"]
        if c["path"] == ROOT_PATH and c["className"] == "Animator"
    ]
    if len(animators) != 1:
        raise ValueError("Missing or ambiguous source ClearText Animator")
    animator = animators[0]
    if animator["resolvedReferences"]["/m_Controller"] != CONTROLLER_KEY:
        raise ValueError("ClearText prefab Controller reference changed")
    if animator["data"]["m_UpdateMode"] != 2:
        raise ValueError("ClearText Animator is no longer unscaled")

    # Validate both complete input files before parsing or writing any output.
    inputs = []
    for expected in BUNDLES:
        relative = Path("reports/storyteller_reference/current_bundles/animation/dialogue") / expected["name"]
        path = source_root / relative
        raw = path.read_bytes()
        digest = hashlib.sha256(raw).hexdigest()
        if digest != expected["sha256"]:
            raise ValueError(f"Bundle SHA256 mismatch: {relative}: {digest}")
        inputs.append((expected, relative, raw))

    environments = [UnityPy.load(raw) for _, _, raw in inputs]
    controller_objects = [
        obj for env in environments for obj in env.objects
        if obj.type.name == "AnimatorController"
    ]
    if len(controller_objects) != 1 or object_key(controller_objects[0]) != CONTROLLER_KEY:
        raise ValueError("Missing, ambiguous, or unexpected ClearText Controller identity")
    controller_obj = controller_objects[0]
    controller = controller_obj.read_typetree()
    if controller["m_Name"] != "Dialogue_ClearText_Entry":
        raise ValueError("ClearText Controller name changed")
    references = [reference_key(controller_obj, p) for p in controller["m_AnimationClips"]]
    if references != [expected["clipKey"] for expected in BUNDLES]:
        raise ValueError(f"ClearText Controller clip references changed: {references}")

    paths = {}
    for node in layout["nodes"]:
        path = node["path"]
        if path == ROOT_PATH or path.startswith(ROOT_PATH + "/"):
            relative = "" if path == ROOT_PATH else path[len(ROOT_PATH) + 1:]
            paths[str(zlib.crc32(relative.encode()))] = path
    property_names = (
        "m_Alpha", "m_IsActive", "m_Enabled", "m_fontColor.a", "m_Color.a",
        "m_SizeDelta.x", "m_SizeDelta.y", "m_AnchoredPosition.x", "m_AnchoredPosition.y",
    )
    properties = {str(zlib.crc32(name.encode())): name for name in property_names}

    clips = []
    sources = []
    for (expected, relative, _), env in zip(inputs, environments, strict=True):
        objects = [obj for obj in env.objects if obj.type.name == "AnimationClip"]
        if len(objects) != 1 or object_key(objects[0]) != expected["clipKey"]:
            raise ValueError(f"Missing or unexpected clip identity: {relative}")
        obj = objects[0]
        original = obj.read_typetree()
        muscle = original["m_MuscleClip"]
        data = muscle["m_Clip"]["data"]
        duration = muscle["m_StopTime"] - muscle["m_StartTime"]
        if original["m_Name"] != expected["clipName"] or duration != expected["duration"]:
            raise ValueError(f"ClearText clip name or duration changed: {relative}")
        streamed = data["m_StreamedClip"]
        channels = (
            streamed["curveCount"] + streamed.get("discreteCurveCount", 0)
            + data["m_DenseClip"]["m_CurveCount"] + len(data["m_ConstantClip"]["data"])
        )
        bindings = original["m_ClipBindingConstant"]
        binding_channels = 0
        for binding in bindings["genericBindings"]:
            transform = binding["typeID"] == 4 and binding["attribute"] in (1, 2, 3, 4)
            if str(binding["path"]) not in paths:
                raise ValueError(f"Unresolved ClearText binding path: {binding}")
            if binding.get("isPPtrCurve") or not transform and str(binding["attribute"]) not in properties:
                raise ValueError(f"Unsupported ClearText binding property: {binding}")
            binding_channels += (4 if binding["attribute"] == 2 else 3) if transform else 1
        if channels != 17 or binding_channels != channels:
            raise ValueError(f"ClearText scalar channel count changed: {channels}/{binding_channels}")
        clips.append(dict(
            name=original["m_Name"], rootPath=ROOT_PATH, duration=duration,
            data=data, bindings=bindings, events=original["m_Events"],
            sourceBundle=expected["name"], bundleSha256=expected["sha256"],
            objectPathId=str(obj.path_id), objectKey=object_key(obj),
            sampleRate=original["m_SampleRate"], channelCount=channels, sourceClip=original,
        ))
        sources.append(dict(
            path=str(relative).replace("\\", "/"), sha256=expected["sha256"],
            clipObjectKey=object_key(obj),
        ))
    return safe(dict(
        rootPath=ROOT_PATH, animations=clips, bindingPaths=paths, bindingProperties=properties,
        controller=controller, animator=animator, playbackContract=playback_contract(),
        source=dict(
            version="CN1.7.0", sources=sources, controllerObjectKey=CONTROLLER_KEY,
            prefabSourceBundle=layout["sourceBundle"], prefabSha256=layout["sha256"],
            layoutEvidence="docs/evidence/ui-layout.json",
            layoutEvidenceSha256=hashlib.sha256(layout_bytes).hexdigest(),
            scope="Local current_bundles only; both known current bundle hashes and exact prefab/controller/clip identities verified. No device access.",
        ),
        notes=[
            "Raw compiled curves and complete sourceClip typetrees are preserved; no sampled substitute.",
            "The committed evidence file contains the full runtime JSON and can reproduce the ignored public/data output.",
            "Native stage, color, and layout rules are separate from clip sampling; see playbackContract and native-canvas-contract.md.",
        ],
    ))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-root", type=Path, default=Path(os.environ.get("TRICKCAL_RESEARCH_ROOT", ROOT.parent / "TrickcalRevive")))
    parser.add_argument("--output-root", type=Path, default=ROOT, help="Alternate output tree for offline verification")
    args = parser.parse_args()
    result = prepare(args.source_root.resolve(), ROOT / "docs/evidence/ui-layout.json")
    encoded = json.dumps(result, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    for relative in ("public/data/ui-text-animations.json", "docs/evidence/clear-text-animation.json"):
        target = args.output_root.resolve() / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        if not target.exists() or target.read_text(encoding="utf-8") != encoded:
            target.write_text(encoded, encoding="utf-8")
    print("Exported ClearText clips:", ", ".join(
        f"{c['name']}={c['duration']:.9g}s/{c['channelCount']} channels" for c in result["animations"]
    ))


if __name__ == "__main__":
    main()
