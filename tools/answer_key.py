"""What an editor kept: align a finished cut's transcript to the raw and write it as a paper edit.

Usage: answer_key.py <footage folder> <cut transcript.json> <out.md>
The output uses the same line format compile.py reads, so an editor's cut can be re-built,
and an agent's paper edit can be compared to it line by line.
"""
from __future__ import annotations

import sys as _sys
from pathlib import Path as _P
_sys.path.insert(0, str(_P(__file__).resolve().parent))  # run with python -I

import json
import sys
from pathlib import Path

from align import answer_key, text_tokens, tokens
from common import load_words


def fmt(t: float) -> str:
    return f"{int(t // 60):02d}:{t % 60:04.1f}"


def main() -> None:
    folder, cut, out = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
    stems = sorted(p.stem for p in (folder / "edit" / "transcripts").glob("*.json") if not p.name.startswith("._"))
    words = {s: load_words(folder, s) for s in stems}
    raw = [t for s in stems for t in tokens(s, words[s])]
    cw = [w for w in json.loads(cut.read_text())["words"] if w.get("type") == "word"]
    final = text_tokens(" ".join(w["text"] for w in cw))
    # map final token positions back to cut words (for cut-side timestamps)
    ftime, k = [], 0
    for w in cw:
        for _ in text_tokens(w["text"]):
            ftime.append(w["start"])
    blocks = answer_key(final, raw)
    # merge blocks that continue in the same clip with only a few raw words skipped
    spans = []
    for fa, fb, ra, rb in blocks:
        if spans and raw[ra].clip == raw[spans[-1][3]].clip and 0 <= ra - spans[-1][3] - 1 <= 6 and fa - spans[-1][1] - 1 <= 2:
            spans[-1][1], spans[-1][3] = fb, rb
            spans[-1][4] += 1
        else:
            spans.append([fa, fb, ra, rb, 1])
    matched = sum(b - a + 1 for a, b, *_ in blocks)
    L = [f"# Answer key: {cut.name}", f"footage: {folder}", "",
         f"{matched}/{len(final)} cut words found in the raw ({100 * matched / max(1, len(final)):.0f}%). "
         "Each line: raw clip + raw time | the raw words kept. `@cut mm:ss` is where it plays in the cut.", ""]
    for fa, fb, ra, rb, nb in spans:
        c = raw[ra].clip
        i0, i1 = raw[ra].idx, raw[rb].idx
        txt = " ".join(w["text"].strip() for w in words[c][i0:i1 + 1])
        L.append(f"{c} {fmt(words[c][i0]['start'])} | {txt}")
        L.append(f"   @cut {fmt(ftime[fa])}  ({words[c][i1]['end'] - words[c][i0]['start']:.1f}s raw{', ' + str(nb - 1) + ' inner cut(s)' if nb > 1 else ''})")
    unmatched = []
    covered = set()
    for fa, fb, *_ in blocks:
        covered.update(range(fa, fb + 1))
    run = []
    for i, t in enumerate(final):
        if i not in covered:
            run.append(t)
        elif run:
            unmatched.append(" ".join(run)); run = []
    if run:
        unmatched.append(" ".join(run))
    if unmatched:
        L += ["", "## Not found in the raw (other footage, VO, or transcription mismatch)"] + [f"- {u}" for u in unmatched if u]
    out.write_text("\n".join(L) + "\n")
    print(f"wrote {out}: {len(spans)} spans, {matched}/{len(final)} words matched")


if __name__ == "__main__":
    main()
