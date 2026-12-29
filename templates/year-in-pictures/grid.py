#!/usr/bin/env python3
"""Six-slot year grid: a paper page with six labelled slots (jan-feb ... nov-dec). Each slot plays a fast burst of
photos (one every 2 frames), each smaller than the last, shrinking from full width into the slot; the burst ends on its
first photo, which stays. Template by @dashatorohova. Photos sort into slots by date taken (or order, see --split).
Run: python grid.py --media photos... --out reel.mp4 [--song s.m4a] [--header-center 2026]"""
import argparse, datetime, json, os, random, shutil, subprocess, sys, tempfile
from PIL import Image, ImageDraw, ImageFont, ImageOps
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from yip import (ASPECTS, IMG_EXT, Encoder, add_common_args, beat_clock, check_song, contain, cover_crop, ease, font,
                 video_starts)

MONO = ["/System/Library/Fonts/Menlo.ttc", "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",  # nearest to the original's Plex Mono
        "C:/Windows/Fonts/consola.ttf"]
LABELS = ["january - february", "march - april", "may - june", "july - august", "september - october",
          "november - december"]
CAPTIONS = ["jan - feb", "mar - apr", "may - june", "july - aug", "sept - oct", "nov - dec"]
PAPER, INK = (239, 236, 229), (38, 34, 27)  # sampled from the original


def mono(size):
    for f in MONO:
        if os.path.exists(f): return ImageFont.truetype(f, size)
    return font(size)


def taken(path):
    """When a photo or video was taken: EXIF DateTimeOriginal, the video's creation_time, else the file date."""
    try:
        if os.path.splitext(path)[1].lower() in IMG_EXT:
            ex = Image.open(path).getexif()
            v = ex.get_ifd(0x8769).get(36867) or ex.get(306)
            if v: return datetime.datetime.strptime(str(v)[:19], "%Y:%m:%d %H:%M:%S")
        else:
            r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format_tags=creation_time", "-of", "csv=p=0",
                                path], capture_output=True, text=True).stdout.strip()
            if r: return datetime.datetime.fromisoformat(r[:19])
    except Exception:
        pass
    return datetime.datetime.fromtimestamp(os.path.getmtime(path))


def load(path, start):
    if os.path.splitext(path)[1].lower() in IMG_EXT:
        return ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    tmp = tempfile.mktemp(suffix=".jpg")
    subprocess.run(["ffmpeg", "-v", "error", "-ss", str(start), "-i", path, "-frames:v", "1", "-y", tmp], check=True)
    im = Image.open(tmp).convert("RGB"); os.remove(tmp); return im


