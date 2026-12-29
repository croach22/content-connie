# Transcribes one media file with faster-whisper (no API key) into the word JSON the editor reads.
# Called by server/library.ts, one job at a time. Usage: transcribe.py <media> <out.json> [--model small.en]
import json
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

import numpy as np
from faster_whisper import WhisperModel

# Whisper drops disfluencies unless the prompt already contains them.
FILLER_PROMPT = "Umm, uh, so, like, you know, I mean, uh, hmm. Okay, so, um, yeah."

media, out = Path(sys.argv[1]), Path(sys.argv[2])
model_name = sys.argv[sys.argv.index("--model") + 1] if "--model" in sys.argv else "small.en"

with tempfile.TemporaryDirectory() as tmp:
    wav = Path(tmp) / "audio.wav"
    subprocess.run(
        ["ffmpeg", "-y", "-threads", "2", "-i", str(media), "-map", "0:a:0", "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(wav)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    with wave.open(str(wav), "rb") as w:
        samples = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0

model = WhisperModel(model_name, device="cpu", compute_type="int8", cpu_threads=2)
segments, info = model.transcribe(
    samples,
    language="en" if model_name.endswith(".en") else None,
    word_timestamps=True,
    initial_prompt=FILLER_PROMPT,
    condition_on_previous_text=False,
)
words = [
    {"text": w.word.strip(), "start": round(w.start, 3), "end": round(w.end, 3), "type": "word", "speaker_id": "speaker_0"}
    for seg in segments for w in (seg.words or []) if w.word.strip()
]
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps({"language_code": info.language, "text": " ".join(w["text"] for w in words), "words": words, "source": "faster-whisper"}, indent=2))
