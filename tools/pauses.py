#!/usr/bin/env python3
"""Close the pauses in a cut: measures each pause between kept words from the audio, closes those over max_pause down
to the pads and writes <name>-tight (or --name) beside it, with its pieces record. The cut is read off the A-roll
track (cut.py), so hand edits stay. Captions, B-roll and graphics move with the cut (timemap.py).
No cut may clip a word: each new edge passes the shared edge scan, or (breaths on) sits in breath at its quietest point."""
import argparse
import copy
import json
import re
import sys
import wave
from collections import Counter
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from compile import unstretch  # noqa: E402
from look import pack_arg, resolve  # noqa: E402
from common import HOP, Envelope, is_filler, load_words  # noqa: E402
from cut import cut_of  # noqa: E402
from timemap import TimeMap, retime  # noqa: E402

SETTINGS = Path(__file__).with_name("pauses.settings.json")
EDGE = 0.03   # the shared edge scan's width
GAP = 0.03    # a cut stays at least this far from a word
AIM = 0.06    # a cut sits at the quietest point within this of its pad


_PCM: dict = {}


def voiced(env: Envelope, t: float) -> bool:
    """Pitch (75-400 Hz) in the EDGE seconds either side of a cut: voice runs through it, which breath and room noise
    don't, even where it sits as low as they do. Frames within 4 dB of room tone don't count."""
    return pitched(env, t - EDGE, t) or pitched(env, t, t + EDGE)


def pitched(env: Envelope, a: float, b: float) -> bool:
    if not (env.db[max(0, int(a / HOP)): int(b / HOP) + 1] > env.floor + 4).any():
        return False
    if env.path not in _PCM:
        with wave.open(str(env.path)) as w:
            x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32)
            _PCM[env.path] = x.reshape(-1, w.getnchannels()).mean(axis=1) if w.getnchannels() > 1 else x
    x = _PCM[env.path][max(0, int(a * env.sr)): int(b * env.sr)]
    x = x - x.mean()
    lo, hi = int(env.sr / 400), int(env.sr / 75)
    if len(x) < hi + 64:
        return False
    best = max((float(np.dot(x[:-k], x[k:])) / (np.sqrt(np.dot(x[:-k], x[:-k]) * np.dot(x[k:], x[k:])) + 1e-9) for k in range(lo, hi)), default=0.0)
    return best > 0.6


def collapsed(w: dict) -> bool:
    """Whisper stamped this word near 0 s long: its sound isn't where the stamp says."""
    return w["end"] - w["start"] < 0.06


def edge(env: Envelope, t: float, side: str, S: dict) -> str | None:
    """'silence' if the edge passes the shared scan; 'breath' if only breath is there and breaths count; else None.
    With guard on, an edge carrying pitch is voice, whatever its level."""
    if S["guard"] and voiced(env, t):
        return None
    if not env.speech_at_edge(t, side):
        return "silence"
    if S["breaths"]:
        a, b = (t, t + EDGE) if side == "in" else (t - EDGE, t)
        seg = env.db[max(0, int(a / HOP)): int(b / HOP) + 1]
        if len(seg) and (seg < env.floor + S["breath_db"]).all():
            return "breath"
    return None


def place(env: Envelope, lo: float, hi: float, side: str, S: dict, aim: float):
    """The quietest 10 ms point in [lo, hi] near `aim` (10 dB per AIM away) whose edge passes; (time, kind) or None."""
    a, b = max(0, int(lo / HOP)), int(hi / HOP)
    level = lambda k: (env.db[k] if k < len(env.db) else 0) + 10 * abs(k * HOP - aim) / AIM
    for k in sorted(range(a, b + 1), key=level):
        t = k * HOP
        kind = edge(env, t, side, S)
        if kind:
            return t, kind
    return None


def hissed(ws: list[dict], env: Envelope) -> list[dict]:
    """Each word ends where its sound ends: a trailing s, f or th runs on quietly past the transcript (common.word_end)."""
    return [w | {"end": max(w["end"], min(env.word_end(w), (ws[i + 1]["start"] if i + 1 < len(ws) else env.duration) - 0.02))}
            for i, w in enumerate(ws)]


def spoken(piece: dict, words: list[dict]) -> list[dict]:
    return [w for w in words if piece["in"] <= (w["start"] + w["end"]) / 2 <= piece["out"]]


