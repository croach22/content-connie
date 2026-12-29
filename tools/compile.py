"""Compile a paper edit (the final transcript) into an editor project + report.

Usage: compile.py <paper-edit.md> [--max-gap 0.25] [--pack <dir>]
Each `CLIP mm:ss.s | words` line is found in the raw (align.py), fillers and pauses over
max_gap are cut, and every cut is moved into a measured silence (common.Envelope).
Knobs (gap, voice level, tail, which audio, brief checklist) come from compile.settings.json and a --pack.
Writes <footage>/Connie/<name>.editor.json and edit/paper-edits/<name>.report.md.
"""
from __future__ import annotations

import sys as _sys
from pathlib import Path as _P
_sys.path.insert(0, str(_P(__file__).resolve().parent))  # run with python -I

import argparse
import json
import re
import subprocess
from pathlib import Path

from align import find_line, text_tokens, tokens
import numpy as np

from look import pack_arg, resolve
from common import HOP as HOP_S, SIL_DB, Envelope, handed_over, is_filler, load_words, source_file, wav_path, work_dir

SETTINGS = Path(__file__).with_name("compile.settings.json")
CLEAN = ".clean"  # clean_voice.py writes edit/audio/<clip>.clean.wav beside ingest's <clip>.wav

FPS = 30000 / 1001  # when clips disagree; otherwise the timeline runs at the footage's own rate
W, H = 1080, 1920
ZOOM = 1
PINNED: set = set()   # (clip, time, side) of the edges a paper edit pins
CUT = {"guard": False, "room_in": 0.04, "room_out": 0.06}   # compile.settings.json "cut" defaults, for callers without settings
LINE = re.compile(r"^(.+?)\s+(\d+):(\d+(?:\.\d+)?)\s*\|\s*(.+)$")   # the clip is all before its time: phone names hold spaces
PIN = re.compile(r"\s*\{(in|out)\s+(?:(\d+):)?(\d+(?:\.\d+)?)\}\s*$")   # "… words {in 2:24.46}": an edge set by hand, in the clip's time



GAMMA = re.compile(rb'CaptureGammaEquation"\s+value="([^"]+)"')


def shot_as(src) -> str | None:
    """The picture profile the camera says it shot in ("slog3", "hlg", "rec709"…), or None when the file doesn't say.
    Sony writes it in the clip's M01.XML and in the file's own tail; other cameras tag the stream's transfer curve."""
    real = Path(src).resolve()
    side = real.with_name(real.stem + "M01.XML")
    blob = side.read_bytes() if side.exists() else b""
    if not GAMMA.search(blob):
        with open(real, "rb") as fh:
            fh.seek(max(0, real.stat().st_size - 4_000_000))
            blob = fh.read()
    m = GAMMA.search(blob)
    if m:
        return re.sub(r"[^a-z0-9]", "", m.group(1).decode(errors="ignore").lower())
    trc = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=color_transfer", "-of", "csv=p=0", str(real)],
                         capture_output=True, text=True).stdout.strip().strip(",")
    return {"arib-std-b67": "hlg", "smpte2084": "pq", "bt709": "rec709"}.get(trc)


def display_size(src):
    """Width/height as the clip displays (rotation flag applied); the editor probes the same way."""
    st = json.loads(subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:stream_side_data=rotation",
                                    "-of", "json", str(src)], capture_output=True, text=True).stdout)["streams"][0]
    w, h = st["width"], st["height"]
    rot = next((abs(int(d.get("rotation", 0))) for d in st.get("side_data_list", [])), 0)
    return {"width": h, "height": w} if rot in (90, 270) else {"width": w, "height": h}


def frame_rate(src) -> float:
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate", "-of", "csv=p=0", str(src)],
                         capture_output=True, text=True).stdout.strip().strip(",")
    n, d = out.split("/")
    return int(n) / int(d)


def fill(size: dict, rotate: int) -> dict:
    """The clip centred over the 9:16 frame, covering it. `rotate` stands footage up that was shot sideways unflagged."""
    w, h = size["width"], size["height"]
    k = (max(W / h, H / w) if rotate % 180 else max(W / w, H / h)) * ZOOM
    w, h = round(w * k), round(h * k)
    return {"left": round((W - w) / 2), "top": round((H - h) / 2), "width": w, "height": h, "rotation": rotate}


