#!/usr/bin/env python3
"""Zoom-out reel with a title card: the first photo, a colour flash, the photo tiled 3x3 with the title typing in
letter by letter on flashing colour blocks; then each shot pulls back to become a small inset in the next one.
Based on @carsonsummitts's reel. Insets dodge faces and people in the shot they sit in.
Run: python zoomout.py --media a.jpg b.jpg ... --out reel.mp4 [--title "WHATS UP ★"] [--song s.m4a] [--loop]"""
import numpy as np
import argparse, math, json, os, shutil, sys, tempfile
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from yip import (ASPECTS, Detector, Encoder, Item, add_common_args, beat_clock, check_song, ease, font, paste_scaled,
                 place_inset, render_versions, video_starts)

BOLD = ["/System/Library/Fonts/Supplemental/Arial Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "C:/Windows/Fonts/arialbd.ttf"]
SYMBOL = ["/System/Library/Fonts/Supplemental/Arial Unicode.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
          "C:/Windows/Fonts/seguisym.ttf"]
PALETTE = [(198, 255, 61), (31, 91, 255), (255, 47, 168)]  # lime, blue, magenta
FLASH = (31, 91, 255)


def ttf(paths, size):
    for f in paths:
        if os.path.exists(f): return ImageFont.truetype(f, size)
    return font(size)


# share of the pull-back done vs share of the shot's time, measured step by step on the original
PULL_U, PULL_DONE = [0, .125, .25, .375, .5, .625, .75, .875, 1], [0, .14, .30, .51, .71, .84, .95, .99, 1]


class Card:
    """The title-card intro, drawn frame by frame from the first photo."""
    def __init__(self, photo, title, W, H):
        self.W, self.H = W, H
        self.photo = photo
        self.tiled = {}  # n x n repeats; the grid steps 3x3 -> 2x2 -> 1 as the word flashes, as the original
        for n in (3, 2, 1):
            tile, g = photo.resize((W // n, H // n), Image.LANCZOS), Image.new("RGB", (W, H))
            for r in range(n):
                for c in range(n): g.paste(tile, (c * (W // n), r * (H // n)))
            self.tiled[n] = g
        # one glyph per tile, a word never split across rows ("WHA / TS / UP★", as the original)
        self.cells, cell = [], 0
        for w in title.split():
            w = [ch for ch in w if ch.isalnum() or not ch.isascii()]
            if cell % 3 and len(w) > 3 - cell % 3 and len(w) <= 3: cell += 3 - cell % 3
            for ch in w:
                if cell < 9: self.cells.append((cell, ch)); cell += 1
        sz = round(min(H / 3 * 0.62, W / 3 * 0.7))  # caps a bit under half a tile tall, as the original
        self.fonts = (ttf(BOLD, sz), ttf(SYMBOL, sz))
        # frame timings measured on the original (30 fps): photo 5, blue flash 5, bare tiles 8, a lime letter every
        # 1.75 frames, then blue 3, magenta 4, lime 4, blue 4, landing on magenta
        f = 1 / 30
        self.t_flash, self.t_tile, self.t_letters, self.gap = 5 * f, 10 * f, 18 * f, 1.75 * f
        self.t_typed = self.t_letters + self.gap * len(self.cells)
        self.steps = [t * f for t in (3, 7, 11, 15)]  # step ends after t_typed: blue, magenta, lime, blue
        self.length = self.t_typed + 16 * f + f

    def frame(self, t):
        if t < self.t_flash: return self.photo
        if t < self.t_tile: return Image.new("RGB", (self.W, self.H), FLASH)
        shown = min(len(self.cells), int((t - self.t_letters) / self.gap + 1e-6) + 1) if t >= self.t_letters else 0
        lime, blue, magenta = PALETTE
        k = sum(t - self.t_typed >= e for e in self.steps) if t >= self.t_typed else -1
        img = self.tiled[3 if k < 2 else 2 if k < 4 else 1].copy(); d = ImageDraw.Draw(img)
        ink = lime if k < 0 else [blue, magenta, lime, blue, magenta][min(k, 4)]  # plain coloured text, no blocks
        cw, chh = self.W // 3, self.H // 3
        for cell, ch in self.cells[:shown]:
            x, y = (cell % 3) * cw, (cell // 3) * chh
            f = self.fonts[0] if ch.isascii() else self.fonts[1]
            d.text((x + cw / 2, y + chh / 2), ch, font=f, fill=ink, anchor="mm")
        return img


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--media", nargs="+", required=True, help="photos/videos; the first one opens the title card")
    add_common_args(ap, aspect="4:3", frame="9:16")  # the reference: a 4:3 picture in a 9:16 post
    ap.add_argument("--title", default="WHATS UP ★", help="up to 9 letters/symbols, one per tile; '' = no card")
    ap.add_argument("--seconds-per-item", type=float, default=1.5, help="target; snapped to whole beats")
    ap.add_argument("--zoom-share", type=float, default=1.0, help="part of each shot spent pulling back")
    ap.add_argument("--step", type=float, default=0.188, help="zoom moves in held steps about this long (s); 0 = smooth")
    ap.add_argument("--inset", type=float, default=0.16, help="inset width as a fraction of the frame")
    ap.add_argument("--length", type=float); ap.add_argument("--loop", action="store_true")
    ap.add_argument("--final-hold", type=float, default=1.5)
    ap.add_argument("--versions", type=int, default=1); ap.add_argument("--seed", type=int, default=1)
    a = ap.parse_args()
    if a.versions > 1: return render_versions(a, __file__)
    W, H = ASPECTS[a.aspect]; fps = a.fps; s = a.inset
    media = list(a.media) + ([a.media[0]] if a.loop else [])
    if len(media) < 2: sys.exit("need at least 2 photos or videos")

    tmp = tempfile.mkdtemp(prefix="zoomout-")
    try:
        det, starts = Detector(), video_starts(a)
        items = [Item(p, W, H, fps, tmp, starts.get(p, 0.0)) for p in media]
        items[0].prepare(6, det)
        beat, phase = beat_clock(a, a.length or len(media) * a.seconds_per_item + 6)
        card = Card(items[0].frame(0), a.title, W, H) if a.title.strip() else None
        cs = 0.0  # card start; the blue flash lands on a beat, 5 frames in as in the original
        if card:
            if a.song and a.beat_offset is None:  # trim the song's lead-in so its first beat hits the flash
                a.song_start += (phase - card.t_flash) % beat; phase = card.t_flash
            cs = max(0.0, phase - card.t_flash)
        t0 = cs + card.t_flash + math.ceil((card.length - card.t_flash) / beat - 0.05) * beat if card else phase  # chain starts on a beat
        chain = items if card is None else [None] + items[1:]  # None = the card's last frame
        N = len(chain)
        target = (a.length - t0 - a.final_hold) / (N - 1) if a.length else a.seconds_per_item
        per = max(1, round(target / beat)) * beat
        L = [t0 + per * k for k in range(N)]  # chain item k fills the frame at L[k]
        total = L[-1] + (0.05 if a.loop else a.final_hold)
        check_song(a, total)
        card_still = card.frame(card.length - 1e-3) if card else None
        def still(k): return card_still if chain[k] is None else None
        # item k+1 first shows when shot k starts pulling back
        appear = [0.0] + [L[k] - a.zoom_share * per for k in range(1, N)]
        place = []
        for k in range(1, N):
            it = chain[k]
            if it.frames_dir is None and it.still is None: it.prepare(total - appear[k] + 0.5, det)
            f0 = it.frame(0); avoid = det.boxes(f0)
            if it.is_video: avoid += det.boxes(it.frame(it.n // 2))
            place.append(place_inset(f0, s, avoid, W, H))  # where shot k-1 sits inside shot k
        print(json.dumps({"seconds_per_item": round(per, 3), "title_card_seconds": round(t0, 2),
                          "total_seconds": round(total, 2),
                          "items": [{"media": "title card" if chain[k] is None else os.path.basename(media[k]),
                                     "fills_frame_at": round(L[k], 2),
                                     "sits_in_next_at": [round(c, 2) for c in place[k]] if k < N - 1 else None}
                                    for k in range(N)]}, indent=1))
        if a.plan_only: return

        enc = Encoder(W, H, fps, tmp)
        def img(j, t):
            st = still(j)
            return st if st is not None else chain[j].frame(int(round((t - appear[j]) * fps)))
        for f in range(int(round(total * fps))):
            t = f / fps
            if card and t < t0:
                enc.write(card.frame(t - cs) if t >= cs else items[0].frame(0)); continue
            # measured on the original: the pull-back moves in held steps (~5.65 frames), big jumps first then
            # smaller ones (ease-out), never pausing between shots; steps are fitted so each shot starts on one
            n_st = max(1, round(per / a.step)) if a.step > 0 else 0
            tz = t if not n_st or t >= L[-1] else t0 + math.floor((t - t0) / (per / n_st) + 1e-6) * (per / n_st)
            k = max(i for i in range(N) if L[i] <= tz)
            canvas = Image.new("RGB", (W, H))
            if k + 1 < N:
                pull0 = L[k + 1] - a.zoom_share * per
                e = 1.0 if tz < pull0 else 1 - float(np.interp((tz - pull0) / (L[k + 1] - pull0), PULL_U, PULL_DONE))
                outer = k + 1
            else:
                e, outer = 0.0, k
            if outer == k:  # last shot: no pull-back left
                S, ox, oy = 1.0, 0.0, 0.0
            else:
                cx, cy = place[k]
                F = ((cx * W - s * W / 2) / (1 - s), (cy * H - s * H / 2) / (1 - s))
                S = s ** -e; ox, oy = F[0] * (1 - S), F[1] * (1 - S)
            paste_scaled(canvas, img(outer, t), S, ox, oy, W, H)
            j = outer
            while j - 1 >= 0 and S * s * W >= 4:  # nested: each earlier shot inside the one after it
                cx, cy = place[j - 1]
                ox, oy = ox + S * (cx * W - s * W / 2), oy + S * (cy * H - s * H / 2); S *= s
                paste_scaled(canvas, img(j - 1, t), S, ox, oy, W, H); j -= 1
            enc.write(canvas)
        enc.finish(a, total)
        from ledger import log_render; log_render(a.media, 'zoom out', a.out, a.song, a.song_start)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