def seams(pieces: list[dict], words: dict, envs: dict, S: dict, log: list) -> list[list]:
    """The pause across each seam (one piece's tail + the next one's lead-in, or the opening lead-in) closed to the
    pads by moving edges inward: [[in, out, in_kind, out_kind]] per piece. The last piece's tail is left alone."""
    edges = [[p["in"], p["out"], None, None] for p in pieces]
    for n, p in enumerate(pieces):
        ws, env = spoken(p, words[p["clip"]]), envs[p["clip"]]
        if not ws:
            continue
        lead = ws[0]["start"] - p["in"]
        prev = pieces[n - 1] if n else None
        pws = spoken(prev, words[prev["clip"]]) if prev else []
        tail = (prev["out"] - pws[-1]["end"]) if pws else 0.0
        if lead + tail <= S["max_pause"] or S["guard"] and (collapsed(ws[0]) or pws and collapsed(pws[-1])):
            continue
        before = lead + tail
        if pws and tail > S["after"] + AIM and "out" not in prev.get("pin", ()):   # a pinned edge stays
            o = place(envs[prev["clip"]], pws[-1]["end"] + max(GAP, S["after"] - AIM), pws[-1]["end"] + S["after"] + AIM, "out", S, pws[-1]["end"] + S["after"])
            if o:
                edges[n - 1][1], edges[n - 1][3] = o
                tail = o[0] - pws[-1]["end"]
        want = max(S["before"], S["after"] + S["before"] - tail)   # the seam keeps both pads in all
        if lead > want + AIM and "in" not in p.get("pin", ()):
            i = place(env, max(p["in"], ws[0]["start"] - want - AIM), ws[0]["start"] - max(GAP, want - AIM), "in", S, ws[0]["start"] - want)
            if i:
                edges[n][0], edges[n][2] = i
                lead = ws[0]["start"] - i[0]
        kinds = {edges[n][2], edges[n - 1][3] if n else None}
        log.append(("closed" if lead + tail < before else "kept", p["clip"], ws[0]["start"], before, before - lead - tail,
                    "breath" if "breath" in kinds else "silence" if lead + tail < before else "no clean cut"))
    return edges


def tighten(piece: dict, edges: list, words: list[dict], env: Envelope, S: dict, log: list):
    """Split one piece at its closable pauses: [(in, out, fade_in_kind, fade_out_kind)]."""
    inside = [w for w in spoken(piece, words) if edges[0] <= w["start"] and w["end"] <= edges[1]]
    out, start, start_kind = [], edges[0], edges[2]
    for A, B in zip(inside, inside[1:]):
        pause = B["start"] - A["end"]
        if pause <= S["max_pause"] or S["guard"] and (collapsed(A) or collapsed(B)):
            continue
        o = place(env, A["end"] + max(GAP, S["after"] - AIM), min(A["end"] + S["after"] + AIM, B["start"] - GAP - 0.05), "out", S, A["end"] + S["after"])
        i = o and place(env, max(o[0] + 0.05, B["start"] - S["before"] - AIM), B["start"] - max(GAP, S["before"] - AIM), "in", S, B["start"] - S["before"])
        if not (o and i) or i[0] - o[0] < 0.05 or o[0] <= start:
            log.append(("kept", piece["clip"], A["end"], pause, 0.0, "no clean cut"))
            continue
        log.append(("closed", piece["clip"], A["end"], pause, i[0] - o[0], "breath" if "breath" in (o[1], i[1]) else "silence"))
        out.append((start, o[0], start_kind, o[1]))
        start, start_kind = i[0], i[1]
    out.append((start, edges[1], start_kind, edges[3]))
    return out


HEAR = 1.5   # seconds of the cut heard either side of a join when re-checking it


