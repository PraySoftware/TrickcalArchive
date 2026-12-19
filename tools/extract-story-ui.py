"""Extract native Trickcal Story Theater UI sprites, chapter posters, and hero metadata into a release pack.

Reads strictly from TrickcalRevive (read-only) and writes:
  - <pack>/media/story-ui/ui/*      (theater lobby, booth, poster frames, tickets, film reels, tabs)
  - <pack>/media/story-ui/covers/*  (optimized WebP chapter poster covers)
  - <pack>/data/story-ui.json       (UI sprite URLs, fonts, chapter->cover/season/hero metadata)
"""
from __future__ import annotations

import argparse
import gzip
import json
import shutil
import subprocess
from pathlib import Path
from PIL import Image
import UnityPy
import imageio_ffmpeg

DEFAULT_REVIVE = Path(r"E:\Project\TrickcalRevive")

PERSONALITY_NAMES = {
    0: "Naive",
    1: "Cool",
    2: "Mad",
    3: "Jolly",
    4: "Gloomy",
    5: "Resonance",
}

STORY_BUNDLE_SPRITES = [
    # Theater lobby & booth
    "StoryMenu_Booth_1",
    "StoryMenu_Booth_2",
    "StoryMenu_Booth_3",
    "StoryMenu_Booth_4",
    "StoryMenu_Booth_SoloEndDeco",
    "StoryMenu_Rerun_Icon",
    "StoryMenu_SoloEndContents_Icon",
    "StoryMenu_SoloEndContents_Closed_Base",
    "StoryMenu_Btn_1_BGDeco",
    "StoryMenu_Btn_1_Light",
    "StoryMenu_Btn_2_BG",
    "StoryMenu_Btn_2_Light",
    "StoryMenu_Btn_3_Deco",
    "StoryMenu_Btn_3_Light",
    "StoryMenu_Btn_4_BG",
    "StoryMenu_Btn_4_Deco_1",
    "StoryMenu_Btn_4_Deco_2",
    "StoryMenu_Btn_4_Deco_3",
    "StoryMenu_Btn_4_Deco_4",
    "StoryMenu_Btn_4_Deco_5",
    "StoryMenu_Btn_4_Light",
    "StoryMenu_Btn_Base_Name_Light",
    "StoryMenu_Btn_Base_Screen",
    "StoryMenu_Btn_BGMask",
    "StoryMenu_Icon_EpisodeCount",
    "StoryMenu_Icon_Affinity",
    "StoryMenu_ElflixPrimeBtn_Active",
    # Season & chapter posters
    "SeasonStoryChapterSlot_Slot",
    "SeasonStoryChapterSlot_SlotFrame",
    "SeasonStoryChapterSlot_Flim",
    "StoryChapter_PosterDecoFrame",
    "StoryChapter_Deco_1",
    "StoryChapter_Deco_2",
    # Hero film reels
    "StoryMenuHeroListSlot_FilmCase_Back",
    "StoryMenuHeroListSlot_FilmCase_Naive",
    "StoryMenuHeroListSlot_FilmCase_Cool",
    "StoryMenuHeroListSlot_FilmCase_Mad",
    "StoryMenuHeroListSlot_FilmCase_Jolly",
    "StoryMenuHeroListSlot_FilmCase_Gloomy",
    "StoryMenuHeroListSlot_FilmCase_Resonance",
    "StoryMenuHeroListSlot_HeroSlot",
    "StoryMenuHeroListSlot_HeroSlot_Naive",
    "StoryMenuHeroListSlot_HeroSlot_Cool",
    "StoryMenuHeroListSlot_HeroSlot_Mad",
    "StoryMenuHeroListSlot_HeroSlot_Jolly",
    "StoryMenuHeroListSlot_HeroSlot_Gloomy",
    "StoryMenuHeroListSlot_HeroSlot_Resonanace",
    "StoryMenuHeroListSlot_Film_1",
    # Episode tickets & icons
    "Story_Ticket_OutBase",
    "Story_Ticket_OutEdge",
    "Story_Ticket_Head",
    "Story_Ticket_OutBase_Myhome",
    "Story_Ticket_Head_Myhome",
    "EpisodeList_Icon_Film",
    "EpisodeList_Icon_Lock",
    "Story_Icon_List",
    "StoryRerun_Button_Story",
    "WindowStoryRerun_Pattern_1",
    "StoryUnlock_Icon_Done",
    "Story_NumberFont_Base_0",
    "Story_NumberFont_Base_1",
    "Story_NumberFont_Base_2",
    "Story_NumberFont_Base_3",
    "Story_NumberFont_Base_4",
    "Story_NumberFont_Base_5",
    "Story_NumberFont_Base_6",
    "Story_NumberFont_Base_7",
    "Story_NumberFont_Base_8",
    "Story_NumberFont_Base_9",
    "Story_NumberFont_White_0",
    "Story_NumberFont_White_1",
    "Story_NumberFont_White_2",
    "Story_NumberFont_White_3",
    "Story_NumberFont_White_4",
    "Story_NumberFont_White_5",
    "Story_NumberFont_White_6",
    "Story_NumberFont_White_7",
    "Story_NumberFont_White_8",
    "Story_NumberFont_White_9",
]

