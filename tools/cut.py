"""The cut a version plays, read off its A-roll track: one piece per clip (camera file, in, out, from, to), with the
section names, breaks and pins of the pieces record it came from. Every tool that needs the cut's timing reads it here,
so a hand edit in the app is carried by everything built afterwards. <name>.pieces.json is only a cache of this.
"""
from __future__ import annotations

import json
import re
from pathlib import Path


def picture(st: dict) -> list[dict]:
    """The A-roll picture track's clips in time order: the first video track."""
    track = next(t for t in st["tracks"] if t.get("type") != "audio")
    return sorted((st["items"][i] for i in track["items"]), key=lambda it: it["from"])


def on_track(st: dict) -> list[dict]:
    fps = st["fps"]
    out = []
    for it in picture(st):
        a = st["assets"][it["assetId"]]
        rate = it.get("playbackRate", 1)
        t_in = it["videoStartFromInSeconds"]
        out.append({"clip": Path(a.get("path") or a["filename"]).stem, "from": it["from"], "to": it["from"] + it["durationInFrames"],
                    "in": round(t_in, 3), "out": round(t_in + it["durationInFrames"] * rate / fps, 3)})
    return out


def record_for(editor_path: Path) -> Path | None:
    """The version's own <name>.pieces.json, else its longest-named ancestor's (a -reframe or -captions stop has none)."""
    name = editor_path.name.removesuffix(".editor.json")
    own = editor_path.with_name(f"{name}.pieces.json")
    if own.is_file():
        return own
    up = [r for r in editor_path.parent.glob("*.pieces.json") if not r.name.startswith(".")
          and name.startswith(r.name.removesuffix(".pieces.json") + "-")]
    return max(up, key=lambda r: len(r.name)) if up else None


def same(rec: list[dict], track: list[dict], fps: float) -> bool:
    """The record still describes the track: same clips, ins, outs and places. The last clip may run past its out
    (compile's tail after the last word)."""
    tol = 1 / fps + 0.005
    if len(rec) != len(track):
        return False
    for n, (p, q) in enumerate(zip(rec, track)):
        last = n == len(rec) - 1
        if p["clip"] != q["clip"] or abs(p["in"] - q["in"]) > tol or abs(p["from"] - q["from"]) > 1:
            return False
        if (q["out"] < p["out"] - tol) if last else abs(p["out"] - q["out"]) > tol:
            return False
    return True


def carried(track: list[dict], rec: list[dict], fps: float) -> list[dict]:
    """The track's pieces with the record's notes: each takes the section of the record piece of its clip it overlaps
    most (else the one before it), that piece's breaks, and a pin only on an edge still where the record had it."""
    tol = 1 / fps + 0.005
    out, last = [], None
    for q in track:
        over = lambda p: min(p["out"], q["out"]) - max(p["in"], q["in"])
        best = max((p for p in rec if p["clip"] == q["clip"] and over(p) > 0), key=over, default=None)
        src = best or last
        p = dict(q)
        if src:
            p = {"segment": src.get("segment", ""), **p, **({"breaks": src["breaks"]} if best and best.get("breaks") else {})}
            pin = [e for e in (best or {}).get("pin", []) if abs(best[e] - q[e]) <= tol]
            if pin:
                p["pin"] = pin
        else:
            p = {"segment": "", **p}
        out.append(p)
        last = src
    return out


def cut_of(editor_path: Path, st: dict | None = None) -> tuple[dict, bool]:
    """(the cut, True when its edges were heard by the tool that made them: a record that matches the track and was
    not itself read off one). A record that no longer matches is rebuilt from the track, marked from_track, and saved
    as this version's own <name>.pieces.json."""
    editor_path = Path(editor_path)
    st = st or json.loads(editor_path.read_text())["state"]
    fps = st["fps"]
    track = on_track(st)
    rec_path = record_for(editor_path)
    rec = json.loads(rec_path.read_text()) if rec_path else None
    if rec and same(rec["pieces"], track, fps):
        return rec, not rec.get("from_track")
    if not track:
        raise SystemExit(f"{editor_path.name}: no clips on the A-roll track")
    first = st["assets"][picture(st)[0]["assetId"]]
    side = {k: v for k, v in (rec or {}).items() if k != "pieces"}
    side.setdefault("footage", str(Path(first.get("path") or "").parent))
    # A version made before records were kept (or in the app) has none: look and names key on its own name.
    base = re.sub(r"-(reframe|captions|memes)(-\d+)?$", "", editor_path.name.removesuffix(".editor.json"))
    side.setdefault("paper_edit", str(Path(side["footage"]) / "edit" / "paper-edits" / f"{base}.md"))
    side["pieces"] = carried(track, rec["pieces"] if rec else [], fps)
    side["from_track"] = True
    name = editor_path.name.removesuffix(".editor.json")
    editor_path.with_name(f"{name}.pieces.json").write_text(json.dumps(side, indent=1))
    return side, False