def recheck(new: list, pieces: list[dict], edges: list, paths: dict, log: list) -> list:
    """Hear every join this tool made twice with the same model: as compile left it (pause in) and as closed, with the
    same outer edges. A join whose closed version loses a word the uncut one has goes back to compile's edges, so soft
    speech the transcript placed in a "pause" is never cut out. Word times can't be trusted there; hearing it can."""
    from faster_whisper import WhisperModel
    model = WhisperModel("small.en", device="cpu", compute_type="int8", cpu_threads=2)
    cache = {}

    def pcm(clip: str, a: float, b: float) -> np.ndarray:
        if clip not in cache:
            with wave.open(str(paths[clip])) as w:
                x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
                if w.getnchannels() > 1:
                    x = x.reshape(-1, w.getnchannels()).mean(axis=1)
                cache[clip] = np.interp(np.arange(0, len(x), w.getframerate() / 16000), np.arange(len(x)), x).astype(np.float32)
        y = cache[clip]
        return y[max(0, int(a * 16000)): max(0, int(b * 16000))]

    def heard(*parts) -> Counter:
        segs, _ = model.transcribe(np.concatenate(parts), language="en", beam_size=5, condition_on_previous_text=False)
        ws = (re.sub(r"[^a-z0-9']", "", w.lower()) for s in segs for w in s.text.split())
        return Counter(w for w in ws if w and not is_filler(w))   # a filler the join removed isn't a lost word

    out, m = [list(x) for x in new], 1
    n0, i0, _, k0, _ = out[0]
    if k0:                                       # the opening lead-in, trimmed before the first word
        c, old = pieces[n0]["clip"], pieces[n0]["in"]
        lost = heard(pcm(c, old, i0 + HEAR)) - heard(pcm(c, i0, i0 + HEAR))
        if lost:
            log.append(("reheard", c, i0, i0 - old, 0.0, " ".join(sorted(lost.elements()))))
            out[0][1], out[0][3] = old, None
    while m < len(out):
        (na, _, oa, _, ka), (nb, ib, _, kb, _) = out[m - 1], out[m]
        if not (ka or kb):                       # compile's own join, not one this tool made
            m += 1
            continue
        ca, cb = pieces[na]["clip"], pieces[nb]["clip"]
        old_out = pieces[na]["out"] if na != nb else None      # a split inside one piece was continuous audio
        old_in = pieces[nb]["in"] if na != nb else None
        uncut = heard(pcm(ca, oa - HEAR, old_out), pcm(cb, old_in, ib + HEAR)) if na != nb else heard(pcm(ca, oa - HEAR, ib + HEAR))
        # a split inside one piece: each side heard alone, so the hard join itself can't cost a word
        closed = heard(pcm(ca, oa - HEAR, oa)) + heard(pcm(cb, ib, ib + HEAR)) if na == nb else heard(pcm(ca, oa - HEAR, oa), pcm(cb, ib, ib + HEAR))
        lost = uncut - closed
        if not lost:
            m += 1
            continue
        log.append(("reheard", ca, oa, ib - oa, 0.0, " ".join(sorted(lost.elements()))))
        if na == nb:                             # put the split back: one segment again
            out[m - 1][2], out[m - 1][4] = out[m][2], out[m][4]
            del out[m]
        else:                                    # the seam keeps compile's edges
            out[m - 1][2], out[m - 1][4] = old_out, None
            out[m][1], out[m][3] = old_in, None
            m += 1
    return [tuple(x) for x in out]


def aroll(st: dict) -> tuple[int, int, list[str], list[str]]:
    """The cut: its picture (the first video track) and its dialogue (the audio track that plays alongside it, item for
    item), in time order, with both tracks' places in the list."""
    items, tracks = st["items"], st["tracks"]
    span = lambda i: (items[i]["from"], items[i]["durationInFrames"])
    pt = next(k for k, t in enumerate(tracks) if t.get("type") != "audio")
    pic = sorted(tracks[pt]["items"], key=lambda i: items[i]["from"])
    spans = {span(i) for i in pic}
    audio = [k for k, t in enumerate(tracks) if t.get("type") == "audio"]
    dt = max(audio, key=lambda k: sum(span(i) in spans for i in tracks[k]["items"]), default=None)
    dia = sorted((i for i in tracks[dt]["items"] if span(i) in spans), key=lambda i: items[i]["from"]) if dt is not None else []
    if [span(i) for i in pic] != [span(i) for i in dia] or any(items[i].get("playbackRate", 1) != 1 for i in pic):
        raise SystemExit("The cut's picture and dialogue don't line up clip for clip (or a clip is sped up): not a cut this tool can tighten")
    return pt, dt, pic, dia


def pieces_of(src: Path, st: dict) -> tuple[dict, bool]:
    """The cut as it plays now (cut.py): compile's record while it matches the A-roll track, else the track itself.
    True when its edges were already heard by the tool that made them."""
    return cut_of(src, st)


