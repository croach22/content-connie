#!/usr/bin/env python3
"""Media ledger: one file in the person's folder that remembers every photo/clip (size, date taken, faces, sharpness,
colour) plus what Claude wrote about it (description, best moment, tags) and every reel made from it, so a later
run reads the ledger instead of looking at everything again. Files are only re-measured when they change.
Run: python ledger.py --folder ~/Pictures/2026             (scan; writes the ledger, the .md copy and a contact sheet)
     python ledger.py --folder DIR --set IMG_0042.JPG description="me at the finish" best_start=3.5 tags=race,finish
     python ledger.py --folder DIR --show                  (print the ledger as a table)"""
import argparse, datetime, json, os, subprocess, sys
from PIL import Image, ImageDraw, ImageOps
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from yip import IMG_EXT, Detector, font, probe_duration

NAME = "year-in-pictures-ledger.json"
VID_EXT = {".mp4", ".mov", ".m4v", ".avi", ".mkv", ".mts", ".webm"}
CLAUDE_FIELDS = ("description", "best_start", "tags", "notes")


def path_of(folder): return os.path.join(folder, NAME)


def load(folder):
    p = path_of(folder)
    if os.path.exists(p):
        with open(p) as f: return json.load(f)
    return {"about": "Written by the year-in-pictures skill. Claude reads this before choosing media, so it doesn't "
                     "have to look at every file again. Safe to delete; it will be rebuilt.", "files": {}, "renders": []}


def save(folder, led):
    with open(path_of(folder), "w") as f: json.dump(led, f, indent=1, ensure_ascii=False)
    rows = ["# Year in pictures ledger", "", "| # | File | Kind | Taken | Length | Faces | Sharp | Description | Best start | Tags |",
            "|---|---|---|---|---|---|---|---|---|---|"]
    for i, (n, e) in enumerate(sorted(led["files"].items()), 1):
        rows.append(f"| {i} | {n} | {e['kind']} | {e.get('taken', '')[:10]} | {e.get('seconds') or ''} | {e.get('faces', '')} | "
                    f"{e.get('sharpness', '')} | {e.get('description', '')} | {e.get('best_start', '')} | {', '.join(e.get('tags', []))} |")
    if led["renders"]:
        rows += ["", "## Reels made", ""] + [f"- {r['at'][:16]} · {r['template']} · {os.path.basename(r['out'])} · "
                                              f"{r.get('song') or 'silent'} · {len(r['media'])} items" for r in led["renders"]]
    with open(path_of(folder)[:-5] + ".md", "w") as f: f.write("\n".join(rows) + "\n")


def taken(path, kind):
    try:
        if kind == "photo":
            ex = Image.open(path).getexif(); v = ex.get_ifd(0x8769).get(36867) or ex.get(306)
            if v: return datetime.datetime.strptime(str(v)[:19], "%Y:%m:%d %H:%M:%S").isoformat()
        else:
            r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format_tags=creation_time", "-of", "csv=p=0", path],
                               capture_output=True, text=True).stdout.strip()
            if r: return r[:19]
    except Exception:
        pass
    return datetime.datetime.fromtimestamp(os.path.getmtime(path)).isoformat()[:19]


def still(path, kind, at=None):
    if kind == "photo": return ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    t = at if at is not None else probe_duration(path) / 2
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t:.2f}", "-i", path, "-frames:v", "1", "-vf", "scale=960:-2",
                          "-f", "image2pipe", "-vcodec", "mjpeg", "-"], capture_output=True).stdout
    import io
    return Image.open(io.BytesIO(raw)).convert("RGB")


def measure(path, kind, det):
    img = still(path, kind)
    e = {"kind": kind, "width": img.width, "height": img.height, "taken": taken(path, kind),
         "fingerprint": f"{os.path.getsize(path)}-{int(os.path.getmtime(path))}"}
    if kind == "video":
        e["seconds"] = round(probe_duration(path), 1)
        r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height",
                            "-of", "csv=p=0", path], capture_output=True, text=True).stdout.strip().split(",")
        if len(r) == 2: e["width"], e["height"] = int(r[0]), int(r[1])
    e["shape"] = "portrait" if img.height > img.width * 1.05 else "landscape" if img.width > img.height * 1.05 else "square"
    small = img.resize((64, 64))
    e["colour"] = "#%02x%02x%02x" % tuple(int(c) for c in small.resize((1, 1), Image.BOX).getpixel((0, 0)))
    det.heads = []; det.boxes(img); e["faces"] = len(det.heads)
    if det.cv2 is not None:
        g = det.cv2.cvtColor(__import__("numpy").asarray(img.resize((480, round(480 * img.height / img.width)))),
                             det.cv2.COLOR_RGB2GRAY)
        e["sharpness"] = round(float(det.cv2.Laplacian(g, det.cv2.CV_64F).var()))
    return e, img


