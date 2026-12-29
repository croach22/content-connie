"""Reframe mode `program-feed`: a 16:9 program shot (a show's own cut, cameras already switched) to 9:16.
Each piece is split at the program's own cuts; per shot, one face -> a crop on it, two faces apart -> a stacked
split (or the talker, by settings), a wide -> a crop on whoever's mouth moves most, no face (a graphic card) -> a centred full-height crop.
Called by reframe.py when the resolved settings say mode "program-feed"; reads the same faces_pass.py output.
"""
from __future__ import annotations

import json
import statistics as st
import subprocess
from pathlib import Path

from reframe import load_faces


def size(src: Path) -> tuple[int, int]:
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height",
                          "-of", "json", str(src)], capture_output=True, text=True, check=True).stdout
    s = json.loads(out)["streams"][0]
    return s["width"], s["height"]


def cuts(src: Path, t_in: float, t_out: float, thresh: float) -> list[float]:
    """The program's own hard cuts inside a piece, in source seconds."""
    r = subprocess.run(["nice", "-n", "19", "ffmpeg", "-v", "info", "-threads", "2", "-ss", f"{t_in:.3f}", "-t", f"{t_out - t_in:.3f}",
                        "-i", str(src), "-vf", f"scale=320:-2,select='gt(scene,{thresh})',showinfo", "-f", "null", "-"],
                       capture_output=True, text=True)
    out = []
    for line in r.stderr.splitlines():
        if "pts_time:" in line and "showinfo" in line:
            out.append(t_in + float(line.split("pts_time:")[1].split()[0]))
    return out


def source_file(footage: Path, clip: str) -> Path:
    return next(p for p in footage.iterdir() if p.stem == clip and not p.name.startswith("._")
                and p.suffix.lower() in (".mp4", ".mov", ".mxf"))


