"""Reframe mode `fixed-crops`: no face tracking. Each section of the paper edit gets one of a few fixed crops
(e.g. wide and tight), taken in turn so a cut between sections reads as a camera change; a section heading
with {name} in it picks that crop. Called by reframe.py when the resolved settings say mode "fixed-crops".
"""
from __future__ import annotations

import json
import re
from pathlib import Path


def reframe_fixed(editor_path: Path, name: str, pieces: dict, footage: Path, s: dict) -> None:
    fx = s["fixed"]
    CW, CH = s["canvas"]
    doc = json.loads(editor_path.read_text())
    state = doc["state"]
    v1 = next(t for t in state["tracks"] if t["name"] == "V1")
    items = sorted((state["items"][i] for i in v1["items"]), key=lambda it: it["from"])
    assert len(items) == len(pieces["pieces"]), "V1 items and pieces differ; recompile first"
    order = list(dict.fromkeys(p["segment"] for p in pieces["pieces"]))
    report = []
    for n, (it, p) in enumerate(zip(items, pieces["pieces"]), 1):
        k = order.index(p["segment"])
        tag = re.search(r"\{(\w+)\}", p["segment"])
        crop = tag.group(1) if tag and tag.group(1) in fx["crops"] else fx["alternate"][k % len(fx["alternate"])]
        g = fx["crops"][crop]
        a = state["assets"][it["assetId"]]
        vw, vh = (a["height"], a["width"]) if it.get("rotation", 0) % 180 else (a["width"], a["height"])
        cover = max(CW / vw, CH / vh) * g["zoom"]
        w, h = round(vw * cover), round(vh * cover)
        # top_px is measured on a 1920-high frame; cx is where the picture's centre sits across the frame
        it.update({"left": round(CW * g["cx"] - w / 2), "top": round((CH - h) / 2 if g.get("top_px") is None else g["top_px"] * CH / 1920),
                   "width": w, "height": h})
        it.pop("framingKeyframes", None)
        report.append((n, p["segment"], crop))
    doc["name"] = name
    out = editor_path.with_name(f"{name}.editor.json")
    out.write_text(json.dumps(doc))
    lines = [f"# {name} — reframe report (fixed-crops)", "", "| # | section | crop |", "|---|---|---|"]
    lines += [f"| {n} | {seg} | {c} |" for n, seg, c in report]
    rep = footage / "edit" / "paper-edits" / f"{name}.report.md"
    rep.write_text("\n".join(lines) + "\n")
    print(out)
    print(rep)
