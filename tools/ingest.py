"""Ingest a shoot folder: per-clip mono WAV, word-timed transcript, readable interview.md.

Usage: ingest.py <footage folder> [--model small.en]
Writes <folder>/edit/audio/<stem>.wav, edit/transcripts/<stem>.json (the editor reads these),
and edit/interview.md, the numbered transcript the paper edit cites. Never touches the footage. Takes are the clips at
the folder's top level, less B-roll and *_mic-audio copies; a clip with no sound track is skipped, named.
"""
from __future__ import annotations

import sys as _sys
from pathlib import Path as _P
_sys.path.insert(0, str(_P(__file__).resolve().parent))  # run with python -I

import argparse
import json
import subprocess
import sys
import time
import wave
from pathlib import Path

import numpy as np

from common import FILLER_PROMPT, edit_dir, is_filler, load_words, to_scribe  # noqa: E402

EXTS = {".mp4", ".mov", ".mxf"}
# Not interview takes: B-roll and the cleaned-mic copies made beside the camera files.
NOT_TAKES = ("b-roll", "broll", "_mic-audio")


def videos(folder: Path) -> list[Path]:
    return sorted(p for p in folder.iterdir() if p.suffix.lower() in EXTS and not p.name.startswith("._"))


def clips(folder: Path) -> tuple[list[Path], list[Path]]:
    """(the takes to transcribe, the files skipped as not takes)."""
    vids = videos(folder)
    skip = [p for p in vids if any(k in p.stem.lower() for k in NOT_TAKES)]
    return [p for p in vids if p not in skip], skip


def has_audio(clip: Path) -> bool:
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0",
                          str(clip)], capture_output=True, text=True).stdout
    return bool(out.strip())


def extract(clip: Path, wav: Path) -> None:
    if wav.exists():
        return
    wav.parent.mkdir(parents=True, exist_ok=True)
    tmp = wav.with_suffix(".tmp.wav")
    subprocess.run(["nice", "-n", "19", "ffmpeg", "-v", "error", "-y", "-threads", "2", "-i", str(clip),
                    "-map", "0:a:0", "-vn", "-ac", "1", "-ar", "48000", "-c:a", "pcm_s16le", str(tmp)], check=True)
    tmp.rename(wav)


def transcribe(model, wav: Path, out: Path) -> None:
    if out.exists():
        return
    out.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(wav)) as w:
        x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
    x = x[::3]  # 48k -> 16k for whisper
    t0 = time.time()
    segs, info = model.transcribe(x, language="en", word_timestamps=True, initial_prompt=FILLER_PROMPT,
                                  condition_on_previous_text=False)
    out.write_text(json.dumps(to_scribe(segs, info.language), indent=1))
    print(f"  {out.stem}: {time.time() - t0:.0f}s", flush=True)


def turned(clip: Path) -> int:
    """The clip's rotation flag, 0 / 90 / 180 / 270: what a player turns it by."""
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream_side_data=rotation:stream_tags=rotate",
                          "-of", "csv=p=0", str(clip)], capture_output=True, text=True).stdout
    vals = [int(float(x)) for x in out.replace(",", "\n").split() if x.strip().lstrip("-").replace(".", "").isdigit()]
    return vals[0] % 360 if vals else 0


def odd_turns(turns: dict[str, int]) -> dict[str, int]:
    """Clips standing a different way up from most of the shoot: a camera writes a wrong flag now and then (it then
    plays sideways). A shoot all flagged alike (vertical interviews) is left alone."""
    side = {s: t % 180 == 90 for s, t in turns.items()}
    most = sum(side.values()) * 2 > len(side)
    return {s: turns[s] for s in turns if side[s] != most}


def fmt(t: float) -> str:
    return f"{int(t // 60):02d}:{t % 60:04.1f}"


def interview_md(folder: Path, stems: list[str], durs: dict[str, float], odd: dict[str, int] | None = None) -> str:
    L = [f"# Interview transcript — {folder}", "",
         "Each line: `[first#–last#] mm:ss.s` then the words. `#` is the word index the paper edit's",
         "`at` / `from` / `to` anchors resolve against. *um* marks fillers (compile drops them). A blank",
         "line is a pause of 1 s or more. No speaker labels: host questions usually end in `?`.", ""]
    for s in stems:
        ws = load_words(folder, s)
        L.append(f"## {s}  ({fmt(durs[s])}, {len(ws)} words)" + (f"  ROTATION FLAG {odd[s]}: stands up unlike the rest of the shoot; check a frame" if odd and s in odd else ""))
        if not ws:
            L += ["(no speech)", ""]
            continue
        line, first = [], 0
        for i, w in enumerate(ws):
            line.append(f"*{w['text'].strip()}*" if is_filler(w["text"]) else w["text"].strip())
            nxt = ws[i + 1] if i + 1 < len(ws) else None
            gap = (nxt["start"] - w["end"]) if nxt else 9
            if gap >= 0.6 or len(line) >= 16 or w["text"].strip()[-1:] in "?" or not nxt:
                L.append(f"[{first}–{i}] {fmt(ws[first]['start'])}  " + " ".join(line))
                if gap >= 1.0 and nxt:
                    L.append("")
                line, first = [], i + 1
        L.append("")
    return "\n".join(L)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("folder", type=Path)
    ap.add_argument("--model", default="small.en")
    a = ap.parse_args()
    folder = a.folder.resolve()
    takes, skipped = clips(folder)
    if skipped:
        print(f"skipped, not takes: {', '.join(p.name for p in skipped)}")
    if not takes:
        inside = [d.name for d in sorted(folder.iterdir()) if d.is_dir() and not d.name.startswith(".") and d.name != "edit" and videos(d)]
        raise SystemExit(f"No clips in {folder} itself." + (f" These folders in it hold clips: {', '.join(inside)}. Ingest each shoot folder on its own."
                                                            if inside else ""))
    from faster_whisper import WhisperModel
    model = WhisperModel(a.model, device="cpu", compute_type="int8", cpu_threads=2)
    stems, durs, turns = [], {}, {}
    for c in takes:
        if not has_audio(c):
            print(f"  {c.name}: no sound track, skipped")
            continue
        turns[c.stem] = turned(c)
        wav = edit_dir(folder) / "audio" / f"{c.stem}.wav"
        extract(c, wav)
        with wave.open(str(wav)) as w:
            durs[c.stem] = w.getnframes() / w.getframerate()
        transcribe(model, wav, edit_dir(folder) / "transcripts" / f"{c.stem}.json")
        stems.append(c.stem)
    odd = odd_turns(turns)
    (edit_dir(folder) / "interview.md").write_text(interview_md(folder, stems, durs, odd))
    print(f"wrote {edit_dir(folder) / 'interview.md'} ({len(stems)} clips)")
    if odd:
        print(f"WARNING: {len(odd)} of {len(turns)} clips carry a rotation flag that stands them up unlike the rest of the shoot "
              f"({', '.join(f'{s} {t}' for s, t in odd.items())}). A wrong flag plays the clip sideways: check a frame of each "
              f"(connie-batch frames.py); fix one with a lossless copy in edit/upright/.")


if __name__ == "__main__":
    main()
