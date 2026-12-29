"""Line up a final transcript against the raw transcripts: the story IS the cut.

Two uses, one matcher:
- paper-edit lines the agent copied from interview.md -> exact raw word spans (compile.py)
- a posted/rough cut's transcript -> the spans the editor kept, in their order (answer_key.py)
Fillers are ignored on both sides, so "um" never decides a match.
"""
from __future__ import annotations

from dataclasses import dataclass
from difflib import SequenceMatcher

from common import is_filler, norm


@dataclass
class Tok:
    clip: str
    idx: int      # index into that clip's words
    t: str


def tokens(clip: str, words: list[dict]) -> list[Tok]:
    return [Tok(clip, i, norm(w["text"])) for i, w in enumerate(words)
            if norm(w["text"]) and not is_filler(w["text"])]


def text_tokens(text: str) -> list[str]:
    return [norm(x) for x in text.split() if norm(x) and not is_filler(x)]


def find_line(line: list[str], raw: list[Tok], words: dict[str, list[dict]], near: float | None,
              clip: str | None) -> tuple[int, int, float] | None:
    """Best placement of a copied line in the raw: (start pos, end pos in raw, match ratio).
    Exact runs first, nearest to `near` seconds; else the best fuzzy window."""
    pool = [k for k, r in enumerate(raw) if clip is None or r.clip == clip]
    n = len(line)
    hits = []
    for k in pool:
        if raw[k].t == line[0] and k + n <= len(raw) and all(raw[k + j].t == line[j] and raw[k + j].clip == raw[k].clip for j in range(n)):
            hits.append(k)
    def dist(k):
        if near is None:
            return 0
        return abs(words[raw[k].clip][raw[k].idx]["start"] - near)
    if hits:
        k = min(hits, key=dist)
        return k, k + n - 1, 1.0
    best = None
    for k in pool:
        win = [r.t for r in raw[k:k + n + 3] if r.clip == raw[k].clip]
        sm = SequenceMatcher(None, line, win, autojunk=False)
        r = sm.ratio()
        if r >= 0.6:
            blocks = [b for b in sm.get_matching_blocks() if b.size]
            if not blocks:
                continue
            s, e = k + blocks[0].b, k + blocks[-1].b + blocks[-1].size - 1
            score = (r, -dist(k))
            if best is None or score > best[0]:
                best = (score, s, e, r)
    return (best[1], best[2], best[3]) if best else None


def answer_key(final: list[str], raw: list[Tok], min_run: int = 3):
    """Reorder-aware: repeatedly take the longest run shared by an unmatched stretch of the final
    transcript and anywhere in the raw. Returns [(final_start, final_end, raw_start, raw_end)] in final order."""
    rt = [r.t for r in raw]
    sm = SequenceMatcher(None, final, rt, autojunk=False)
    out = []

    def rec(lo, hi):
        if hi - lo < min_run:
            return
        m = sm.find_longest_match(lo, hi, 0, len(rt))
        if m.size < min_run:
            return
        rec(lo, m.a)
        out.append((m.a, m.a + m.size - 1, m.b, m.b + m.size - 1))
        rec(m.a + m.size, hi)

    rec(0, len(final))
    # Short runs ("in the elevator", "I want to") occur in many places: put each one next to
    # its neighbours in the raw rather than wherever the longest-match search found it first.
    for i, (fa, fb, ra, rb) in enumerate(out):
        n = fb - fa + 1
        if n >= 6:
            continue
        refs = []
        prev = next((b for b in reversed(out[:i]) if b), None)
        if prev:
            refs.append(prev[3])
        if i + 1 < len(out):
            refs.append(out[i + 1][2])
        if not refs:
            continue
        cands = [k for k in range(len(rt) - n + 1) if rt[k:k + n] == final[fa:fb + 1]]
        k = min(cands, key=lambda k: min(abs(k - r) for r in refs))
        # far from both neighbours = a coincidence (the real words were transcribed differently): drop it
        out[i] = (fa, fb, k, k + n - 1) if min(abs(k - r) for r in refs) <= 80 else None
    return [b for b in out if b]