RAW_STORY_UI_FILES = [
    ("storymenu_bg", "storymenu_bg.png", "webp", 1920, 86),
    ("storymenu_base_text", "storymenu_base_text.png", "png", 0, 90),
    ("storymenu_btn_base_name", "storymenu_btn_base_name.png", "png", 0, 90),
    ("storymenu_btn_deco_stripe", "storymenu_btn_deco_stripe.png", "png", 0, 90),
    ("storymenu_btn_1_bg", "storymenu_btn_1_bg.png", "webp", 640, 86),
    ("storymenu_btn_1_bgdeco_2", "storymenu_btn_1_bgdeco_2.png", "png", 0, 90),
    ("storymenu_btn_1_deco_c_01", "storymenu_btn_1_deco_c_01.png", "png", 0, 90),
    ("storymenu_btn_1_deco_l_01", "storymenu_btn_1_deco_l_01.png", "png", 0, 90),
    ("storymenu_btn_1_deco_r_01", "storymenu_btn_1_deco_r_01.png", "png", 0, 90),
    ("storymenu_btn_3_bg", "storymenu_btn_3_bg.png", "webp", 640, 86),
    ("storymenu_door_closed", "storymenu_door_closed.png", "png", 0, 90),
    ("storychapter_base", "storychapter_base.png", "png", 0, 90),
    ("storychapter_gauge", "storychapter_gauge.png", "png", 0, 90),
    ("story_ticket_inbase", "story_ticket_inbase.png", "png", 0, 90),
    ("story_ticket_inedge", "story_ticket_inedge.png", "png", 0, 90),
    ("story_ticket_inbase_myhome", "story_ticket_inbase_myhome.png", "png", 0, 90),
    ("storytab_back", "storytab_back.png", "png", 0, 90),
    ("storytab_btnbase1", "storytab_btnbase1.png", "png", 0, 90),
    ("storytab_btnbase2", "storytab_btnbase2.png", "png", 0, 90),
    ("storytab_btnicon", "storytab_btnicon.png", "png", 0, 90),
]

RAW_SCENARIO_BG_FILES = [
    ("hero_list_bg", "windowstorymenu_herolistpanel_background.png", "webp", 1920, 86),
    ("rerun_bg", "windowstoryrerun_background.png", "webp", 1920, 86),
    ("rerun_select_bg", "rerunselect_bg.png", "webp", 1920, 86),
]

RECOVERED_UI_SPRITES = [
    "TopMenu_PrevBase",
    "TopMenu_IconPrev",
    "TopMenu_IconHome",
    "TopMenu_ButtonBase",
    "TopMenu_CurrencyBase",
    "StoryMenu_Bg_Door",
    "StoryMenuHeroListSlot_FilmCase_1",
    "StoryMenuHeroListSlot_FilmCase_3",
    "StoryMenuHeroListSlot_FilmCase_4",
    "StoryMenuHeroListSlot_Film_4",
    "StoryMenuHeroListSlot_Film_5",
    "PopUpContentStoryUnlock_Pattern_Line",
    "WindowStoryRerun_Btn_1",
    "WindowStoryRerun_Btn_2",
    "WindowStoryRerun_Btn_3",
    "WindowStoryRerun_Btn_4",
    "WindowStoryRerun_Btn_5",
    "WindowStoryRerun_Icon_Check_1",
    "StoryRerun_Title_Deco",
    "ElflixPrime_TabSelect",
    "ElflixPrime_TabDim",
    "SeasonStoryChapterSlot_Pattern_1",
    "SeasonStoryChapterSlot_Pattern_2",
]