def parse(md: Path):
    meta, segs, cur = {}, [], None
    for raw in md.read_text().splitlines():
        s = raw.strip()
        if m := re.match(r"^(guest|footage|name|rotate):\s*(.+)$", s):
            meta[m[1]] = m[2].strip()
        elif s.startswith("## "):
            head = s[3:].strip()
            role = re.split(r"[\s—:-]+", head, maxsplit=1)[0].upper()
            cur = None if role == "CUT" else {"role": role, "label": head, "lines": []}
            if cur:
                segs.append(cur)
        elif cur is not None and (m := LINE.match(s)):
            text, pins = m[4], {}
            while p := PIN.search(text):
                pins[p[1]], text = int(p[2] or 0) * 60 + float(p[3]), text[:p.start()]
            cur["lines"].append({"clip": m[1], "near": int(m[2]) * 60 + float(m[3]), "text": text, **({"pins": pins} if pins else {})})
    return meta, segs


def fmt(t: float) -> str:
    return f"{int(t // 60)}:{t % 60:04.1f}"


def loudness(wav: Path) -> float:
    out = subprocess.run(["nice", "-n", "19", "ffmpeg", "-nostats", "-threads", "2", "-i", str(wav), "-af", "ebur128", "-f", "null", "-"],
                         capture_output=True, text=True).stderr
    m = re.findall(r"I:\s+(-?\d+\.\d) LUFS", out)
    return float(m[-1]) if m else -30.0


def refine_in(env: Envelope, w: dict, prev_end: float, C: dict = CUT):
    """In-point in the silence before the word; words run together -> the quietest frame between them."""
    # Whisper sometimes collapses a word to ~0 s and misplaces it; its audio then sits before the stamp,
    # so cut in the first silence after the previous word, not the last one before the stamp.
    collapsed = w["end"] - w["start"] < 0.06
    g = C["guard"]   # guard: that silence may start before the previous word's stamped end, up to 1.5 s back
    a = max(prev_end - (0.15 if g and collapsed else 0.05), w["start"] - (1.5 if g and collapsed else 0.6))
    sil = [s for s in env.silences(a, w["start"] + 0.12) if s[1] <= w["start"] + 0.12]
    if not sil:
        t, depth = env.dip(min(prev_end, w["start"]) - 0.06, w["start"] + (0.01 if g else 0.06))   # guard: never inside the word
        return t, env.quiet_run(t) >= 0.04  # a short real gap; a one-frame dip inside voicing is not one
    s0, s1 = (next((s for s in sil if s[0] >= prev_end - 0.05), sil[0]) if collapsed else sil[-1])
    return max(s0, s1 - C["room_in"]), True


def refine_out(env: Envelope, w: dict, next_start: float, C: dict = CUT):
    sil = [s for s in env.silences(w["end"] - 0.15, min(next_start + 0.05, w["end"] + 0.6)) if s[0] >= w["end"] - 0.15]
    # The closed moment of a T or K ("mara|thon") is a short silence with the rest of the word still to come.
    while len(sil) > 1 and sil[0][1] - sil[0][0] < 0.12 and sil[0][1] < next_start - 0.15:
        sil = sil[1:]
    if not sil:
        t, depth = env.dip(w["end"] - (0.01 if C["guard"] else 0.06), max(next_start, w["end"]) + 0.06)
        return t, env.quiet_run(t) >= 0.04
    collapsed = w["end"] - w["start"] < 0.06  # see refine_in
    s0, s1 = ([s for s in sil if s[1] <= next_start + 0.05] or sil)[-1] if collapsed else sil[0]
    return min(s1, s0 + C["room_out"]), True   # room_out past a T or K's closure keeps its release


def to_voice(env: Envelope, t_in: float, t_out: float, first: dict, last: dict, lead: float = 0.2) -> tuple[float, float]:
    """Pull a piece's edges in to just outside the voice: transcript times can stretch the first or last
    word over a pause, which leaves dead air. Only trims inside that word, so no word is lost; edges stay quiet."""
    def voiced(k):  # 50 ms of steady voicing from frame k
        return (env.db[k:k + 5] > env.floor + 12).all()
    quiet3 = lambda t: env.quiet(t, t + 0.03).all()
    # Whisper starts each word where the last one ended, so a pause sits at the head of the word after it:
    # a real pause inside the first word -> start after it. (Never at the tail: there the pause precedes the word.)
    gaps = [g for g in env.silences(t_in, min(first["end"], t_out)) if g[1] - g[0] >= lead]
    t_in = max(t_in, gaps[-1][1] - 0.08) if gaps else t_in
    a, b = int(t_in / HOP_S), int(min(first["end"], t_out) / HOP_S)
    on = next((k * HOP_S for k in range(a, b) if voiced(k)), None)
    if on is not None and on - t_in > lead:
        t = next((on - k * HOP_S for k in range(4, int(lead / HOP_S)) if quiet3(on - k * HOP_S)), None)
        t_in = t if t is not None and t > t_in else t_in
    a, b = int(max(last["start"], t_in) / HOP_S), int(t_out / HOP_S)
    off = next(((k + 5) * HOP_S for k in range(b - 5, a - 1, -1) if voiced(k)), None)
    if off is not None and t_out - off > lead:
        t = next((off + k * HOP_S for k in range(6, int(lead / HOP_S)) if quiet3(off + k * HOP_S - 0.03)), None)
        t_out = t if t is not None and t < t_out else t_out
    return t_in, t_out


