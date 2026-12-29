"""Face pass for reframe.py: for every piece, 10 fps low-res stills -> faces, then full-res crops around each of the
two people -> faces again (mouth movement). Stills go to a temp folder and are deleted piece by piece; only
<footage>/edit/faces/<clip>_<in>.jsonl and .G/.H.jsonl are kept. Re-running skips pieces already done.
Usage: faces_pass.py <name>.editor.json (or its .pieces.json): the cut as its A-roll track plays (cut.py).
"""
from __future__ import annotations

import json
import shutil
import statistics as st
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE))
from cut import cut_of  # noqa: E402
from reframe import load_faces  # noqa: E402

EXTS = {".mp4", ".mov", ".mxf"}
S = 480  # crop side in source px: faces are ~200 px tall in 4K vertical, too coarse at 540 px wide


def source(footage: Path, clip: str) -> Path:
    for p in footage.iterdir():
        if p.stem == clip and p.suffix.lower() in EXTS and not p.name.startswith("._"):
            return p
    sys.exit(f"no camera file for {clip} in {footage}")


def upright_size(src: Path) -> tuple[int, int]:
    """Width and height as the clip plays (ffmpeg applies the rotation flag, so a flagged 3840x2160 is 2160x3840)."""
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                          "stream=width,height:stream_side_data=rotation", "-of", "json", str(src)],
                         capture_output=True, text=True, check=True).stdout
    s = json.loads(out)["streams"][0]
    rot = next((int(d.get("rotation", 0)) for d in s.get("side_data_list", []) if "rotation" in d), 0)
    w, h = s["width"], s["height"]
    return (h, w) if rot % 180 else (w, h)


def faces(d: Path, out: Path) -> None:
    with open(out, "w") as f:
        subprocess.run(["nice", "-n", "19", str(HERE / "faces"), str(d)], stdout=f, stderr=subprocess.DEVNULL, check=True)
    shutil.rmtree(d)


def done(f: Path) -> bool:
    return f.exists() and any(line.startswith("{") for line in f.read_text().splitlines())


def main() -> None:
    arg = Path(sys.argv[1])
    ed = arg.with_name(arg.name.replace(".pieces.json", ".editor.json"))
    pieces = cut_of(ed)[0] if ed.is_file() else json.loads(arg.read_text())
    footage = Path(pieces["footage"])
    fd = footage / "edit" / "faces"
    fd.mkdir(parents=True, exist_ok=True)
    tmp = Path(tempfile.mkdtemp(prefix="faces-"))
    try:
        for p in pieces["pieces"]:
            src = source(footage, p["clip"])
            W, H = upright_size(src)
            key = f"{p['clip']}_{p['in']:.2f}"
            ss, t = f"{p['in']:.3f}", f"{p['out'] - p['in']:.3f}"
            low = fd / f"{key}.jsonl"
            if not done(low):
                d = tmp / key
                d.mkdir()
                subprocess.run(["nice", "-n", "19", "ffmpeg", "-v", "error", "-threads", "2", "-ss", ss, "-i", str(src),
                                "-t", t, "-vf", "fps=10,scale=540:-2", "-q:v", "4", "-start_number", "0", f"{d}/%04d.jpg"],
                               check=True)
                faces(d, low)
            two = [sorted(fs, key=lambda f: f["x"] + f["w"] / 2) for _, fs in load_faces(fd, p["clip"], p["in"]) if len(fs) == 2]
            if not two or all(done(fd / f"{key}.{w}.jsonl") for w in "GH"):
                print(key, "one face or none" if not two else "done", flush=True)
                continue
            outs = []
            for k, who in enumerate("GH"):  # G = guest (left), H = host (right)
                cx = st.median(x[k]["x"] + x[k]["w"] / 2 for x in two) * W
                cy = st.median(x[k]["y"] + x[k]["h"] / 2 for x in two) * H
                d = tmp / f"{key}.{who}"
                d.mkdir()
                outs.append((who, d, max(0, min(W - S, round(cx - S / 2))), max(0, min(H - S, round(cy - S / 2)))))
            (_, g, gx, gy), (_, h, hx, hy) = outs
            fc = f"[0:v]split=2[a][b];[a]crop={S}:{S}:{gx}:{gy}[g];[b]crop={S}:{S}:{hx}:{hy}[h]"
            subprocess.run(["nice", "-n", "19", "ffmpeg", "-v", "error", "-threads", "2", "-ss", ss, "-t", t, "-i", str(src),
                            "-filter_complex", fc, "-map", "[g]", "-q:v", "3", "-start_number", "0", f"{g}/%04d.jpg",
                            "-map", "[h]", "-q:v", "3", "-start_number", "0", f"{h}/%04d.jpg"], check=True)
            for who, d, _, _ in outs:
                faces(d, fd / f"{key}.{who}.jsonl")
            print(key, "faces and mouths", flush=True)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
