"""Transcribe one stretch of a cut's audio on its own, to clear or confirm a verify flag with evidence.
Usage: hear.py <cut.wav or source clip> <from s> <to s>. Prints each word with its time in the file."""
import subprocess, sys
import numpy as np
from faster_whisper import WhisperModel

wav, a, b = sys.argv[1], float(sys.argv[2]), float(sys.argv[3])
pcm = subprocess.run(["nice", "ffmpeg", "-v", "error", "-threads", "2", "-ss", str(a), "-to", str(b), "-i", wav, "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], capture_output=True).stdout
x = np.frombuffer(pcm, np.int16).astype(np.float32) / 32768
segs, _ = WhisperModel("small.en", device="cpu", compute_type="int8", cpu_threads=2).transcribe(x, word_timestamps=True, language="en")
print(" ".join(f"{a + w.start:.2f}:{w.word.strip()}" for s in segs for w in s.words))
