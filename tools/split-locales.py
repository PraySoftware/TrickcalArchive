#!/usr/bin/env python3
"""Split monolithic data/locales/<lang>.json files into tiny on-demand UI and per-chapter slices."""
import argparse
import json
from pathlib import Path

LANGS = ("zh-CN", "zh-TW", "en", "ja")
EXPLICIT_UI_KEYS = {
    "Dialogue_Setting_Popup",
    "Dialogue_Setting01",
    "Dialogue_Speed_Sample01",
    "Dialogue_Speed_Sample02",
    "Story_Chapter",
    "Story_EpisodeOrder",
}


def collect_strings(value, out: set[str]) -> None:
    if isinstance(value, str):
        if value:
            out.add(value)
    elif isinstance(value, list):
        for item in value:
            collect_strings(item, out)
    elif isinstance(value, dict):
        for v in value.values():
            collect_strings(v, out)


def split_pack_locales(pack: Path) -> dict:
    data_dir = pack / "data"
    locales_dir = data_dir / "locales"
    if not locales_dir.is_dir():
        raise FileNotFoundError(f"Missing locales directory: {locales_dir}")

    dictionaries: dict[str, dict[str, str]] = {}
    all_locale_keys: set[str] = set()
    for lang in LANGS:
        src = locales_dir / f"{lang}.json"
        if not src.is_file():
            raise FileNotFoundError(f"Missing locale source: {src}")
        d = json.loads(src.read_text(encoding="utf-8"))
        dictionaries[lang] = d
        all_locale_keys.update(d.keys())

    # 1. Collect all UI / catalog / character-name keys needed across the runtime
    ui_candidates: set[str] = set(EXPLICIT_UI_KEYS)
    for rel in (
        "ui-layout.json",
        "popups.json",
        "transitions.json",
        "loading-screen.json",
        "catalog.json",
        "test-catalog.json",
        "manifest.json",
    ):
        p = data_dir / rel
        if p.is_file():
            collect_strings(json.loads(p.read_text(encoding="utf-8")), ui_candidates)

    entries_dir = data_dir / "entries"
    if entries_dir.is_dir():
        for name in ("catalog.json", "manifest.json"):
            for p in entries_dir.glob(f"*/{name}"):
                raw = json.loads(p.read_text(encoding="utf-8"))
                if name == "catalog.json":
                    collect_strings(raw, ui_candidates)
                else:
                    # Manifest only needs historyPortraits.units nameKeys & characters display keys
                    hp = raw.get("historyPortraits")
                    if hp:
                        collect_strings(hp, ui_candidates)

    ui_keys = sorted(k for k in ui_candidates if k in all_locale_keys)
    ui_key_set = set(ui_keys)

    ui_out_dir = locales_dir / "ui"
    ui_out_dir.mkdir(parents=True, exist_ok=True)
    ui_bytes: dict[str, int] = {}
    for lang in LANGS:
        d = dictionaries[lang]
        sliced = {k: d[k] for k in ui_keys if k in d}
        payload = json.dumps(sliced, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        (ui_out_dir / f"{lang}.json").write_bytes(payload)
        ui_bytes[lang] = len(payload)

    # 2. Collect per-chapter keys (excluding keys already shipped in ui/<lang>.json)
    chapters_dir = data_dir / "chapters"
    chapter_files = sorted(chapters_dir.glob("*.json")) if chapters_dir.is_dir() else []
    chapter_out_root = locales_dir / "chapters"
    total_chapter_files = 0
    max_chapter_bytes = 0
    total_chapter_bytes = 0

    for lang in LANGS:
        (chapter_out_root / lang).mkdir(parents=True, exist_ok=True)

    for ch_file in chapter_files:
        ch_uid = ch_file.stem
        candidates: set[str] = set()
        collect_strings(json.loads(ch_file.read_text(encoding="utf-8")), candidates)
        ch_keys = sorted(k for k in candidates if k in all_locale_keys and k not in ui_key_set)
        for lang in LANGS:
            d = dictionaries[lang]
            sliced = {k: d[k] for k in ch_keys if k in d}
            payload = json.dumps(sliced, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            (chapter_out_root / lang / f"{ch_uid}.json").write_bytes(payload)
            total_chapter_files += 1
            total_chapter_bytes += len(payload)
            if len(payload) > max_chapter_bytes:
                max_chapter_bytes = len(payload)

    return {
        "ui_keys": len(ui_keys),
        "ui_kb": {k: round(v / 1024, 1) for k, v in ui_bytes.items()},
        "chapters": len(chapter_files),
        "chapter_files_written": total_chapter_files,
        "avg_chapter_kb": round((total_chapter_bytes / max(1, total_chapter_files)) / 1024, 1),
        "max_chapter_kb": round(max_chapter_bytes / 1024, 1),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pack", type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(split_pack_locales(args.pack), ensure_ascii=False))