def buckets(paths, n, split):
    """Split into n slots. date: by month of the year (6 slots = two months each); order: evenly in given order."""
    dated = sorted(paths, key=lambda p: (taken(p), p)) if split != "order" else list(paths)
    if split != "order":
        months = [taken(p).month for p in dated]
        by = [[p for p, m in zip(dated, months) if (m - 1) * n // 12 == i] for i in range(n)]
        if all(by): return by, "date"
        if split == "date": sys.exit("some slots have no photos from those months; add photos or use --split order")
        print("note: the photos don't cover every slot's months, so they are split evenly in date order", file=sys.stderr)
    k = len(dated)
    return [dated[i * k // n:(i + 1) * k // n] for i in range(n)], "order"


def pick(group, m):
    if len(group) <= m: return group
    return [group[round(i * (len(group) - 1) / (m - 1))] for i in range(m)] if m > 1 else [group[-1]]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--media", nargs="+", required=True, help="photos (videos use one frame)")
    add_common_args(ap, aspect="9:16")
    ap.add_argument("--split", choices=["auto", "date", "order"], default="auto")
    ap.add_argument("--per-slot", type=int, default=15, help="most photos in one slot's burst (the reference uses ~15)")
    ap.add_argument("--step-frames", type=int, default=2, help="frames each burst photo shows")
    ap.add_argument("--slot-beats", type=float, default=0, help="beats per slot; 0 = fit the burst plus a short pause")
    ap.add_argument("--final-hold", type=float, default=2.0)
    ap.add_argument("--header-left", default="how things have changed")
    ap.add_argument("--header-center", default=str(datetime.date.today().year))
    ap.add_argument("--header-right", default="like crazy")
    ap.add_argument("--labels", default="|".join(LABELS), help="6 slot labels separated by |")
    ap.add_argument("--captions", default="|".join(CAPTIONS), help="6 flash captions separated by |")
    ap.add_argument("--seed", type=int, default=1)
    a = ap.parse_args()
    W, H = ASPECTS[a.aspect]; fps = a.fps; rng = random.Random(a.seed)
    labels, caps = a.labels.split("|"), a.captions.split("|")
    if len(labels) != 6 or len(caps) != 6: sys.exit("--labels and --captions need 6 entries each, separated by |")
    groups, how = buckets(a.media, 6, a.split)
    groups = [pick(g, a.per_slot) for g in groups]
    if not all(groups): sys.exit("need at least 6 photos (one per slot)")

    # page geometry as fractions of the frame, measured from the original
    sw = round(W * 0.40); sh = round(sw * 0.75)
    slots = [(round(W * (0.07 if i % 2 == 0 else 0.53)), round(H * (0.22 + 0.25 * (i // 2))) if H > W * 1.5
              else round(H * (0.17 + 0.28 * (i // 2)))) for i in range(6)]
    step = a.step_frames / fps
    beat, phase = beat_clock(a, sum(len(g) * step + 0.4 for g in groups) + a.final_hold)
    slot_len = a.slot_beats * beat if a.slot_beats else beat * max(1, round((max(len(g) for g in groups) * step + 0.35) / beat))
    t0 = phase if phase > 0.1 else 0.0
    bursts = [(t0 + i * slot_len, g) for i, g in enumerate(groups)]  # the burst starts on a beat, then holds
    total = t0 + 6 * slot_len + a.final_hold
    check_song(a, total)
    print(json.dumps({"split": how, "seconds_per_slot": round(slot_len, 3), "total_seconds": round(total, 2),
                      "slots": [{"label": labels[i], "photos": [os.path.basename(p) for p in g]}
                                for i, g in enumerate(groups)]}, indent=1))
    if a.plan_only: return

    starts = video_starts(a)
    page = Image.new("RGB", (W, H), PAPER); d = ImageDraw.Draw(page)
    f_s, f_m = mono(round(W * 0.022)), mono(round(W * 0.026))
    d.text((W * 0.07, H * 0.125), a.header_left, font=f_m, fill=INK, anchor="lm")
    d.text((W * 0.47, H * 0.15), a.header_center, font=f_s, fill=INK, anchor="mm")
    d.text((W * 0.93, H * 0.135), a.header_right, font=f_m, fill=INK, anchor="rm")
    for i, (x, y) in enumerate(slots): d.text((x, y - W * 0.022), labels[i], font=f_s, fill=INK, anchor="lm")
    cap_font = font(round(W * 0.06))

    def rect(i, u):
        """Photo box u of the way (0..1) from the full-width start box to slot i."""
        x1, y1 = slots[i]; cy0, cy1 = H * 0.5, y1 + sh / 2
        w = W + (sw - W) * u; h = w * sh / sw; cy = cy0 + (cy1 - cy0) * u
        x = x1 * u if i % 2 == 0 else (W - w) + (x1 + sw - W) * u  # left slots grow from the left edge, right from the right
        return round(x), round(cy - h / 2), max(1, round(w)), max(1, round(h))

    seq = []  # (slot, start, end, image, box, caption?)
    for i, (s, g) in enumerate(bursts):
        order = g + [g[0]] if len(g) > 1 else g
        n = len(order)
        for j, p in enumerate(order):
            u = ease(j / (n - 1)) if n > 1 else 1.0
            x, y, w, h = rect(i, u)
            im = cover_crop(load(p, starts.get(p, 0.0)), w, h)
            last = j == n - 1
            start = 0.0 if i == 0 and j == 0 else s + j * step  # open on a photo, not a blank page
            seq.append((i, start, s + slot_len if last else s + (j + 1) * step, im, (x, y), not last))

    tmp = tempfile.mkdtemp(prefix="grid-")
    try:
        enc = Encoder(W, H, fps, tmp)
        filled = page.copy(); done = set()
        for f in range(int(round(total * fps))):
            t = f / fps
            for k, (i, s0, s1, im, xy, cap) in enumerate(seq):  # settled photos join the page
                if not cap and t >= s1 and k not in done: filled.paste(im, xy); done.add(k)
            frame = filled.copy()
            live = [e for e in seq if e[1] <= t < e[2]]
            for i, s0, s1, im, (x, y), cap in live[-1:]:
                frame.paste(im, (x, y))
                if cap:
                    d2 = ImageDraw.Draw(frame); cx, cy = x + im.width / 2, y + im.height / 2
                    fz = cap_font if im.width > W * 0.6 else font(max(14, round(W * 0.06 * im.width / W * 1.4)))
                    d2.text((cx, cy), caps[i], font=fz, fill=(255, 255, 255), anchor="mm", stroke_width=1,
                            stroke_fill=(0, 0, 0))
            enc.write(frame)
        enc.finish(a, total)
        from ledger import log_render; log_render(a.media, 'year grid', a.out, a.song, a.song_start)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
