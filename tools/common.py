"""Shared helpers for the A-roll tools: words, audio envelope, silence search.

ingest.py, compile.py and verify.py all read transcripts and the per-clip WAV through here,
so a cut is found and checked by the same silence rule.
"""
from __future__ import annotations

import base64
import json
import os
import re
import wave
from pathlib import Path

import numpy as np

# Whisper's prompt that keeps ums and uhs in the transcript, so the compiler can find and cut them.
FILLER_PROMPT = "Umm, uh, so, like, you know, I mean, uh, hmm. Okay, so, um, yeah."
FILLER = re.compile(r"^(u+m+|u+h+m*|h+m+|m+h*m+|e+r+m*|a+h+)$")
HOP = 0.01          # envelope hop, seconds
SIL_MIN = 0.08      # a real silence is at least this long
SIL_DB = 10.0       # ...and within this many dB of room tone (street traffic sits 5-8 dB up; speech 25-40)
# a word spelled with a hiss at the end ("platforms", "laugh", "both"): its tail is quiet in broadband, loud above 4 kHz
HISS = re.compile(r"(s|z|x|ce|se|ze|sh|ch|f|ph|th)$")


def norm(t: str) -> str:
    return re.sub(r"[^a-z0-9']", "", t.lower().replace("’", "'"))


def is_filler(t: str) -> bool:
    return bool(FILLER.match(norm(t)))


# A stop's version is <base>-<stop>, and a redo of that stop <base>-<stop>-2, -3: the tail every stop tool strips.
STOP_TAIL = re.compile(r"-(reframe|captions|memes)(-\d+)?$")


def stop_out(src: Path, base: str, stop: str, argv: list[str]) -> tuple[list[str], Path]:
    """(argv without --name, where this round of a stop is written): --name when given, else <base>-<stop>, or
    <base>-<stop>-2, -3… when that is taken. A round never overwrites a version, so the one reviewed stays."""
    if "--name" in argv:
        i = argv.index("--name")
        out = src.with_name(f"{argv[i + 1]}.editor.json")
        if out.exists():
            raise SystemExit(f"--name {argv[i + 1]}: that version exists; give this round a new name")
        return argv[:i] + argv[i + 2:], out
    out = src.with_name(f"{base}-{stop}.editor.json")
    k = 2
    while out.exists():
        out, k = src.with_name(f"{base}-{stop}-{k}.editor.json"), k + 1
    return argv, out


def edit_dir(footage: Path) -> Path:
    return footage / "edit"


def work_dir(footage: Path) -> Path:
    """A shoot's work folder (timelines and cut sidecars): Connie/ inside the footage folder, or the one it already
    has. Same rule as server/places.ts."""
    for name in ("Connie", base64.b64decode("Q2xpaw==").decode()):
        if (footage / name).is_dir():
            return footage / name
    return footage / "Connie"


def user_dir() -> Path:
    """The app's own data folder. Same rule as server/places.ts."""
    if os.environ.get("CONNIE_HOME"):
        return Path(os.environ["CONNIE_HOME"])
    home = Path.home()
    for d in (home / ".connie", home / f".{base64.b64decode('Q2xpaw==').decode().lower()}-local"):
        if d.is_dir():
            return d
    return home / ".connie"


def handed_over(timeline: Path) -> bool:
    """Whether a version was already handed over to the director: a round must never overwrite one."""
    want = {str(timeline), os.path.realpath(timeline)}
    for log in (user_dir() / "director").glob("*.jsonl"):
        for line in log.read_text(errors="ignore").splitlines():
            if '"project"' in line:
                try:
                    e = json.loads(line)
                except ValueError:
                    continue
                if e.get("type") == "project" and (e.get("path") in want or os.path.realpath(e.get("path", "")) in want):
                    return True
    return False


def load_words(footage: Path, stem: str) -> list[dict]:
    """Spoken words only, in order; index i here is the #i shown in interview.md."""
    j = json.loads((edit_dir(footage) / "transcripts" / f"{stem}.json").read_text())
    return [w for w in j["words"] if w.get("type") == "word"]


def wav_path(footage: Path, stem: str) -> Path:
    return edit_dir(footage) / "audio" / f"{stem}.wav"


def source_file(footage: Path, stem: str) -> Path:
    """The camera file a clip stem names (the files ingest reads), matched on the whole stem: phone names hold spaces,
    dots and brackets, and a glob on the stem reads [] as a pattern and lets "IMG.1" match "IMG.1.2.MOV"."""
    return next(p for p in sorted(footage.iterdir()) if p.stem == stem and p.suffix.lower() in {".mp4", ".mov", ".mxf"}
                and not p.name.startswith("._"))


