"""A pack's meme bank: <bank>/index.json is the list memes.py picks from. Tagging is done by eye, no paid models:

  bank.py sheet <bank> <folder>        numbered contact sheet(s) of the folder's untagged images -> <bank>/_sheets/
  bank.py add <bank> <folder> <tags>   merge a tags file written from those sheets: [{"n": 3, "name": ..., ...}]
  bank.py cut <bank> <sheet-log dir> <videos dir>   cut the editor's full-screen-on-black memes out of the
                                       posted reels (exact span and crop found from the black border) -> <bank>/editor/
Each entry: id, file (relative to bank), kind image|video, source, name, reaction (works as-is, no added text),
moods, use_for, has_audio, tagged_by.
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

IMG = {".jpg", ".jpeg", ".png", ".gif", ".webp"}
MOODS = ["shock", "confused", "smug", "cringe", "laughing", "approval", "disgust", "sad", "hype", "judging",
         "awkward", "suspicious", "flirty", "money", "fail", "wholesome"]
FONT = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial Bold.ttf", 28)


def load(bank: Path) -> list[dict]:
    f = bank / "index.json"
    return json.loads(f.read_text()) if f.exists() else []


def save(bank: Path, idx: list[dict]) -> None:
    (bank / "index.json").write_text(json.dumps(idx, indent=1))


def untagged(bank: Path, folder: str) -> list[Path]:
    have = {e["file"] for e in load(bank)}
    return sorted(f for f in (bank / folder).iterdir()
                  if f.suffix.lower() in IMG and not f.name.startswith("._") and f"{folder}/{f.name}" not in have)


def sheet(bank: Path, folder: str, per: int = 20, cell: int = 300) -> None:
    files = untagged(bank, folder)
    out = bank / "_sheets"
    out.mkdir(exist_ok=True)
    for s in range(0, len(files), per):
        im = Image.new("RGB", (5 * cell, ((min(per, len(files) - s) + 4) // 5) * cell), (30, 30, 30))
        d = ImageDraw.Draw(im)
        for k, f in enumerate(files[s:s + per]):
            t = Image.open(f).convert("RGB")
            t.thumbnail((cell - 8, cell - 8))
            x, y = (k % 5) * cell, (k // 5) * cell
            im.paste(t, (x + 4, y + 4))
            d.text((x + 8, y + 6), str(s + k), font=FONT, fill=(255, 230, 0), stroke_width=3, stroke_fill=(0, 0, 0))
        im.save(out / f"{folder}_{s // per + 1}.jpg", quality=80)
    print(f"{len(files)} untagged in {folder}; sheets in {out}")


def add(bank: Path, folder: str, tags_file: Path) -> None:
    files = untagged(bank, folder)
    idx = load(bank)
    for t in json.loads(tags_file.read_text()):
        f = files[t.pop("n")]
        idx.append({"id": f"{folder}/{f.stem}", "file": f"{folder}/{f.name}", "kind": "image", "source": folder,
                    "has_audio": False, "tagged_by": "eye", **t})
    save(bank, idx)
    print(f"index now {len(idx)} entries")


def black_span(video: Path, t0: float, t1: float) -> tuple[float, float, tuple[int, int, int, int]] | None:
    """Within [t0-0.5, t1+0.5], the run of frames on a black background and the box of what's on it."""
    import numpy as np
    a = max(0.0, t0 - 0.5)
    w, h = 360, 640
    raw = subprocess.run(["nice", "-n", "19", "ffmpeg", "-v", "error", "-threads", "2", "-ss", str(a), "-t", str(t1 - a + 1.0),
                          "-i", str(video), "-vf", f"fps=10,scale={w}:{h}", "-f", "rawvideo", "-pix_fmt", "gray", "-"],
                         capture_output=True, check=True).stdout
    fr = np.frombuffer(raw, np.uint8).reshape(-1, h, w)
    # top and bottom bands only: letterboxed clips run the full width
    border = np.concatenate([fr[:, :int(h * 0.12)].reshape(len(fr), -1), fr[:, -int(h * 0.12):].reshape(len(fr), -1)], axis=1)
    on_black = (border > 30).mean(axis=1) < 0.02
    mid = int((t0 + t1) / 2 * 10 - a * 10)
    if not on_black[min(mid, len(fr) - 1)]:
        idx = np.where(on_black)[0]
        if not len(idx):
            return None
        mid = idx[np.argmin(abs(idx - mid))]
    i = j = mid
    while i > 0 and on_black[i - 1]:
        i -= 1
    while j < len(fr) - 1 and on_black[j + 1]:
        j += 1
    lit = (fr[i:j + 1] > 30).any(axis=0)
    ys, xs = np.where(lit)
    if not len(xs) or j - i < 3:
        return None
    return a + i / 10, a + (j + 1) / 10, (int(xs.min() / w * 10000), int(ys.min() / h * 10000),
                                          int((xs.max() + 1) / w * 10000), int((ys.max() + 1) / h * 10000))


def cut(bank: Path, log_dir: Path, videos: Path) -> None:
    out = bank / "editor"
    out.mkdir(exist_ok=True)
    idx = load(bank)
    have = {e["id"] for e in idx}
    for f in sorted(log_dir.glob("2026*.json")):
        r = json.loads(f.read_text())
        for e in r["elements"]:
            if e.get("layout") != "full_screen_on_black" or e["kind"] not in ("meme_video", "meme_image", "text_card"):
                continue
            mid = f"editor/{r['reel']}_{e['t_start']:.1f}"
            if mid in have:
                continue
            v = videos / f"{r['reel']}.mp4"
            span = black_span(v, e["t_start"], e["t_end"])
            if not span:
                print(f"{mid}: no black background found, skipped")
                continue
            s0, s1, (x0, y0, x1, y1) = span
            W, H = map(int, subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                                             "stream=width,height", "-of", "csv=p=0", str(v)], capture_output=True, text=True).stdout.split(","))
            cx, cy, cw, ch = x0 * W // 10000, y0 * H // 10000, (x1 - x0) * W // 10000, (y1 - y0) * H // 10000
            cw, ch = cw - cw % 2, ch - ch % 2
            dst = out / f"{r['reel']}_{e['t_start']:.1f}.mp4"
            subprocess.run(["nice", "-n", "19", "ffmpeg", "-v", "error", "-y", "-threads", "2", "-ss", f"{s0:.2f}", "-t", f"{s1 - s0:.2f}",
                            "-i", str(v), "-vf", f"crop={cw}:{ch}:{cx}:{cy}", "-c:v", "libx264", "-crf", "18",
                            "-c:a", "aac", "-b:a", "160k", str(dst)], check=True)
            idx.append({"id": mid, "file": f"editor/{dst.name}", "kind": "video", "source": "editor",
                        "name": e.get("name_if_known") or "", "what": e["what"], "seconds": round(s1 - s0, 2),
                        "layout": "full_screen_on_black", "has_audio": True, "reaction": True, "moods": [],
                        "use_for": e["trigger"], "tagged_by": "sheet-log"})
            save(bank, idx)
            print(f"{mid}: {s1 - s0:.1f}s crop {cw}x{ch}", flush=True)


if __name__ == "__main__":
    cmd, bank = sys.argv[1], Path(sys.argv[2])
    if cmd == "sheet":
        sheet(bank, sys.argv[3])
    elif cmd == "add":
        add(bank, sys.argv[3], Path(sys.argv[4]))
    elif cmd == "cut":
        cut(bank, Path(sys.argv[3]), Path(sys.argv[4]))