def reframe_program(editor_path: Path, name: str, pieces: dict, footage: Path, s: dict) -> None:
    pf = s["program"]
    CW, CH = s["canvas"]
    doc = json.loads(editor_path.read_text())
    state = doc["state"]
    v1 = next(t for t in state["tracks"] if t["name"] == "V1")
    items = sorted((state["items"][i] for i in v1["items"]), key=lambda it: it["from"])
    assert len(items) == len(pieces["pieces"]), "V1 items and pieces differ; recompile first"
    faces_dir = footage / "edit" / "faces"
    srcs: dict[str, tuple[Path, int, int]] = {}
    report = []

    for idx, (it, p) in enumerate(zip(items, pieces["pieces"])):
        if p["clip"] not in srcs:
            f = source_file(footage, p["clip"])
            srcs[p["clip"]] = (f, *size(f))
        src, W, H = srcs[p["clip"]]
        # source fractions: a 9:16 crop of height ch is ch*H*9/16 px wide
        cw_of = lambda ch: ch * H * (CW / CH) / W            # noqa: E731
        frames = load_faces(faces_dir, p["clip"], p["in"])
        bounds = [p["in"], *[c for c in cuts(src, p["in"], p["out"], pf["scene_cut"]) if p["in"] + 0.15 < c < p["out"] - 0.15], p["out"]]
        kfs = []
        for a, b in zip(bounds, bounds[1:]):
            fs = [f for t, f in frames if a + 0.1 <= t <= b - 0.1] or [f for t, f in frames if a <= t <= b]
            big = [[x for x in f if x["h"] >= pf["min_face"]] for f in fs]
            counts = [len(x) for x in big]
            n = st.mode(counts) if counts else 0
            shot = [sorted(x, key=lambda q: q["x"] + q["w"] / 2) for x in big if len(x) == n]

            def single(k: int, reason: str, kind: str = "iso") -> dict:
                cx = st.median(q[k]["x"] + q[k]["w"] / 2 for q in shot)
                eye = st.median((q[k]["eye"][1] if "eye" in q[k] else q[k]["y"] + 0.4 * q[k]["h"]) for q in shot)
                fh = st.median(q[k]["h"] for q in shot)
                ch = min(1 - pf["safe_bottom"], max(1 / pf["max_zoom"], fh / pf["face"]))
                cw = cw_of(ch)
                x0 = min(max(cx - cw / 2, 0), 1 - cw)
                y0 = min(max(eye - pf["eye_down"] * ch, 0), 1 - pf["safe_bottom"] - ch)
                return box(x0, y0, cw, ch) | {"layout": {"kind": kind, "shot": "single", "reason": reason}}

            def box(x0: float, y0: float, cw: float, ch: float) -> dict:
                w, h = CW / cw, CH / ch
                return {"left": round(-x0 * w), "top": round(-y0 * h), "width": round(w), "height": round(h)}

            def pane(k: int) -> dict:
                cx = st.median(q[k]["x"] + q[k]["w"] / 2 for q in shot)
                eye = st.median((q[k]["eye"][1] if "eye" in q[k] else q[k]["y"] + 0.4 * q[k]["h"]) for q in shot)
                fh = st.median(q[k]["h"] for q in shot)
                hh = min(1 - pf["safe_bottom"], max(1 / pf["max_zoom"], fh / pf["pane_face"]))
                ww = hh * H * (CW / (CH / 2)) / W
                return {"x": min(max(cx - ww / 2, 0), 1 - ww), "y": min(max(eye - pf["pane_eye_down"] * hh, 0), 1 - pf["safe_bottom"] - hh),
                        "w": ww, "h": hh}

            if n == 0:
                ch = 1.0
                cw = cw_of(ch)
                kf, what = box((1 - cw) / 2, 0, cw, ch) | {"layout": {"kind": "fill", "shot": "none", "reason": "no face: graphic or B-roll"}}, "card"
            elif n == 1:
                kf, what = single(0, "one speaker"), "single"
            elif n == 2 and pf["two_people"] == "split" and st.median(abs((q[1]["x"] + q[1]["w"] / 2) - (q[0]["x"] + q[0]["w"] / 2)) for q in shot) >= pf["split_min_gap"] \
                    and b - a >= pf["split_seconds_min"]:
                kf = single(0, "split fallback", "split") | {"splitView": {"top": pane(0), "bottom": pane(1), "seededFrom": "faces"}}
                kf["layout"] = {"kind": "split", "shot": "multi", "reason": "two people side by side"}
                if pf["divider"]:
                    kf["splitView"]["divider"] = pf["divider"]
                what = "split"
            else:
                motion = []
                for k in range(n):
                    ms = [q[k].get("mouth") for q in shot if q[k].get("mouth") is not None]
                    motion.append(st.mean(abs(x - y) for x, y in zip(ms, ms[1:])) if len(ms) > 2 else 0.0)
                k = max(range(n), key=lambda j: motion[j])
                kf, what = single(k, f"{n} faces: busiest mouth"), f"talker {k + 1}/{n}"
            kfs.append({"sourceTime": round(a, 3), **kf, **({"forcedByCut": True} if a != p["in"] else {})})
            report.append((idx + 1, a, b, n, what))
        it.update({k: kfs[0][k] for k in ("left", "top", "width", "height")})
        it["framingKeyframes"] = kfs
        it["keepAspectRatio"] = True

    doc["name"] = name
    out = editor_path.with_name(f"{name}.editor.json")
    out.write_text(json.dumps(doc))
    lines = [f"# {name} — reframe report (program-feed)", "", "| # | src from | to | faces | layout |", "|---|---|---|---|---|"]
    lines += [f"| {n} | {a:.2f} | {b:.2f} | {k} | {w} |" for n, a, b, k, w in report]
    rep = footage / "edit" / "paper-edits" / f"{name}.report.md"
    rep.write_text("\n".join(lines) + "\n")
    print(out)
    print(rep)
