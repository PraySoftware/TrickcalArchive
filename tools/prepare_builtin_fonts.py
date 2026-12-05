# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4"]
# ///
"""Export CN1.7.0 built-in TMP fonts from the already acquired local APK.

python tools/prepare_builtin_fonts.py --source-root ../TrickcalRevive
No device, network, game execution, or modification of the APK is involved.
"""
from pathlib import Path
import argparse
import os
import base64
import hashlib
import io
import json
import struct
import sys
import zipfile
import zlib

ROOT = Path(__file__).resolve().parents[1]
APK_SHA256 = "510ec853f27e588a724eec2e0adc6a02ab2fe2501d059ef7afb6dfa9f858f3ec"
SHARED_SHA256 = "c9c5f7c9824f6820f48f70b27046578b00c8aeab1714ffa620d13d18b990cb1e"
# Serialized TMP_FontAsset structural schema. Unity strips custom type trees in
# player files. This schema contains field names/types only, never glyph data;
# UnityPy verifies that every current-APK object consumes its exact byte size.
FONT_SCHEMA = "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"
SCHEMA_SHA256 = "fcfa8391dfccd2a7abe0cbe289275474ba273422b293458d36b444afb5f6468a"
FONTS = {136: ("Builtin_SystemFont", 2484), 135: ("zh-hant", 8898),
         133: ("jp", 7489), 134: ("zh-hans", 8647)}


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def safe(value):
    if isinstance(value, dict):
        return {key: str(child) if key in ("m_PathID", "path_id") else safe(child)
                for key, child in value.items()}
    if isinstance(value, list):
        return [safe(child) for child in value]
    return value


def join_parts(archive, name):
    prefix = "assets/bin/Data/" + name + ".split"
    parts = sorted((int(item.filename[len(prefix):]), item.filename)
                   for item in archive.infolist() if item.filename.startswith(prefix))
    if not parts or [index for index, _ in parts] != list(range(len(parts))):
        raise ValueError("Noncontiguous APK asset parts: " + name)
    return b"".join(archive.read(path) for _, path in parts)


def runtime_contract():
    return {
        "SetSystemFontPriority": "0x7386a1c..0x73870c0",
        "entry": "AssetBundleManager.PreloadAssets calls at0x792415c with null font",
        "candidateFonts": "fonts/systemfont plus TMP_Settings.defaultFontAsset if distinct",
        "emptyTable": "non-Builtin candidate with empty fallback sets _useBuiltinFonts=true; copies Builtin fallback table",
        "initialBuiltinFallbackOrder": ["zh-hant", "jp", "zh-hans"],
        "localeRules": {
            "2": {"name": "jp", "operation": "remove matching element then insert at0", "result": ["jp", "zh-hant", "zh-hans"]},
            "3": {"name": "zh-hans", "operation": "when matching index>0: Clear then Add selected only", "result": ["zh-hans"]},
            "4": {"name": "zh-hant", "operation": "remove matching element then insert at0", "result": ["zh-hant", "jp", "zh-hans"]},
        },
        "localeMatch": "String.Contains selected name at0xd134750; index0 unchanged",
        "localeSelectInstructions": "0x7386d94..0x7386df0; literals0xfbd0360=jp,0xfbd0378=zh-hans,0xfbd0370=zh-hant",
        "clearInstructions": "0x7386fb0..0x7387084; locale3 Clear then Add and ReadFontAssetDefinition",
        "ReplaceFont": {
            "address": "0x6f5fbbc..0x6f5ff00",
            "scope": "loading root.GetComponentsInChildren<TMP_Text>(true), guarded by caller/once flag",
            "fontWrite": "0x6f5fdc8 reads ResourceMgr.BuiltInFontAsset;0x6f5fdd4 TMP_Text.set_font",
            "materialWrite": "candidateMaterial.name.Contains(originalSharedMaterial.name); otherwise BuiltInFontMaterials[0]",
            "materialPredicate": "closure0x6f5ff98..0x6f5ffc4 calls System.String.Contains0xd134750",
            "aliasesScope": "useBuiltinFonts=true loading path; source font names are not filtered",
        },
        "TMPSettings": {
            "objectKey": "3f5b5dff67a942289a9defa416b206f3:1",
            "scriptKey": "globalgamemanagers.assets:2626",
            "defaultFontAsset": "sharedassets0.assets:136",
            "fallbackFontAssets": [], "fallbackCountObjectByteOffset": 172,
            "note": "Serialized global fallback is empty; runtime populates per-font fallback tables, not this global list.",
        },
    }


