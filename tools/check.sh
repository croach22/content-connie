#!/bin/bash
# A build agent's one check on a talk track: compile, close pauses, hear it back, printing only what it acts on.
# Usage: check.sh <paper-edit.md> [--pack <pack dir>]; $PY is one interpreter path (spaces are fine; a trailing -I is
# dropped), else the editor's own .venv, else python3. Keep every use quoted: a split path runs some other program.
set -e
PE="$1"; shift; D="$(cd "$(dirname "$0")" && pwd)"; export OMP_NUM_THREADS="${OMP_NUM_THREADS:-2}"
PY="${PY:-}"; PY="${PY% -I}"
if [ -z "$PY" ]; then if [ -x "$D/../.venv/bin/python" ]; then PY="$D/../.venv/bin/python"; else PY="python3"; fi; fi
FOOT=$(sed -n 's/^footage: //p' "$PE"); NAME=$(sed -n 's/^name: //p' "$PE")
echo "== compile"; nice -n 19 "$PY" -I "$D/compile.py" "$PE" "$@" 2>&1 | tail -4
R="${PE%.md}.report.md"; [ -f "$R" ] && sed -n '/## Flags/,$p' "$R" | head -15
W=$("$PY" -I -c 'import sys; from pathlib import Path; sys.path.insert(0, sys.argv[1]); from common import work_dir; print(work_dir(Path(sys.argv[2])))' "$D" "$FOOT")
# a -tight cut changed by hand after the paper edit was saved is kept and checked, not overwritten (FORCE=1 overwrites)
T="$W/$NAME-tight"; KEEP=""
# its pieces record follows the -tight timeline as it plays, so a hand edit made in the editor counts too
[ -f "$T.editor.json" ] && "$PY" -I -c 'import sys; from pathlib import Path; sys.path.insert(0, sys.argv[1]); from cut import cut_of; cut_of(Path(sys.argv[2]))' "$D" "$T.editor.json" || true
if [ -f "$T.pieces.json" ] && [ "$T.pieces.json" -nt "$PE" ] && [ -z "${FORCE:-}" ]; then cp "$T.pieces.json" "$T.pieces.was"; cp "$T.editor.json" "$T.editor.was"; KEEP=1; fi
echo "== pauses"; nice -n 19 "$PY" -I "$D/pauses.py" "$W/$NAME.editor.json" "$@" 2>&1 | grep -i "runtime\|edge\|sound\|closed" | tail -4
if [ -n "$KEEP" ]; then
  if "$PY" -I -c 'import json,sys; e=lambda f: [(p["clip"], p["in"], p["out"]) for p in json.load(open(f))["pieces"]]; sys.exit(e(sys.argv[1]) != e(sys.argv[2]))' "$T.pieces.was" "$T.pieces.json"; then
    rm -f "$T.pieces.was" "$T.editor.was"
  else
    mv "$T.pieces.was" "$T.pieces.json"; mv "$T.editor.was" "$T.editor.json"
    echo "!! $NAME-tight was changed after the paper edit was saved (a hand fix?): kept it and checked it as it is. Carry a fix into the paper edit as {in m:ss.s} / {out m:ss.s} at the end of its line, or FORCE=1 to overwrite."
  fi
fi
echo "== verify"; nice -n 19 "$PY" -I "$D/verify.py" "$W/$NAME-tight.editor.json" 2>&1 | tail -6
