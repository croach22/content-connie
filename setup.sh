#!/usr/bin/env bash
# One-time setup: Node packages, a private Python env (.venv) for templates, transcription and
# contact sheets, the speech and face models, and the Claude Code skills in skill/. Re-run after a pull.
# Every download happens here: Connie's runs from the editor have no internet besides Wikipedia.
# Never installs system software; it says what's missing.
# `./setup.sh --check` only reports.
set -e
cd "$(dirname "$0")"
CHECK=0; [ "$1" = "--check" ] && CHECK=1
# Claude Code as the app sees it (server/claude-run.ts): the newest copy, whether it takes Connie's flags, signed in.
claude_line() {
  [ -x node_modules/.bin/tsx ] || { echo "missing  Claude Code check (Node packages first)"; return; }
  node_modules/.bin/tsx -e 'import("./server/claude-run.ts").then(({ claudeCheck }) => { const c = claudeCheck();
    console.log(c.state === "ok" ? `ok       Claude Code ${c.version} (${c.bin}), signed in` : `${c.state === "missing" ? "missing" : "action "}  ${c.say}`); })'
}

missing=()
command -v node >/dev/null || missing+=("node (20 or newer)")
command -v ffmpeg >/dev/null || missing+=(ffmpeg)
# The newest Python 3.10+ on PATH: Homebrew's is often there only as python3.NN, and macOS's own python3 is 3.9.
PY=""; PYV=0
for c in $(for m in $(seq 20 -1 10); do echo "python3.$m"; done) python3; do
  p=$(command -v "$c" 2>/dev/null) || continue
  v=$("$p" -c 'import sys; print(sys.version_info[0] * 100 + sys.version_info[1])' 2>/dev/null) || continue
  if [ "$v" -gt "$PYV" ]; then PY=$p; PYV=$v; fi
done
[ -n "$PY" ] || missing+=("python 3.10 or newer")
if command -v node >/dev/null && [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then missing+=("node 20 or newer (found $(node -v))"); fi
if [ ${#missing[@]} -gt 0 ]; then
  echo "MISSING: ${missing[*]}"
  echo "On a Mac with Homebrew: brew install node ffmpeg python"
  exit 1
fi
if [ "$PYV" -lt 310 ]; then
  echo "Python 3.10 or newer is needed; the newest here is $("$PY" -V 2>&1) ($PY). Fix: brew install python, then ./setup.sh again."
  exit 1
fi
echo "python: $("$PY" -V 2>&1) at $PY"
command -v yt-dlp >/dev/null || echo "note: yt-dlp not found (only needed to fetch a song from a link)"

# The app's settings folder, found the way server/places.ts finds it.
USER_DIR=$(node -e 'const fs = require("fs"), os = require("os"), p = require("path");
  const k = Buffer.from("Q2xpaw==", "base64").toString().toLowerCase(), c = [p.join(os.homedir(), ".connie"), p.join(os.homedir(), `.${k}-local`)];
  console.log(process.env.CONNIE_HOME || c.find((d) => fs.existsSync(d)) || c[0]);')

have() { [ -e "$1" ] && echo "ok       $2" || echo "missing  $2"; }
if [ $CHECK = 1 ]; then
  have node_modules "Node packages"
  have .venv/bin/python "Python env (.venv)$([ -x .venv/bin/python ] && echo ", $(.venv/bin/python -V 2>&1)")"
  have "$HOME/.year-in-pictures/face_detection_yunet_2023mar.onnx" "face model"
  [ -x .venv/bin/python ] && .venv/bin/python -c "from faster_whisper import download_model; download_model('small.en', local_files_only=True)" >/dev/null 2>&1 \
    && echo "ok       speech model (Whisper small.en)" || echo "missing  speech model (Whisper small.en)"
  have "$USER_DIR/config.json" "settings (made on first save in Settings)"
  for s in skill/*/; do have "$HOME/.claude/skills/$(basename "$s")/SKILL.md" "skill $(basename "$s")"; done
  claude_line
  exit 0
fi

# Again after an update that changed the packages (npm keeps its own copy of the lock in node_modules).
[ package-lock.json -nt node_modules/.package-lock.json ] && nice -n 19 npm install --no-audit --no-fund

# OpenCV stays below 5: 5.x drops the bundled detectors the templates use.
if [ -x .venv/bin/python ] && ! .venv/bin/python -c 'import sys; sys.exit(sys.version_info < (3, 10))' 2>/dev/null; then
  echo "The .venv was made with $(.venv/bin/python -V 2>&1), too old. Fix: rm -rf .venv && ./setup.sh"
  exit 1
fi
if [ ! -x .venv/bin/python ]; then
  "$PY" -m venv .venv
  .venv/bin/pip install -q --upgrade pip
  nice -n 19 .venv/bin/pip install -q "opencv-python-headless<5" pillow pillow-heif numpy onnxruntime faster-whisper
fi

mkdir -p "$HOME/.year-in-pictures"
MODEL="$HOME/.year-in-pictures/face_detection_yunet_2023mar.onnx"
[ -s "$MODEL" ] || curl -sfL -o "$MODEL" \
  https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx \
  || echo "note: face model download failed; templates fall back to the older detector"
[ -s "$MODEL" ] && echo "face model: $(du -h "$MODEL" | cut -f1 | tr -d ' ')"

# The speech model every transcription and check uses, fetched once into the Hugging Face cache.
if ! .venv/bin/python -c "from faster_whisper import download_model; download_model('small.en', local_files_only=True)" >/dev/null 2>&1; then
  echo "speech model: downloading Whisper small.en, about 480 MB, once"
  nice -n 19 .venv/bin/python -c "from faster_whisper import download_model; download_model('small.en')" >/dev/null 2>&1 \
    || { echo "The speech model didn't download. Check the internet connection, then ./setup.sh again."; exit 1; }
fi
echo "speech model: $(du -shL "$(.venv/bin/python -c "from faster_whisper import download_model; print(download_model('small.en', local_files_only=True))" 2>/dev/null)" | cut -f1 | tr -d ' ') (Whisper small.en)"

# Claude Code skills: this repo is their source, so each install replaces the installed copy whole. The skills
# run the tools in this checkout's tools/, so its path is written into each installed SKILL.md ({{EDITOR}}).
mkdir -p "$HOME/.claude/skills"
for s in skill/*/; do
  d="$HOME/.claude/skills/$(basename "$s")"
  rsync -a --delete --exclude __pycache__ "$s" "$d/"
  sed -i.bak "s|{{EDITOR}}|$PWD|g" "$d/SKILL.md" && rm -f "$d/SKILL.md.bak"
done
echo "skills installed: $(ls skill | tr '\n' ' ')"

# Packs that ship in this checkout (packs/<name>/pack.json) are added to Settings' pack folders, keeping the others.
if ls packs/*/pack.json >/dev/null 2>&1; then
  USER_DIR="$USER_DIR" PACKS="$PWD/packs" node -e '
    const fs = require("fs"), path = require("path");
    const dir = process.env.USER_DIR, f = path.join(dir, "config.json");
    const c = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : {};
    c.packs = [...new Set([...(c.packs || []), process.env.PACKS])];
    fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, JSON.stringify(c, null, 2));'
  echo "packs registered: $(ls packs | tr '\n' ' ')"
fi

# Two processes: loading OpenCV and Whisper together prints a harmless but alarming macOS warning.
.venv/bin/python -c "import faster_whisper"
.venv/bin/python -c "import cv2, PIL, numpy; print('python ready: opencv', cv2.__version__)"
claude_line
echo "Done. Start the app with ./start.sh and open http://127.0.0.1:4800"