def assemble(st: dict, pt: int, dt: int, pic: list[str], dia: list[str], pieces: list[dict], new: list, S: dict, tail: int, words_cut: bool = False):
    """A copy of the timeline with the cut rebuilt from `new` [(piece, in, out, in_kind, out_kind)] and every other
    layer moved with it. Returns (state, the pieces as cut, what moved, the new runtime). Shared with drop.py."""
    items, fps = st["items"], st["fps"]
    f = lambda s: round(s * fps)
    st2 = copy.deepcopy(st)
    taken = set(st["items"]) - set(pic) - set(dia)
    uid = lambda p, m: next(x for x in [f"{p}{m}"] + [f"{p}{m}-{k}" for k in range(1, 99)] if x not in taken)
    out_items, v_ids, d_ids, side_out, spans, at = {}, [], [], [], [], 0.0
    for m, (n, t_in, t_out, k_in, k_out) in enumerate(new, 1):
        d = t_out - t_in
        fr, dur = f(at), f(at + d) - f(at)
        if m == len(new):
            dur += tail
        spans.append((items[pic[n]]["from"] / fps + t_in - pieces[n]["in"], items[pic[n]]["from"] / fps + t_out - pieces[n]["in"], at))
        v = dict(items[pic[n]], id=uid("v", m), **{"from": fr}, durationInFrames=dur, videoStartFromInSeconds=round(t_in, 3))
        da = dict(items[dia[n]], id=uid("d", m), **{"from": fr}, durationInFrames=dur, audioStartFromInSeconds=round(t_in, 3))
        if k_in == "breath":
            da["audioFadeInDurationInSeconds"] = S["breath_fade"]
        if k_out == "breath":
            da["audioFadeOutDurationInSeconds"] = S["breath_fade"]
        out_items[v["id"]], out_items[da["id"]] = v, da
        v_ids.append(v["id"]); d_ids.append(da["id"])
        side_out.append({**{k: x for k, x in pieces[n].items() if k not in ("from", "to", "in", "out", "pin")},
                         "from": fr, "to": f(at + d), "in": round(t_in, 3), "out": round(t_out, 3)})
        at += d
    moved = retime(st2, TimeMap(spans), set(pic) | set(dia), words_cut)
    for i in pic + dia:
        del st2["items"][i]
    st2["items"].update(out_items)
    st2["tracks"][pt]["items"] = v_ids
    st2["tracks"][dt]["items"] = d_ids + [i for i in st2["tracks"][dt]["items"] if i not in set(dia)]
    return st2, side_out, moved, at


def tail_of(st: dict, pic: list[str], pieces: list[dict]) -> int:
    """Frames the last clip runs past its piece's out (compile's rounding remainder), kept on the new last clip."""
    f = lambda s: round(s * st["fps"])
    total = sum(p["out"] - p["in"] for p in pieces)
    return st["items"][pic[-1]]["durationInFrames"] - (f(total) - f(total - (pieces[-1]["out"] - pieces[-1]["in"])))


def settings(side: dict, pack) -> dict:
    return resolve(SETTINGS, "pauses", pack, Path(side["footage"]), Path(side["paper_edit"]).stem if side.get("paper_edit") else None)


def heard(st: dict, dia: list[str], side: dict) -> tuple[dict, dict]:
    """Each clip's audio envelope and its words, their edges moved to where the voice starts and stops."""
    envs, words, footage = {}, {}, Path(side["footage"])
    for n, p in enumerate(side["pieces"]):
        c = p["clip"]
        if c not in envs:
            envs[c] = Envelope(Path(st["assets"][st["items"][dia[n]]["assetId"]]["path"]))
            try:
                words[c] = hissed(unstretch(load_words(footage, c), envs[c]), envs[c])
            except FileNotFoundError:
                raise SystemExit(f"No transcript of {c} in {footage}/edit/transcripts: transcribe the shoot first")
    return envs, words


