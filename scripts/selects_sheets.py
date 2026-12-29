# Tiles one clip's sampled frames into labelled contact sheets for the selects tagging pass.
# Called by server/selects.ts with frames already grabbed one seek at a time (never a full decode).
# Usage: selects_sheets.py <out_prefix> <label> <t>=<frame.jpg> ...  → <out_prefix>-01.jpg, -02.jpg …
import sys
from PIL import Image, ImageDraw

COLS, ROWS, W = 6, 4, 300
prefix, label, pairs = sys.argv[1], sys.argv[2], [a.split("=", 1) for a in sys.argv[3:]]
per = COLS * ROWS
out = []
for page in range(0, len(pairs), per):
    chunk = pairs[page:page + per]
    tiles = []
    for t, f in chunk:
        try:
            im = Image.open(f).convert("RGB")
            im = im.resize((W, round(im.height * W / im.width)))
        except OSError:
            im = Image.new("RGB", (W, W * 9 // 16), "gray")
        d = ImageDraw.Draw(im)
        text = f"{label} {float(t):.1f}s"
        d.rectangle((0, 0, 7 * len(text) + 8, 16), fill="black")
        d.text((4, 3), text, fill="white")
        tiles.append(im)
    th = max(t.height for t in tiles)
    rows = (len(tiles) + COLS - 1) // COLS
    sheet = Image.new("RGB", (COLS * (W + 4), rows * (th + 4)), (24, 24, 24))
    for i, im in enumerate(tiles):
        sheet.paste(im, ((i % COLS) * (W + 4), (i // COLS) * (th + 4)))
    name = f"{prefix}-{page // per + 1:02d}.jpg"
    sheet.save(name, quality=80)
    out.append(name)
print("\n".join(out))
