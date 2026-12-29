"""List the director's open notes on an A-roll project, placed in the paper edit.

Usage: comments.py <project.editor.json> [--resolve]
For each open note: where it is on the timeline, which segment, the raw clip + time under it,
and the raw words around it, so the next paper-edit version can answer it. --resolve marks
them all resolved (do that only after the new version is compiled).
"""
from __future__ import annotations

import sys as _sys
from pathlib import Path as _P
_sys.path.insert(0, str(_P(__file__).resolve().parent))  # run with python -I

import json
import sys
from pathlib import Path

from common import load_words
from cut import cut_of


def fmt(t: float) -> str:
    return f"{int(t // 60)}:{t % 60:04.1f}"


def main() -> None:
    proj = Path(sys.argv[1])
    d = json.loads(proj.read_text())
    fps = d["state"]["fps"]
    side, _ = cut_of(proj, d["state"])
    folder = Path(side["footage"])
    open_ = [c for c in d["state"].get("comments", []) if not c.get("resolved")]
    if not open_:
        print("no open notes")
    for c in sorted(open_, key=lambda c: c.get("frame", 0)):
        if c.get("general"):
            print(f"- [whole cut]: “{c.get('text', '').strip()}”")
            continue
        fr = c.get("frame", 0)
        p = next((p for p in side["pieces"] if p["from"] <= fr < p["to"]), side["pieces"][-1])
        src = p["in"] + (fr - p["from"]) / fps
        if c.get("source"):  # the editor pins the V1 source under the playhead; trust it over frame math
            p = {**p, "clip": Path(c["source"]["file"]).stem}
            src = c["source"]["seconds"]
        ws = load_words(folder, p["clip"])
        near = " ".join(w["text"].strip() for w in ws if src - 4 <= w["start"] <= src + 4)
        print(f"- @{fmt(fr / fps)} [{p['segment']}] {p['clip']} {fmt(src)}: “{c.get('text', '').strip()}”\n    raw ±4s: {near}")
        if c.get("point"):  # pinned on the picture
            under = ", ".join(f"{u['id']} ({u['name']})" for u in c.get("under", [])) or "nothing"
            print(f"    pinned at x {c['point']['x']}, y {c['point']['y']} of the frame; under it, top to bottom: {under}")
    if "--resolve" in sys.argv:
        for c in open_:
            c["resolved"] = True
        proj.write_text(json.dumps(d, indent=1))
        print(f"marked {len(open_)} resolved")


if __name__ == "__main__":
    main()