def main():
    argv, pack = pack_arg(sys.argv[1:])
    a = argparse.ArgumentParser(description=__doc__)
    a.add_argument("timeline", type=Path, help="the cut, or a video with captions and B-roll on it (<name>.editor.json)")
    a.add_argument("--max", type=float, help="close pauses longer than this (overrides max_pause)")
    a.add_argument("--breaths", action=argparse.BooleanOptionalAction, help="count breath and mouth noise as pause")
    a.add_argument("--guard", action=argparse.BooleanOptionalAction, help="no pause closed beside a collapsed word; a voiced edge is never a cut")
    a.add_argument("--recheck", action=argparse.BooleanOptionalAction, help="hear each closed join; keep compile's edges where a word is lost")
    a.add_argument("--name", help="the new timeline's name (default <name>-tight)")
    args = a.parse_args(argv)
    src = args.timeline.resolve()
    name = src.name.removesuffix(".editor.json")
    proj = json.loads(src.read_text())
    st = proj["state"]
    pt, dt, pic, dia = aroll(st)
    side, checked = pieces_of(src, st)
    S = settings(side, pack)
    if args.max is not None:
        S["max_pause"] = args.max
    if args.breaths is not None:
        S["breaths"] = args.breaths
    if args.recheck is not None:
        S["recheck"] = args.recheck
    if args.guard is not None:
        S["guard"] = args.guard
    pieces = side["pieces"]
    total = sum(p["out"] - p["in"] for p in pieces)
    tail = tail_of(st, pic, pieces)

    envs, words = heard(st, dia, side)
    log, new = [], []
    edges = seams(pieces, words, envs, S, log)
    for n, p in enumerate(pieces):
        for a_, b_, k_in, k_out in tighten(p, edges[n], words[p["clip"]], envs[p["clip"]], S, log):
            new.append((n, a_, b_, k_in, k_out))
    if S["recheck"]:
        new = recheck(new, pieces, edges, {p["clip"]: envs[p["clip"]].path for p in pieces}, log)

    new_name = args.name or f"{name}-tight"
    st2, side_out, moved, at = assemble(st, pt, dt, pic, dia, pieces, new, S, tail)
    out = src.with_name(f"{new_name}.editor.json")
    if out == src:
        raise SystemExit("--name is the timeline's own name: give the new version a new one")
    out.write_text(json.dumps(dict(proj, name=new_name, state=st2), indent=1))
    rec = {k: v for k, v in side.items() if k != "from_track"}      # every edge is heard below
    out.with_name(f"{new_name}.pieces.json").write_text(json.dumps(dict(rec, pieces=side_out), indent=1))

    closed = [x for x in log if x[0] == "closed"]
    reheard = [x for x in log if x[0] == "reheard"]
    kept = [x for x in log if x[0] == "kept"]
    saved = sum(x[4] for x in closed)
    print(f"{len(closed) - len(reheard)} pauses over {S['max_pause']}s closed ({sum(x[5] == 'breath' for x in closed)} in breath), {saved:.1f}s saved; "
          f"runtime {int(total // 60)}:{total % 60:04.1f} -> {int(at // 60)}:{at % 60:04.1f}")
    for x in sorted(closed, key=lambda x: -x[4])[:5]:
        print(f"  {x[1]} {x[2]:7.2f}s: {x[3]:.2f}s pause -> {x[3] - x[4]:.2f}s ({x[5]})")
    if kept:
        print(f"{len(kept)} left as they were (no clean cut), the longest {max(x[3] for x in kept):.2f}s")
    if S["recheck"]:
        print(f"Re-heard every join: {len(reheard)} put back to compile's edges, a word heard only with the pause in")
        for x in reheard:
            print(f"  {x[1]} {x[2]:7.2f}s: lost \"{x[5]}\"")
    # The edges this tool made are scanned; so are the ones it kept when the cut was read off a hand-edited track.
    # A kept edge of a cut compile made was scanned by its compile report.
    scan, hand, carried, loud = {"silence": 0, "breath": 0, None: 0}, {"silence": 0, "breath": 0, None: 0}, 0, []
    for n, t_in, t_out, k_in, k_out in new:
        env = envs[pieces[n]["clip"]]
        for t, s, k in ((t_in, "in", k_in), (t_out, "out", k_out)):
            if k:
                scan[edge(env, t, s, S)] += 1
            elif not checked:
                k = edge(env, t, s, S)
                hand[k] += 1
                if k is None:
                    loud.append(f"{pieces[n]['clip']} {s} at {t:.2f}s")
            else:
                carried += 1
    made = sum(scan.values())
    if moved["captions"] or moved["items"]:
        print(f"Moved with the cut: {moved['captions']} caption pages, {moved['items']} other items"
              + (f"; {len(moved['dropped'])} dropped, inside a closed pause: {', '.join(moved['dropped'])}" if moved["dropped"] else ""))
    print(f"Edge scan of the {made} new cuts: {scan['silence']} in real silence, {scan['breath']} in breath, {scan[None]} with sound at the edge"
          + (f"; {carried} edges kept from the cut" if checked else ""))
    if not checked:
        print(f"Edge scan of the {sum(hand.values())} edges kept from a hand-edited cut: {hand['silence']} in real silence, "
              f"{hand['breath']} in breath, {hand[None]} with sound at the edge" + (f" ({'; '.join(loud)}, camera time)" if loud else ""))
    print(f"-> {out}")


if __name__ == "__main__":
    main()
