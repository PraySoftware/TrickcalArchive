"""Extract native Trickcal Story Theater Unity prefabs into PixiJS PrefabView JSON + sprites.

Reads strictly from TrickcalRevive (read-only) and writes:
  - <pack>/media/story-ui/prefab-sprites/*  (exact cropped Unity sprites + alpha-normalized mask PNGs)
  - <pack>/media/story-ui/spine/renewa_drone/* (optional Renewa_Standing for Dimension button drone)
  - <pack>/data/story-prefabs.json          (UILayout + UIManifest + TMP text materials for PrefabView)
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import sqlite3
import subprocess
import imageio_ffmpeg
import shutil
import sys
from pathlib import Path
from typing import Any
from PIL import Image
import UnityPy

TOOLS_DIR = Path(__file__).resolve().parent
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))
from prepare_assets import existing_output, ref_key, stringify_pointer_ids

DEFAULT_REVIVE = Path(r"E:\Project\TrickcalRevive")

PREFAB_TARGETS = [
    ("windowstorymenu", "window/windowstorymenu"),
    ("windowepisodelist", "window/windowepisodelist"),
    ("windowstoryrerunselect", "window/windowstoryrerunselect"),
    ("storyrerunselectslot", "slots/storyrerunselectslot"),
    ("windowstoryrerun", "window/windowstoryrerun"),
    ("storyseasonslot", "slots/storyseasonslot"),
    ("mainstorychapterslot", "slots/mainstorychapterslot"),
    ("storychapterslot", "slots/storychapterslot"),
    ("episodeslot", "slots/episodeslot"),
    ("storymenuherolistslot", "slots/storymenuherolistslot"),
    ("replaystorytabslot", "slots/replaystorytabslot"),
    ("storyrerunslot", "slots/storyrerunslot"),
]

KEEP_COMPONENTS = {
    "CanvasGroup",
    "Mask",
    "SoftMask",
    "RectMask2D",
    "HorizontalLayoutGroup",
    "VerticalLayoutGroup",
    "GridLayoutGroup",
    "ContentSizeFitter",
    "LayoutElement",
    "Button",
    "ButtonExtend",
    "ButtonElastic",
    "Shadow",
    "StringBind",
    "SkeletonGraphic",
    "Image",
    "ScrollRect",
    "Slider",
}

TRIM_TRANSFORM_KEYS = {
    "m_GameObject",
    "m_LocalRotation",
    "m_LocalPosition",
    "m_LocalScale",
    "m_Children",
    "m_Father",
    "m_AnchorMin",
    "m_AnchorMax",
    "m_AnchoredPosition",
    "m_SizeDelta",
    "m_Pivot",
}

TRIM_IMAGE_KEYS = {
    "m_Enabled",
    "m_Color",
    "m_Type",
    "m_PreserveAspect",
    "m_FillCenter",
    "m_FillMethod",
    "m_FillAmount",
    "m_FillClockwise",
    "m_FillOrigin",
    "m_PixelsPerUnitMultiplier",
    "m_RaycastTarget",
    "m_Sprite",
}

TRIM_TEXT_KEYS = {
    "m_Enabled",
    "m_text",
    "m_fontAsset",
    "m_sharedMaterial",
    "m_fontColor",
    "m_fontSize",
    "m_fontSizeBase",
    "m_fontWeight",
    "m_enableAutoSizing",
    "m_fontSizeMin",
    "m_fontSizeMax",
    "m_fontStyle",
    "m_HorizontalAlignment",
    "m_VerticalAlignment",
    "m_characterSpacing",
    "m_wordSpacing",
    "m_lineSpacing",
    "m_paragraphSpacing",
    "m_enableWordWrapping",
    "m_margin",
    "m_enableKerning",
}


def trim_dict(d: dict[str, Any], allowed: set[str]) -> dict[str, Any]:
    return {k: d[k] for k in allowed if k in d}


def trim_component_data(class_name: str, tree: dict[str, Any]) -> dict[str, Any]:
    if class_name == "Image":
        return trim_dict(tree, TRIM_IMAGE_KEYS)
    if class_name in ("Mask", "SoftMask", "RectMask2D"):
        return {k: tree[k] for k in ("m_Enabled", "m_ShowMaskGraphic", "m_Alpha", "m_Padding", "m_Softness") if k in tree}
    if class_name == "CanvasGroup":
        return {k: tree[k] for k in ("m_Enabled", "m_Alpha", "m_Interactable", "m_BlocksRaycasts") if k in tree}
    if class_name in ("HorizontalLayoutGroup", "VerticalLayoutGroup", "GridLayoutGroup"):
        return {
            k: tree[k]
            for k in (
                "m_Enabled",
                "m_Padding",
                "m_ChildAlignment",
                "m_Spacing",
                "m_ChildForceExpandWidth",
                "m_ChildForceExpandHeight",
                "m_ChildControlWidth",
                "m_ChildControlHeight",
                "m_ChildScaleWidth",
                "m_ChildScaleHeight",
                "m_ReverseArrangement",
                "m_StartCorner",
                "m_StartAxis",
                "m_CellSize",
                "m_Constraint",
                "m_ConstraintCount",
            )
            if k in tree
        }
    if class_name == "ContentSizeFitter":
        return {k: tree[k] for k in ("m_Enabled", "m_HorizontalFit", "m_VerticalFit") if k in tree}
    if class_name == "LayoutElement":
        return {
            k: tree[k]
            for k in (
                "m_Enabled",
                "m_IgnoreLayout",
                "m_MinWidth",
                "m_MinHeight",
                "m_PreferredWidth",
                "m_PreferredHeight",
                "m_FlexibleWidth",
                "m_FlexibleHeight",
            )
            if k in tree
        }
    if class_name == "StringBind":
        return {k: tree[k] for k in ("m_Enabled", "Type", "stringTableKey", "text_UI", "m_params") if k in tree}
    if class_name == "Shadow":
        return {k: tree[k] for k in ("m_Enabled", "m_EffectColor", "m_EffectDistance") if k in tree}
    if class_name in ("Button", "ButtonExtend", "ButtonElastic"):
        return {
            k: tree[k]
            for k in (
                "m_Enabled",
                "m_Interactable",
                "m_Transition",
                "m_Colors",
                "m_TargetGraphic",
                "UseButtonSound",
                "CustomSound",
                "ScaleTarget",
                "Target",
                "Scale",
                "Duration",
            )
            if k in tree
        }
    if class_name == "SkeletonGraphic":
        return {
            k: tree[k]
            for k in (
                "m_Enabled",
                "m_Color",
                "initialSkinName",
                "startingAnimation",
                "startingLoop",
                "timeScale",
                "referenceScale",
                "layoutScaleMode",
                "referenceSize",
                "initialFlipX",
                "initialFlipY",
            )
            if k in tree
        }
    if class_name == "ScrollRect":
        return {
            k: tree[k]
            for k in ("m_Enabled", "m_Horizontal", "m_Vertical", "m_MovementType", "m_Content", "m_Viewport")
            if k in tree
        }
    if class_name == "Slider":
        return {k: tree[k] for k in ("m_Enabled", "m_Direction", "m_MinValue", "m_MaxValue", "m_Value") if k in tree}
    return {"m_Enabled": tree.get("m_Enabled", 1)}


def load_bundle_cached(cache: dict[str, Any], path: Path) -> Any:
    key = str(path)
    if key not in cache:
        cache[key] = UnityPy.load(key)
    return cache[key]


def find_object(env: Any, path_id: str) -> Any:
    for obj in env.objects:
        if str(obj.path_id) == path_id:
            return obj
    return None


def make_white_alpha_mask(img: Image.Image) -> Image.Image:
    rgba = img.convert("RGBA")
    alpha = rgba.getchannel("A")
    white = Image.new("L", rgba.size, 255)
    return Image.merge("RGBA", (white, white, white, alpha))


def parse_tmp_material(mat_tree: dict[str, Any]) -> dict[str, Any]:
    saved = mat_tree.get("m_SavedProperties", {})
    colors = {k: v for k, v in saved.get("m_Colors", [])} if isinstance(saved.get("m_Colors"), list) else saved.get("m_Colors", {})
    floats = {k: v for k, v in saved.get("m_Floats", [])} if isinstance(saved.get("m_Floats"), list) else saved.get("m_Floats", {})
    keywords = set(mat_tree.get("m_ShaderKeywords", "").split()) | set(mat_tree.get("m_ValidKeywords", []))
    out: dict[str, Any] = {"name": mat_tree.get("m_Name", "")}
    if "_FaceColor" in colors:
        out["faceColor"] = colors["_FaceColor"]
    if "_OutlineColor" in colors:
        out["outlineColor"] = colors["_OutlineColor"]
    if "_OutlineWidth" in floats:
        out["outlineWidth"] = float(floats["_OutlineWidth"])
    if "_UnderlayColor" in colors:
        out["underlayColor"] = colors["_UnderlayColor"]
    if "_UnderlayOffsetX" in floats:
        out["underlayOffsetX"] = float(floats["_UnderlayOffsetX"])
    if "_UnderlayOffsetY" in floats:
        out["underlayOffsetY"] = float(floats["_UnderlayOffsetY"])
    if "_UnderlayDilate" in floats:
        out["underlayDilate"] = float(floats["_UnderlayDilate"])
    if "_UnderlaySoftness" in floats:
        out["underlaySoftness"] = float(floats["_UnderlaySoftness"])
    out["outlineOn"] = "OUTLINE_ON" in keywords or float(floats.get("_OutlineWidth", 0)) > 0.001
    out["underlayOn"] = "UNDERLAY_ON" in keywords or "UNDERLAY_INNER" in keywords
    return out


def extract_spine_from_manifest(
    revive_root: Path,
    pack_root: Path,
    db: sqlite3.Connection,
    bundle_cache: dict[str, Any],
    spine_entry_manifest: dict[str, Any],
    folder_name: str,
) -> dict[str, str] | None:
    """Export a Spine set using strictly lossless PNG textures to preserve PMA alpha edges."""
    out_dir = pack_root / f"media/story-ui/spine/{folder_name}"
    out_dir.mkdir(parents=True, exist_ok=True)

    def fetch_obj(obj_key: str) -> tuple[sqlite3.Row, Any] | None:
        row = db.execute("select * from resources where object_key=?", (obj_key,)).fetchone()
        if not row:
            return None
        env = load_bundle_cached(bundle_cache, revive_root / row["source"])
        obj = find_object(env, obj_key.split(":")[1])
        return (row, obj) if obj else None

    skel_key = spine_entry_manifest.get("skeleton_key")
    if not skel_key:
        return None
    skel_res = fetch_obj(skel_key)
    if not skel_res:
        return None
    skel_row, skel_obj = skel_res
    skel_data = skel_obj.read()
    skel_fname = skel_data.m_Name if skel_data.m_Name.endswith(".skel") else f"{skel_data.m_Name}.skel"
    try:
        pre_skel = existing_output(revive_root, dict(skel_row))
        raw_skel = pre_skel.read_bytes()
    except Exception:
        raw_skel = skel_data.m_Script
        if isinstance(raw_skel, str):
            raw_skel = raw_skel.encode("utf-8", "surrogateescape")
    (out_dir / skel_fname).write_bytes(raw_skel)
    skel_url = f"/media/story-ui/spine/{folder_name}/{skel_fname}"

    atlases = spine_entry_manifest.get("atlases") or []
    if not atlases:
        return None
    atlas_info = atlases[0]
    atlas_res = fetch_obj(atlas_info["atlas_text_key"])
    if not atlas_res:
        return None
    _, atlas_obj = atlas_res
    atlas_data = atlas_obj.read()
    atlas_txt = atlas_data.m_Script
    if isinstance(atlas_txt, (bytes, bytearray)):
        atlas_txt = atlas_txt.decode("utf-8", "replace")
    atlas_fname = atlas_data.m_Name if atlas_data.m_Name.endswith(".atlas") else f"{atlas_data.m_Name}.atlas"

    # Export every texture page as LOSSLESS PNG matching exact page names in atlas!
    pages = atlas_info.get("pages") or []
    tex_candidates = atlas_info.get("texture_candidates") or []
    tex_url = ""
    for idx, cand in enumerate(tex_candidates):
        tres = fetch_obj(cand["key"])
        if not tres:
            continue
        trow, tobj = tres
        page_name = pages[idx]["name"] if idx < len(pages) else f"{trow['name']}.png"
        if not page_name.lower().endswith(".png"):
            page_name = Path(page_name).stem + ".png"
        img: Image.Image | None = None
        try:
            pre = existing_output(revive_root, dict(trow), ".png")
            img = Image.open(pre).convert("RGBA")
        except Exception:
            try:
                img = tobj.read().image.convert("RGBA")
            except Exception:
                img = None
        if img is not None:
            # Ensure lossless PNG so pma:true transparent alpha=0 pixels stay strictly (0,0,0,0)
            img.save(out_dir / page_name, "PNG", optimize=True)
            if not tex_url:
                tex_url = f"/media/story-ui/spine/{folder_name}/{page_name}"

    # Remove any old lossy .webp leftovers in the same folder
    for old_webp in out_dir.glob("*.webp"):
        try:
            old_webp.unlink()
        except OSError:
            pass

    (out_dir / atlas_fname).write_text(atlas_txt, encoding="utf-8")
    atlas_url = f"/media/story-ui/spine/{folder_name}/{atlas_fname}"
    return {"skeletonUrl": skel_url, "atlasUrl": atlas_url, "textureUrl": tex_url}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--revive", type=Path, default=DEFAULT_REVIVE)
    ap.add_argument("--pack", type=Path, required=True)
    args = ap.parse_args()

    revive_root: Path = args.revive
    pack_root: Path = args.pack
    prefab_root = revive_root / "source/device/AssetBundles/Android/prefab"
    sprite_dir = pack_root / "media/story-ui/prefab-sprites"
    sprite_dir.mkdir(parents=True, exist_ok=True)

    db = sqlite3.connect(revive_root / "reports/resource_catalog.sqlite")
    db.row_factory = sqlite3.Row

    def table(name: str) -> dict:
        path = revive_root / "reports/story_research/device_current/decoded/tables" / f"{name}.json.gz"
        with gzip.open(path, "rt", encoding="utf-8") as fh:
            return json.load(fh)

    zh_table = {**table("ScenarioTextZh_chs"), **table("ZhChsText")}
    catalog = json.loads((pack_root / "data/test-catalog.json").read_text(encoding="utf-8"))
    chapters = {str(ep["chapterUid"]) for ep in catalog["episodes"]}
    chapter_table = table("ChapterInfo")
    posters = sorted({chapter_table[uid][5].lower() for uid in chapters if uid in chapter_table
                      and chapter_table[uid][1] == 101 and chapter_table[uid][5]})
    # The archive may have additional chapters from a later regional snapshot.
    ui = json.loads((pack_root / "data/story-ui.json").read_text(encoding="utf-8"))
    posters = sorted(set(posters) | {Path(ch["coverUrl"]).stem for uid, ch in ui["chapters"].items()
                                    if uid.startswith("101") and ch.get("coverUrl")})
    targets = PREFAB_TARGETS + [(stem, f"prefabstorychapter/{stem}") for stem in posters
                               if (prefab_root / "prefabstorychapter" / stem).is_file()]

    bundle_cache: dict[str, Any] = {}
    ui_sprites: dict[str, dict[str, Any]] = {}
    mask_sprite_keys: set[str] = set()
    material_keys: set[str] = set()
    string_keys: set[str] = set()
    layouts: dict[str, Any] = {}

    def read_sprite_image(row: sqlite3.Row, sprite: Any) -> Image.Image | None:
        try:
            pre = existing_output(revive_root, dict(row), ".png")
            return Image.open(pre).convert("RGBA")
        except Exception:
            pass
        try:
            return sprite.image.convert("RGBA")
        except Exception:
            return None

    def export_sprite(sprite_key: str, need_mask: bool = False) -> dict[str, Any] | None:
        if sprite_key in ui_sprites:
            if need_mask:
                mask_sprite_keys.add(sprite_key)
            return ui_sprites[sprite_key]
        row = db.execute("select * from resources where object_key=?", (sprite_key,)).fetchone()
        if not row:
            return None
        bpath = revive_root / row["source"]
        env = load_bundle_cached(bundle_cache, bpath)
        pid = sprite_key.split(":")[1]
        obj = find_object(env, pid)
        if not obj:
            return None
        sprite = obj.read()
        img = read_sprite_image(row, sprite)
        if img is None:
            return None
        border = sprite.m_Border
        digest = hashlib.sha256(sprite_key.encode()).hexdigest()[:12]
        has_border = any(abs(x) > 0.01 for x in (border.x, border.y, border.z, border.w))
        use_webp = (not has_border) and (img.width > 512 or img.height > 512)
        ext = ".webp" if use_webp else ".png"
        fname = f"{digest}{ext}"
        out_path = sprite_dir / fname
        if not out_path.exists():
            if use_webp:
                img.save(out_path, "WEBP", quality=90, method=4)
            else:
                img.save(out_path, "PNG", optimize=True)
        meta = {
            "url": f"/media/story-ui/prefab-sprites/{fname}",
            "width": float(sprite.m_Rect.width),
            "height": float(sprite.m_Rect.height),
            "border": [float(border.x), float(border.y), float(border.z), float(border.w)],
            "name": row["name"],
        }
        ui_sprites[sprite_key] = meta
        if need_mask:
            mask_sprite_keys.add(sprite_key)
        return meta

    poster_refs = {}
    for name, rel in targets:
        env = UnityPy.load(str(prefab_root / rel))
        objects = list(env.objects)
        scripts = {str(o.path_id): o.read_typetree().get("m_ClassName", "") for o in objects if o.type.name == "MonoScript"}
        trees: dict[str, dict[str, Any]] = {}
        for o in objects:
            if o.type.name in ("RectTransform", "Transform", "GameObject", "MonoBehaviour", "CanvasGroup", "Animator"):
                try:
                    trees[str(o.path_id)] = {"type": o.type.name, "data": o.read_typetree(), "obj": o}
                except Exception:
                    continue
        transforms = {pid: e["data"] for pid, e in trees.items() if e["type"] in ("RectTransform", "Transform")}
        go_transform = {str(t["m_GameObject"]["m_PathID"]): pid for pid, t in transforms.items()}

        def node_path(gid: str) -> str:
            d = trees[str(gid)]["data"]
            t = transforms.get(go_transform.get(str(gid), ""), {})
            parent = transforms.get(str(t.get("m_Father", {}).get("m_PathID", 0)))
            return (node_path(str(parent["m_GameObject"]["m_PathID"])) + "/" if parent else "") + d["m_Name"]

        # Track which paths have Mask or SoftMask so we also export white-RGB mask textures for them
        mask_paths: set[str] = set()
        for pid, entry in trees.items():
            if entry["type"] == "MonoBehaviour":
                cn = scripts.get(str(entry["data"].get("m_Script", {}).get("m_PathID")), "")
                if cn in ("Mask", "SoftMask") and entry["data"].get("m_Enabled", 1) != 0:
                    gid = str(entry["data"].get("m_GameObject", {}).get("m_PathID", ""))
                    if gid in trees:
                        mask_paths.add(node_path(gid))

        layout: dict[str, Any] = {
            "nodes": [],
            "images": [],
            "texts": [],
            "components": [],
            "source": f"prefab/{rel}",
            "runtimeLayout": True,
        }
        for pid, entry in trees.items():
            t = entry["type"]
            tree = entry["data"]
            obj = entry["obj"]
            if t == "GameObject":
                tf = transforms.get(go_transform.get(pid, ""), {})
                layout["nodes"].append(
                    {
                        "path": node_path(pid),
                        "gameObjectId": pid,
                        "active": bool(tree.get("m_IsActive")),
                        "transform": trim_dict(tf, TRIM_TRANSFORM_KEYS),
                        "components": [str(x["component"]["m_PathID"]) for x in tree.get("m_Component", [])],
                    }
                )
            elif t == "CanvasGroup":
                gid = str(tree.get("m_GameObject", {}).get("m_PathID", ""))
                if gid in trees:
                    layout["components"].append(
                        {
                            "path": node_path(gid),
                            "componentId": pid,
                            "className": "CanvasGroup",
                            "data": trim_component_data("CanvasGroup", tree),
                        }
                    )
            elif t == "Animator":
                gid = str(tree.get("m_GameObject", {}).get("m_PathID", ""))
                if gid not in trees:
                    continue
                anim_root = node_path(gid)
                ckey = ref_key(obj.assets_file, tree.get("m_Controller", {}))
                if not ckey:
                    continue
                crow = db.execute("select name, source from resources where object_key=?", (ckey,)).fetchone()
                if not crow:
                    continue
                controller = crow["name"]
                extra = {
                    "WindowStoryRerun": ("ImageScreen", "Reload", "Start", "SceneChanger"),
                    "StoryMenuHeroListSlot": ("Entry", "Loop_FilmHole", "Loop_FilmBaseBorder", "Loop_NameAreaFilm"),
                    "WindowStoryMenu_HeroListPanel": ("Entry",),
                    "StoryMenu_ChapterPanel": ("Entry",),
                    "StoryList_Screen": tuple("Screen_" + str(i) for i in range(1, 7)),
                    "SeasonStoryChapterSlot": ("ScreenPattern", "CINEMA_Light", "ChangeChapterImage"),
                }
                if controller not in extra and not controller.startswith(("WindowStoryMenu", "WindowEpisodeList")):
                    continue
                cenv = load_bundle_cached(bundle_cache, revive_root / crow["source"])
                # Most slot controllers point to AnimationClips in separate bundles.
                clips = {co.path_id: co for co in cenv.objects if co.type.name == "AnimationClip"}
                for ctrl in cenv.objects:
                    if ctrl.type.name != "AnimatorController" or controller not in extra:
                        continue
                    for ptr in ctrl.read_typetree().get("m_AnimationClips", []):
                        ck = ref_key(ctrl.assets_file, ptr)
                        row = db.execute("select source from resources where object_key=?", (ck,)).fetchone()
                        if row and ptr["m_PathID"] not in clips:
                            bundle = load_bundle_cached(bundle_cache, revive_root / row["source"])
                            clips.update({co.path_id: co for co in bundle.objects if co.type.name == "AnimationClip"
                                          and co.path_id == ptr["m_PathID"]})
                for co in clips.values():
                    clip = co.read_typetree()
                    cname = clip.get("m_Name", "").removeprefix(controller + "_")
                    if controller in extra:
                        if cname not in extra[controller]:
                            continue
                    elif "Loop" not in cname and cname not in ("Start", "Move_Prev", "Move_Next"):
                        continue
                    pptr_keys: list[str | None] = []
                    for ptr in clip.get("m_ClipBindingConstant", {}).get("pptrCurveMapping", []):
                        skey = ref_key(co.assets_file, ptr)
                        pptr_keys.append(skey)
                        if skey:
                            export_sprite(skey)
                    muscle = clip.get("m_MuscleClip", {})
                    duration = float(muscle.get("m_StopTime", 1) - muscle.get("m_StartTime", 0))
                    layout.setdefault("animations", []).append(
                        {
                            "rootPath": anim_root,
                            "name": f"{crow['name']}::{cname}",
                            "clipName": cname,
                            "duration": duration,
                            "data": muscle.get("m_Clip", {}).get("data"),
                            "bindings": clip.get("m_ClipBindingConstant"),
                            "pptrKeys": pptr_keys,
                        }
                    )
            elif t == "MonoBehaviour":
                gid = str(tree.get("m_GameObject", {}).get("m_PathID", ""))
                if gid not in trees:
                    continue
                npath = node_path(gid)
                cn = scripts.get(str(tree.get("m_Script", {}).get("m_PathID")), "")
                if tree.get("stringTableKey"):
                    string_keys.add(str(tree["stringTableKey"]))
                    layout.setdefault("bindings", {})[npath] = str(tree["stringTableKey"])
                if cn == "SkeletonGraphic" and name in posters and tree.get("skeletonDataAsset"):
                    ref = ref_key(obj.assets_file, tree["skeletonDataAsset"])
                    asset = db.execute("select source from resources where object_key=?", (ref,)).fetchone()
                    if asset:
                        poster_refs[npath] = (asset["source"], tree)
                if cn in KEEP_COMPONENTS:
                    layout["components"].append(
                        {
                            "path": npath,
                            "componentId": pid,
                            "className": cn,
                            "data": trim_component_data(cn, tree),
                        }
                    )
                if "m_Sprite" in tree:
                    skey = ref_key(obj.assets_file, tree["m_Sprite"])
                    if skey:
                        meta = export_sprite(skey, need_mask=(npath in mask_paths))
                        if meta:
                            layout["images"].append(
                                {
                                    "path": npath,
                                    "componentId": pid,
                                    "image": trim_dict(tree, TRIM_IMAGE_KEYS),
                                    "spriteKey": skey,
                                    "spriteName": meta["name"],
                                }
                            )
                if "m_fontAsset" in tree:
                    fkey = ref_key(obj.assets_file, tree["m_fontAsset"])
                    mkey = ref_key(obj.assets_file, tree.get("m_sharedMaterial", {}))
                    if mkey:
                        material_keys.add(mkey)
                    layout["texts"].append(
                        {
                            "path": npath,
                            "componentId": pid,
                            "style": trim_dict(tree, TRIM_TEXT_KEYS),
                            "fontKey": fkey,
                            "materialKey": mkey,
                        }
                    )
        layouts[name] = layout
        print(f"Extracted {name}: {len(layout['nodes'])} nodes, {len(layout['images'])} images, {len(layout['texts'])} texts")

    # 2. Export white-RGB alpha mask PNGs for every sprite used as Mask/SoftMask
    for skey in sorted(mask_sprite_keys):
        row = db.execute("select * from resources where object_key=?", (skey,)).fetchone()
        if not row:
            continue
        env = load_bundle_cached(bundle_cache, revive_root / row["source"])
        obj = find_object(env, skey.split(":")[1])
        if not obj:
            continue
        src_img = read_sprite_image(row, obj.read())
        if src_img is None:
            continue
        mask_img = make_white_alpha_mask(src_img)
        digest = hashlib.sha256(skey.encode()).hexdigest()[:12]
        mname = f"{digest}_mask.png"
        mask_img.save(sprite_dir / mname, "PNG", optimize=True)
        ui_sprites[skey]["maskUrl"] = f"/media/story-ui/prefab-sprites/{mname}"

    # 3. Extract TMP material outline / shadow parameters
    text_materials: dict[str, Any] = {}
    for mkey in sorted(material_keys):
        row = db.execute("select * from resources where object_key=?", (mkey,)).fetchone()
        if not row:
            continue
        env = load_bundle_cached(bundle_cache, revive_root / row["source"])
        obj = find_object(env, mkey.split(":")[1])
        if not obj:
            continue
        text_materials[mkey] = parse_tmp_material(obj.read_typetree())

    # 4. Extract lossless PNG Spines (eliminates PMA WebP square halos + adds Renewa Drone!)
    spine_manifest_path = revive_root / "reports/spine_manifest.json"
    spine_sets = json.loads(spine_manifest_path.read_text(encoding="utf-8")).get("sets", []) if spine_manifest_path.exists() else []

    def find_spine_set(suffix: str) -> dict[str, Any] | None:
        for s in spine_sets:
            if s.get("source", "").lower().endswith(suffix.lower()):
                return s
        return None

    lossless_spines: dict[str, dict[str, str]] = {}
    for folder, suffix in [
        ("minimi", "spine/minimi/minimi_skeletondata"),
        ("renewa_drone", "spine/standing/renewa/renewa_standing"),
        ("scenariopage_back", "spine/outgame/scenariopage/scenariopage_background_back_skeletondata"),
        ("scenariopage_front", "spine/outgame/scenariopage/scenariopage_background_front_skeletondata"),
    ]:
        s_entry = find_spine_set(suffix)
        if s_entry:
            exported = extract_spine_from_manifest(revive_root, pack_root, db, bundle_cache, s_entry, folder)
            if exported:
                lossless_spines[folder] = exported
                print(f"Exported lossless PNG spine: {folder} -> {exported['atlasUrl']}")

    # Sync story-ui.json spine URLs to lossless PNGs too
    story_ui_path = pack_root / "data/story-ui.json"
    if story_ui_path.exists():
        sui = json.loads(story_ui_path.read_text(encoding="utf-8"))
        sui.setdefault("spines", {})
        for k in ("minimi", "scenariopage_back", "scenariopage_front"):
            if k in lossless_spines:
                sui["spines"][k] = lossless_spines[k]

    # 4b. Export runtime-assigned named sprites (backgrounds, TopMenu HUD, digit fonts, rerun buttons)
    extra_named = [
        ("Common_New_2_SC", "%common%"),
        ("WindowStoryMenu_HeroListPanel_Background", "%scenario%"),
        ("WindowStoryRerun_Background", "%scenario%"),
        ("StoryMenu_Bg", "%storymenu_bg%"),
        ("StoryMenu_Btn_1_BG", "%storymenu_btn_1_bg%"),
        ("StoryMenu_Btn_1_BGDeco_2", "%storymenu_btn_1_bgdeco_2%"),
        ("StoryMenu_Btn_3_BG", "%storymenu_btn_3_bg%"),
        ("StoryMenuHeroListSlot_FilmCase_1", "%story%"),
        ("TopMenu_PrevBase", "%common%"),
        ("TopMenu_IconPrev", "%common%"),
        ("TopMenu_IconHome", "%common%"),
        ("TopMenu_ButtonBase", "%common%"),
        ("TopMenu_CurrencyBase", "%common%"),
        ("TopMenu_IconMenu", "%common%"),
        ("TopMenu_IconHelp", "%common%"),
        ("WindowStoryRerun_Btn_1", "%story%"),
        ("WindowStoryRerun_Btn_2", "%story%"),
        ("WindowStoryRerun_Btn_3", "%story%"),
        ("WindowStoryRerun_Btn_4", "%story%"),
        ("WindowStoryRerun_Btn_5", "%story%"),
        ("WindowStoryRerun_Icon_Check_1", "%story%"),
        ("WindowStoryRerun_Icon_Check_2", "%story%"),
        *[
            (f"Story_NumberFont_Base_{d}", "%story%")
            for d in range(10)
        ],
        *[
            (f"Story_NumberFont_White_{d}", "%story%")
            for d in range(10)
        ],
    ]
    named_sprites: dict[str, str] = {}
    for skey, meta in ui_sprites.items():
        if meta.get("name") and meta["name"] not in named_sprites:
            named_sprites[meta["name"]] = skey
    for sname, src_like in extra_named:
        row = db.execute(
            "select object_key from resources where name=? and type='Sprite' and source like ? limit 1",
            (sname, src_like),
        ).fetchone()
        if not row:
            row = db.execute(
                "select object_key from resources where name=? and type='Sprite' limit 1",
                (sname,),
            ).fetchone()
        if row:
            skey = row["object_key"]
            if export_sprite(skey):
                named_sprites[sname] = skey

    # 5. Wire uiSpines using lossless PNG Spines
    def spine_entry(info: dict[str, str], skin: str, animation: str, scale: float = 1.0) -> dict[str, Any]:
        return {
            "id": info["skeletonUrl"],
            "skeletonUrl": info["skeletonUrl"],
            "atlasUrl": info["atlasUrl"],
            "skin": skin,
            "animation": animation,
            "loop": True,
            "scale": scale,
            "referenceScale": 1.0,
            "sourceScale": 0.01,
            "layoutScaleMode": 0,
        }

    ui_spines: dict[str, Any] = {}
    if "minimi" in lossless_spines:
        m = lossless_spines["minimi"]
        ui_spines["WindowStoryMenu/Panel/ButtonGroup/HeroStoryBtn/Btn/UIRoot/DecoGroup/Axis/SpineAxis0/Spine"] = spine_entry(m, "Mini_Barie", "Idle")
        ui_spines["WindowStoryMenu/Panel/ButtonGroup/HeroStoryBtn/Btn/UIRoot/DecoGroup/Axis/SpineAxis1/Spine"] = spine_entry(m, "Mini_Kyarot", "Idle")
        ui_spines["WindowStoryMenu/Panel/ButtonGroup/HeroStoryBtn/Btn/UIRoot/DecoGroup/Axis/SpineAxis2/Spine"] = spine_entry(m, "Mini_Aya", "Idle")
    if "renewa_drone" in lossless_spines:
        ui_spines["WindowStoryMenu/Panel/ButtonGroup/SoloEndContentsStoryBtn/Btn/UIRoot/DecoGroup/Axis/DronSpineAxis/Spine"] = spine_entry(
            lossless_spines["renewa_drone"], "Normal_Drone_Only", "Angry_2"
        )
    if "scenariopage_back" in lossless_spines:
        ui_spines["WindowEpisodeList/Panel/BGPanel/BGSpine_Back"] = spine_entry(lossless_spines["scenariopage_back"], "", "Idle_2")
    if "scenariopage_front" in lossless_spines:
        ui_spines["WindowEpisodeList/Panel/BGPanel/BGSpine_Front"] = spine_entry(lossless_spines["scenariopage_front"], "", "Idle_1")

    def sprite_url(*names: str) -> str | None:
        for candidate in names:
            if not candidate:
                continue
            row = db.execute("select object_key from resources where type='Sprite' and name=? limit 1",
                             (candidate,)).fetchone()
            if row:
                meta = export_sprite(row["object_key"])
                if meta:
                    return meta["url"]
        return None

    # Previously excluded episodes may have been admitted after story-ui was built.
    for uid in sorted(chapters):
        existing = ui["chapters"].get(uid)
        if existing and "/prefab-sprites/" not in (existing.get("coverUrl") or ""):
            continue
        row = chapter_table.get(uid)
        if not row:
            continue
        hero = ui["heroes"].get(str(row[3]), {})
        ui["chapters"][uid] = {
            "seasonUid": 0, "chapterOrder": row[2], "isBonus": False,
            "coverUrl": sprite_url(row[5]), "heroUid": row[3] or None,
            "personality": hero.get("personality"), "heroColor": hero.get("color"),
            "portraitUrl": hero.get("portraitUrl"), "replayTabUid": row[18],
        }
    # Regional skin sets use the same numeric suffix as their chapter.
    for uid in chapters:
        if uid.startswith("1103") and uid not in chapter_table and uid in ui["chapters"]:
            cover = sprite_url("ChapterImage_SkinSet" + str(int(uid[-2:])))
            if cover:
                ui["chapters"][uid].update(coverUrl=cover, replayTabUid=1001)

    # RerunDatas references MixedEvent or MiniEvent, whose story chapter IDs
    # differ from the numeric suffixes used by the localized event artwork.
    mixed, mini = table("MixedEvent"), table("MiniEvent")
    event_info = {(e[1], e[5]): e for e in table("Event").values()}
    event_ui = table("EventUI")
    cast = table("EventMinimiGroup")
    lobbies = table("LobbyInfo")
    event_lobbies = table("MixedEventMainLobbyInfo")
    def copy_movie(source, name: str, group: str):
        # Preserve page names, including multi-page sets.
        if not source or source.get("missing") or source.get("unresolved"):
            return None
        atlas = source["atlases"][0]
        folder = Path("media/story-ui/spine") / group / name
        dest = pack_root / folder
        dest.mkdir(parents=True, exist_ok=True)
        for page in atlas["pages"]:
            shutil.copyfile(revive_root / page["output"], dest / page["name"])
        shutil.copyfile(revive_root / source["skeleton_output"], dest / (name + ".skel"))
        shutil.copyfile(revive_root / atlas["output"], dest / (name + ".atlas"))
        path = "/" + folder.as_posix() + "/" + name
        return {"skeletonUrl": path + ".skel", "atlasUrl": path + ".atlas"}

    for path, (source, graphic) in poster_refs.items():
        asset = copy_movie(find_spine_set(source), Path(source).parent.name, "posters")
        if asset:
            ui_spines[path] = spine_entry(asset, graphic["initialSkinName"], graphic["startingAnimation"])
            ui_spines[path]["loop"] = bool(graphic["startingLoop"])

    def music(name: str):
        if not name or not name.startswith("BGM_") or Path(name).name != name:
            return None
        src = revive_root / "assets/audio/audio/bgm" / (name + ".wav")
        if not src.is_file():
            return None
        dst = pack_root / "media/story-ui/audio" / (name + ".mp3")
        dst.parent.mkdir(parents=True, exist_ok=True)
        if not dst.exists() or src.stat().st_mtime > dst.stat().st_mtime:
            subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-y", "-i", str(src),
                            "-codec:a", "libmp3lame", "-b:a", "128k", str(dst)], check=True)
        return "/" + dst.relative_to(pack_root).as_posix()

    events = {}
    reruns = {(r[1], r[2]): r for r in table("RerunDatas").values()}
    for (kind, contents), event in event_info.items():
        if kind not in (6, 10):
            continue
        source = (mini if kind == 6 else mixed).get(str(contents))
        if not source:
            continue
        uid = str(source[2 if kind == 6 else 9])
        if uid not in chapter_table or uid not in chapters:
            continue
        row = reruns.get((kind, contents))
        stage_music = event_lobbies.get(str(contents)) if kind == 10 else None
        key = str(event[0])
        stage = event_ui.get(key)
        actors = cast.get(key) or (cast.get("500011") if key == "520011" else None)
        lobby = lobbies.get(str(source[21][0])) if kind == 10 else None
        movie = None
        if lobby and lobby[9]:
            movie_name = Path(lobby[5]).name or lobby[9]
            asset = find_spine_set("/highlight/" + movie_name.lower() + "_skeletondata")
            movie = copy_movie(asset, movie_name, "rerun")
        # MiniEvent uses its own illustrated lobby, separate from EventUI.
        mini_background = sprite_url(source[1]) if kind == 6 else None
        lead = next((ui["heroes"].get(str(hero)) for hero in actors[1]
                     if str(hero) in ui["heroes"]), None) if actors else None
        events[uid] = {
            "order": row[18] if row else 100000 + event[0], "season": row[19] if row else 0,
            "tab": "eternal" if row and row[20] else "mini" if chapter_table[uid][1] == 108 else "theme",
            "title": sprite_url(f"{stage[3]}_SC", stage[3]) if stage else None,
            "banner": sprite_url(event[8]),
            "logo": sprite_url(f"{event[7]}_SC", event[7]),
            "background": mini_background or (sprite_url(stage[5]) if stage else None),
            "description": zh_table.get(event[11], ""),
            "skin": "Mini_" + lead["code"] if lead and lead.get("code") else "Mini_Yomi" if key == "600001" else None,
            "movie": movie,
            "openingBgm": music(stage_music[13].strip()) if stage_music and stage_music[13] else None,
            "bgm": music(source[26] if kind == 6 else lobby[6] if lobby else ""),
            "cover": ui["chapters"].get(uid, {}).get("coverUrl"),
        }

    # Before completion the screen shows the first scripted CG, which may
    # come from another chapter (Epica) or the second episode (Naia).
    for ep in sorted(catalog["episodes"], key=lambda item: int(item["uid"])):
        uid = str(ep["chapterUid"])
        art = events.get(uid)
        if not art or not art["season"] or not art["movie"] or art.get("opening") or art.get("openingMovie"):
            continue
        data = json.loads((pack_root / "data/chapters" / (uid + ".json")).read_text(encoding="utf-8"))
        manifest = json.loads((pack_root / ep["manifest"].lstrip("/")).read_text(encoding="utf-8"))
        cues = data["episodes"][str(ep["uid"])]["events"].values()
        for cue in sorted(cues, key=lambda item: int(item["Uid"])):
            key = cue.get("CG")
            if not key:
                continue
            if key in manifest.get("images", {}):
                art["opening"] = manifest["images"][key]
                art["openingKey"] = key
                break
            if key in manifest.get("sharedCG", {}):
                name = key.rsplit("_", 1)[0]
                source = find_spine_set("/dialoguecut/" + name.lower() + "_skeletondata")
                shared = copy_movie(source, name, "rerun")
                if shared:
                    art["openingMovie"] = {**shared, "cue": key}
                    art["openingKey"] = key
                    break

    # The multilingual archive also includes chapters newer than the CN tables.
    # Only use artwork referenced by the same chapter's admitted manifests.
    for ep in catalog["episodes"]:
        uid = str(ep["chapterUid"])
        if str(ep["category"]) not in ("107", "108") or uid in events:
            continue
        if ui["chapters"].get(uid, {}).get("coverUrl"):
            continue
        manifest = json.loads((pack_root / ep["manifest"].lstrip("/")).read_text(encoding="utf-8"))
        picture = next((url for key, url in manifest.get("images", {}).items()
                        if key.startswith("CG_Event") and isinstance(url, str)), None)
        if picture:
            events[uid] = {"tab": "archive", "season": 0, "order": 900000 + int(uid),
                           "background": picture, "cover": picture, "description": ""}

    # Keep prologues separate in the archive, but use the parent event's media.
    for child, parent in [(107001, 107002), (107003, 107004), (107005, 107006),
                          (107007, 107008), (107009, 107010), (107049, 107048)]:
        if str(child) in chapters and str(parent) in events:
            events[str(child)] = {**events[str(parent)], "season": 0, "tab": "archive",
                                  "order": 900000 + child}

    # For regional stories without a lobby record use the opening music cue
    # of the earliest admitted episode. Never pick a random manifest track.
    for ep in sorted(catalog["episodes"], key=lambda item: int(item["uid"])):
        uid = str(ep["chapterUid"])
        category = int(ep["category"])
        if category in (107, 108):
            art = events.get(uid)
            if not art or art.get("bgm"):
                continue
            data = json.loads((pack_root / "data/chapters" / (uid + ".json")).read_text(encoding="utf-8"))
            manifest = json.loads((pack_root / ep["manifest"].lstrip("/")).read_text(encoding="utf-8"))
            cues = data["episodes"][str(ep["uid"])]["events"].values()
            art["bgm"] = next((manifest["audio"][cue["BGM"]] for cue in cues
                               if cue.get("BGM") not in (None, "", "BGM_Empty", "BGM_Story_Loop")
                               and cue.get("BGM") in manifest.get("audio", {})), None)
        elif category in (106, 110, 113, 117):
            meta = ui["chapters"].get(uid)
            if meta is None or meta.get("coverUrl"):
                continue
            if category == 117:
                meta["coverUrl"] = sprite_url("ChapterImage_WeekEnd_WWElias_Story_1")
            else:
                manifest = json.loads((pack_root / ep["manifest"].lstrip("/")).read_text(encoding="utf-8"))
                meta["coverUrl"] = next((url for key, url in manifest.get("images", {}).items()
                                         if not key.lower().startswith(("black_", "blank_", "white_"))), None)
    sui["chapters"] = ui["chapters"]
    story_ui_path.write_text(json.dumps(sui, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    for name in ("StoryButton_Rerun", "Align_IconUp"):
        url = sprite_url(name)
        if url:
            named_sprites[name] = next(key for key, value in ui_sprites.items() if value["url"] == url)
    strings = {k: zh_table[k] for k in sorted(string_keys) if k in zh_table}

    out = stringify_pointer_ids(
        {
            "version": 2,
            "reruns": events,
            "ui": ui_sprites,
            "namedSprites": named_sprites,
            "textMaterials": text_materials,
            "uiSpines": ui_spines,
            "strings": strings,
            "layouts": layouts,
        }
    )
    out_path = pack_root / "data/story-prefabs.json"
    out_path.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(
        f"Wrote {out_path} ({out_path.stat().st_size / 1024:.1f} KB): "
        f"{len(layouts)} layouts, {len(ui_sprites)} sprites ({len(mask_sprite_keys)} masks), "
        f"{len(text_materials)} textMaterials, {len(ui_spines)} uiSpines, {len(strings)} strings"
    )


if __name__ == "__main__":
    main()