def unstretch(ws: list[dict], env: Envelope) -> list[dict]:
    """Pads mode: Whisper stretches a word over the pause before or after it. Move that edge to the voice,
    so pauses are measured from the audio (a 0.15 s+ silence inside a word is a pause, not part of it)."""
    out = []
    for w in ws:
        s, e = w["start"], w["end"]
        sil = [g for g in env.silences(s, e) if g[1] - g[0] >= 0.15]
        tail = [g for g in sil if e - g[1] < 0.05]
        if tail:
            e = tail[0][0]
        head = [g for g in sil if g[1] < e - 0.05]
        if head:
            s = head[-1][1]
        out.append(w | {"start": s, "end": max(e, s + 0.02)})
    return out


def voice_edge(env: Envelope, w: dict, other: float, side: str) -> tuple[float, float]:
    """Where the voice of word `w` starts (side "in") or ends ("out"), read from the audio, for gaps with no silence (crew
    murmur, room): 20 ms over both the gap's sound + 8 dB and the word's peak - 20 dB, then back along its rising edge."""
    g0, g1 = (max(other, w["start"] - 2.0), w["start"] - 0.1) if side == "in" else (w["end"] + 0.1, min(other, w["end"] + 2.0))
    gap = env.db[max(0, int(g0 / HOP_S)):max(0, int(g1 / HOP_S))]
    level = float(np.median(gap)) if len(gap) >= 10 else env.floor
    lo, hi = int((w["start"] - 0.3) / HOP_S), int((w["end"] + 0.5) / HOP_S)
    peak = float(env.db[max(0, lo):hi].max()) if hi > lo else level
    thr = max(level + 8, peak - 20)
    if side == "in":
        k = next((k for k in range(max(1, lo), hi) if env.db[k] >= thr and env.db[k + 1] >= thr), None)
        if k is None:
            return w["start"], level - env.floor
        k0 = k
        while k > lo and env.db[k - 1] > level + 4 and k0 - k < 10:
            k -= 1
        return k * HOP_S, level - env.floor
    k = next((k for k in range(min(len(env.db) - 1, int((w["end"] + 0.3) / HOP_S)), int(w["start"] / HOP_S), -1)
              if env.db[k] >= thr and env.db[k - 1] >= thr), None)
    if k is None:
        return max(w["end"], env.word_end(w)), level - env.floor
    end = k
    while end + 1 < len(env.db) and env.db[end + 1] > level + 4 and end - k < 10:
        end += 1
    return max((end + 1) * HOP_S, env.word_end(w)), level - env.floor


