#!/usr/bin/env python3
"""frames.py <footage folder> [clip stem ...]: one frame from the middle of each clip, as a player shows it (rotation
flag applied), on labelled contact sheets in edit/frames/. The planner looks at them once per shoot: a clip standing
the wrong way up, the shoot's light and grade, anything the pack's look checklist asks about. Read-only on footage."""
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ingest import odd_turns, turned, videos as clips  # noqa: E402

TILE, COLS, ROWS = 320, 4, 4


def frame(clip: Path, out: Path) -> None:
    dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(clip)],
                               capture_output=True, text=True).stdout or 0)
    subprocess.run(["nice", "-n", "19", "ffmpeg", "-v", "error", "-y", "-threads", "1", "-ss", f"{dur / 2:.2f}", "-i", str(clip),
                    "-frames:v", "1", "-vf", f"scale={TILE}:{TILE}:force_original_aspect_ratio=decrease", "-threads", "1", str(out)],
                   check=True)


def main() -> None:
    folder = Path(sys.argv[1]).resolve()
    want = set(sys.argv[2:])
    cs = [c for c in clips(folder) if not want or c.stem in want]
    if not cs:
        sys.exit(f"no clips in {folder}")
    out = folder / "edit" / "frames"
    (out / "one").mkdir(parents=True, exist_ok=True)
    turns = {c.stem: turned(c) for c in clips(folder)}
    odd = odd_turns(turns)
    sheets = []
    for s in range(0, len(cs), COLS * ROWS):
        page = cs[s:s + COLS * ROWS]
        sheet = Image.new("RGB", (COLS * TILE, -(-len(page) // COLS) * (TILE + 22)), "white")
        d = ImageDraw.Draw(sheet)
        for k, c in enumerate(page):
            f = out / "one" / f"{c.stem}.jpg"
            if not f.exists():
                frame(c, f)
            im = Image.open(f)
            x, y = k % COLS * TILE, k // COLS * (TILE + 22)
            sheet.paste(im, (x + (TILE - im.width) // 2, y + 22 + (TILE - im.height) // 2))
            d.text((x + 4, y + 4), c.stem + (f"  FLAG {odd[c.stem]}" if c.stem in odd else ""), fill="red" if c.stem in odd else "black")
        p = out / f"sheet-{s // (COLS * ROWS) + 1}.jpg"
        sheet.save(p, quality=85)
        sheets.append(p)
    print(f"{len(cs)} clips on {len(sheets)} sheet(s): " + ", ".join(str(p) for p in sheets))
    if odd:
        print(f"Standing up unlike the rest of the shoot (rotation flag): {', '.join(f'{s} {t}' for s, t in odd.items())}. "
              f"If a frame is sideways, point the plan at a lossless upright copy in edit/upright/ "
              f"(ffmpeg -display_rotation 0 -i <clip> -map 0:v -map 0:a -c copy edit/upright/<clip>.MP4).")


if __name__ == "__main__":
    main()
