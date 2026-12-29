#!/usr/bin/env python3
"""Photo-in-photo zoom-in reel: each photo/video holds, then the camera dives into a small inset of the
next one until it fills the frame. Insets dodge faces, people and busy areas; landings fall on the song's beat.
Run: python yip.py --media a.jpg b.mp4 ... --out reel.mp4 [--song s.m4a --song-start 12.5] [--text sides|center|none]"""
import argparse, json, math, os, random, shutil, subprocess, sys, tempfile
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps
try:
    import pillow_heif; pillow_heif.register_heif_opener()  # iPhone .HEIC photos
except ImportError:
    pass

ASPECTS = {"4:3": (1440, 1080), "9:16": (1080, 1920), "1:1": (1080, 1080), "4:5": (1080, 1350), "16:9": (1920, 1080)}
IMG_EXT = {".jpg", ".jpeg", ".png", ".heic", ".webp", ".tif", ".tiff"}
FONTS = ["/System/Library/Fonts/HelveticaNeue.ttc", "/System/Library/Fonts/Helvetica.ttc",
         "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "C:/Windows/Fonts/arial.ttf"]


def ff(*args, out=False):
    cmd = ["nice", "-n", "15", "ffmpeg", "-hide_banner", "-loglevel", "error", "-threads", "2", *args]
    if sys.platform.startswith("win"): cmd = cmd[3:]
    return subprocess.run(cmd, capture_output=out, check=True).stdout


def probe_duration(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                       capture_output=True, text=True)
    try: return float(r.stdout.strip())
    except ValueError: return 0.0


# ---------- beats ----------
def detect_beats(song, start, dur):
    """Tempo and beat phase from an onset envelope (energy flux + autocorrelation); good for clear pop/rock beats."""
    sr, hop = 22050, 512
    raw = ff("-ss", str(start), "-t", str(dur + 2), "-i", song, "-ac", "1", "-ar", str(sr), "-f", "f32le", "-", out=True)
    x = np.frombuffer(raw, dtype=np.float32)
    n = len(x) // hop
    if n < 50: return 120.0, 0.0
    e = np.log1p(100 * np.sqrt((x[:n * hop].reshape(n, hop) ** 2).mean(1)))
    on = np.maximum(0, np.diff(e, prepend=e[0])); on -= on.mean()
    fps = sr / hop
    ac = np.correlate(on, on, "full")[len(on) - 1:]
    best, bpm = -1e9, 120.0
    for b in np.arange(70, 180, 0.5):
        lag = fps * 60 / b
        i0, i1 = int(lag), int(lag) + 1
        v = ac[i0] * (i1 - lag) + ac[min(i1, len(ac) - 1)] * (lag - i0)
        v *= math.exp(-0.5 * (math.log2(b / 120) / 0.9) ** 2)  # mild preference for ~120
        if v > best: best, bpm = v, b
    period = fps * 60 / bpm
    phases = np.arange(0, period, 0.5)
    score = [on[np.arange(p, n, period).astype(int)].sum() for p in phases]
    return float(bpm), float(phases[int(np.argmax(score))] / fps)


# ---------- media ----------
def cover_crop(img, W, H, focus=None):
    """Scale to cover W x H, cropping around focus (x, y fractions) when given."""
    s = max(W / img.width, H / img.height)
    im = img.resize((max(W, round(img.width * s)), max(H, round(img.height * s))), Image.LANCZOS)
    fx, fy = focus or (0.5, 0.45)
    x0 = min(max(0, round(fx * im.width - W / 2)), im.width - W)
    y0 = min(max(0, round(fy * im.height - H / 2)), im.height - H)
    return im.crop((x0, y0, x0 + W, y0 + H))


class Item:
    def __init__(self, path, W, H, fps, tmp, video_start=0.0):
        self.path, self.W, self.H, self.fps = path, W, H, fps
        self.is_video = os.path.splitext(path)[1].lower() not in IMG_EXT
        self.frames_dir, self.n, self.cache = None, 1, {}
        self.tmp, self.video_start, self.still = tmp, video_start, None

    def prepare(self, need_s, detector):
        """Decode once: stills are cover-cropped around their subject; videos are cut to JPEG frames."""
        if not self.is_video:
            img = ImageOps.exif_transpose(Image.open(self.path)).convert("RGB")
            focus = detector.focus(img)
            self.still = cover_crop(img, self.W, self.H, focus)
            return
        self.frames_dir = tempfile.mkdtemp(dir=self.tmp)
        ff("-ss", str(self.video_start), "-t", str(need_s + 0.5), "-i", self.path, "-filter_threads", "1",
           "-vf", f"fps={self.fps},scale={self.W}:{self.H}:force_original_aspect_ratio=increase,crop={self.W}:{self.H}",
           "-q:v", "3", os.path.join(self.frames_dir, "%05d.jpg"))
        self.n = max(1, len(os.listdir(self.frames_dir)))

    def frame(self, i):
        if self.still is not None: return self.still
        i = min(max(0, i), self.n - 1)
        if i not in self.cache:
            if len(self.cache) > 90: self.cache.clear()
            self.cache[i] = Image.open(os.path.join(self.frames_dir, f"{i + 1:05d}.jpg")).convert("RGB")
        return self.cache[i]

    def release(self):
        self.cache.clear()
        if self.frames_dir: shutil.rmtree(self.frames_dir, ignore_errors=True)


class Detector:
    """Face, body and people boxes in pixel coords. YuNet (setup.sh downloads it) finds faces with sunglasses and in
    profile; without it, OpenCV's bundled Haar faces. HOG adds full-length people."""
    YUNET = os.path.expanduser("~/.year-in-pictures/face_detection_yunet_2023mar.onnx")

    def __init__(self):
        self.cv2 = self.yunet = None; self.heads = []
        try:
            import cv2
            self.cv2 = cv2
            if os.path.exists(self.YUNET):
                self.yunet = cv2.FaceDetectorYN.create(self.YUNET, "", (320, 320), 0.6)
            else:
                d = cv2.data.haarcascades
                self.haar = [cv2.CascadeClassifier(os.path.join(d, n)) for n in
                             ("haarcascade_frontalface_default.xml", "haarcascade_profileface.xml")]
            self.hog = cv2.HOGDescriptor(); self.hog.setSVMDetector(cv2.HOGDescriptor_getDefaultPeopleDetector())
        except Exception as e:
            print(f"note: face/person detection off ({e}); insets will avoid busy areas only", file=sys.stderr)
            self.cv2 = None

    def boxes(self, img):
        if self.cv2 is None: return []
        cv2 = self.cv2
        sc = 960 / max(img.size)
        rgb = np.asarray(img.resize((round(img.width * sc), round(img.height * sc))))
        faces = []
        if self.yunet is not None:
            self.yunet.setInputSize((rgb.shape[1], rgb.shape[0]))
            _, fs = self.yunet.detect(cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR))
            faces = [] if fs is None else [tuple(f[:4]) for f in fs]
        else:
            g = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
            for c in self.haar: faces += [tuple(r) for r in c.detectMultiScale(g, 1.1, 6, minSize=(24, 24))]
        out = []
        self.heads = [((x + w / 2) / sc, (y + h / 2) / sc, w * h) for x, y, w, h in faces]
        for x, y, w, h in faces:
            out.append((x - .5 * w, y - .6 * h, x + 1.5 * w, y + 1.6 * h))   # head with hair
            out.append((x - 1.0 * w, y + h, x + 2.0 * w, y + 6 * h))        # body below the face
        g = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
        rects, wts = self.hog.detectMultiScale(g, winStride=(8, 8), padding=(8, 8), scale=1.05)
        for (x, y, w, h), wt in zip(rects, np.ravel(wts) if len(rects) else []):
            if wt > 0.5: out.append((x, y, x + w, y + h))
        return [(a / sc, b / sc, c / sc, d / sc) for a, b, c, d in out]

    def focus(self, img):
        """Crop centre for a photo: the faces' area-weighted middle, nudged down so heads sit in the upper part."""
        self.heads = []
        self.boxes(img)
        if not self.heads: return None
        wsum = sum(h[2] for h in self.heads)
        fx = sum(h[0] * h[2] for h in self.heads) / wsum / img.width
        fy = sum(h[1] * h[2] for h in self.heads) / wsum / img.height
        return (fx, min(1.0, fy + 0.12))