def pad_edges(env: Envelope, first: dict, last: dict, prev_end: float, next_start: float, cfg: dict):
    """Pads mode: `before` / `after` seconds of quiet around the voice itself (transcript word times drift into pauses).
    Each edge then moves to the nearest spot that passes the edge scan, never into the word; none: not ok (tight).
    from_voice: a gap over 0.5 s holding sound (crew murmur between takes) takes its edge from the voice's own
    onset / end, and its ok says so."""
    def snap(t, side, lo, hi):
        for u in [t] + [t + k * d * HOP_S for d in range(1, 16) for k in (-1, 1)]:
            if lo <= u <= hi and not env.speech_at_edge(u, side):
                return u, True
        return t, False
    def murmur(t0, t1):   # a long gap whose sound between the last silence and the voice isn't quiet
        seg = env.db[int(t0 / HOP_S):int(t1 / HOP_S)]
        return len(seg) >= 30 and float(np.median(seg)) - env.floor >= SIL_DB
    ins = env.silences(prev_end - 0.1, first["start"] + 0.6 * (first["end"] - first["start"]))
    vin, room = voice_edge(env, first, prev_end, "in") if cfg["from_voice"] and first["start"] - prev_end > 0.5 else (None, 0)
    if vin is None or (ins and not murmur(ins[-1][1], vin - 0.05)):
        on = ins[-1][1] if ins else first["start"] + 0.02
        a = max(ins[-1][0], on - cfg["before"]) if ins else env.dip(min(prev_end, first["start"]) - 0.06, on)[0]
        a, ok_in = snap(a, "in", prev_end - 0.15, on)
    else:   # murmur or room sound up to the voice: the edge comes from the voice's own onset
        a = env.dip(vin - cfg["before"] - 0.05, vin - 0.03)[0]
        ok_in = True if not env.speech_at_edge(a, "in") else f"set {vin - a:.2f}s before the voice; no silence before it (room sound {room:.0f} dB over room tone)"
    hiss = min(env.word_end(last), next_start - 0.02)
    outs = env.silences(max(hiss, last["start"] + 0.4 * (last["end"] - last["start"])), min(next_start + 0.1, last["end"] + 1.0))
    vout, room = voice_edge(env, last, next_start, "out") if cfg["from_voice"] and next_start - last["end"] > 0.5 else (None, 0)
    if vout is None or (outs and not murmur(vout + 0.05, outs[0][0])):
        off = outs[0][0] if outs else hiss
        b = min(outs[0][1], off + cfg["after"]) if outs else env.dip(off, max(next_start, last["end"]) + 0.06)[0]
        b, ok_out = snap(b, "out", off, next_start + 0.15)
    else:
        b = env.dip(vout + 0.03, vout + cfg["after"] + 0.05)[0]
        ok_out = True if not env.speech_at_edge(b, "out") else f"set {b - vout:.2f}s after the voice; no silence after it (room sound {room:.0f} dB over room tone)"
    return max(0.0, a), min(env.duration, b), ok_in, ok_out


def early_start(env: Envelope, t: float, extra: float = 0.08) -> float:
    """Start up to `extra` earlier, through true room tone only and stopping 20 ms short of the sound before it.
    Players can swallow the first moments of a new sound, and a P or T is ~50 ms: "Pete" plays as "eat"."""
    k = int(round(t / HOP_S))
    n = 0
    while k - n > 0 and n < extra / HOP_S + 2 and env.db[k - n - 1] < env.floor + 6:
        n += 1
    return t - min(extra, max(0, n - 2) * HOP_S)


