#!/usr/bin/env python3
"""Work pile reel: one photo (or clip) of you; your work images get dealt in fast, then slowing, into a pile that sits behind
you (you're cut out of the background), big text on top, then the pile clears card by card.
Based on @merccimakes's "this is my work" reel. The cut-out model (silueta, ~44 MB) downloads on first use.
Run: python pile.py --subject me.jpg --media work1.png work2.jpg ... --out reel.mp4 [--text "THIS IS MY WORK"]"""
import argparse, json, os, random, shutil, subprocess, sys, tempfile, urllib.request
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from yip import (ASPECTS, IMG_EXT, Detector, Encoder, Item, add_common_args, beat_clock, check_song, contain, font,
                 render_versions, video_starts)

MODEL = os.path.expanduser("~/.year-in-pictures/silueta.onnx")
MODEL_URL = "https://github.com/danielgatis/rembg/releases/download/v0.0.0/silueta.onnx"
HEAVY = [("/System/Library/Fonts/HelveticaNeue.ttc", 1), ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 0),
         ("C:/Windows/Fonts/arialbd.ttf", 0)]


class Cutout:
    """Soft person/subject mask (0..255) from the silueta U2-Net model via onnxruntime."""
    def __init__(self):
        try:
            import onnxruntime as ort
        except ImportError:
            sys.exit("the cut-out needs onnxruntime: run setup.sh again (it installs it)")
        if not os.path.exists(MODEL):
            print("downloading the cut-out model (~44 MB, once)...", file=sys.stderr)
            urllib.request.urlretrieve(MODEL_URL, MODEL + ".part"); os.replace(MODEL + ".part", MODEL)
        self.s = ort.InferenceSession(MODEL, providers=["CPUExecutionProvider"])
        self.name = self.s.get_inputs()[0].name

    def mask(self, img):
        x = np.asarray(img.convert("RGB").resize((320, 320), Image.LANCZOS), dtype=np.float32) / 255.0
        x = (x - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
        out = self.s.run(None, {self.name: x.transpose(2, 0, 1)[None].astype(np.float32)})[0][0, 0]
        out = (out - out.min()) / (out.max() - out.min() + 1e-6)
        m = Image.fromarray((np.clip((out - 0.35) / 0.3, 0, 1) * 255).astype(np.uint8)).resize(img.size, Image.LANCZOS)
        return m.filter(ImageFilter.GaussianBlur(1.2))


def heavy(size):
    for f, i in HEAVY:
        if os.path.exists(f):
            try: return ImageFont.truetype(f, size, index=i)
            except OSError: pass
    return font(size)


def load_still(p, start):
    if os.path.splitext(p)[1].lower() in IMG_EXT: return ImageOps.exif_transpose(Image.open(p)).convert("RGB")
    tmp = tempfile.mktemp(suffix=".jpg")
    subprocess.run(["ffmpeg", "-v", "error", "-ss", str(start), "-i", p, "-frames:v", "1", "-y", tmp], check=True)
    im = Image.open(tmp).convert("RGB"); os.remove(tmp); return im


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--subject", required=True, help="photo or clip of you; you stay in front of the pile")
    ap.add_argument("--media", nargs="+", required=True, help="work images (videos use one frame), dealt in order")
    add_common_args(ap, aspect="9:16")
    ap.add_argument("--text", default="THIS IS MY WORK", help="one word per line; '' for none")
    ap.add_argument("--text-color", default="#dcff5c")
    ap.add_argument("--front-after", type=float, default=0.55,
                    help="share of cards that tuck behind you; later ones land on top of you (0 = all on top)")
    ap.add_argument("--behind", type=int, default=-1, help="how many words sit behind you (the rest in front); -1 = half")
    ap.add_argument("--card-gap", type=float, default=0.09, help="seconds between cards while they come in fast")
    ap.add_argument("--tail", type=float, default=1.0, help="seconds on you alone after the last card leaves")
    ap.add_argument("--card-size", type=float, default=0.32, help="average card width as a fraction of the frame")
    ap.add_argument("--pad", type=float, default=0.1, help="cards stay inside this margin from every edge (fraction of the frame)")
    ap.add_argument("--versions", type=int, default=1); ap.add_argument("--seed", type=int, default=1)
    a = ap.parse_args()
    if a.versions > 1: return render_versions(a, __file__)
    W, H = ASPECTS[a.aspect]; fps = a.fps; rng = random.Random(a.seed)
    n = len(a.media)
    beat, phase = beat_clock(a, n * 0.25 + 4)
    g = a.card_gap
    # measured on the original: ~70% of cards land every 0.09 s, then gaps stretch to ~3x;
    # the clear-out starts at once, fast for ~40%, then slows to ~6x so the last cards trail off
    def gaps(fast, grow, power):
        k = fast * (n - 1)
        return [g * (1 + grow * max(0.0, (i - k) / max(1e-6, n - 1 - k)) ** power) for i in range(n)]
    t_in = list(np.cumsum([phase] + gaps(0.7, 2.3, 1.0)[:-1]))
    t_out = list(np.cumsum([t_in[-1] + 1.5 * g] + gaps(0.4, 5.0, 1.5)[:-1]))  # first in, first out
    total = t_out[-1] + a.tail
    check_song(a, total)
    print(json.dumps({"pile_full_at": round(t_in[-1], 2), "last_card_out": round(t_out[-1], 2), "total_seconds": round(total, 2),
                      "cards": [os.path.basename(p) for p in a.media]}, indent=1))
    if a.plan_only: return

    tmp = tempfile.mkdtemp(prefix="pile-")
    try:
        det, starts, cut = Detector(), video_starts(a), Cutout()
        subj = Item(a.subject, W, H, fps, tmp, starts.get(a.subject, 0.0)); subj.prepare(total + 0.5, det)
        masks = {}
        def subject(i):
            i = 0 if subj.still is not None else min(i, subj.n - 1)
            if i not in masks: masks[i] = cut.mask(subj.frame(i))
            return subj.frame(i), masks[i]
        # cards land around the middle, bigger ones further out, so the pile frames the subject
        k_front = round(a.front_after * n)
        body = subject(0)[1].point(lambda v: 255 if v > 128 else 0).getbbox()  # your outline's box
        cards = []
        for i, p in enumerate(a.media):
            im = load_still(p, starts.get(p, 0.0))
            px, py = W * a.pad, H * a.pad  # every card sits wholly inside the padded zone
            w = min(W * a.card_size * rng.uniform(0.75, 1.3), W - 2 * px)
            front = i >= k_front and body
            if front:  # cards on top of you land beside you: sized to the room there, overlapping only your edge
                side = -1 if (i - k_front) % 2 == 0 else 1
                room = (body[0] - px) if side < 0 else (W - px - body[2])
                w = max(W * 0.12, min(w, room / 0.75))
            c = contain(im, round(w), round(min(H * 0.42, H - 2 * py)))
            cx = W * (0.5 + rng.uniform(-0.22, 0.22)); cy = H * (0.2 + 0.55 * (i / max(1, n - 1)) + rng.uniform(-0.06, 0.06))
            if front:
                cx = (body[0] if side < 0 else body[2]) + side * c.width * rng.uniform(0.25, 0.4)
            cx = min(max(cx, px + c.width / 2), W - px - c.width / 2)
            cy = min(max(cy, py + c.height / 2), H - py - c.height / 2)
            cards.append((c, round(cx - c.width / 2), round(cy - c.height / 2)))
        words = a.text.split()
        # as the original: the first words ("THIS IS") behind you, the rest ("MY WORK") in front
        nb = len(words) // 2 if a.behind < 0 else min(a.behind, len(words))
        back, front = (Image.new("RGBA", (W, H), (0, 0, 0, 0)) for _ in range(2))
        if words:
            f = heavy(round(W * 0.16))
            col = tuple(int(a.text_color.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4))
            ys = np.linspace(0.3, 0.7, len(words)) if len(words) > 1 else [0.5]
            for k, (wd, y) in enumerate(zip(words, ys)):
                ImageDraw.Draw(back if k < nb else front).text((W * 0.5, H * y), wd, font=f, fill=col + (255,), anchor="mm")
        enc = Encoder(W, H, fps, tmp)
        for fi in range(int(round(total * fps))):
            t = fi / fps
            bg, m = subject(fi)
            frame = bg.copy()
            # the first cards tuck behind you, the later ones land on you
            for i, (c, x, y) in enumerate(cards[:k_front]):
                if t_in[i] <= t < t_out[i]: frame.paste(c, (x, y))
            frame.paste(back, (0, 0), back)
            frame.paste(bg, (0, 0), m)  # you, cut out, over the early cards and the back words
            for i, (c, x, y) in enumerate(cards[k_front:], k_front):
                if t_in[i] <= t < t_out[i]: frame.paste(c, (x, y))
            frame.paste(front, (0, 0), front)
            enc.write(frame)
            if subj.still is None and fi in masks and fi > 2: masks.pop(fi - 2, None)
        enc.finish(a, total)
        from ledger import log_render; log_render([a.subject] + a.media, 'work pile', a.out, a.song, a.song_start)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