def busy_map(img, g=24):
    """Edge density on a g x g grid (0..1); flat sky/walls score low, which is where insets look best."""
    small = np.asarray(img.convert("L").resize((g * 8, g * 8)), dtype=np.float32)
    gx, gy = np.abs(np.diff(small, axis=1))[:-1], np.abs(np.diff(small, axis=0))[:, :-1]
    m = (gx + gy)[: (g * 8 - 1) // 8 * 8, : (g * 8 - 1) // 8 * 8]
    k = m.shape[0] // 8
    d = m[: k * 8, : k * 8].reshape(k, 8, k, 8).mean((1, 3))
    return d / (d.max() + 1e-6)


def place_inset(img, s, avoid, W, H):
    """Best (cx, cy) for an inset of width fraction s: off subjects and text, on calm areas, near the upper third."""
    busy = busy_map(img); g = busy.shape[0]
    best = None
    m = 0.04
    for cx in np.linspace(m + s / 2, 1 - m - s / 2, 21):
        for cy in np.linspace(m + s / 2, 1 - m - s / 2, 21):
            x0, y0, x1, y1 = (cx - s / 2) * W, (cy - s / 2) * H, (cx + s / 2) * W, (cy + s / 2) * H
            area = (x1 - x0) * (y1 - y0)
            hit = sum(max(0, min(x1, b[2]) - max(x0, b[0])) * max(0, min(y1, b[3]) - max(y0, b[1])) for b in avoid) / area
            gx0, gx1 = int((cx - s / 2) * g), max(int((cx - s / 2) * g) + 1, int((cx + s / 2) * g))
            gy0, gy1 = int((cy - s / 2) * g), max(int((cy - s / 2) * g) + 1, int((cy + s / 2) * g))
            calm = busy[gy0:gy1, gx0:gx1].mean()
            cost = 5 * min(hit, 1) + 1.0 * calm + 0.9 * abs(cy - 0.2) + 0.3 * abs(cx - 0.5)
            if best is None or cost < best[0]: best = (cost, float(cx), float(cy))
    return best[1], best[2]


# ---------- text ----------
def font(size):
    for f in FONTS:
        if os.path.exists(f):
            try: return ImageFont.truetype(f, size)
            except OSError: pass
    try: return ImageFont.load_default(size)
    except TypeError: return ImageFont.load_default()


def text_layer(W, H, mode, left, right, center):
    """Transparent overlay with the reel's fixed text, plus boxes the insets should keep clear of."""
    lay = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(lay); boxes = []
    def put(t, x, y, f, anchor):
        d.text((x + 1, y + 1), t, font=f, fill=(0, 0, 0, 70), anchor=anchor)
        d.text((x, y), t, font=f, fill=(255, 255, 255, 240), anchor=anchor)
        boxes.append(d.textbbox((x, y), t, font=f, anchor=anchor))
    if mode == "sides":
        f = font(round(min(W, H) * 0.034)); pad = round(W * 0.03)
        if left: put(left, pad, H / 2, f, "lm")
        if right: put(right, W - pad, H / 2, f, "rm")
    elif mode == "center" and center:
        put(center, W / 2, H / 2, font(round(min(W, H) * 0.075)), "mm")
    return lay, [(a - 20, b - 20, c + 20, e + 20) for a, b, c, e in boxes]


# ---------- render ----------
def paste_scaled(canvas, img, S, ox, oy, W, H):
    """Draw img at screen = (ox, oy) + S * p, cropping to the visible part before resizing."""
    x0, y0 = max(0.0, -ox / S), max(0.0, -oy / S)
    x1, y1 = min(W, (W - ox) / S), min(H, (H - oy) / S)
    if x1 - x0 < 0.5 or y1 - y0 < 0.5 or S * W < 4: return
    crop = img.crop((int(x0), int(y0), min(W, int(x1) + 1), min(H, int(y1) + 1)))
    tw, th = max(1, round(crop.width * S)), max(1, round(crop.height * S))
    canvas.paste(crop.resize((tw, th), Image.BILINEAR if S < 1.5 else Image.BICUBIC),
                 (round(ox + int(x0) * S), round(oy + int(y0) * S)))


def ease(u):  # slow start, fast middle, soft landing
    return 4 * u ** 3 if u < 0.5 else 1 - (-2 * u + 2) ** 3 / 2


# ---------- shared by the other templates (they import these) ----------
def beat_clock(a, est_seconds):
    """(seconds per beat, first beat) from --bpm/--beat-offset, else detected from the song, else 120 bpm."""
    bpm, phase = (a.bpm or 120.0), (a.beat_offset or 0.0)
    if a.song and not a.bpm:
        bpm, ph = detect_beats(a.song, a.song_start, est_seconds + 4)
        phase = a.beat_offset if a.beat_offset is not None else ph
    return 60 / bpm, phase


PREVIEW = None  # (seconds, path) when --preview is given; Encoder stops at that frame


class _SetPreview(argparse.Action):
    def __call__(self, parser, ns, value, opt=None):
        global PREVIEW
        setattr(ns, self.dest, value)
        out = next((sys.argv[i + 1] for i, x in enumerate(sys.argv[:-1]) if x == "--out"), "preview.mp4")
        PREVIEW = (value, os.path.splitext(out)[0] + "-preview.jpg")


def add_common_args(ap, aspect="9:16", frame="none"):
    ap.add_argument("--out", required=True)
    ap.add_argument("--song"); ap.add_argument("--song-start", type=float, default=0.0)
    ap.add_argument("--bpm", type=float); ap.add_argument("--beat-offset", type=float, help="first beat (s, video time)")
    ap.add_argument("--aspect", choices=list(ASPECTS), default=aspect); ap.add_argument("--fps", type=int, default=30)
    ap.add_argument("--video-starts", default="", help="comma list path=seconds for video in-points")
    ap.add_argument("--plan-only", action="store_true", help="print the plan as JSON, render nothing")
    ap.add_argument("--preview", type=float, action=_SetPreview, metavar="SECONDS",
                    help="save one still at this time to <out>.jpg and stop, to show the person before the full render")
    ap.add_argument("--frame", choices=["none"] + list(ASPECTS), default=frame,
                    help="post the picture inside this frame with black bars (e.g. 9:16 for a 4:3 picture); none = picture only")


def video_starts(a):
    return {p: float(s) for p, s in (kv.rsplit("=", 1) for kv in a.video_starts.split(",") if "=" in kv)}


class Encoder:
    """Raw RGB frames in, H.264 out; finish() adds the song (faded at the end) or keeps it silent."""
    def __init__(self, W, H, fps, tmp):
        self.W, self.H, self.fps, self.path = W, H, fps, os.path.join(tmp, "v.mp4")
        self.p = subprocess.Popen(["nice", "-n", "15", "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(fps), "-i", "-",
            "-c:v", "libx264", "-crf", "17", "-preset", "medium", "-threads", "2", "-pix_fmt", "yuv420p",
            "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", self.path],
            stdin=subprocess.PIPE)

    def write(self, img):
        self.n = getattr(self, "n", 0) + 1
        if PREVIEW and self.n > round(PREVIEW[0] * self.fps):
            img.convert("RGB").save(PREVIEW[1], quality=90)
            self.p.stdin.close(); self.p.kill()
            print("preview", PREVIEW[1]); raise SystemExit(0)
        self.p.stdin.write(img.convert("RGB").tobytes())

    def finish(self, a, total, vf=None):
        self.p.stdin.close(); self.p.wait()
        fr = getattr(a, "frame", "none")
        if fr != "none":  # letterbox into the posting frame, as the tall-frame references do
            FW, FH = ASPECTS[fr]
            box = f"scale={FW}:{FH}:force_original_aspect_ratio=decrease,pad={FW}:{FH}:(ow-iw)/2:(oh-ih)/2:black"
            vf = f"{vf},{box}" if vf else box
        v = ["-vf", vf, "-c:v", "libx264", "-crf", "17", "-preset", "medium", "-pix_fmt", "yuv420p"] if vf else ["-c:v", "copy"]
        if a.song:
            ff("-y", "-i", self.path, "-ss", str(a.song_start), "-t", str(total), "-i", a.song, "-map", "0:v", "-map", "1:a",
               *v, "-af", f"afade=t=out:st={max(0, total - 0.6)}:d=0.6", "-c:a", "aac", "-b:a", "192k",
               "-shortest", "-movflags", "+faststart", a.out)
        else:
            ff("-y", "-i", self.path, *v, "-movflags", "+faststart", a.out)
        print("wrote", a.out)


def check_song(a, total):
    if a.song:
        avail = probe_duration(a.song) - a.song_start
        if avail and total > avail: sys.exit(f"song too short after start: need {total:.1f}s, have {avail:.1f}s")


def contain(img, w, h):
    """Fit inside w x h without cropping (for cards and photos shown whole)."""
    s = min(w / img.width, h / img.height)
    return img.resize((max(1, round(img.width * s)), max(1, round(img.height * s))), Image.LANCZOS)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--media", nargs="+", required=True, help="photos/videos in order")
    ap.add_argument("--video-starts", default="", help="comma list path=seconds for video in-points")
    ap.add_argument("--out", required=True)
    ap.add_argument("--song"); ap.add_argument("--song-start", type=float, default=0.0)
    ap.add_argument("--bpm", type=float); ap.add_argument("--beat-offset", type=float, help="first beat (s, video time)")
    ap.add_argument("--seconds-per-item", type=float, default=2.0, help="target; snapped to whole beats")
    ap.add_argument("--final-hold", type=float, default=2.5)
    ap.add_argument("--zoom-share", type=float, default=0.5, help="part of each item spent diving into the next")
    ap.add_argument("--inset", type=float, default=0.13, help="inset width as a fraction of the frame")
    ap.add_argument("--jitter", type=float, default=1.0,
                    help="hand-made shake of the original's dive (stepped every 3-4 frames, uneven, a little off-line); 0 = smooth")
    ap.add_argument("--text", choices=["sides", "center", "none"], default="sides")
    ap.add_argument("--left", default="my 2026"); ap.add_argument("--right", default="in pictures")
    ap.add_argument("--center", default="My 2026")
    ap.add_argument("--aspect", choices=list(ASPECTS), default="4:3"); ap.add_argument("--fps", type=int, default=30)
    ap.add_argument("--length", type=float, help="target video length in seconds; sets the pace (snapped to beats)")
    ap.add_argument("--loop", action="store_true", help="end on the first picture again so the reel loops seamlessly")
    ap.add_argument("--versions", type=int, default=1, help="render N versions with different shot orders (trial reels)")
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--plan-only", action="store_true", help="print timing + inset spots as JSON, render nothing")
    a = ap.parse_args()
    if a.versions > 1: return render_versions(a)

    if a.loop: a.media = a.media + [a.media[0]]; a.final_hold = 0.0
    W, H = ASPECTS[a.aspect]; fps = a.fps; s = a.inset; N = len(a.media)
    if N < 2: sys.exit("need at least 2 photos or videos")
    for p in a.media:
        if not os.path.exists(p): sys.exit(f"missing: {p}")

    # timing: landing L[i] = when item i fills the frame; L[0] = 0
    bpm, phase = (a.bpm or 120.0), (a.beat_offset or 0.0)
    if a.song and not a.bpm:
        est = (a.length or N * a.seconds_per_item + a.final_hold) + 4
        bpm, ph = detect_beats(a.song, a.song_start, est)
        phase = a.beat_offset if a.beat_offset is not None else ph
    beat = 60 / bpm
    target = (a.length - a.final_hold - phase) / (N - 1) if a.length else a.seconds_per_item
    per = max(1, round(target / beat)) * beat
    L = [0.0] + [phase + per * i for i in range(1, N)]
    while L[1] < 0.6 * per: L = [0.0] + [x + per for x in L[1:]]
    total = L[-1] + a.final_hold
    if a.song:
        avail = probe_duration(a.song) - a.song_start
        if avail and total > avail: sys.exit(f"song too short after start: need {total:.1f}s, have {avail:.1f}s")

    tmp = tempfile.mkdtemp(prefix="yip-")
    try:
        det = Detector()
        starts = dict(kv.rsplit("=", 1) for kv in a.video_starts.split(",") if "=" in kv)
        items = [Item(p, W, H, fps, tmp, float(starts.get(p, 0))) for p in a.media]
        txt, txt_boxes = text_layer(W, H, a.text, a.left, a.right, a.center)
        # item k is visible from L[k-2] (as a nested speck) to L[k+1]; videos play from when they first show
        appear = [L[max(0, k - 1)] if k else 0.0 for k in range(N)]
        until = [L[k + 1] if k + 1 < N else total for k in range(N)]
        place = []
        for k, it in enumerate(items):
            it.prepare(until[k] - appear[k], det)
            if k + 1 < N:
                f0 = it.frame(0); avoid = det.boxes(f0) + txt_boxes
                if it.is_video: avoid += det.boxes(it.frame(it.n // 2)) + det.boxes(it.frame(it.n - 1))
                place.append(place_inset(f0, s, avoid, W, H))
        plan = {"bpm": round(bpm, 1), "beat_offset": round(phase, 3), "seconds_per_item": round(per, 3),
                "total_seconds": round(total, 2),
                "items": [{"media": os.path.basename(p), "lands_at": round(L[k], 2),
                           "next_inset_at": [round(c, 2) for c in place[k]] if k < len(place) else None}
                          for k, p in enumerate(a.media)]}
        print(json.dumps(plan, indent=1))
        if a.plan_only: return

        tmpv = os.path.join(tmp, "v.mp4")
        enc = subprocess.Popen(["nice", "-n", "15", "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(fps), "-i", "-",
            "-c:v", "libx264", "-crf", "17", "-preset", "medium", "-threads", "2", "-pix_fmt", "yuv420p",
            "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", tmpv], stdin=subprocess.PIPE)
        # the original dives in held steps (3,3,4 frames), each a slightly uneven size and a few px off-line;
        # measured on it: zoom/step 1.145 +/- 0.06, kick ~1.1% W in x and ~0.7% H in y. Landings stay exact.
        rng = random.Random(a.seed); J = a.jitter; kicks = {}
        def stepped(f, f0):
            if J <= 0 or f < f0: return f, 0
            q, n, pat = f0, 0, (3, 3, 4)
            while q + pat[n % 3] <= f: q += pat[n % 3]; n += 1
            return q, n
        released = set()
        for f in range(int(round(total * fps))):
            t = f / fps
            k = max(i for i in range(N) if L[i] <= t)
            fr = lambda j: items[j].frame(int(round((t - appear[j]) * fps)))
            canvas = Image.new("RGB", (W, H))
            if k + 1 < N:
                seg = L[k + 1] - L[k]; z0 = L[k + 1] - a.zoom_share * seg
                fq, n = stepped(f, int(round(z0 * fps)))
                tq = fq / fps if fq >= z0 * fps else t
                # with jitter, zoom at a near-steady rate like the original (~1.15x a step, ~1.25x by the landing)
                curve = (lambda u: 0.75 * u + 0.25 * u * u) if J > 0 else ease
                ez = lambda u: 0.03 * min(1, (u - L[k]) / max(1e-6, z0 - L[k])) if u < z0 else 0.03 + 0.97 * curve((u - z0) / (L[k + 1] - z0))
                e = ez(tq)
                if n:  # uneven step size and an off-line kick, both fading out before the landing
                    if (k, n) not in kicks: kicks[(k, n)] = (rng.gauss(0, 0.4), rng.gauss(0, 0.011 * W), rng.gauss(0, 0.007 * H))
                    de, kx, ky = kicks[(k, n)]; fade = J * min(1.0, 4 * (1 - e))
                    e = min(0.999, max(0.03, e + de * fade * (e - ez(max(z0, tq - 3 / fps)))))
                cx, cy = place[k]
                F = ((cx * W - s * W / 2) / (1 - s), (cy * H - s * H / 2) / (1 - s))
                S = s ** -e; ox, oy = F[0] * (1 - S), F[1] * (1 - S)
                if n:  # kick the whole picture, kept inside the frame so no edge shows
                    ox = min(0.0, max(W - S * W, ox + kx * fade)); oy = min(0.0, max(H - S * H, oy + ky * fade))
            else:
                S, ox, oy = 1.0, 0.0, 0.0
            paste_scaled(canvas, fr(k), S, ox, oy, W, H)
            j = k
            while j + 1 < N and S * s * W >= 4:  # nested insets: next, the one after, ...
                cx, cy = place[j]
                ox, oy = ox + S * (cx * W - s * W / 2), oy + S * (cy * H - s * H / 2); S *= s
                paste_scaled(canvas, fr(j + 1), S, ox, oy, W, H); j += 1
            canvas.paste(txt, (0, 0), txt)
            enc.stdin.write(canvas.tobytes())
            for j in range(k - 1):
                if j not in released: items[j].release(); released.add(j)
        enc.stdin.close(); enc.wait()

        if a.song:
            fade = max(0, total - 0.6)
            ff("-y", "-i", tmpv, "-ss", str(a.song_start), "-t", str(total), "-i", a.song, "-map", "0:v", "-map", "1:a",
               "-c:v", "copy", "-af", f"afade=t=out:st={fade}:d=0.6", "-c:a", "aac", "-b:a", "192k",
               "-shortest", "-movflags", "+faststart", a.out)
        else:
            ff("-y", "-i", tmpv, "-c", "copy", "-movflags", "+faststart", a.out)
        print("wrote", a.out)
        from ledger import log_render; log_render(a.media, "zoom in", a.out, a.song, a.song_start)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def version_orders(media, n, seed):
    """n shot orders for trial reels: v1 is the given order; the rest open on a different picture each time and
    share as few positions as possible with every earlier order. Never two identical sequences."""
    import random
    rng = random.Random(seed); orders = [list(media)]
    for v in range(1, n):
        hook = media[v % len(media)]
        best = None
        for _ in range(400):
            rest = [m for m in media if m != hook]; rng.shuffle(rest); cand = [hook] + rest
            if cand in orders: continue
            same = max(sum(x == y for x, y in zip(cand, o)) for o in orders)
            if best is None or same < best[0]: best = (same, cand)
        if best is None: sys.exit(f"only {len(orders)} distinct orders possible with these pictures")
        orders.append(best[1])
    return orders


def render_versions(a, script=None):
    """Render each order as its own file: <out>-v01.mp4, -v02.mp4 ... with the same song, text and timing rules.
    Any template with --media and --versions calls this with its own path."""
    base, ext = os.path.splitext(a.out)
    argv = sys.argv[1:]
    def strip(flag, n):
        i = argv.index(flag); del argv[i:i + 1 + n]
    strip("--versions", 1)
    if "--seed" in argv: strip("--seed", 1)
    i = argv.index("--media"); j = i + 1
    while j < len(argv) and not argv[j].startswith("--"): j += 1
    del argv[i:j]
    o = argv.index("--out"); del argv[o:o + 2]
    for v, order in enumerate(version_orders(a.media, a.versions, a.seed), 1):
        out = f"{base}-v{v:02d}{ext or '.mp4'}"
        print(f"--- version {v}: " + ", ".join(os.path.basename(m) for m in order))
        subprocess.run([sys.executable, os.path.abspath(script or __file__), *argv, "--media", *order, "--out", out], check=True)


if __name__ == "__main__":
    main()
