#!/usr/bin/env python3
"""clean_voice.py <footage folder> [--pack <pack>] [--quiet CLIP START END] [--force]
The cleaned voice: for each `edit/audio/<clip>.wav` from ingest, `<clip>.clean.wav` with the steady room hum taken
down. compile.py plays it wherever it exists, else the camera's own sound. Run after ingest, before any cut, when the
pack's brief asks for a cleaned voice; a shoot that sounds better uncleaned (a crowd day) simply isn't run. The hum's shape comes from the clip's longest stretch with no voice; a clip with none is
skipped and its quietest second reported (--use-quietest takes it)."""
import argparse, json, subprocess, sys, wave
from pathlib import Path
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from look import resolve  # noqa: E402

SR, N, HOP = 48000, 2048, 512


def _box(a, size, axis=0):
    """scipy.ndimage.uniform_filter1d (reflect edges), numpy only."""
    a = np.moveaxis(a, axis, 0); lo = size // 2; hi = size - 1 - lo
    p = np.pad(a, [(lo, hi)] + [(0, 0)] * (a.ndim - 1), mode="symmetric")
    c = np.cumsum(np.concatenate([np.zeros((1,) + p.shape[1:]), p]), axis=0)
    return np.moveaxis((c[size:] - c[:-size]) / size, 0, axis)


def _min(a, size):
    lo = size // 2; p = np.pad(a, (lo, size - 1 - lo), mode="symmetric")
    return np.lib.stride_tricks.sliding_window_view(p, size).min(1)


