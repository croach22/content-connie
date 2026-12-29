#!/usr/bin/env python3
"""Cross-cut reel: two (or more) clips of the same moment shot differently, cut back and forth on the beat. Every
clip keeps running while it's off screen, so each return is further along (walking toward you in one, running away
in the other). Based on @ryangolson.rec's "running away while getting closer".
Run: python crosscut.py --media toward.mp4 away.mp4 --out reel.mp4 [--song s.m4a] [--picture 16:9]"""
import argparse, json, os, shutil, sys, tempfile
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from yip import ASPECTS, Detector, Encoder, Item, add_common_args, beat_clock, check_song, probe_duration, video_starts


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--media", nargs="+", required=True, help="2+ clips, cut in this rotation")
    add_common_args(ap, aspect="9:16")
    ap.add_argument("--picture", choices=["full", "16:9", "4:3"], default="16:9",
                    help="letterbox a wide picture inside the frame (Ryan's is 16:9 inside 9:16)")
    ap.add_argument("--cut-beats", type=float, default=1, help="beats per cut")
    ap.add_argument("--length", type=float, default=7.0, help="seconds")
    a = ap.parse_args()
    W, H = ASPECTS[a.aspect]; fps = a.fps
    if len(a.media) < 2: sys.exit("need at least 2 clips")
    PW, PH = (W, H) if a.picture == "full" else (W, round(W * (9 / 16 if a.picture == "16:9" else 3 / 4) / 2) * 2)
    starts = video_starts(a)
    for p in a.media:
        room = probe_duration(p) - starts.get(p, 0.0)
        if room and room < a.length: sys.exit(f"{os.path.basename(p)} has only {room:.1f}s after its in-point")
    beat, phase = beat_clock(a, a.length)
    cut = max(0.2, a.cut_beats * beat)
    cuts = [0.0] + [phase + cut * i for i in range(1, 1000) if phase + cut * i < a.length]
    total = a.length; check_song(a, total)
    seq = [(round(c, 2), os.path.basename(a.media[i % len(a.media)])) for i, c in enumerate(cuts)]
    print(json.dumps({"cut_seconds": round(cut, 3), "total_seconds": total, "cuts": seq}, indent=1))
    if a.plan_only: return
    tmp = tempfile.mkdtemp(prefix="crosscut-")
    try:
        det = Detector()
        items = [Item(p, PW, PH, fps, tmp, starts.get(p, 0.0)) for p in a.media]
        for it in items: it.prepare(total + 0.5, det)
        enc = Encoder(W, H, fps, tmp)
        for f in range(int(round(total * fps))):
            t = f / fps
            k = max(i for i, c in enumerate(cuts) if c <= t) % len(items)
            pic = items[k].frame(f)  # shared clock: every clip is at the same moment of its own take
            if (PW, PH) == (W, H): enc.write(pic)
            else:
                c = Image.new("RGB", (W, H)); c.paste(pic, (0, (H - PH) // 2)); enc.write(c)
        enc.finish(a, total)
        from ledger import log_render; log_render(a.media, 'cross-cut', a.out, a.song, a.song_start)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
