"""Recover shared voice bindings from native reaction rows in an existing costume pack."""

import argparse
import json
from pathlib import Path
from urllib.parse import unquote


def load(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def restore(pack):
    data = load(pack / "data/interactions.json")
    localized = data.setdefault("audioLocales", {}).setdefault("jpn", {})
    for unit, character in data["characters"].items():
        catalog_path = pack / "data/costumes" / f"{unit}.json"
        if not catalog_path.is_file():
            continue
        catalog = load(catalog_path)
        if catalog["unitUid"] != int(unit):
            raise ValueError(f"Costume catalog identity differs for {unit}")
        for outfit in catalog["outfits"]:
            group = data["groups"].get(str(outfit["uid"]))
            if not group or outfit["uid"] not in character["skinUids"]:
                continue
            rows = {r["Uid"]: r for r in outfit["reactions"]}
            for row in group["rows"]:
                match = rows.get(row["Uid"])
                if not row.get("audioKey") or not match:
                    continue
                identity = ("SkinUid", "HeroUid", "VoiceUid", "Voice")
                if any(row[k] != match[k] for k in identity):
                    raise ValueError(f"Reaction identity differs at {row['Uid']}")
                url = outfit["audio"]["jpn"].get(match["audioKey"])
                if not url:
                    continue
                file = (pack / unquote(url).lstrip("/")).resolve()
                if not file.is_relative_to(pack) or not file.is_file():
                    raise ValueError(f"Missing interaction voice {url}")
                if localized.setdefault(row["audioKey"], url) != url:
                    raise ValueError(f"Ambiguous Japanese voice for {row['audioKey']}")
    return data


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pack", type=Path)
    parser.add_argument("output", type=Path, help="Output interactions.json")
    args = parser.parse_args()
    data = restore(args.pack.resolve())
    tmp = args.output.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(args.output)
    print(f"{len(data['audioLocales']['jpn'])} Japanese interaction voices")
