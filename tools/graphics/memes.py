"""Graphics pass: logo, a round's badge row, named-people cards, Mount Rushmore, reaction memes, titles, B-roll and
the sounds under them, laid on <base>-captions.editor.json as <base>-memes.editor.json. The pack's look/cues.json
says which run and how they look; its meme bank holds the pictures and sounds.

The logo and the round's badges (cues "auto") are placed automatically. Everything else comes from <footage>/edit/graphics-plan.json,
cues anchored on quoted words of the cut so they survive re-cuts. Anchors quote the transcript as heard (the
caption's respelled words also resolve); names, titles and picks are looked up by their names.json display spelling:
  {"kind": "photo", "at": "Barack Obama's", "name": "Barack Obama"}
  {"kind": "photos", "at": "ships Harry Styles", "names": ["Harry Styles", "Barack Obama"]}
  {"kind": "rushmore", "at": "Mount Rushmore", "until": "you want to meet",
   "picks": [{"at": "Barack Obama!", "name": "Barack Obama"}, {"at": "Me.", "frame": {"clip": "C0200", "t": 409.5, "box": [x0,y0,x1,y1]}}]}
  {"kind": "meme", "after": "straight stare", "id": "<meme-bank id>"}           inset card in the lower third, ~1.5 s or the clip;
                                                                                 "layout": "full" puts it full screen on black
  {"kind": "picture", "at": "Who Let the Dogs Out", "title": "Who Let the Dogs Out"}   a song, show, race or brand: its Wikipedia picture
  {"kind": "placeholder", "at": "my friend Sonya", "ask": "Race photo of Sonya"}   a grey "ADD ..." card where only the
                                                                                 director has the picture; listed in -memes.gaps.json
  {"kind": "badge", "at": "running shoes", "emoji": "👟"}
  {"kind": "sound", "at": "Outrunning", "sfx": "cheer", "db": -8}
  {"kind": "round", "options": [["💺", "window"], ...]}                          option badges under the round's row
  {"kind": "logo", "at": "..."} only to override where the logo goes.
  {"kind": "broll", "at": "...", "until": "...", "image": "edit/broll/x.png", "layout": "full" | "top" | "bottom"}
  {"kind": "broll", "at": "...", "until": "...", "video": "/path/clip.mp4", "in": 1.2}   a muted video clip from that point
  {"kind": "title", "text": "MAKERS AND / MANAGERS.", "until": "..."}       on-screen hook text from the start (to the end of
                                                                                 the first section unless "until" quotes the cut)
Which automatic items run (logo, round, bug, namecard, music, endcard), the look of bugs, titles, name cards, end cards and
B-roll, and a pack's own sounds come from cues.settings.json and a --pack.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE))
import assets as A  # noqa: E402
from captions import fixes_for, round_items, shown_words, timeline_words, unsplit  # noqa: E402
from common import STOP_TAIL, norm, source_file, stop_out  # noqa: E402
from cut import cut_of  # noqa: E402

from look import pack_arg, resolve  # noqa: E402

SETTINGS = HERE / "cues.settings.json"

# The pack's meme bank (cues "bank", relative to the pack; MEME_BANK overrides). Pictures made per video are cached in it.
BANK: Path = Path()
SFX: Path = Path()                 # the bank's pre-made sound effects
W, H = 1080, 1920
CARD_TOP = 1060          # just under the captions (centred at 50%)
# Inset memes, from the posted reels: video ~68% wide, images ~50%, about a quarter of the height, lower third.
INSET_W = {"video": 0.68 * W, "image": 0.50 * W}
INSET_H = 0.25 * H
SOUND = {"ding": ("ding_a.wav", 10), "pop": ("pop_b.wav", -6), "whoosh": ("whoosh_a.wav", -6), "sting": ("sting_a.wav", -10),
         "boom": ("boom_b.wav", -8), "drumroll": ("drumroll_a.wav", -10), "cheer": ("cheer_b.wav", -12), "bleep": ("bleep.wav", -6)}


class Timeline:
    def __init__(self, state: dict, fps: float, footage: Path):
        self.s, self.fps, self.n = state, fps, 0
        self.footage = footage
        self.sounds: list[tuple[float, Path, float, str]] = []
        self.cue = "auto"                    # the plan cue being placed, so a note on an item can find its cue
        self.cue_of: dict[str, str] = {}
        self.cue_of_sound: dict[tuple[float, str], str] = {}
        self.gaps: list[dict] = []          # placeholders the director should fill, for the hand-over message
        self.layers: dict[str, list[list[tuple[int, int, str]]]] = {}

    def f(self, t: float) -> int:
        return round(t * self.fps)

    def _lane(self, layer: str, a: int, b: int, iid: str) -> None:
        lanes = self.layers.setdefault(layer, [])
        for lane in lanes:
            if all(b <= x or a >= y for x, y, _ in lane):
                lane.append((a, b, iid))
                return
        lanes.append([(a, b, iid)])

    def asset(self, path: Path, kind: str) -> str:
        # The editor only opens files inside the footage folder it was given, so bank files are copied next to the cut.
        if not path.resolve().is_relative_to(self.footage.resolve()):
            dst = self.footage / "edit" / "graphics" / f"{path.parent.name}-{path.name}"
            if not dst.exists() or dst.stat().st_size != path.stat().st_size:
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(path, dst)
            path = dst
        aid = f"gfx-{path.stem}-{abs(hash(str(path))) % 10**6}"
        if aid in self.s["assets"]:
            return aid
        a = {"id": aid, "type": kind, "path": str(path), "filename": path.name, "size": path.stat().st_size,
             "remoteUrl": None, "remoteFileKey": None}
        if kind == "image":
            w, h = Image.open(path).size
            a.update(mimeType="image/png" if path.suffix == ".png" else "image/jpeg", width=w, height=h)
        else:
            pr = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=width,height,codec_type",
                                            "-of", "json", str(path)], capture_output=True, text=True).stdout)
            a["durationInSeconds"] = float(pr["format"]["duration"])
            if kind == "video":
                v = next(s for s in pr["streams"] if s["codec_type"] == "video")
                a.update(mimeType="video/mp4", width=v["width"], height=v["height"],
                         hasAudioTrack=any(s["codec_type"] == "audio" for s in pr["streams"]))
            else:
                a["mimeType"] = "audio/mpeg" if path.suffix == ".mp3" else "audio/wav"
        self.s["assets"][aid] = a
        return aid

    def _base(self, t0: float, t1: float, box: tuple[float, float, float, float]) -> dict:
        self.n += 1
        a, b = self.f(t0), self.f(t1)
        self.cue_of[f"gfx{self.n}"] = self.cue
        return {"id": f"gfx{self.n}", "from": a, "durationInFrames": max(1, b - a), "left": round(box[0]), "top": round(box[1]),
                "width": round(box[2]), "height": round(box[3]), "opacity": 1, "isDraggingInTimeline": False}

    def cut_short(self, layer: str, t: float) -> None:
        """A new picture replaces whatever picture is still up: end the earlier one where this one starts."""
        f = self.f(t)
        for lane in self.layers.get(layer, []):
            for k, (a, b, iid) in enumerate(lane):
                if a < f < b:
                    self.s["items"][iid]["durationInFrames"] = f - a
                    lane[k] = (a, f, iid)

    def image(self, layer: str, path: Path, t0: float, t1: float, box, fade: float = 0.08) -> None:
        if layer == "pictures":
            self.cut_short(layer, t0)
        it = self._base(t0, t1, box) | {"type": "image", "assetId": self.asset(path, "image"), "keepAspectRatio": True,
                                        "borderRadius": 0, "rotation": 0, "cropLeft": 0, "cropTop": 0, "cropRight": 0, "cropBottom": 0,
                                        "fadeInDurationInSeconds": fade, "fadeOutDurationInSeconds": fade}
        self.s["items"][it["id"]] = it
        self._lane(layer, it["from"], it["from"] + it["durationInFrames"], it["id"])

    def solid(self, layer: str, t0: float, t1: float, colour: str = "#000000") -> None:
        it = self._base(t0, t1, (0, 0, W, H)) | {"type": "solid", "color": colour, "keepAspectRatio": False, "borderRadius": 0,
                                                 "rotation": 0, "fadeInDurationInSeconds": 0, "fadeOutDurationInSeconds": 0}
        self.s["items"][it["id"]] = it
        self._lane(layer, it["from"], it["from"] + it["durationInFrames"], it["id"])

    def video(self, layer: str, path: Path, t0: float, box, db: float = 0) -> float:
        aid = self.asset(path, "video")
        dur = self.s["assets"][aid]["durationInSeconds"]
        self.cut_short(layer, t0)
        it = self._base(t0, t0 + dur, box) | {"type": "video", "assetId": aid, "videoStartFromInSeconds": 0, "playbackRate": 1,
                                              "keepAspectRatio": True, "borderRadius": 0, "rotation": 0, "decibelAdjustment": db,
                                              "audioFadeInDurationInSeconds": 0.02, "audioFadeOutDurationInSeconds": 0.05,
                                              "fadeInDurationInSeconds": 0, "fadeOutDurationInSeconds": 0,
                                              "cropLeft": 0, "cropTop": 0, "cropRight": 0, "cropBottom": 0}
        self.s["items"][it["id"]] = it
        self._lane(layer, it["from"], it["from"] + it["durationInFrames"], it["id"])
        return dur

    def sound(self, name: str, t0: float, db: float | None = None) -> None:
        if not LOOK["sound_effects"]:      # the pack bans them; its plan's own sound cues were refused before this
            return
        own = (LOOK.get("sounds") or {}).get(name)
        path, gain = (pack_file(own["file"]), own["db"]) if own else (SFX / SOUND[name][0], SOUND[name][1])
        if own and own.get("ends_on_word"):      # a breath that leads into the word
            t0 -= self.duration(path)
        t0 += own.get("offset", 0) if own else 0
        self.cue_of_sound[(t0, name)] = self.cue
        self.sounds.append((t0, path, gain if db is None else db, name))

    def duration(self, path: Path) -> float:
        out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                             capture_output=True, text=True).stdout
        return float(out)

    def text(self, layer: str, t0: float, t1: float, box, text: str, look: dict, extra: dict | None = None) -> None:
        it = self._base(t0, t1, box) | {"type": "text", "text": text, "placement": "manual", "rotation": 0, "direction": "ltr",
                                        "resizeOnEdit": False, "align": look.get("align", "center"),
                                        "fontFamily": look["font"], "fontStyle": {"variant": "normal", "weight": str(look["weight"])},
                                        "fontSize": look["px"], "lineHeight": look.get("line_height", 1.0),
                                        "letterSpacing": round(look.get("tracking_em", 0) * look["px"], 2), "color": look["color"],
                                        "backgroundColor": look.get("background", "#000000"), "backgroundOpacity": look.get("background_opacity", 0),
                                        "strokeWidth": 0, "strokeColor": "#000000", "shadowColor": "#000000", "shadowOpacity": 0,
                                        "shadowBlur": 0, "shadowOffsetX": 0, "shadowOffsetY": 0,
                                        "fadeInDurationInSeconds": 0, "fadeOutDurationInSeconds": 0} | (extra or {})
        self.s["items"][it["id"]] = it
        self._lane(layer, it["from"], it["from"] + it["durationInFrames"], it["id"])

    def music(self, cfg: dict, end: float) -> None:
        """A bed under the whole video: the track repeats with an overlap, fading between repeats and out at the end."""
        path = pack_file(cfg["file"])
        aid = self.asset(path, "audio")
        full = self.s["assets"][aid]["durationInSeconds"]
        t, k = 0.0, 0
        while t < end - 0.5:
            skip = cfg.get("start", 0) if k == 0 else 0      # a song can start partway in; repeats start at its top
            n_ = full - skip
            last = t + n_ >= end
            self.cue = "music"
            it = self._base(t, min(t + n_, end), (0, 0, 100, 100)) | {"type": "audio", "assetId": aid, "audioStartFromInSeconds": skip,
                                                                     "playbackRate": 1, "decibelAdjustment": cfg["db"],
                                                                     "audioFadeInDurationInSeconds": cfg["fade_in"],
                                                                     "audioFadeOutDurationInSeconds": cfg["fade_out"] if last else cfg["fade_between"]}
            it["id"] = new = f"music-{k + 1}"
            keys = [(t0 + dt, LOOK["sounds"][nm]["duck"] * on) for t0, _, _, nm in self.sounds
                    if ((LOOK.get("sounds") or {}).get(nm) or {}).get("duck") for dt, on in zip(cfg["duck_shape"], (0, 1, 1, 0))]
            keys = [(round((x - t) * self.fps), d) for x, d in sorted(keys) if t <= x <= t + n_]
            if keys:       # the bed dips under these sounds (relative dB keyframes on the item's own clock)
                it["volumeKeyframes"] = [{"frame": f_, "db": d} for f_, d in keys]
            self.cue_of[new] = self.cue_of.pop(f"gfx{self.n}")
            self.s["items"][new] = it
            self._lane("music", it["from"], it["from"] + it["durationInFrames"], new)
            t += n_ - cfg["overlap"]
            k += 1

    def place_sounds(self) -> None:
        """Each sound is its own audio item, so the director can move or delete one without touching the rest."""
        for t0, p, db, name in sorted(self.sounds, key=lambda s: s[0]):
            aid = self.asset(p, "audio")
            dur = self.s["assets"][aid]["durationInSeconds"]
            cue = self.cue_of_sound.get((t0, name), "auto")
            self.cue = cue
            it = self._base(t0, t0 + dur, (0, 0, 100, 100)) | {"type": "audio", "assetId": aid, "audioStartFromInSeconds": 0,
                                                               "playbackRate": 1, "decibelAdjustment": db,
                                                               "audioFadeInDurationInSeconds": 0, "audioFadeOutDurationInSeconds": 0.02}
            it["id"] = new = f"sfx-{name}-{it['id'][3:]}"
            self.cue_of[new] = self.cue_of.pop(f"gfx{self.n}")
            self.s["items"][new] = it
            self._lane("sfx", it["from"], it["from"] + it["durationInFrames"], new)

    def mix_sounds(self, out_dir: Path, key: str, sr: int = 48000) -> None:
        """Fallback (--mix-sounds): every sound pre-mixed into one clip, for an editor whose player stalls on many sound items."""
        import numpy as np
        if not self.sounds:
            return
        def load(p: Path):
            raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(p), "-ar", str(sr), "-ac", "2", "-f", "f32le", "-"],
                                 capture_output=True, check=True).stdout
            return np.frombuffer(raw, np.float32).reshape(-1, 2)
        evs = sorted((t, load(p), db) for t, p, db, _ in self.sounds)
        groups = [evs]
        out_dir.mkdir(parents=True, exist_ok=True)
        for n, g in enumerate(groups, 1):
            t0 = g[0][0]
            mix = np.zeros((int((max(t + len(a) / sr for t, a, _ in g) - t0) * sr) + 1, 2), np.float32)
            for t, a, db in g:
                i = int((t - t0) * sr)
                mix[i:i + len(a)] += a * 10 ** (db / 20)
            mix = np.clip(mix, -1, 1)
            path = out_dir / f"{key}-sfx-{n:02d}.wav"
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(sr), "-ac", "2", "-i", "-",
                            "-c:a", "pcm_s16le", str(path)], input=mix.tobytes(), check=True)
            aid = self.asset(path, "audio")
            dur = len(mix) / sr
            it = self._base(t0, t0 + dur, (0, 0, 100, 100)) | {"type": "audio", "assetId": aid, "audioStartFromInSeconds": 0,
                                                               "playbackRate": 1, "decibelAdjustment": 0,
                                                               "audioFadeInDurationInSeconds": 0, "audioFadeOutDurationInSeconds": 0.02}
            self.s["items"][it["id"]] = it
            self._lane("sfx", it["from"], it["from"] + it["durationInFrames"], it["id"])

    def write_tracks(self) -> None:
        tracks = self.s["tracks"]
        vids = [t for t in tracks if t.get("type") == "video" and t["id"] != "track-captions"]
        caps = [t for t in tracks if t["id"] == "track-captions"]
        auds = [t for t in tracks if t.get("type") == "audio"]
        new_v, new_a = [], []
        for layer, label in (("backing", "Meme backing"), ("broll", "B-roll"), ("pictures", "Memes & pictures"), ("badges", "Badges"),
                             ("strip", "B-roll seam"), ("bug", "Logo"), ("title", "Title and name card"), ("endcard", "End card")):
            for k, lane in enumerate(self.layers.get(layer, [])):
                new_v.append({"id": f"track-gfx-{layer}-{k}", "type": "video", "label": label, "items": [i for *_, i in lane],
                              "hidden": False, "muted": False})
        for k, lane in enumerate(self.layers.get("sfx", [])):
            new_a.append({"id": f"track-sfx-{k}", "type": "audio", "label": "Sound effects", "items": [i for *_, i in lane],
                          "hidden": False, "muted": False})
        for k, lane in enumerate(self.layers.get("music", [])):
            new_a.append({"id": f"track-music-{k}", "type": "audio", "label": "Music", "items": [i for *_, i in lane],
                          "hidden": False, "muted": False})
        v = vids + new_v + caps
        for i, t in enumerate(v, 1):
            t["name"] = f"V{i}"
        a = auds + new_a
        for i, t in enumerate(a, 1):
            t["name"] = f"A{i}"
        self.s["tracks"] = v + a

LOOK: dict = {}              # resolved cues settings; set in main()
SECTIONS: list[float] = []   # where each paper-edit section starts on the cut
PACK: Path | None = None


def pack_file(rel: str) -> Path:
    return (PACK / rel) if PACK and not Path(rel).is_absolute() else Path(rel)


def talk_end(tl: Timeline) -> float:
    v1 = next(t for t in tl.s["tracks"] if t.get("name") == "V1")
    return max(tl.s["items"][i]["from"] + tl.s["items"][i]["durationInFrames"] for i in v1["items"]) / tl.fps


def place_bug(tl: Timeline, cfg: dict) -> None:
    l, t, w, h = cfg["box"]
    tl.image("bug", pack_file(cfg["image"]), 0, talk_end(tl), (l, t, w, h), fade=0)


def sections(tl: Timeline, pieces: dict) -> list[float]:
    """Where each paper-edit section starts on the cut, in seconds."""
    out, last = [], None
    for p in pieces["pieces"]:
        if p["segment"] != last:
            out.append(p["from"] / tl.fps)
            last = p["segment"]
    return out


TITLE_EM = {**dict.fromkeys("I", 0.30), **dict.fromkeys("J1", 0.50), **dict.fromkeys("MW", 0.86), " ": 0.25,
            **dict.fromkeys(".,:;!'’", 0.28), "-": 0.40}   # heavy sans capitals, in em; any other character 0.66


def title_em(line: str) -> float:
    """A conservative width estimate, so a line the planner split by hand never wraps into an extra one."""
    return sum(TITLE_EM.get(c.upper(), 0.66) for c in line)


def place_title(tl: Timeline, words, cue: dict, starts: list[float]) -> None:
    cfg = LOOK["title"]
    lines = [x.strip() for x in cue["text"].split("/") if x.strip()]
    px = min(cfg["max_px"], (cfg["bottom"] - cfg["top"]) // len(lines))
    if cfg.get("fit_width"):   # a wrapped line grows the title down onto the speaker's head
        px = min(px, int(cfg["width"] * 0.92 / max(title_em(x) for x in lines)))
    top = cfg["bottom"] - px * len(lines) if cfg.get("anchor") == "bottom" else cfg["top"]
    end = words[find(words, cue["until"])[1]]["end"] if cue.get("until") else (starts[1] if len(starts) > 1 else talk_end(tl))
    tl.text("title", 0, end, (cfg["left"], top, cfg["width"], px * len(lines)), "\n".join(lines), cfg | {"px": px})
    v1 = next(t for t in tl.s["tracks"] if t.get("name") == "V1")
    framings = {(it["left"], it["top"], it["width"]) for it in (tl.s["items"][i] for i in v1["items"]) if it["from"] < int(end * tl.fps)}
    if len(framings) > 1:
        print(f"WARNING: the title stays on through a framing change ({len(framings)} framings): check it clears the head in each")


def place_namecard(tl: Timeline, cfg: dict, starts: list[float]) -> None:
    t0 = starts[cfg["section"]] if len(starts) > cfg["section"] else 0.0
    tl.text("title", t0, t0 + cfg["seconds"], (cfg["left"], cfg["top"], cfg["width"], cfg["height"]), f"{cfg['title']}\n{cfg['sub']}", cfg,
            {"card": cfg["card"]})
    for snd in cfg["sounds"]:
        tl.sound(snd, t0)


def place_endcard(tl: Timeline, cfg: dict) -> None:
    tl.video("endcard", pack_file(cfg["video"]), talk_end(tl), (0, 0, W, H), db=cfg.get("db", 0))


def seam_strip(footage: Path, cfg: dict) -> Path:
    """The line (and tag) on the seam of a B-roll split, as one picture."""
    from PIL import ImageDraw, ImageFont
    px, tag = cfg["px"], cfg.get("tag")
    font = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial Bold Italic.ttf", max(18, px * 4)) if tag else None
    tw, th = (font.getbbox(tag["text"])[2:] if tag else (0, 0))
    h = max(px, th + px * 2)
    im = Image.new("RGBA", (W, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rectangle((0, h // 2 - px // 2, W, h // 2 + (px + 1) // 2 - 1), fill=cfg["color"])
    if tag:
        bw = tw + px * 4
        d.rectangle((W // 2 - bw // 2, 0, W // 2 + bw // 2, h - 1), fill=tag["background"])
        d.text((W // 2, h // 2), tag["text"], font=font, fill=tag["color"], anchor="mm")
    out = footage / "edit" / "graphics" / "broll-seam.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    im.save(out)
    return out


def shift_speaker(tl: Timeline, t0: float, t1: float, dy: float) -> None:
    """Move V1's picture by dy px between timeline t0 and t1 (a framing keyframe pair), so the face sits in the half
    the B-roll leaves free. Keyframes are keyed by source time, so the shift follows the cut."""
    v1 = next(t for t in tl.s["tracks"] if t.get("name") == "V1")
    for iid in v1["items"]:
        it = tl.s["items"][iid]
        a, b = it["from"] / tl.fps, (it["from"] + it["durationInFrames"]) / tl.fps
        if b <= t0 or a >= t1 or not it.get("framingKeyframes"):
            continue
        src = lambda t: round(it["videoStartFromInSeconds"] + (t - a), 3)  # noqa: E731
        s0, s1 = src(max(a, t0)), src(min(b, t1))
        kfs = sorted(it["framingKeyframes"], key=lambda k: k["sourceTime"])
        at = lambda s: ([k for k in kfs if k["sourceTime"] <= s + 1e-6] or kfs[:1])[-1]  # noqa: E731
        moved = lambda k, s: {**k, "sourceTime": s, "top": round(k["top"] + dy),  # noqa: E731
                              "layout": {**k.get("layout", {}), "reason": "speaker under b-roll"}}
        new = [k for k in kfs if k["sourceTime"] < s0 - 1e-6]
        new.append(moved(at(s0), s0))
        new += [moved(k, k["sourceTime"]) for k in kfs if s0 + 1e-6 < k["sourceTime"] < s1 - 1e-6]
        if t1 < b:
            new.append({**at(s1), "sourceTime": s1})
        new += [k for k in kfs if k["sourceTime"] > s1 + 1e-6]
        it["framingKeyframes"] = new
        it.update({k: new[0][k] for k in ("left", "top", "width", "height")})


def place_broll(tl: Timeline, words, cue: dict, footage: Path) -> None:
    cfg = LOOK["broll"]
    i, _ = find(words, cue["at"])
    t0 = words[i]["start"]
    t1 = words[find(words, cue["until"], after=t0)[1]]["end"] if cue.get("until") else t0 + cue.get("hold", cfg["hold"])
    if cfg["bridge"]:        # a short gap after the last B-roll flashes the speaker: start this one where that one ended
        ends = [(tl.s["items"][x]["from"] + tl.s["items"][x]["durationInFrames"]) / tl.fps for lane in tl.layers.get("broll", []) for *_, x in lane]
        t0 = max([e for e in ends if 0 < t0 - e < cfg["bridge"]], default=t0)
    layout = cue.get("layout", "full")
    if layout == "full":
        box = (0, 0, W, H)
    else:
        seam = cfg["split"]["strip"]
        gap = seam["px"] / 2 if seam else 0
        box = (0, 0, W, H / 2 - gap) if layout == "top" else (0, H / 2 + gap, W, H / 2 - gap)
        sp = cfg["split"]
        eye = H / 2 + sp["pane_eye"] * H / 2 if layout == "top" else sp["pane_eye"] * H / 2
        shift_speaker(tl, t0, t1, eye - sp["speaker_eye"] * H)
    prev = [tl.s["items"][x] for lane in tl.layers.get("broll", []) for *_, x in lane]
    follows = any(abs(p["from"] + p["durationInFrames"] - tl.f(t0)) <= 1 for p in prev)
    if cue.get("video"):     # a video clip from the client's selects: muted, cover-fit, from its "in" point
        broll_clip(tl, Path(cue["video"]) if Path(cue["video"]).is_absolute() else footage / cue["video"], cue.get("in", 0), t0, t1, box)
        return
    tl.image("broll", footage / cue["image"], t0, t1, box, fade=0)
    it = tl.s["items"][f"gfx{tl.n}"]
    fx = dict(cfg["effects"] or {})
    if layout not in cfg["tint_on"]:
        fx.pop("tint", None)
    if follows and cfg["after_broll"]:
        fx["enter"] = cfg["after_broll"]
    if fx:
        it["effects"] = fx
    if layout != "full" and cfg["split"]["strip"]:
        p = seam_strip(footage, cfg["split"]["strip"])
        h = Image.open(p).height
        tl.image("strip", p, t0, t1, (0, H / 2 - h / 2, W, h), fade=0)


def broll_clip(tl: Timeline, path: Path, src_in: float, t0: float, t1: float, box) -> None:
    tl.video("broll", path, t0, box, db=-60)
    it = tl.s["items"][f"gfx{tl.n}"]
    a = tl.s["assets"][it["assetId"]]
    x, y, w, h = box
    k = max(w / a["width"], h / a["height"])
    it.update(left=round(x + (w - a["width"] * k) / 2), top=round(y + (h - a["height"] * k) / 2), width=round(a["width"] * k),
              height=round(a["height"] * k), videoStartFromInSeconds=src_in, durationInFrames=tl.f(t1) - tl.f(t0))
    over = src_in + it["durationInFrames"] / tl.fps - a["durationInSeconds"]
    if over > 1 / tl.fps:
        print(f"WARNING: B-roll cue at {t0:.2f}s runs {over:.2f}s past the end of {path.name} ({a['durationInSeconds']:.2f}s long, "
              f"used from {src_in:g}s): give it a hold of at most {a['durationInSeconds'] - src_in:.2f}s or an earlier in")
    for lane in tl.layers["broll"]:      # the lane holds the clip's whole length until it is trimmed to its cue
        lane[:] = [(x0, x0 + it["durationInFrames"], i) if i == it["id"] else (x0, x1, i) for x0, x1, i in lane]


HEARD: list[dict] = []       # the cut's words as Whisper heard them; set in main(), searched before the shown words


def find(words: list[dict], phrase: str, after: float = -1) -> tuple[int, int]:
    """[first, last] index into `words` (the shown words) of a quoted phrase, first match starting after `after`
    seconds. The phrase is matched against the words as heard first, then as shown (caption fixes and names)."""
    pat = [norm(x) for x in phrase.split() if norm(x)]
    for src in (HEARD, words):
        keys = [norm(w["text"]) for w in src]
        for i in range(len(src) - len(pat) + 1):
            if keys[i:i + len(pat)] == pat and src[i]["start"] > after:
                if src is words:
                    return i, i + len(pat) - 1
                # a fixed run keeps its first start and last end, so heard times map onto the shown words
                return _shown_at(words, src[i], "start"), max(_shown_at(words, src[i], "start"),
                                                              _shown_at(words, src[i + len(pat) - 1], "end"))
    raise SystemExit(f"cue words not found in the cut: {phrase!r}")


def _shown_at(words: list[dict], hw: dict, edge: str) -> int:
    """Index of the shown word that starts (or ends) where heard word `hw` does; same text first."""
    same = [k for k, w in enumerate(words) if abs(w[edge] - hw[edge]) < 1e-6]
    if same:
        return next((k for k in same if norm(words[k]["text"]) == norm(hw["text"])), same[0])
    if edge == "start":
        return max(k for k, w in enumerate(words) if w["start"] <= hw["start"])
    return min(k for k, w in enumerate(words) if w["end"] >= hw["end"])


def centre_box(w: float, h: float, top: float = CARD_TOP, cx: float = W / 2) -> tuple[float, float, float, float]:
    return (cx - w / 2, top, w, h)


def fit(path: Path, max_w: float, max_h: float) -> tuple[float, float]:
    w, h = Image.open(path).size if path.suffix != ".mp4" else map(int, subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", str(path)],
        capture_output=True, text=True).stdout.split(","))
    k = min(max_w / w, max_h / h)
    return w * k, h * k


def place_logo(tl: Timeline, words, cue: dict | None, names: list[dict] = ()) -> None:
    L = LOOK["logo"] or {}   # the pack's logo: the phrase it lands on, and the show name as Whisper may have heard it
    at = (cue or {}).get("at")
    said = [e["heard"] for e in names if L.get("name") and norm(e["display"].replace(" ", "")) == norm(L["name"].replace(" ", ""))]
    tries = [at] if at else L.get("at", []) + [p.replace(L["name"], h) for p in L.get("at", []) for h in said]
    for k, phrase in enumerate(tries):
        try:
            i, _ = find(words, phrase)
            break
        except SystemExit:
            if k == len(tries) - 1:
                raise
    t = words[i]["start"]
    p = A.logo(BANK, L["source"], L["file"])
    w, h = fit(p, 620, 400)
    tl.image("badges", p, t + 0.3, t + 3.4, centre_box(w, h, top=CARD_TOP - 40), fade=0.15)
    tl.sound("whoosh", t + 0.15)
    tl.sound("sting", t + 0.3)
    tl.sound("ding", t + 0.75)


def row_states(key: str, slots: list[tuple[Path, float, float, float, float]]) -> list[Path]:
    """Pictures that join one by one, drawn as one image per state (first 1, first 2, ...) so a row sits on
    one track. slots: (picture, left, top, w, h) on the 1080-wide frame, top relative to CARD_TOP."""
    hgt = int(max(t + h for _, _, t, _, h in slots)) + 4
    outs = []
    for n in range(1, len(slots) + 1):
        im = Image.new("RGBA", (W, hgt), (0, 0, 0, 0))
        for pic, x, y, w, h in slots[:n]:
            pi = Image.open(pic).convert("RGBA").resize((round(w), round(h)), Image.LANCZOS)
            im.alpha_composite(pi, (round(x), round(y)))
        p = BANK / "rows" / f"{key}-{n}.png"
        p.parent.mkdir(parents=True, exist_ok=True)
        im.save(p)
        outs.append(p)
    return outs


def place_row(tl: Timeline, layer: str, key: str, slots, times: list[float], end: float, sfx: str | None) -> None:
    states = row_states(key, slots)
    hgt = Image.open(states[0]).height
    for k, (p, t) in enumerate(zip(states, times)):
        tl.image(layer, p, t, times[k + 1] if k + 1 < len(times) else end, (0, CARD_TOP, W, hgt), fade=0.08 if k == 0 else 0)
        if sfx:
            tl.sound(sfx, t)


def place_round(tl: Timeline, words, cue: dict | None, rnd: dict) -> None:
    spans = round_items(words, rnd)
    opts = (cue or {}).get("options") or []
    d, gap = 190, 40
    for g in range(0, len(spans), 6):
        grp = spans[g:g + 6]
        end = words[grp[-1][1] - 1]["end"] + 2.5
        slots, times = [], []
        for k, ((a, _), key, e) in enumerate(zip(grp[:3], [f"{rnd['key']}-{w}" for w in rnd["words"]], rnd["badges"])):
            slots.append((A.badge(BANK, key, e), W / 2 + (k - 1) * (d + gap) - d / 2, 0, d, d))
            times.append(words[a]["start"])
        for k, (a, _) in enumerate(grp[3:6]):
            if k >= len(opts):
                break
            e, label = opts[k]
            p = A.badge(BANK, f"opt-{norm(label)}", e, label=label)
            bw, bh = fit(p, d, d * 1.3)
            slots.append((p, W / 2 + (k - 1) * (d + gap) - bw / 2, d + 30, bw, bh))
            times.append(words[a]["start"])
        place_row(tl, "badges", f"{rnd['key']}-{g}", slots, times, end, "pop")


DISPLAY: dict[str, str] = {}    # heard -> display (names.json high/medium, then caption-fixes); set in main()


def shown(name: str) -> str:
    """The display spelling for a photo, picture or Rushmore lookup ("Noah Khan" -> "Noah Kahan")."""
    key = " ".join(norm(x) for x in name.split())
    d = DISPLAY.get(key, name)
    return name if " ".join(norm(x) for x in d.split()) == key else d     # same words: keep the cue's own spelling


def place(tl: Timeline, words, cue: dict, footage: Path) -> None:
    kind = cue["kind"]
    if kind == "photo":
        i, _ = find(words, cue["at"])
        t = words[i]["start"]
        p = A.photo_card(BANK, shown(cue["name"]))
        if not p:
            print(f"  no photo found for {shown(cue['name'])}: placeholder instead")
            place(tl, words, {"kind": "placeholder", "at": cue["at"], "ask": f"Photo of {shown(cue['name'])}",
                              "hold": cue.get("hold", 1.6)}, footage)
            return
        tl.image("pictures", p, t, t + cue.get("hold", 1.6), centre_box(420, 525))
        tl.sound("ding", t)
    elif kind == "picture":
        i, _ = find(words, cue["at"])
        t = words[i]["start"]
        p = A.wiki_picture(BANK, shown(cue["title"]))
        if not p:
            return
        w, h = Image.open(p).size
        tl.image("pictures", p, t, t + cue.get("hold", 1.6), centre_box(w, h))
        tl.sound("ding", t)
    elif kind == "photos":
        i, _ = find(words, cue["at"])
        t = words[i]["start"]
        ps = [p for p in (A.photo_card(BANK, shown(n)) for n in cue["names"]) if p]
        n = len(ps)
        w = min(420, (W - 80 - 20 * (n - 1)) / n)
        slots = [(p, W / 2 + (k - (n - 1) / 2) * (w + 20) - w / 2, 0, w, w * 1.25) for k, p in enumerate(ps)]
        st = row_states("photos-" + "-".join(norm(x) for x in cue["names"]), slots)[-1]
        tl.image("pictures", st, t, t + cue.get("hold", 2.0), (0, CARD_TOP, W, Image.open(st).height))
        tl.sound("ding", t)
    elif kind == "rushmore":
        i, _ = find(words, cue["at"])
        t0 = words[i]["start"]
        heads, times = [], []
        for pk in cue["picks"]:
            j, _ = find(words, pk["at"], after=t0)
            times.append(words[j]["start"])
            if "name" in pk:
                heads.append(A.person(BANK, shown(pk["name"])))
            else:
                fr = pk["frame"]
                vid = source_file(footage, fr["clip"])
                heads.append(A.frame_head(BANK, f"{fr['clip']}-{fr['t']}", vid, fr["t"], tuple(fr["box"])))
        keep = [k for k, hd in enumerate(heads) if hd and A._face(hd)]
        for k in sorted(set(range(len(heads))) - set(keep)):
            print(f"  rushmore: no face for pick {k + 1}, left out")
        heads, times = [heads[k] for k in keep], [times[k] for k in keep]
        stages = A.rushmore(BANK, cue.get("key", "rushmore"), heads)
        t_end = words[find(words, cue["until"], after=t0)[0]]["start"] if cue.get("until") else times[-1] + 2.5
        w, h = fit(stages[0], 860, 600)
        box = centre_box(w, h)
        tl.image("pictures", stages[0].parent.parent / "classics-extra" / "rushmore.jpg", t0, times[0], box)
        for k, (p, t) in enumerate(zip(stages, times)):
            tl.image("pictures", p, t, times[k + 1] if k + 1 < len(times) else t_end, box, fade=0)
            tl.sound("ding", t)
    elif kind == "meme":
        _, j = find(words, cue["after"]) if "after" in cue else find(words, cue["at"])
        t = words[j]["end"] + 0.1 if "after" in cue else words[j]["start"]
        e = next(x for x in json.loads((BANK / "index.json").read_text()) if x["id"] == cue["id"])
        p = BANK / e["file"]
        full = cue.get("layout") == "full"
        if full:
            w, h = fit(p, W, H * 0.6)
            box = (W / 2 - w / 2, H / 2 - h / 2, w, h)
        else:
            w, h = fit(p, INSET_W[e["kind"]], INSET_H)
            box = centre_box(w, h)
        if e["kind"] == "video":
            dur = tl.video("pictures", p, t, box, db=cue.get("db", 0))
            over = [w["text"] for w in words if w["start"] < t + dur and w["end"] > t]
            if over:
                print(f"  note: the meme's own audio plays over {' '.join(over)!r}")
        else:
            dur = cue.get("hold", 1.5)
            tl.image("pictures", p, t, t + dur, box, fade=0)
            tl.sound(cue.get("sfx", "boom" if full else "pop"), t)
        if full:
            tl.solid("backing", t, t + dur)
    elif kind == "broll":
        place_broll(tl, words, cue, footage)
    elif kind == "placeholder":
        i, _ = find(words, cue["at"])
        t = words[i]["start"]
        p = A.placeholder_card(footage / "edit" / "placeholders", cue["ask"])
        tl.image("pictures", p, t, t + cue.get("hold", 1.6), centre_box(540, 480))
        tl.gaps.append({"t": round(t, 2), "at": cue["at"], "ask": cue["ask"], "item": f"gfx{tl.n}"})
    elif kind == "badge":
        i, _ = find(words, cue["at"])
        t = words[i]["start"]
        p = A.badge(BANK, f"emoji-{cue['emoji']}", cue["emoji"], label=cue.get("label", ""))
        bw, bh = fit(p, 230, 300)
        tl.image("badges", p, t, t + cue.get("hold", 1.8), centre_box(bw, bh))
        tl.sound("pop", t)
    elif kind == "title":
        place_title(tl, words, cue, SECTIONS)
    elif kind == "sound":
        i, j = find(words, cue["at"])
        tl.sound(cue["sfx"], words[i]["start"] + cue.get("offset", 0), cue.get("db"))


def refuse_off_brief(cues: list[dict], footage: Path) -> None:
    """Stops before anything is written when the plan breaks the pack's rules: a sound cue where the pack bans sound
    effects, or a B-roll clip or picture from outside the folders the pack takes selects from."""
    bad = [f"cue {n}: a sound ({c.get('sfx')!r} at {c.get('at')!r}), and this pack has no sound effects"
           for n, c in enumerate(cues) if c["kind"] == "sound" and not LOOK["sound_effects"]]
    if LOOK["broll_from"]:
        ok = [(footage / d).resolve() for d in LOOK["broll_from"]]
        for n, c in enumerate(cues):
            f = c.get("video") or c.get("image")
            if c["kind"] == "broll" and f:
                p = Path(f) if Path(f).is_absolute() else footage / f
                p = p.parent.resolve() / p.name        # the folder decides; a select may itself be a link
                if not any(p.is_relative_to(d) for d in ok):
                    bad.append(f"cue {n}: B-roll {f} is not in the pack's selects ({', '.join(str(d) for d in ok)})")
    if bad:
        raise SystemExit("Not built; the plan breaks the pack's rules:\n  " + "\n  ".join(bad))


def main(captions_path: str, pack: str | None = None, out: Path | None = None) -> None:
    global PACK, W, H
    cp = Path(captions_path)
    base = STOP_TAIL.sub("", cp.name.removesuffix(".editor.json"))
    out = out or stop_out(cp, base, "memes", [])[1]
    stem = out.name.removesuffix(".editor.json")
    pieces, _ = cut_of(cp)
    footage = Path(pieces["footage"])
    PACK = Path(pack).expanduser() if pack else None
    video = Path(pieces["paper_edit"]).stem
    LOOK.update(resolve(SETTINGS, "cues", PACK, footage, video))
    global BANK, SFX
    bank = os.environ.get("MEME_BANK") or LOOK["bank"]
    BANK = pack_file(bank) if bank else Path("/no-meme-bank")   # a cue that needs the bank then fails naming the file
    SFX = BANK / "sfx"
    A.ACCENT = tuple(int(LOOK["accent"][i:i + 2], 16) for i in (1, 3, 5))   # badge and logo colour
    cap = resolve(Path(__file__).with_name("captions.settings.json"), "captions", PACK, footage, video)
    doc = json.loads(cp.read_text())
    st = doc["state"]
    fps = st["fps"]
    W, H = st["compositionWidth"], st["compositionHeight"]
    HEARD[:] = timeline_words(st, pieces, fps, cap["join_hyphens"])
    words, _, names = shown_words(HEARD, footage, video, video if cap["names_per_video"] else None)   # names are read, never rebuilt
    DISPLAY.update({" ".join(norm(x) for x in e["heard"].split()): e["display"] for e in names["names"]
                    if e["confidence"] in ("high", "medium")})
    DISPLAY.update({" ".join(norm(x) for x in h.split()): r for h, r in fixes_for(footage, video).items()})
    plan_f = footage / "edit" / f"{Path(pieces['paper_edit']).stem}.graphics-plan.json"   # one per video when a folder holds several
    plan_f = plan_f if plan_f.exists() else footage / "edit" / "graphics-plan.json"
    cues = json.loads(plan_f.read_text())["cues"] if plan_f.exists() else []
    if cap["join_hyphens"]:   # anchors quoted as Whisper split them ("hard -working") read as the captions show them
        cues = [{k: unsplit(v) if k in ("at", "until") and isinstance(v, str) else v for k, v in c.items()} for c in cues]
    cues = [{**c, "kind": "round"} if c["kind"] == "fmk" else c for c in cues]   # plans written before the round had a name
    by_kind = {c["kind"]: c for c in cues if c["kind"] in ("logo", "round")}
    refuse_off_brief(cues, footage)

    tl = Timeline(st, fps, footage)
    SECTIONS[:] = sections(tl, pieces)
    if "logo" in LOOK["auto"]:
        tl.cue = "logo"
        place_logo(tl, words, by_kind.get("logo"), names["names"])
    if "round" in LOOK["auto"] and cap["round"]:
        tl.cue = cap["round"]["key"]   # the label notes on these items read back
        place_round(tl, words, by_kind.get("round"), cap["round"])
    if "bug" in LOOK["auto"] and LOOK["bug"]:
        tl.cue = "bug"
        place_bug(tl, LOOK["bug"])
    for n, c in enumerate(cues):
        if c["kind"] not in ("logo", "round"):
            print(f"{c['kind']:8} {c.get('at') or c.get('after')}")
            tl.cue = f"cue {n}: {c['kind']} {c.get('at') or c.get('after')!r}"
            place(tl, words, c, footage)
    if "namecard" in LOOK["auto"] and LOOK["namecard"]:
        tl.cue = "namecard"
        place_namecard(tl, LOOK["namecard"], SECTIONS)
    if "music" in LOOK["auto"] and LOOK["music"]:
        tl.music(LOOK["music"], max(i["from"] + i["durationInFrames"] for i in st["items"].values()) / fps)
    if "endcard" in LOOK["auto"] and LOOK["endcard"]:
        tl.cue = "endcard"
        place_endcard(tl, LOOK["endcard"])
    if "--mix-sounds" in sys.argv:          # old fallback: all sounds pre-mixed into one clip
        tl.mix_sounds(cp.parent / "sfx", base)
    else:
        tl.place_sounds()
    tl.write_tracks()
    doc["name"] = stem
    out.write_text(json.dumps(doc))
    out.with_name(f"{stem}.cues.json").write_text(json.dumps(tl.cue_of, indent=1))   # item id -> plan cue
    out.with_name(f"{stem}.gaps.json").write_text(json.dumps(tl.gaps, indent=1, ensure_ascii=False))
    for g in tl.gaps:
        print(f"  GAP {int(g['t'] // 60)}:{g['t'] % 60:04.1f}  {g['ask']}  (on \"{g['at']}\")")
    items = [st["items"][i] for t in st["tracks"] if t["id"].startswith(("track-gfx", "track-sfx")) for i in t["items"]]
    print(f"{sum(1 for i in items if i['type'] != 'audio')} pictures, {sum(1 for i in items if i['type'] == 'audio')} sounds -> {out}")


if __name__ == "__main__":
    args, pack = pack_arg(sys.argv[1:])
    src = Path([a for a in args if not a.startswith("--")][0])
    args, out = stop_out(src.resolve(), STOP_TAIL.sub("", src.name.removesuffix(".editor.json")), "memes", args)
    main(str(src), pack, out)