class Envelope:
    """10 ms RMS in dBFS of a clip's mono WAV, plus its room tone."""

    def __init__(self, wav: Path):
        self.path, self._hf = Path(wav), None
        with wave.open(str(wav)) as w:
            self.sr = w.getframerate()
            x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
        hop = int(self.sr * HOP)
        n = len(x) // hop
        frames = x[: n * hop].reshape(n, hop)
        self.db = 20 * np.log10(np.sqrt((frames ** 2).mean(axis=1)) + 1e-9)
        self.floor = float(np.percentile(self.db, 10))
        self.thresh = self.floor + SIL_DB
        self.duration = n * HOP

    def quiet(self, t0: float, t1: float) -> np.ndarray:
        a, b = max(0, int(t0 / HOP)), min(len(self.db), int(np.ceil(t1 / HOP)))
        return self.db[a:b] < self.thresh

    def silences(self, t0: float, t1: float) -> list[tuple[float, float]]:
        """Runs of real silence (>= SIL_MIN) inside [t0, t1]."""
        q = self.quiet(t0, t1)
        out, start = [], None
        base = max(0.0, t0)
        for i, v in enumerate(list(q) + [False]):
            if v and start is None:
                start = i
            elif not v and start is not None:
                if (i - start) * HOP >= SIL_MIN:
                    out.append((base + start * HOP, base + i * HOP))
                start = None
        return out

    def dip(self, t0: float, t1: float) -> tuple[float, float]:
        """Quietest 10 ms frame in [t0, t1]: (time, dB above room tone). The cut for words that run together."""
        a, b = max(0, int(t0 / HOP)), min(len(self.db), int(np.ceil(t1 / HOP)))
        if b <= a:
            return t0, 99.0
        k = a + int(np.argmin(self.db[a:b]))
        return k * HOP + HOP / 2, float(self.db[k] - self.floor)

    def quiet_run(self, t: float) -> float:
        """Length of the quiet stretch around time t (0 if t is in voicing)."""
        k = int(t / HOP)
        if k >= len(self.db) or self.db[k] >= self.floor + 6:
            return 0.0
        a = b = k
        while a > 0 and self.db[a - 1] < self.floor + 6:
            a -= 1
        while b + 1 < len(self.db) and self.db[b + 1] < self.floor + 6:
            b += 1
        return (b - a + 1) * HOP

    def hf(self) -> np.ndarray:
        """10 ms level above 4 kHz in dB over its own room tone (read on first use)."""
        if self._hf is None:
            with wave.open(str(self.path)) as w:
                x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
            hop = int(self.sr * HOP)
            fr = x[: len(self.db) * hop].reshape(len(self.db), hop)
            spec = np.abs(np.fft.rfft(fr * np.hanning(hop), axis=1)) ** 2
            hf = 10 * np.log10(spec[:, np.fft.rfftfreq(hop, 1 / self.sr) > 4000].sum(axis=1) + 1e-12)
            self._hf = hf - np.percentile(hf, 10)
        return self._hf

    def word_end(self, w: dict) -> float:
        """Where a word's sound ends. For one ending in a hiss (s, z, f, th, sh, ch), the end of the hiss that starts
        within 0.15 s of the transcript's end, which the broadband silence scan reads as quiet. A cut before it clips the word."""
        end = w["end"]
        if not HISS.search(norm(w["text"])):
            return end
        hf, k0 = self.hf(), int(end / HOP)
        start = next((k for k in range(k0 - 5, k0 + 15) if k + 1 < len(hf) and hf[k] > 15 and hf[k + 1] > 15), None)
        if start is None:
            return end
        k = start
        while k + 1 < min(len(hf), k0 + 35) and hf[k + 1] > 10:
            k += 1
        return max(end, (k + 1) * HOP)

    def speech_at_edge(self, t: float, side: str, width: float = 0.03) -> bool:
        """True if there is speech energy in the `width` seconds just inside a cut edge."""
        seg = self.quiet(t, t + width) if side == "in" else self.quiet(t - width, t)
        return bool(len(seg)) and not seg.all()


def to_scribe(segments, language: str) -> dict:
    """faster-whisper segments -> the word-timed transcript JSON the editor reads."""
    words: list[dict] = []
    prev_end: float | None = None
    for seg in segments:
        for w in seg.words or []:
            text = w.word.strip()
            if not text:
                continue
            start, end = round(w.start, 3), round(w.end, 3)
            if prev_end is not None and start > prev_end:
                words.append({"text": " ", "start": prev_end, "end": start,
                              "type": "spacing", "speaker_id": "speaker_0"})
            words.append({"text": text, "start": start, "end": end,
                          "type": "word", "speaker_id": "speaker_0",
                          "logprob": round(w.probability, 3)})
            prev_end = end
    text = " ".join(w["text"] for w in words if w["type"] == "word")
    return {"language_code": language, "text": text, "words": words, "source": "faster-whisper"}