def nearest_clean(env: Envelope, ws: list[dict], i: int, side: str) -> str:
    """Where the line could start/end instead to land in real silence (words added)."""
    if side == "in":
        for j in range(i - 1, max(-1, i - 4), -1):
            if env.silences(ws[j]["start"] - 0.5, ws[j]["start"] + 0.1):
                return "start earlier at “" + " ".join(w["text"].strip() for w in ws[j:i]) + "”"
    else:
        for j in range(i + 1, min(len(ws), i + 4)):
            if env.silences(ws[j]["end"] - 0.1, ws[j]["end"] + 0.5):
                return "end later after “" + " ".join(w["text"].strip() for w in ws[i + 1:j + 1]) + "”"
    return "no clean cut within 3 words"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("paper_edit", type=Path)
    ap.add_argument("--max-gap", type=float, default=None)
    argv, pack = pack_arg(_sys.argv[1:])
    a = ap.parse_args(argv)
    meta, segs = parse(a.paper_edit)
    folder = Path(meta["footage"])
    S = resolve(SETTINGS, "compile", pack, folder, a.paper_edit.stem)
    global W, H, ZOOM
    W, H = S["canvas"]
    ZOOM = S["zoom"]
    max_gap = S["max_gap"] if a.max_gap is None else a.max_gap
    # the voice the cut plays and is measured on: "<clip>.clean.wav" when clean_voice.py made one, else the camera's
    # own; a cut that mixes the two lists its uncleaned clips in the report and the sidecar (verify.py reads it)
    cleaned_by_clip: dict[str, bool] = {}

    def voice_wav(c: str) -> Path:
        cleaned = folder / "edit" / "audio" / f"{c}{CLEAN}.wav"
        cleaned_by_clip[c] = cleaned.exists()
        return cleaned if cleaned_by_clip[c] else wav_path(folder, c)
    name = meta.get("name", a.paper_edit.stem)
    # Checked before any work: a version the director has seen is never rewritten.
    if (work_dir(folder) / f"{name}.editor.json").exists() and handed_over(work_dir(folder) / f"{name}.editor.json"):
        raise SystemExit(f"{name}.editor.json was already handed over to the director, so it can't be rewritten. "
                         f"Write this round as a new paper edit (the next -vN.md) and compile that.")
    stems = sorted({l["clip"] for s in segs for l in s["lines"]})
    allstems = sorted(p.stem for p in (folder / "edit" / "transcripts").glob("*.json") if not p.name.startswith("._"))
    words = {s: load_words(folder, s) for s in allstems}
    raw = [t for s in allstems for t in tokens(s, words[s])]
    envs = {s: Envelope(voice_wav(s)) for s in stems}
    problems, pieces, unstretched = [], [], {}   # piece: (seg idx, clip, t_in, t_out, word idxs)
    stats = {"fillers_cut": 0, "fillers_kept": 0, "pauses_closed": 0, "tight_edges": 0, "dead_air_trimmed": 0.0}

    for si, seg in enumerate(segs):
        for ln in seg["lines"]:
            toks = text_tokens(ln["text"])
            if not toks:
                continue
            hit = find_line(toks, raw, words, ln["near"], ln["clip"])
            if not hit:
                problems.append(f"NOT FOUND in {ln['clip']} near {fmt(ln['near'])}: “{ln['text']}”")
                continue
            ks, ke, ratio = hit
            if ratio < 1:
                problems.append(f"fuzzy match ({ratio:.0%}) in {ln['clip']} near {fmt(ln['near'])}: “{ln['text']}” — copy the line exactly from interview.md")
            c = raw[ks].clip
            env = envs.setdefault(c, Envelope(voice_wav(c)))
            if S["cut"]["mode"] == "pads" and c not in unstretched:
                unstretched[c] = unstretch(words[c], env)
            ws = unstretched[c] if S["cut"]["mode"] == "pads" else words[c]
            i0, i1 = raw[ks].idx, raw[ke].idx
            keep = [i for i in range(i0, i1 + 1) if not is_filler(ws[i]["text"])]
            # split into runs at fillers and long pauses
            runs, run = [], [keep[0]]
            for p, q in zip(keep, keep[1:]):
                gap = ws[q]["start"] - ws[p]["end"]
                if q != p + 1 or gap > max_gap:
                    runs.append(run); run = [q]
                else:
                    run.append(q)
            runs.append(run)
            cuts = []
            for r in runs:
                prev_end = ws[r[0] - 1]["end"] if r[0] > 0 else 0.0
                nxt = ws[r[-1] + 1]["start"] if r[-1] + 1 < len(ws) else env.duration
                if S["cut"]["mode"] == "pads":
                    t_in, t_out, ok_in, ok_out = pad_edges(env, ws[r[0]], ws[r[-1]], prev_end, nxt, S["cut"])
                else:
                    t_in, ok_in = refine_in(env, ws[r[0]], prev_end, S["cut"])
                    t_out, ok_out = refine_out(env, ws[r[-1]], nxt, S["cut"])
                cuts.append([max(0.0, t_in), min(env.duration, t_out), r, ok_in, ok_out])
            # a cut that can't land in silence is not made: merge the runs back (the um / pause stays)
            merged = [cuts[0]]
            for c2 in cuts[1:]:
                last = merged[-1]
                if c2[0] - last[1] < 0.02 or not last[4] or not c2[3]:
                    between = range(last[2][-1] + 1, c2[2][0])
                    nf = sum(is_filler(ws[i]["text"]) for i in between)
                    stats["fillers_kept"] += nf
                    if nf:
                        problems.append(f"kept {nf} filler(s) at {c} {fmt(ws[last[2][-1]]['end'])}: no clean silence to cut in")
                    last[1], last[2], last[4] = c2[1], last[2] + c2[2], c2[4]
                else:
                    between = range(last[2][-1] + 1, c2[2][0])
                    nf = sum(is_filler(ws[i]["text"]) for i in between)
                    stats["fillers_cut"] += nf
                    stats["pauses_closed"] += int(nf == 0)
                    merged.append(c2)
            for j, (t_in, t_out, r, ok_in, ok_out) in enumerate(merged):
                if S["cut"]["mode"] != "pads":
                    # trim dead air first; a moved edge always lands in real quiet, so it is no longer tight
                    n_in, n_out = to_voice(env, t_in, t_out, ws[r[0]], ws[r[-1]])
                    ok_in, ok_out = ok_in or n_in != t_in, ok_out or n_out != t_out
                    stats["dead_air_trimmed"] += (n_in - t_in) + (t_out - n_out)
                    t_in, t_out = early_start(env, n_in), n_out
                pins = ln.get("pins", {})     # a pinned edge stands where the paper edit says; on sound it is flagged
                if j == 0 and "in" in pins:
                    t_in, ok_in = pins["in"], "pinned on sound" if env.speech_at_edge(pins["in"], "in") else True
                    PINNED.add((c, round(t_in, 3), "in"))
                if j == len(merged) - 1 and "out" in pins:
                    t_out, ok_out = pins["out"], "pinned on sound" if env.speech_at_edge(pins["out"], "out") else True
                    PINNED.add((c, round(t_out, 3), "out"))
                for ok, side, t, i in ((ok_in, "in", t_in, r[0]), (ok_out, "out", t_out, r[-1])):
                    if isinstance(ok, str):
                        problems.append((len(pieces), side, f"{side}-point {c} {fmt(t)} at “{ws[i]['text'].strip()}” {ok}; listen"))
                    elif not ok:
                        _, depth = env.dip(t - 0.005, t + 0.005)
                        problems.append((len(pieces), side, f"tight {side}-point {c} {fmt(t)} at “{ws[i]['text'].strip()}”: no gap, cut at the quietest point "
                                                            f"({depth:.0f} dB over room tone); listen. Or {nearest_clean(env, ws, i, side)}"))
                pieces.append((si, c, t_in, t_out, r, ok_in, ok_out))

    # join: back-to-back lines (the next word, under S["join"] s apart in the source) play on as one piece, with no cut
    gone, kept = set(), []
    pads = S["cut"]["mode"] == "pads"
    for k, p in enumerate(pieces):
        q = kept[-1][1] if kept else None
        # pads: on the gap between voices; lines that overlap in the source join too, so no audio plays twice
        near = q and (p[2] - q[3] <= S["join"] - S["cut"]["before"] - S["cut"]["after"] if pads else -0.1 <= p[2] - q[3] <= S["join"])
        pin = (p[1], round(p[2], 3), "in") in PINNED or q and (q[1], round(q[3], 3), "out") in PINNED   # a pin keeps its cut
        if S["join"] and q and q[0] == p[0] and q[1] == p[1] and p[4][0] == q[4][-1] + 1 and near and not pin:
            gone |= {(kept[-1][2], "out"), (k, "in")}
            kept[-1] = (kept[-1][0], (q[0], q[1], q[2], p[3], q[4] + p[4], q[5], p[6]), k, kept[-1][3] + [p[4][0]])
        else:
            kept.append((k, p, k, []))
    pieces = [p for _, p, _, _ in kept]
    meets = set()   # piece k starts where piece k-1 ends in the source: one continuous take, no cut and no fade between
    if pads:   # two lines in a row that still overlap in the source (across segments, or a long hiss): meet at the quietest point
        for k in range(1, len(pieces)):
            q, p = pieces[k - 1], pieces[k]
            if q[1] == p[1] and q[4][-1] < p[4][0] and p[2] < q[3]:
                W_ = unstretched[p[1]]
                t = envs[p[1]].dip(min(W_[q[4][-1]]["end"], W_[p[4][0]]["start"]), max(W_[q[4][-1]]["end"], W_[p[4][0]]["start"]))[0]
                pieces[k - 1] = (*q[:3], t, q[4], q[5], True)
                pieces[k] = (p[0], p[1], t, *p[3:5], True, p[6])
                gone |= {(kept[k - 1][2], "out"), (kept[k][0], "in")}
                meets.add(k)
    breaks = [b for *_, b in kept]   # first word of each line joined on: captions still end a phrase before it
    problems = [x if isinstance(x, str) else x[2] for x in problems if isinstance(x, str) or (x[0], x[1]) not in gone]
    stats["tight_edges"] = sum(1 for x in problems if x.startswith("tight "))

    # edge scan on the final pieces
    edge_fail = 0
    edge_tight = 0
    for k, (si, c, t_in, t_out, r, ok_in, ok_out) in enumerate(pieces):
        env = envs[c]
        for t, side, ok in ((t_in, "in", ok_in), (t_out, "out", ok_out)):
            if (k if side == "in" else k + 1) in meets:
                continue
            if not ok or isinstance(ok, str):
                edge_tight += 1  # already flagged above with its depth
            elif env.speech_at_edge(t, side):
                edge_fail += 1
                problems.append(f"EDGE SCAN: speech energy at {side}-point {c} {fmt(t)} although it was cut in silence: fix before handing over")

    # project
    rotate = int(meta.get("rotate", 0))
    srcs = {c: source_file(folder, c) for c in sorted({p[1] for p in pieces})}
    rates = {round(frame_rate(p), 3) for p in srcs.values()}
    fps = frame_rate(next(iter(srcs.values()))) if len(rates) == 1 and max(rates) <= 30 else FPS
    f = lambda s: round(s * fps)
    assets, items, pic, dia = {}, {}, [], []
    # A grade that names its `input` goes only on clips shot in that profile; clips that say otherwise, or nothing, keep
    # the camera's colour and are listed in the report.
    want = (S["grade"] or {}).get("input")
    profile = {c: shot_as(p) for c, p in srcs.items()} if want else {}
    graded = {c for c in srcs if S["grade"] and (not want or profile[c] == want)}
    gain = {}
    for c in sorted({p[1] for p in pieces}):
        src = srcs[c]
        probe = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration,size", "-of", "json", str(src)], capture_output=True, text=True).stdout)["format"]
        assets[c] = {"id": c, "type": "video", "path": str(src), "filename": src.name, "size": int(probe["size"]), "mimeType": "video/mp4",
                     "remoteUrl": None, "remoteFileKey": None, "durationInSeconds": float(probe["duration"]), "hasAudioTrack": True, **display_size(src)}
        wv = voice_wav(c)
        assets[f"{c}-audio"] = {"id": f"{c}-audio", "type": "audio", "path": str(wv), "filename": wv.name, "size": wv.stat().st_size, "mimeType": "audio/wav",
                                "remoteUrl": None, "remoteFileKey": None, "durationInSeconds": envs[c].duration}
        gain[c] = max(-10.0, min(20.0, round(S["voice_lufs"] - loudness(wv), 1)))
    at, rows = 0.0, []
    seg_start = {}
    for n, (si, c, t_in, t_out, r, *_ ) in enumerate(pieces, 1):
        d = t_out - t_in
        fr, dur = f(at), f(at + d) - f(at)
        seg_start.setdefault(si, at)
        items[f"v{n}"] = {"id": f"v{n}", "type": "video", "assetId": c, "from": fr, "durationInFrames": dur, "videoStartFromInSeconds": round(t_in, 3),
                          **fill(assets[c], rotate), "opacity": 1, "borderRadius": 0, "playbackRate": 1,
                          "keepAspectRatio": True, "isDraggingInTimeline": False, "decibelAdjustment": -60,
                          "audioFadeInDurationInSeconds": 0, "audioFadeOutDurationInSeconds": 0, "fadeInDurationInSeconds": 0, "fadeOutDurationInSeconds": 0,
                          "cropLeft": 0, "cropTop": 0, "cropRight": 0, "cropBottom": 0, **({"grade": S["grade"]} if c in graded else {})}
        items[f"d{n}"] = {"id": f"d{n}", "type": "audio", "assetId": f"{c}-audio", "from": fr, "durationInFrames": dur, "audioStartFromInSeconds": round(t_in, 3),
                          "top": 0, "left": 0, "width": 100, "height": 100, "opacity": 1, "playbackRate": 1, "isDraggingInTimeline": False,
                          "decibelAdjustment": gain[c], "audioFadeInDurationInSeconds": 0 if n - 1 in meets else 0.012,
                          "audioFadeOutDurationInSeconds": 0 if n in meets else 0.012}
        pic.append(f"v{n}"); dia.append(f"d{n}")
        at += d
    runtime = at
    if S["tail"] > 0 and pieces:            # hold the picture and room sound past the last word
        n = len(pieces)
        for k in (f"v{n}", f"d{n}"):
            items[k]["durationInFrames"] += f(S["tail"])
    tracks = [
        {"id": "track-V1-A-roll", "name": "V1", "type": "video", "label": "A-roll picture", "items": pic, "hidden": False, "muted": False},
        {"id": "track-A1-dialogue", "name": "A1", "type": "audio", "label": "Dialogue", "items": dia, "hidden": False, "muted": False},
    ]
    proj = {"version": 1, "name": name, "state": {"fps": fps, "compositionWidth": W, "compositionHeight": H, "tracks": tracks,
            "assets": assets, "items": items, "deletedAssets": [], "comments": [],
            **({"exportBitrate": S["export_bitrate"]} if S["export_bitrate"] else {}),
            **({"exportLoudness": S["export_loudness"]} if S["export_loudness"] is not None else {})}}
    out_dir = work_dir(folder)
    out_dir.mkdir(exist_ok=True)
    out = out_dir / f"{name}.editor.json"
    out.write_text(json.dumps(proj, indent=1))
    any_clean = any(cleaned_by_clip.values())
    raw_voice = {c for c, v in cleaned_by_clip.items() if not v} if any_clean else set()
    # sidecar: timeline frames -> segment + source, so comments.py can place the director's notes
    side, at2 = [], 0.0
    for (si, c, t_in, t_out, r, *_), brk in zip(pieces, breaks):
        pin = [s for s, t in (("in", t_in), ("out", t_out)) if (c, round(t, 3), s) in PINNED]
        side.append({"segment": segs[si]["label"], "clip": c, "from": f(at2), "to": f(at2 + t_out - t_in), "in": round(t_in, 3), "out": round(t_out, 3),
                     **({"breaks": brk} if brk else {}), **({"pin": pin} if pin else {})})
        at2 += t_out - t_in
    out.with_name(f"{name}.pieces.json").write_text(json.dumps({"paper_edit": str(a.paper_edit.resolve()), "footage": str(folder), "pieces": side,
                                                                    **({"audio_suffix": CLEAN} if any_clean else {}),
                                                                    **({"raw_audio": sorted(raw_voice)} if raw_voice else {})}, indent=1))

    # report
    if want and len(graded) < len(srcs):
        left = ", ".join(f"{c} ({profile[c] or 'profile not recorded'})" for c in sorted(set(srcs) - graded))
        problems.insert(0, f"no grade on {left}: the pack's grade is for {want} footage")
    if raw_voice:
        problems.insert(0, f"played the camera's own sound for {', '.join(sorted(raw_voice))} and the cleaned voice for "
                           f"the rest: no <clip>{CLEAN}.wav for those yet (tools/clean_voice.py makes them)")
    roles = [s["role"] for s in segs]
    qs = [s for s in segs if re.match(r"^Q\d", s["role"])]
    seg_dur = {}
    for si, c, t_in, t_out, r, *_ in pieces:
        seg_dur[si] = seg_dur.get(si, 0) + t_out - t_in
    B = S["brief"] or {}   # a pack's format checks (look/compile.json "brief"); none: runtime, ums and edges only
    rt = B.get("runtime")
    check = [(runtime <= rt["max"], f"Runtime {fmt(runtime)} ({rt['text']})" + (" — over target" if rt["target"] + 5 < runtime <= rt["max"] else ""))
             if rt else (True, f"Runtime {fmt(runtime)}")]
    for c in B.get("checks", []):
        if "roles" in c:      # these segment roles, in order, from position `at`
            ok = roles[c.get("at", 0):c.get("at", 0) + len(c["roles"])] == c["roles"]
        elif "questions" in c:   # how many Q segments; `short` = [n, seconds]: n is enough when the cut runs past that long
            lo, hi = c["questions"]
            ok = lo <= len(qs) <= hi or (bool(c.get("short")) and len(qs) == c["short"][0] and runtime > c["short"][1])
        else:                 # no Q segment's label matches `not_label`
            ok = not any(re.search(c["not_label"], s["label"], re.I) for s in qs)
        check.append((ok, c["text"].replace("{n}", str(len(qs)))))
    check += [
        (stats["fillers_kept"] == 0, f"No ums left ({stats['fillers_cut']} cut, {stats['fillers_kept']} kept for lack of a clean gap)"),
        (edge_fail == 0, f"Edge scan: {2 * (len(pieces) - len(meets)) - edge_fail - edge_tight}/{2 * (len(pieces) - len(meets))} cuts in real silence, "
                         f"{edge_tight} where words run together (cut at the quietest point, listed under Flags), {edge_fail} failed"),
    ]
    R = [f"# {name} — A-roll report", "", f"Paper edit: `{a.paper_edit}`  ", f"Project: `{out}`", "",
         "## Brief checklist", ""] + [f"- [{'x' if ok else ' '}] {t}" for ok, t in check] + [
         "", "## Segments", "", "| # | Segment | Plays at | Length | Cuts |", "|---|---|---|---|---|"]
    for si, s in enumerate(segs):
        n = sum(1 for p in pieces if p[0] == si)
        R.append(f"| {si + 1} | {s['label']} | {fmt(seg_start.get(si, 0))} | {seg_dur.get(si, 0):.1f}s | {max(0, n - 1)} |")
    R += ["", f"{len(pieces)} pieces; {stats['fillers_cut']} ums cut; {stats['pauses_closed']} pauses over {max_gap}s closed; "
          f"{stats['dead_air_trimmed']:.1f}s of dead air trimmed at line edges.", "",
          "## Flags", ""] + ([f"- {p}" for p in problems] or ["- none"])
    R += ["", "## The cut, as heard", ""]
    for si, s in enumerate(segs):
        txt = " ".join(" ".join(words[c][i]["text"].strip() for i in r) for sj, c, _, _, r, *_ in pieces if sj == si)
        R.append(f"**{s['label']}** — {txt}  ")
    rep = a.paper_edit.with_suffix(".report.md")
    rep.write_text("\n".join(R) + "\n")
    print(f"{out}\n{rep}\nruntime {fmt(runtime)}, {len(pieces)} pieces, {len(problems)} flags")
    if raw_voice:
        print(f"  ..  {problems[0]}")
    for ok, t in check:
        print(("  OK  " if ok else "  !!  ") + t)


if __name__ == "__main__":
    main()
