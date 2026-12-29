#!/usr/bin/env python3
"""Keyhole reel: a fixed window in the middle of the frame shows the next shot; on the beat that shot fills the
frame and the window moves on to the one after. Based on @filmsupply's "go through the keyhole" reel.
Run: python keyhole.py --media a.mp4 b.mp4 ... --out reel.mp4 [--song s.m4a] [--layout stacked] [--order color]"""
import argparse, json, os, shutil, sys, tempfile
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from yip import (ASPECTS, IMG_EXT, Detector, Encoder, Item, add_common_args, beat_clock, check_song, render_versions,
                 video_starts)


def colour_order(paths, items):
    """Greedy chain from the first shot: each next shot is the closest in average colour, so cuts feel matched."""
    def sig(it):
        return np.asarray(it.frame(0).resize((16, 16)), dtype=np.float32).reshape(-1, 3).mean(0)
    sigs = [sig(it) for it in items]
    order, left = [0], set(range(1, len(items)))
    while left:
        j = min(left, key=lambda i: float(np.linalg.norm(sigs[i] - sigs[order[-1]])))
        order.append(j); left.remove(j)
    return order


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--media", nargs="+", required=True, help="video clips only: the window needs motion")
    add_common_args(ap, aspect="1:1")  # the reference is square
    ap.add_argument("--layout", choices=["single", "stacked"], default="stacked",
                    help="stacked = two strips; the bottom one swaps which shot is outside and which is in the window")
    ap.add_argument("--window", type=float, default=0.36, help="window width as a fraction of the frame")
    ap.add_argument("--seconds-per-shot", type=float, default=1.5, help="target; snapped to whole beats")
    ap.add_argument("--length", type=float, help="target length in seconds; sets the pace")
    ap.add_argument("--order", choices=["given", "color"], default="given")
    ap.add_argument("--loop", action="store_true", help="end on the first shot so it loops")
    ap.add_argument("--versions", type=int, default=1); ap.add_argument("--seed", type=int, default=1)
    a = ap.parse_args()
    stills = [p for p in a.media if os.path.splitext(p)[1].lower() in IMG_EXT]
    if stills: sys.exit("keyhole is video only (the original is all moving footage); drop: " + ", ".join(map(os.path.basename, stills)))
    if a.versions > 1: return render_versions(a, __file__)
    W, H = ASPECTS[a.aspect]; fps = a.fps
    SW, SH = (W, H // 2) if a.layout == "stacked" else (W, H)  # one strip
    ww = round(SW * a.window / 2) * 2; wh = round(ww * SH / SW / 2) * 2
    wx, wy = (SW - ww) // 2, (SH - wh) // 2

    tmp = tempfile.mkdtemp(prefix="keyhole-")
    try:
        det, starts = Detector(), video_starts(a)
        paths = list(a.media)
        items = [Item(p, SW, SH, fps, tmp, starts.get(p, 0.0)) for p in paths]
        N0 = len(items)
        if N0 < 2: sys.exit("need at least 2 photos or videos")
        beat, phase = beat_clock(a, a.length or N0 * a.seconds_per_shot)
        target = a.length / N0 if a.length else a.seconds_per_shot
        per = max(1, round(target / beat)) * beat
        if a.order == "color":
            for it in items: it.prepare(per * 2 + 1, det)
            o = colour_order(paths, items); paths = [paths[i] for i in o]; items = [items[i] for i in o]
        if a.loop: paths.append(paths[0]); items.append(Item(paths[0], SW, SH, fps, tmp, starts.get(paths[0], 0.0)))
        N = len(items)
        # shot k fills the frame from L[k]; it shows in the window from L[k-1]
        L = [0.0] + [phase + per * i for i in range(1, N)]
        while L[1] < 0.6 * per: L = [0.0] + [x + per for x in L[1:]]
        total = L[-1] + (0.05 if a.loop else per)
        check_song(a, total)
        appear = [L[k - 1] if k else 0.0 for k in range(N)]
        print(json.dumps({"seconds_per_shot": round(per, 3), "total_seconds": round(total, 2),
                          "order": [os.path.basename(p) for p in paths],
                          "cuts_at": [round(x, 2) for x in L]}, indent=1))
        if a.plan_only: return
        for k, it in enumerate(items):
            if it.n == 1 and it.still is None and it.frames_dir is None:
                it.prepare((L[k + 1] if k + 1 < N else total) - appear[k] + per, det)

        enc = Encoder(W, H, fps, tmp)
        def shot(j, t, small=False):
            im = items[j].frame(int(round((t - appear[j]) * fps)))
            return im.resize((ww, wh), Image.BICUBIC) if small else im
        def strip(outer, inner, t):
            s = shot(outer, t).copy()
            if inner is not None: s.paste(shot(inner, t, True), (wx, wy))
            return s
        for f in range(int(round(total * fps))):
            t = f / fps
            k = max(i for i in range(N) if L[i] <= t)
            nxt = k + 1 if k + 1 < N else None
            if a.layout == "single":
                enc.write(strip(k, nxt, t))
            else:
                c = Image.new("RGB", (W, H))
                c.paste(strip(k, nxt, t), (0, 0))
                c.paste(strip(nxt if nxt is not None else k, k if nxt is not None else None, t), (0, H // 2))
                enc.write(c)
            for j in range(k - 1): items[j].release()
        enc.finish(a, total)
        from ledger import log_render; log_render(a.media, 'keyhole', a.out, a.song, a.song_start)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