def prepare(source_root, apk_path):
    sys.path.insert(0, str(source_root / "reports/story_research/python"))
    import UnityPy
    from UnityPy.helpers.TypeTreeNode import TypeTreeNode

    apk_raw = apk_path.read_bytes()
    if sha(apk_raw) != APK_SHA256:
        raise ValueError("Unverified APK SHA256: " + sha(apk_raw))
    archive = zipfile.ZipFile(io.BytesIO(apk_raw))
    shared = join_parts(archive, "sharedassets0.assets")
    if sha(shared) != SHARED_SHA256:
        raise ValueError("Current sharedassets0 identity changed")
    tree_raw = zlib.decompress(base64.b64decode(FONT_SCHEMA))
    if sha(tree_raw) != SCHEMA_SHA256:
        raise ValueError("TMP structural schema checksum mismatch")
    tree = TypeTreeNode.from_list(json.loads(tree_raw))
    environment = UnityPy.load(shared)
    objects = {obj.path_id: obj for obj in environment.objects}
    fonts, materials, atlases = {}, {}, []
    for path_id, (name, count) in FONTS.items():
        obj = objects[path_id]
        data = obj.read_typetree(nodes=tree)
        if data["m_Name"] != name or len(data["m_CharacterTable"]) != count:
            raise ValueError("Unexpected current APK font identity: " + name)
        key = f"sharedassets0.assets:{path_id}"
        mat_pointer = data["m_Material"]
        if mat_pointer["m_FileID"]:
            raise ValueError("Unexpected external font material")
        mat_id = mat_pointer["m_PathID"]
        material = objects[mat_id].read_typetree()
        record = dict(objectKey=key, bundle="current-apk/sharedassets0.assets", data=data,
                      materialData=material, atlasUrls=[])
        for index, pointer in enumerate(data["m_AtlasTextures"]):
            if pointer["m_FileID"]:
                raise ValueError("Unexpected external font atlas")
            tex_id = pointer["m_PathID"]
            texture = objects[tex_id].read()
            if int(texture.m_TextureFormat) != 1 or texture.m_StreamData.size:
                raise ValueError("Expected embedded Alpha8 current font atlas")
            image = texture.image.convert("RGBA")
            if image.size != (data["m_AtlasWidth"], data["m_AtlasHeight"]):
                raise ValueError("Font atlas metrics disagree with actual texture")
            png = io.BytesIO()
            image.save(png, format="PNG", optimize=False)
            relative = f"media/fonts/builtin/{name}_{index}.png"
            record["atlasUrls"].append("/" + relative)
            atlases.append(dict(path=relative, bytes=png.getvalue(), objectKey=f"sharedassets0.assets:{tex_id}",
                                width=image.width, height=image.height, format="Alpha8",
                                rawSha256=sha(objects[tex_id].get_raw_data())))
        fonts[name] = record
    if [pointer["m_PathID"] for pointer in fonts["Builtin_SystemFont"]["data"]["m_FallbackFontAssetTable"]] != [135, 133, 134]:
        raise ValueError("Builtin fallback order changed")
    # Export normal and all current built-in presets, plus each fallback material.
    for obj in environment.objects:
        if obj.type.name != "Material":
            continue
        data = obj.read_typetree()
        if data["m_Name"].startswith("Builtin_SystemFont") or obj.path_id in [3, 16, 17]:
            materials[f"sharedassets0.assets:{obj.path_id}"] = dict(data=data)
    settings_raw = archive.read("assets/bin/Data/3f5b5dff67a942289a9defa416b206f3")
    settings = next(obj for obj in UnityPy.load(settings_raw).objects if obj.type.name == "MonoBehaviour").get_raw_data()
    if struct.unpack_from("<i", settings, 0xac)[0] != 0:
        raise ValueError("Serialized TMP Settings fallback table changed")
    result = safe(dict(
        fonts=fonts, textMaterials=materials, fallbackOrder=["zh-hans"],
        materialNameAliases={value["data"]["m_Name"].removeprefix("Builtin_"): key
                             for key, value in materials.items() if value["data"]["m_Name"].startswith("Builtin_SystemFont")},
        materialFallbackKey="sharedassets0.assets:2",
        fontAliases={name: "Builtin_SystemFont" for name in ("SystemFont", "SystemFontOthers", "SystemFontJp")},
        source=dict(version="CN1.7.0/17016", apkSha256=APK_SHA256, sharedAssetSha256=SHARED_SHA256,
                    schemaSha256=SCHEMA_SHA256, schemaPurpose="Structural decoding only; every glyph/material/atlas comes from current APK bytes",
                    locale="zh-CN", runtimeContract=runtime_contract(),
                    scope="Local current APK only; no device access or browser font substitution"),
    ))
    return result, atlases


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-root", type=Path, default=Path(os.environ.get("TRICKCAL_RESEARCH_ROOT", ROOT.parent / "TrickcalRevive")))
    parser.add_argument("--apk", type=Path)
    parser.add_argument("--output-root", type=Path, default=ROOT)
    args = parser.parse_args()
    source_root = args.source_root.resolve()
    apk = args.apk or source_root / "reports/story_research/device_current/base-1.7.0.apk"
    result, atlases = prepare(source_root, apk.resolve())
    # Validate everything before creating output. All output paths are fixed data paths.
    output = args.output_root.resolve()
    for atlas in atlases:
        target = output / "public" / atlas["path"]
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(atlas["bytes"])
    result["source"]["atlases"] = [{key: value for key, value in atlas.items() if key != "bytes"} |
                                     {"pngSha256": sha(atlas["bytes"]), "pngBytes": len(atlas["bytes"])} for atlas in atlases]
    encoded = json.dumps(result, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    target = output / "public/data/builtin-fonts.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(encoded, encoding="utf-8")
    evidence = dict(source=result["source"], fallbackOrder=result["fallbackOrder"],
                    fontAliases=result["fontAliases"], materialNameAliases=result["materialNameAliases"],
                    materialFallbackKey=result["materialFallbackKey"], runtimeJsonSha256=sha(encoded.encode()),
                    runtimeJsonBytes=len(encoded.encode()),
                    prepareCommand="python tools/prepare_builtin_fonts.py --source-root ../TrickcalRevive",
                    fonts={name: dict(objectKey=font["objectKey"], faceInfo=font["data"]["m_FaceInfo"],
                                      glyphCount=len(font["data"]["m_GlyphTable"]),
                                      characterCount=len(font["data"]["m_CharacterTable"]),
                                      glyphTableSha256=sha(json.dumps(font["data"]["m_GlyphTable"], separators=(",", ":")).encode()),
                                      characterTableSha256=sha(json.dumps(font["data"]["m_CharacterTable"], separators=(",", ":")).encode()),
                                      atlasUrls=font["atlasUrls"],
                                      materialKey="sharedassets0.assets:" + font["data"]["m_Material"]["m_PathID"],
                                      fallbackTable=font["data"]["m_FallbackFontAssetTable"])
                           for name, font in result["fonts"].items()},
                    textMaterials=result["textMaterials"])
    target = output / "docs/evidence/builtin-fonts.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(evidence, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(json.dumps(dict(fonts=list(result["fonts"]), fallbackOrder=result["fallbackOrder"],
                          atlasBytes=sum(len(item["bytes"]) for item in atlases), jsonBytes=len(encoded.encode())), ensure_ascii=False))


if __name__ == "__main__":
    main()
