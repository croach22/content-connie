#!/usr/bin/env python3
"""Intro-then-montage reel: an intro clip plays first (with its own sound if you want), then it cuts on the beat
into your footage as a graded montage. Based on @keganhertz's NYC reel. The intro can be any clip you bring.
Run: python montage.py --intro intro.mp4 --intro-length 6 --media a.mp4 b.mp4 c.jpg ... --out reel.mp4
     [--song s.m4a --song-start 40] [--intro-sound] [--grade warm|teal|none] [--aspect 16:9]"""
import argparse, json, os, shutil, sys, tempfile
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from yip import (ASPECTS, Detector, Encoder, Item, add_common_args, beat_clock, check_song, ff, probe_duration,
                 render_versions, video_starts)

GRADES = {"warm": "eq=saturation=1.25:contrast=1.06,colorbalance=rs=.06:bs=-.06:rh=.05:bh=-.05",
          "teal": "colorbalance=rs=-.06:bs=.08:rh=.08:bh=-.06,eq=saturation=1.2:contrast=1.08"}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--intro", help="clip that opens the reel (optional)")
    ap.add_argument("--intro-length", type=float, default=5.0, help="seconds of the intro to use")
    ap.add_argument("--intro-sound", action="store_true", help="keep the intro's own audio; the song starts at the cut")
    ap.add_argument("--media", nargs="+", required=True, help="your footage, in order")
    add_common_args(ap, aspect="16:9")
    ap.add_argument("--cut-beats", default="2", help="beats per shot, or a repeating pattern like 2,1,1")
    ap.add_argument("--grade", choices=["warm", "teal", "none"], default="warm", help="look for the montage part")
    ap.add_argument("--length", type=float, help="total seconds (default: every shot once)")
    ap.add_argument("--versions", type=int, default=1); ap.add_argument("--seed", type=int, default=1)
    a = ap.parse_args()
    if a.versions > 1: return render_versions(a, __file__)
    W, H = ASPECTS[a.aspect]; fps = a.fps; starts = video_starts(a)
    Ti = a.intro_length if a.intro else 0.0
    pat = [float(x) for x in a.cut_beats.split(",")]
    beat, phase = beat_clock(a, (a.length or Ti + len(a.media) * 2 * 0.5) + 2)
    # first montage cut lands on a beat at or just after the intro's end
    if a.intro:
        n = max(0, round((Ti - phase) / beat)); Ti = phase + n * beat if phase + n * beat > 0.5 else Ti
    cuts, t, i = [], Ti, 0
    while i < len(a.media) and (a.length is None or t < a.length):
        cuts.append(t); t += pat[i % len(pat)] * beat; i += 1
    total = a.length or t
    check_song(a, total - (Ti if a.intro_sound else 0))
    plan = {"intro_seconds": round(Ti, 2), "total_seconds": round(total, 2),
            "shots": [{"media": os.path.basename(a.media[k]), "at": round(c, 2)} for k, c in enumerate(cuts)]}
    print(json.dumps(plan, indent=1))
    if a.plan_only: return

    tmp = tempfile.mkdtemp(prefix="montage-")
    try:
        det = Detector()
        intro = Item(a.intro, W, H, fps, tmp, starts.get(a.intro, 0.0)) if a.intro else None
        if intro: intro.prepare(Ti + 0.2, det)
        ends = cuts[1:] + [total]
        shots = [Item(a.media[k], W, H, fps, tmp, starts.get(a.media[k], 0.0)) for k in range(len(cuts))]
        for k, it in enumerate(shots): it.prepare(ends[k] - cuts[k] + 0.2, det)
        enc = Encoder(W, H, fps, tmp)
        for f in range(int(round(total * fps))):
            t = f / fps
            if t < Ti: enc.write(intro.frame(f)); continue
            k = max(j for j, c in enumerate(cuts) if c <= t)
            it = shots[k]; u = (t - cuts[k]) / max(1e-6, ends[k] - cuts[k])
            img = it.frame(int(round((t - cuts[k]) * fps)))
            if it.still is not None:  # photos get a slow push-in
                z = 1 + 0.06 * u; w, h = round(W / z), round(H / z)
                img = img.crop(((W - w) // 2, (H - h) // 2, (W - w) // 2 + w, (H - h) // 2 + h)).resize((W, H), Image.BICUBIC)
            enc.write(img)
            if k >= 1: shots[k - 1].release()
        vf = None
        if a.grade != "none":
            vf = ",".join(f"{flt}:enable='gte(t,{Ti:.3f})'" for flt in GRADES[a.grade].split(","))
        if a.intro_sound and a.intro:
            enc.p.stdin.close(); enc.p.wait()
            graded = os.path.join(tmp, "g.mp4")
            ff("-y", "-i", enc.path, *(["-vf", vf] if vf else []), "-c:v", "libx264", "-crf", "17", "-pix_fmt", "yuv420p", graded)
            src = [ "-ss", str(starts.get(a.intro, 0.0)), "-t", f"{Ti:.3f}", "-i", a.intro]
            if a.song:
                rest = total - Ti
                ff("-y", "-i", graded, *src, "-ss", str(a.song_start), "-t", f"{rest:.3f}", "-i", a.song, "-filter_complex",
                   f"[1:a]afade=t=out:st={max(0, Ti - 0.08):.3f}:d=0.08[i];[2:a]afade=t=out:st={max(0, rest - 0.6):.3f}:d=0.6[s];"
                   "[i][s]concat=n=2:v=0:a=1[a]", "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac",
                   "-b:a", "192k", "-movflags", "+faststart", a.out)
            else:
                ff("-y", "-i", graded, *src, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac",
                   "-movflags", "+faststart", a.out)
            print("wrote", a.out)
            from ledger import log_render; log_render(([a.intro] if a.intro else []) + a.media, "intro + montage", a.out, a.song, a.song_start)
        else:
            enc.finish(a, total, vf)
            from ledger import log_render; log_render(([a.intro] if a.intro else []) + a.media, 'intro + montage', a.out, a.song, a.song_start)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