def sheet(folder, led, thumbs):
    names = sorted(led["files"]); cols = 6; tw, th = 240, 180
    c = Image.new("RGB", (cols * tw, ((len(names) + cols - 1) // cols) * (th + 22)), "white"); d = ImageDraw.Draw(c)
    f = font(14)
    for i, n in enumerate(names):
        im = thumbs.get(n)
        if im is None:
            p = os.path.join(folder, n); im = still(p, led["files"][n]["kind"])
        im = im.copy(); im.thumbnail((tw - 6, th - 6))
        x, y = (i % cols) * tw, (i // cols) * (th + 22)
        c.paste(im, (x + 3, y + 3)); d.text((x + 4, y + th + 2), f"{i + 1}. {n[:26]}", fill="black", font=f)
    out = os.path.join(folder, "year-in-pictures-sheet.jpg"); c.save(out, quality=85); return out


def log_render(media, template, out, song=None, song_start=None):
    """Called by every template after a render: note the reel in the ledger of the folder its media came from."""
    folders = {os.path.dirname(os.path.abspath(m)) for m in media}
    for folder in folders:
        if not os.path.exists(path_of(folder)): continue
        led = load(folder)
        led["renders"].append({"at": datetime.datetime.now().isoformat()[:19], "template": template,
                               "out": os.path.abspath(out), "song": os.path.basename(song) if song else None,
                               "song_start": song_start, "media": [os.path.basename(m) for m in media]})
        save(folder, led)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--folder", required=True)
    ap.add_argument("--set", nargs="+", metavar=("FILE", "KEY=VALUE"), help="record what you saw in one file")
    ap.add_argument("--show", action="store_true")
    a = ap.parse_args()
    folder = os.path.abspath(os.path.expanduser(a.folder)); led = load(folder)
    if a.set:
        name, *pairs = a.set
        if name not in led["files"]: sys.exit(f"{name} is not in the ledger; scan the folder first")
        for kv in pairs:
            k, v = kv.split("=", 1)
            if k not in CLAUDE_FIELDS: sys.exit(f"can set only {', '.join(CLAUDE_FIELDS)}")
            led["files"][name][k] = [t.strip() for t in v.split(",") if t.strip()] if k == "tags" else \
                float(v) if k == "best_start" else v
        save(folder, led); print("saved", name); return
    if a.show:
        print(open(path_of(folder)[:-5] + ".md").read()); return
    det, thumbs, new = Detector(), {}, 0
    present = set()
    for n in sorted(os.listdir(folder)):
        ext = os.path.splitext(n)[1].lower(); p = os.path.join(folder, n)
        if n.startswith(".") or n.startswith("year-in-pictures") or not os.path.isfile(p): continue
        kind = "photo" if ext in IMG_EXT else "video" if ext in VID_EXT else None
        if not kind: continue
        present.add(n)
        old = led["files"].get(n)
        if old and old.get("fingerprint") == f"{os.path.getsize(p)}-{int(os.path.getmtime(p))}": continue
        try:
            e, img = measure(p, kind, det)
        except Exception as err:
            print(f"skipped {n}: {err}", file=sys.stderr); continue
        for k in CLAUDE_FIELDS:  # keep what Claude already wrote
            if old and k in old: e[k] = old[k]
        led["files"][n] = e; thumbs[n] = img; new += 1
    for gone in set(led["files"]) - present: del led["files"][gone]
    save(folder, led)
    sh = sheet(folder, led, thumbs) if led["files"] else None
    todo = sum(1 for e in led["files"].values() if not e.get("description"))
    print(json.dumps({"ledger": path_of(folder), "files": len(led["files"]), "measured_now": new,
                      "need_description": todo, "contact_sheet": sh}, indent=1))


if __name__ == "__main__":
    main()
