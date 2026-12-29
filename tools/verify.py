"""Hear the cut: stitch the dialogue pieces, transcribe the result, compare to the intended words.

Usage: verify.py <project.editor.json>
Writes <name>.cut.wav beside the project and appends a "Heard back" section to the report.
A clipped, doubled or swallowed word shows up as a mismatch next to a cut.
"""
from __future__ import annotations

import sys as _sys
from pathlib import Path as _P
_sys.path.insert(0, str(_P(__file__).resolve().parent))  # run with python -I

import json
import sys
import wave
from difflib import SequenceMatcher
from pathlib import Path

import numpy as np

from align import text_tokens
from compile import unstretch
from common import FILLER_PROMPT, Envelope, load_words, wav_path, is_filler
from cut import cut_of


def main() -> None:
    proj = Path(sys.argv[1])
    side, _ = cut_of(proj)
    folder = Path(side["footage"])
    chunks, marks, intended, sr = [], [], [], 48000
    cache, words = {}, {}
    t = 0.0
    for p in side["pieces"]:
        if p["clip"] not in cache:
            wav = wav_path(folder, p["clip"])
            # the audio the cut plays: the cleaned WAV, unless compile fell back to the camera's for this clip
            raw = p["clip"] in side.get("raw_audio", [])
            played = wav if raw else wav.with_name(wav.stem + side.get("audio_suffix", "") + ".wav")
            with wave.open(str(played)) as w:
                sr = w.getframerate()
                cache[p["clip"]] = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32)
            # word times pulled back to the voice: a word stretched over a closed pause would fall outside its piece
            words[p["clip"]] = unstretch(load_words(folder, p["clip"]), Envelope(played))
        x = cache[p["clip"]][int(p["in"] * sr):int(p["out"] * sr)].copy()
        n = min(len(x) // 2, int(0.012 * sr))
        if n:
            x[:n] *= np.linspace(0, 1, n); x[-n:] *= np.linspace(1, 0, n)
        chunks.append(x)
        ws = words[p["clip"]]
        intended += [w["text"] for w in ws if p["in"] - 0.05 <= (w["start"] + w["end"]) / 2 <= p["out"] + 0.05 and not is_filler(w["text"])]
        t += len(x) / sr
        marks.append(t)
    y = np.concatenate(chunks)
    out = proj.with_suffix("").with_suffix(".cut.wav")
    with wave.open(str(out), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
        w.writeframes(np.clip(y, -32768, 32767).astype(np.int16).tobytes())
    from faster_whisper import WhisperModel
    model = WhisperModel("small.en", device="cpu", compute_type="int8", cpu_threads=2)
    segs, _ = model.transcribe(y[:: sr // 16000] / 32768, language="en", word_timestamps=True,
                               initial_prompt=FILLER_PROMPT, condition_on_previous_text=False)
    heard = [(w.word, w.start) for s in segs for w in s.words]
    a, b = text_tokens(" ".join(intended)), [(tok, st) for wd, st in heard for tok in text_tokens(wd)]
    sm = SequenceMatcher(None, a, [x[0] for x in b], autojunk=False)
    issues = []
    for op, i1, i2, j1, j2 in sm.get_opcodes():
        if op == "equal":
            continue
        at = b[j1][1] if j1 < len(b) else marks[-1]
        near = min(marks, key=lambda m: abs(m - at))
        issues.append(f"@{int(at // 60)}:{at % 60:04.1f} ({'next to a cut' if abs(near - at) < 0.6 else 'mid-piece'}) "
                      f"expected “{' '.join(a[i1:i2])}” heard “{' '.join(x[0] for x in b[j1:j2])}”")
    ratio = sm.ratio()
    rep = Path(side["paper_edit"]).with_suffix(".report.md")
    if not rep.is_file():   # a cut filed from a finished MP4 names no paper edit: the report goes beside the timeline
        rep = proj.with_name(proj.name.replace(".editor.json", ".report.md"))
    head, _, rest = (rep.read_text() if rep.is_file() else f"# {proj.name}\n").partition("\n## Heard back")
    after = rest[rest.find("\n## "):] if "\n## " in rest else ""   # sections written after it (an agent's notes) stay
    txt = head + (f"\n## Heard back\n\nThe stitched dialogue (`{out.name}`) transcribed fresh matches the intended words "
            f"{ratio:.0%}. Mismatches next to a cut can be clipped words; mid-piece ones are usually Whisper.\n\n"
            + ("\n".join(f"- {i}" for i in issues) or "- none") + "\n") + after
    rep.write_text(txt)
    print(f"{out}\nmatch {ratio:.0%}, {len(issues)} mismatches, {sum('next to a cut' in i for i in issues)} next to a cut")
    for i in issues:
        print("  " + i)


if __name__ == "__main__":
    main()