MANUAL_CHAPTER_COVERS = {
    101201: "chapterimage_s2_1",
    101202: "chapterimage_s2_2",
}


def save_image(img: Image.Image, dest: Path, fmt: str, max_width: int = 0, quality: int = 84) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    im = img.convert("RGBA")
    if max_width > 0 and im.width > max_width:
        h = max(1, int(round(im.height * (max_width / im.width))))
        im = im.resize((max_width, h), Image.Resampling.LANCZOS)
    if fmt == "webp":
        im.save(dest, "WEBP", quality=quality, method=4)
    else:
        im.save(dest, "PNG", optimize=True)


def crop_from_atlas(atlas_img: Image.Image, rect, settings_raw: int) -> Image.Image:
    # Unity textureRect origin is bottom-left; Pillow crop origin is top-left.
    H = atlas_img.height
    x0 = int(round(rect.x))
    y0 = int(round(H - rect.y - rect.height))
    x1 = int(round(rect.x + rect.width))
    y1 = int(round(H - rect.y))
    crop = atlas_img.crop((max(0, x0), max(0, y0), min(atlas_img.width, x1), min(H, y1)))
    rot = (int(settings_raw) >> 2) & 0xF
    if rot == 1:
        crop = crop.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    elif rot == 2:
        crop = crop.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    elif rot == 3:
        crop = crop.transpose(Image.Transpose.ROTATE_180)
    elif rot == 4:
        crop = crop.transpose(Image.Transpose.ROTATE_90)
    return crop


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--revive", type=Path, default=DEFAULT_REVIVE)
    parser.add_argument("--pack", type=Path, required=True)
    args = parser.parse_args()

    revive = args.revive.resolve()
    pack = args.pack.resolve()
    ui_out = pack / "media/story-ui/ui"
    covers_out = pack / "media/story-ui/covers"
    ui_out.mkdir(parents=True, exist_ok=True)
    covers_out.mkdir(parents=True, exist_ok=True)

    sprites: dict[str, str] = {}

    # 1. Extract Story UI sprites from AssetBundles/Android/story/assetbundles + SpriteAtlas bundles
    story_bundles = [
        revive / "source/device/AssetBundles/Android/story/assetbundles",
        revive / "source/device/AssetBundles/Android/atlases/story",
        revive / "source/device/AssetBundles/Android/atlases/storyrerun",
    ]
    env = UnityPy.load(*[str(b) for b in story_bundles if b.exists()])
    tex_images: dict[int, Image.Image] = {}
    for obj in env.objects:
        if obj.type.name == "Texture2D":
            try:
                tex_images[obj.path_id] = obj.read().image.convert("RGBA")
            except Exception:
                pass
    atlas_rdm: dict[tuple, object] = {}
    for obj in env.objects:
        if obj.type.name == "SpriteAtlas":
            a = obj.read()
            for k, v in a.m_RenderDataMap:
                atlas_rdm[k] = v

    want = set(STORY_BUNDLE_SPRITES)
    for obj in env.objects:
        if obj.type.name != "Sprite":
            continue
        sp = obj.read()
        name = sp.m_Name
        if name not in want or name in sprites:
            continue
        im = None
        try:
            im = sp.image
        except Exception:
            rd = atlas_rdm.get(sp.m_RenderDataKey)
            if rd is not None:
                atlas_im = tex_images.get(rd.texture.path_id)
                if atlas_im is not None:
                    im = crop_from_atlas(atlas_im, rd.textureRect, rd.settingsRaw)
        if im is None:
            continue
        ext = "webp" if max(im.width, im.height) >= 480 else "png"
        fname = f"{name}.{ext}"
        save_image(im, ui_out / fname, ext, max_width=768 if ext == "webp" else 0, quality=86)
        sprites[name] = f"/media/story-ui/ui/{fname}"

    # 2. Copy/optimize key raw Story UI files
    raw_story = revive / "assets/sprites/rawsprites/story"
    raw_lower = {p.stem.lower(): p for p in raw_story.glob("*.png")}
    for key, src_name, fmt, max_w, q in RAW_STORY_UI_FILES:
        src = raw_story / src_name
        if not src.exists():
            continue
        fname = f"{key}.{fmt}"
        with Image.open(src) as im:
            save_image(im, ui_out / fname, fmt, max_width=max_w, quality=q)
        sprites[key] = f"/media/story-ui/ui/{fname}"

    # 2b. Copy/optimize scenario panel backgrounds (HeroList 2-row shelf, Rerun cinema room, Rerun select)
    raw_scenario = revive / "assets/textures/rawsprites/scenario"
    for key, src_name, fmt, max_w, q in RAW_SCENARIO_BG_FILES:
        src = raw_scenario / src_name
        if not src.exists():
            continue
        fname = f"{key}.{fmt}"
        with Image.open(src) as im:
            save_image(im, ui_out / fname, fmt, max_width=max_w, quality=q)
        sprites[key] = f"/media/story-ui/ui/{fname}"

    # 2c. Extract TopMenu / Rerun / Season UI chrome from sprites_recovered
    recovered_root = revive / "assets/sprites_recovered"
    if recovered_root.exists():
        want_rec = set(RECOVERED_UI_SPRITES)
        for p in recovered_root.rglob("*.png"):
            stem = p.stem
            if stem not in want_rec or stem in sprites:
                continue
            fname = f"{stem}.png"
            with Image.open(p) as im:
                save_image(im, ui_out / fname, "png", max_width=0, quality=90)
            sprites[stem] = f"/media/story-ui/ui/{fname}"
            if len(want_rec - set(sprites.keys())) == 0:
                break

    # 3. Reuse PopupDialogueSetting chrome URLs already in pack/data/popups.json
    popups_path = pack / "data/popups.json"
    if popups_path.exists():
        popups = json.loads(popups_path.read_text(encoding="utf-8"))
        layout = popups.get("layouts", {}).get("popupdialoguesetting", {})
        ui_map = popups.get("ui", {})
        want_paths = {
            "popupHeaderLeft": "PopupDialogueSetting/HeaderGroup/LeftEnd",
            "popupHeaderRight": "PopupDialogueSetting/HeaderGroup/RightEnd",
            "popupCloseIcon": "PopupDialogueSetting/HeaderGroup/CloseButton/CloseIcon",
            "popupTabActive": "PopupDialogueSetting/TabGroup/SpeedOptionButton",
            "popupTabIdle": "PopupDialogueSetting/TabGroup/SoundOptionButton",
            "popupCheckBox": "PopupDialogueSetting/ContentsGroup/SpeedOptionGroup/TalkSpeed/TalkBtn0/CheckBox",
        }
        for alias, target_path in want_paths.items():
            img_rec = next((i for i in layout.get("images", []) if i.get("path") == target_path), None)
            if img_rec and img_rec.get("spriteKey") in ui_map:
                url = ui_map[img_rec["spriteKey"]].get("url")
                if url:
                    sprites[alias] = url

    # 4. Read font URLs from pack/data/manifest.json
    fonts: dict[str, str] = {}
    manifest_path = pack / "data/manifest.json"
    if manifest_path.exists():
        m = json.loads(manifest_path.read_text(encoding="utf-8"))
        if isinstance(m.get("fonts"), dict):
            fonts = {k: v for k, v in m["fonts"].items() if isinstance(v, str)}

    # 5. Load decoded native tables (ChapterInfo + HeroInfo)
    norm_dir = revive / "reports/story_research/decoded/normalized"
    tables_dir = revive / "reports/story_research/decoded/tables"
    ch_rows = json.loads(gzip.decompress((norm_dir / "ChapterInfo.json.gz").read_bytes()).decode("utf-8"))
    ch_by_uid = {int(r["Uid"]): r for r in (ch_rows.values() if isinstance(ch_rows, dict) else ch_rows)}

    hero_rows = json.loads(gzip.decompress((tables_dir / "HeroInfo.json.gz").read_bytes()).decode("utf-8"))
    portraits_dir = pack / "media/costumes/portraits"
    existing_portraits = {p.stem: f"/media/costumes/portraits/{p.name}" for p in portraits_dir.glob("*.png")} if portraits_dir.exists() else {}

    heroes: dict[str, dict] = {}
    hero_by_code: dict[str, int] = {}
    for uid_str, row in hero_rows.items():
        uid = int(uid_str)
        personality_id = int(row[8]) if len(row) > 8 and isinstance(row[8], int) else 0
        personality = PERSONALITY_NAMES.get(personality_id, "Naive")
        code = str(row[16]) if len(row) > 16 and row[16] else ""
        color = str(row[20]).lstrip("#") if len(row) > 20 and row[20] else "6BB82D"
        portrait = existing_portraits.get(f"{uid}01") or next(
            (v for k, v in sorted(existing_portraits.items()) if k.startswith(str(uid))),
            None,
        )
        # Fallback: extract hero story icon from raw sprites if no costume portrait exists
        if not portrait and code:
            for cand in [f"character_{code.lower()}_story_1", f"schedulestory_{code.lower()}_1"]:
                if cand in raw_lower:
                    out_name = f"hero_{uid}.webp"
                    with Image.open(raw_lower[cand]) as im:
                        save_image(im, covers_out / out_name, "webp", max_width=320, quality=82)
                    portrait = f"/media/story-ui/covers/{out_name}"
                    break
        heroes[str(uid)] = {
            "uid": uid,
            "code": code,
            "personality": personality,
            "color": f"#{color}" if len(color) in (6, 8) else "#6BB82D",
            "portraitUrl": portrait,
        }
        if code:
            hero_by_code[code.lower()] = uid

    # 6. Map every chapter in test-catalog.json to season, order, cover, hero, personality
    test_cat = json.loads((pack / "data/test-catalog.json").read_text(encoding="utf-8"))
    catalog_chapters: dict[int, dict] = {}
    for ep in test_cat.get("episodes", []):
        cu = int(ep["chapterUid"])
        if cu not in catalog_chapters:
            catalog_chapters[cu] = {
                "category": int(ep["category"]),
                "heroUid": ep.get("heroUid"),
                "chapterTitle": ep.get("chapterTitle") or "",
            }

    saved_covers: dict[str, str] = {}

    def ensure_cover(stem_lower: str, max_w: int = 640) -> str | None:
        if stem_lower in saved_covers:
            return saved_covers[stem_lower]
        src = raw_lower.get(stem_lower)
        if not src:
            return None
        fname = f"{stem_lower}.webp"
        dest = covers_out / fname
        if not dest.exists():
            with Image.open(src) as im:
                save_image(im, dest, "webp", max_width=max_w, quality=82)
        url = f"/media/story-ui/covers/{fname}"
        saved_covers[stem_lower] = url
        return url

    chapters_meta: dict[str, dict] = {}
    for cu, info in sorted(catalog_chapters.items()):
        cat_id = info["category"]
        ci = ch_by_uid.get(cu, {})
        season_uid = int(ci.get("SeasonUid") or 0)
        if cat_id == 101 and season_uid == 0:
            season_uid = 2 if cu >= 101200 else 1
        ch_order = int(ci.get("ChapterOrder") or 0)
        if cat_id == 101 and ch_order == 0:
            ch_order = (cu - 101200) if cu >= 101200 else (cu - 101000)

        hero_uid = int(ci.get("HeroUid") or info.get("heroUid") or 0)
        if not hero_uid and cat_id in (104, 111, 114):
            # Derive heroUid from chapterUid suffix (e.g. 104087 -> 10087, 111027 -> 10027, 114001 -> 10001)
            suffix = cu % 1000
            cand_hero = 10000 + suffix
            if str(cand_hero) in heroes:
                hero_uid = cand_hero

        cover_stem = (ci.get("ChapterImage") or "").strip().lower()
        if not cover_stem and cu in MANUAL_CHAPTER_COVERS:
            cover_stem = MANUAL_CHAPTER_COVERS[cu]
        cover_url = ensure_cover(cover_stem) if cover_stem else None

        if not cover_url and cat_id == 112:
            cover_url = ensure_cover("chapterimage_soloend0")
        if not cover_url and hero_uid and str(hero_uid) in heroes:
            code = heroes[str(hero_uid)]["code"].lower()
            if code:
                for cand in [f"character_{code}_story_1", f"schedulestory_{code}_1", f"chapterimage_{code}_preview_1"]:
                    cover_url = ensure_cover(cand)
                    if cover_url:
                        break
            if not cover_url:
                cover_url = heroes[str(hero_uid)].get("portraitUrl")

        hero_rec = heroes.get(str(hero_uid)) if hero_uid else None
        is_bonus = "bonus" in cover_stem
        chapters_meta[str(cu)] = {
            "seasonUid": season_uid,
            "chapterOrder": ch_order,
            "isBonus": is_bonus,
            "coverUrl": cover_url,
            "heroUid": hero_uid or None,
            "personality": hero_rec["personality"] if hero_rec else None,
            "heroColor": hero_rec["color"] if hero_rec else None,
            "portraitUrl": hero_rec["portraitUrl"] if hero_rec else None,
            "replayTabUid": int(ci.get("StoryReplayTabUid") or 0),
        }

    # Also ensure Season 1 & Season 2 representative covers exist
    ensure_cover("chapterimage_s1_1")
    ensure_cover("chapterimage_s1_3")
    ensure_cover("chapterimage_s2_1")
    ensure_cover("chapterimage_soloend0")

    # 7. Copy live Spine assets for Renewa, WindowEpisodeList Auditorium (Back + Front), EpisodeTicket, and Minimi (Mini_Barie/Kyarot/Aya)
    spines_meta: dict[str, dict] = {}
    spine_targets = {
        "renewa": (revive / "assets/spine/standing/renewanpc/renewanpc", "renewanpc.skel", "renewanpc.atlas", ["RenewaNPC.png"], False),
        "episodeticket": (
            revive / "assets/spine/outgame/scenariopage/episodeticket",
            "episodeticket.skel",
            "episodeticket.atlas",
            ["EpisodeTicket.png"],
            False,
        ),
        "scenariopage_back": (
            revive / "assets/spine/outgame/scenariopage/scenariopage_background_back",
            "scenariopage_background_back.skel",
            "scenariopage_background_back.atlas",
            ["ScenarioPage_Background_Back.png"],
            True,
        ),
        "scenariopage_front": (
            revive / "assets/spine/outgame/scenariopage/scenariopage_background_front",
            "scenariopage_background_front.skel",
            "scenariopage_background_front.atlas",
            ["ScenarioPage_Background_Front.png"],
            True,
        ),
        "minimi": (
            revive / "assets/spine/minimi/minimi",
            "minimi.skel",
            "minimi.atlas",
            ["Minimi.png", "Minimi_2.png", "Minimi_3.png"],
            True,
        ),
    }
    for sp_key, (src_dir, skel_name, atlas_name, png_names, convert_webp) in spine_targets.items():
        if not (src_dir / skel_name).exists():
            cand = src_dir.parent
            if (cand / skel_name).exists():
                src_dir = cand
        if (src_dir / skel_name).exists():
            dst_dir = pack / "media/story-ui/spine" / sp_key
            dst_dir.mkdir(parents=True, exist_ok=True)
            renames: list[tuple[str, str]] = []
            first_tex = png_names[0]
            for png_name in png_names:
                src_tex = src_dir / png_name
                if not src_tex.exists():
                    continue
                if convert_webp:
                    out_tex_name = Path(png_name).stem + ".webp"
                    with Image.open(src_tex) as im:
                        save_image(im, dst_dir / out_tex_name, "webp", max_width=0, quality=86)
                    renames.append((png_name, out_tex_name))
                    if png_name == png_names[0]:
                        first_tex = out_tex_name
                else:
                    shutil.copy2(src_tex, dst_dir / png_name)
            for fn in (skel_name, atlas_name):
                src_f = src_dir / fn
                if not src_f.exists():
                    continue
                if fn == atlas_name and renames:
                    txt = src_f.read_text(encoding="utf-8", errors="ignore")
                    for old_n, new_n in renames:
                        txt = txt.replace(old_n, new_n)
                    (dst_dir / fn).write_text(txt, encoding="utf-8")
                else:
                    shutil.copy2(src_f, dst_dir / fn)
            spines_meta[sp_key] = {
                "skeletonUrl": f"/media/story-ui/spine/{sp_key}/{skel_name}",
                "atlasUrl": f"/media/story-ui/spine/{sp_key}/{atlas_name}",
                "textureUrl": f"/media/story-ui/spine/{sp_key}/{first_tex}",
            }

    # 8. Transcode Theater BGM, UI SFX, and Renewa Receptionist Voices (kor + jpn) to MP3
    ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
    audio_out = pack / "media/story-ui/audio"
    audio_out.mkdir(parents=True, exist_ok=True)
    audio_src = revive / "assets/audio/audio"
    audio_jobs = {
        "bgmTheater": (audio_src / "bgm/BGM_Theater.wav", "BGM_Theater.mp3", "128k"),
        "bgmEpisodeList": (audio_src / "bgm/BGM_EpisodeList.wav", "BGM_EpisodeList.mp3", "128k"),
        "sfxEnterEpisodeList": (audio_src / "sfx/SFX_EnterEpisodeList.wav", "SFX_EnterEpisodeList.mp3", "128k"),
        "sfxDoorOpen": (audio_src / "sfx/SFX_DoorOpen.wav", "SFX_DoorOpen.mp3", "128k"),
        "sfxClick": (audio_src / "sfx/SFX_Common_TabButtonTouch.wav", "SFX_Common_TabButtonTouch.mp3", "128k"),
        "voiceEnterKor": (audio_src / "kor/voice/npc/Voice_Renewa_TheaterEnter.wav", "Voice_Renewa_TheaterEnter_kor.mp3", "96k"),
        "voiceEnterJpn": (audio_src / "jpn/voice/npc/Voice_Renewa_TheaterEnter.wav", "Voice_Renewa_TheaterEnter_jpn.mp3", "96k"),
        "voiceShop2Kor": (audio_src / "kor/voice/npc/Voice_Renewa_TheaterShop2.wav", "Voice_Renewa_TheaterShop2_kor.mp3", "96k"),
        "voiceShop2Jpn": (audio_src / "jpn/voice/npc/Voice_Renewa_TheaterShop2.wav", "Voice_Renewa_TheaterShop2_jpn.mp3", "96k"),
        "voiceShop3Kor": (audio_src / "kor/voice/npc/Voice_Renewa_TheaterShop3.wav", "Voice_Renewa_TheaterShop3_kor.mp3", "96k"),
        "voiceShop3Jpn": (audio_src / "jpn/voice/npc/Voice_Renewa_TheaterShop3.wav", "Voice_Renewa_TheaterShop3_jpn.mp3", "96k"),
        "voiceShop4Kor": (audio_src / "kor/voice/npc/Voice_Renewa_TheaterShop4.wav", "Voice_Renewa_TheaterShop4_kor.mp3", "96k"),
        "voiceShop4Jpn": (audio_src / "jpn/voice/npc/Voice_Renewa_TheaterShop4.wav", "Voice_Renewa_TheaterShop4_jpn.mp3", "96k"),
    }
    audio_meta: dict[str, str] = {}
    for a_key, (src_wav, out_mp3, bitrate) in audio_jobs.items():
        if not src_wav.exists():
            continue
        dst_mp3 = audio_out / out_mp3
        if not dst_mp3.exists():
            subprocess.run(
                [ffmpeg_exe, "-y", "-v", "error", "-i", str(src_wav), "-codec:a", "libmp3lame", "-b:a", bitrate, str(dst_mp3)],
                check=True,
            )
        audio_meta[a_key] = f"/media/story-ui/audio/{out_mp3}"

    # 9. Extract Renewa Receptionist localized lines (Story_Npc_01..08)
    dec_root = revive / "reports/story_research/decoded"
    locale_files = {
        "zh-CN": next(dec_root.rglob("ScenarioTextZh_chs.json.gz"), None),
        "zh-TW": next(dec_root.rglob("ScenarioTextZh_cht.json.gz"), None),
        "en": next(dec_root.rglob("ScenarioTextEn.json.gz"), None),
        "ja": next(dec_root.rglob("ScenarioTextJp.json.gz"), None),
    }
    npc_texts: dict[str, dict[str, str]] = {}
    for lang_code, gz_path in locale_files.items():
        if not gz_path or not gz_path.exists():
            continue
        raw_loc = json.loads(gzip.decompress(gz_path.read_bytes()).decode("utf-8"))
        for i in range(1, 9):
            key = f"Story_Npc_0{i}"
            val = raw_loc.get(key)
            if isinstance(val, str) and val.strip():
                npc_texts.setdefault(key, {})[lang_code] = val.strip()

    receptionist = {
        "name": {"zh-CN": "莉纽阿", "zh-TW": "莉紐阿", "en": "Renewa", "ja": "リニュア"},
        "interactions": [
            {"key": "Story_Npc_01", "anim": "Hi_1", "voiceKor": audio_meta.get("voiceEnterKor"), "voiceJpn": audio_meta.get("voiceEnterJpn"), "texts": npc_texts.get("Story_Npc_01", {})},
            {"key": "Story_Npc_02", "anim": "Happy_2", "voiceKor": audio_meta.get("voiceShop2Kor"), "voiceJpn": audio_meta.get("voiceShop2Jpn"), "texts": npc_texts.get("Story_Npc_02", {})},
            {"key": "Story_Npc_04", "anim": "Happy_1", "voiceKor": audio_meta.get("voiceShop3Kor"), "voiceJpn": audio_meta.get("voiceShop3Jpn"), "texts": npc_texts.get("Story_Npc_04", {})},
            {"key": "Story_Npc_07", "anim": "Happy_4", "voiceKor": audio_meta.get("voiceShop4Kor"), "voiceJpn": audio_meta.get("voiceShop4Jpn"), "texts": npc_texts.get("Story_Npc_07", {})},
            {"key": "Story_Npc_05", "anim": "Idle_2", "voiceKor": None, "voiceJpn": None, "texts": npc_texts.get("Story_Npc_05", {})},
            {"key": "Story_Npc_08", "anim": "Idle_3", "voiceKor": None, "voiceJpn": None, "texts": npc_texts.get("Story_Npc_08", {})},
        ],
    }

    payload = {
        "version": 2,
        "sprites": sprites,
        "fonts": fonts,
        "spines": spines_meta,
        "audio": audio_meta,
        "receptionist": receptionist,
        "seasons": {
            "1": {"uid": 1, "coverUrl": saved_covers.get("chapterimage_s1_3") or saved_covers.get("chapterimage_s1_1")},
            "2": {"uid": 2, "coverUrl": saved_covers.get("chapterimage_s2_1")},
        },
        "chapters": chapters_meta,
        "heroes": heroes,
    }
    out_json = pack / "data/story-ui.json"
    out_json.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    ui_files = list(ui_out.glob("*"))
    cover_files = list(covers_out.glob("*"))
    total_bytes = sum(p.stat().st_size for p in ui_files + cover_files) + out_json.stat().st_size
    with_cover = sum(1 for v in chapters_meta.values() if v.get("coverUrl"))
    print(
        json.dumps(
            {
                "uiSprites": len(sprites),
                "uiFiles": len(ui_files),
                "coverFiles": len(cover_files),
                "chaptersTotal": len(chapters_meta),
                "chaptersWithCover": with_cover,
                "heroesTotal": len(heroes),
                "totalMB": round(total_bytes / (1024 * 1024), 2),
                "jsonKB": round(out_json.stat().st_size / 1024, 1),
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