def denoise(x: np.ndarray, qa: float, qb: float, floor_db: float) -> np.ndarray:
    """Wiener gain against the hum measured in qa..qb (seconds); its level is re-estimated every frame, because the
    mic's auto gain raises it between words. Same algorithm as the studio pack's denoise.py."""
    floor = 10 ** (floor_db / 20); L = len(x); w = np.hanning(N + 1)[:-1] ** .5
    y = np.pad(x, (N, N * 2)); K = (len(y) - N) // HOP + 1
    X = np.empty((K, N // 2 + 1), np.complex64)
    for k in range(K): X[k] = np.fft.rfft(y[k * HOP:k * HOP + N] * w)
    Q = np.abs(X) ** 2; f = np.fft.rfftfreq(N, 1 / SR); q0, q1 = int((qa * SR + N) / HOP), int((qb * SR) / HOP)
    hum = _box(Q[q0:q1].mean(0), 3) + 1e-12
    R = _box(Q / hum, 5, axis=0)[:, (f > 60) & (f < 12000)]; cal = np.median(np.percentile(R[q0:q1], 20, axis=1))
    g = np.clip(np.percentile(R, 20, axis=1) / cal, 1e-4, 1.6); g = _box(np.minimum(g, _min(g, 5) * 2), 5)
    G = np.ones_like(Q, np.float32); prev = np.zeros(Q.shape[1])
    for k in range(K):  # decision-directed: smooth enough to avoid watery artefacts
        nk = hum * g[k] * 1.5; post = Q[k] / nk; xi = .94 * prev / nk + .06 * np.maximum(post - 1, 0)
        G[k] = np.maximum(xi / (1 + xi), floor); prev = G[k] ** 2 * Q[k]
    X *= _box(G, 3, axis=1); z = np.zeros(len(y)); ww = np.zeros(len(y))
    for k in range(K): z[k * HOP:k * HOP + N] += np.fft.irfft(X[k], N) * w; ww[k * HOP:k * HOP + N] += w ** 2
    return (z / np.maximum(ww, 1e-3))[N:N + L]


def quiet_stretch(x: np.ndarray, words: list[tuple[float, float]]) -> tuple[float, float]:   # x: mono at 16 kHz
    """The steadiest gap of 3 s or more with neither VAD speech (Silero, bundled with faster-whisper) nor a transcribed
    word (VAD misses a short shout like "Rollin'"), 0.35 s clear of both. Steadiest = the lowest loud end (95th
    percentile of 100 ms levels): a gap can hold untranscribed noise. Falls back to the longest gap."""
    from faster_whisper.vad import get_speech_timestamps
    sp = sorted([(s["start"] / 16000, s["end"] / 16000) for s in get_speech_timestamps(x)] + words)
    ends = [0.0] + [b for _, b in sp]; starts = [a for a, _ in sp] + [len(x) / 16000]
    gaps = [(max(ends[:i + 1]) + 0.35, starts[i] - 0.35) for i in range(len(starts))]

    def loud(g):
        f = x[int(g[0] * 16000):int(g[1] * 16000)]; f = f[:len(f) // 1600 * 1600].reshape(-1, 1600)
        return np.percentile(20 * np.log10(np.sqrt((f ** 2).mean(1)) + 1e-9), 95)
    ok = [g for g in gaps if g[1] - g[0] >= 3]
    return min(ok, key=loud) if ok else max(gaps, key=lambda g: g[1] - g[0])


def quietest(x: np.ndarray, span: float = 1.0) -> tuple[float, float, float]:   # x: mono at 16 kHz
    """The quietest `span` seconds by level, voice or not: (start, end, dB under the clip's median 100 ms level)."""
    f = x[:len(x) // 1600 * 1600].reshape(-1, 1600)
    db = 20 * np.log10(np.sqrt((f ** 2).mean(1)) + 1e-9); n = int(span * 10)
    if len(db) <= n: return 0.0, len(x) / 16000, 0.0
    run = np.convolve(db, np.ones(n) / n, "valid"); k = int(np.argmin(run))
    return k / 10, (k + n) / 10, float(np.median(db) - run[k])


def spoken(footage: Path, clip: str) -> list[tuple[float, float]]:
    t = footage / "edit" / "transcripts" / f"{clip}.json"
    if not t.exists(): return []
    return [(w["start"], w["end"]) for w in json.loads(t.read_text())["words"] if w.get("type") == "word"]


def read(p: Path, sr: int) -> np.ndarray:
    return np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", str(p), "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"],
                                        capture_output=True, check=True).stdout, np.float32)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("footage"); ap.add_argument("--pack", help="the client's pack; without one, the neutral defaults (nothing to clean)")
    ap.add_argument("--quiet", nargs=3, action="append", default=[], metavar=("CLIP", "START", "END"))
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--use-quietest", action="store_true", help="a clip with no voice-free stretch takes its quietest second")
    a = ap.parse_args()
    footage = Path(a.footage).resolve()
    if a.pack and not (Path(a.pack) / "pack.json").is_file():      # a wrong path would quietly fall back to the defaults
        sys.exit(f"--pack {a.pack}: no pack.json there")
    s = resolve(Path(__file__).with_name("compile.settings.json"), "compile", a.pack, footage)
    suffix = ".clean"
    floor = s.get("clean_floor_db", -18)
    given = {c: (float(x), float(y)) for c, x, y in a.quiet}
    # the clips are the transcribed stems, not every wav: "<clip><suffix>.wav" outputs sit beside them, and a phone
    # name can itself hold a dot
    clips = sorted(w for p in (footage / "edit" / "transcripts").glob("*.json") if not p.name.startswith("._")
                   and (w := footage / "edit" / "audio" / f"{p.stem}.wav").is_file())
    if not clips: sys.exit("no edit/audio/<clip>.wav yet: run ingest.py first")
    for raw in clips:
        out = raw.with_name(raw.stem + suffix + ".wav")
        if out.exists() and not a.force: continue
        x = read(raw, SR)
        x16 = None
        qa, qb = given.get(raw.stem) or next((v for k, v in given.items() if k in raw.stem), None) or quiet_stretch(x16 := read(raw, 16000), spoken(footage, raw.stem))
        if qb - qa < 0.8:
            ca, cb, under = quietest(x16 if x16 is not None else read(raw, 16000))
            if not a.use_quietest:
                print(f"{raw.stem}: no stretch without voice over 0.8 s, skipped. Quietest second: {ca:.1f}-{cb:.1f} s, {under:.0f} dB under "
                      f"the clip's median; to clean with it pass --quiet {raw.stem} {ca:.1f} {cb:.1f} (or --use-quietest), or leave "
                      f"it uncleaned: the cut then plays its camera sound"); continue
            qa, qb = ca, cb
            print(f"{raw.stem}: no stretch without voice; using its quietest second, {ca:.1f}-{cb:.1f} s ({under:.0f} dB under its median)")
        z = denoise(x, qa, qb, floor)
        tmp = out.with_name(out.name + ".part")
        with wave.open(str(tmp), "wb") as o:
            o.setnchannels(1); o.setsampwidth(2); o.setframerate(SR)
            o.writeframes((np.clip(z, -1, 1) * 32767).astype("<i2").tobytes())
        tmp.rename(out)
        print(f"{out.name}: hum sampled at {qa:.1f}-{qb:.1f} s")


if __name__ == "__main__":
    main()
