#!/usr/bin/env python3
"""Turn compiled paper edits into one batch proposal (the --file of `director moments`): one entry per paper edit,
its sources the takes the cut actually plays. Run after compile.py on each paper edit; the proposal and the cut
then play the same takes."""
import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # run with python -I
from common import work_dir  # noqa: E402

JOIN = 1.0  # pieces of one clip closer than this in the source play as one take in the proposal


def entry(n: int, paper_edit: Path) -> dict:
    text = paper_edit.read_text()
    meta = dict(re.findall(r"^(name|footage): *(.+)$", text, re.M))
    footage = Path(meta["footage"])
    pieces = json.loads((work_dir(footage) / f"{meta['name']}.pieces.json").read_text())["pieces"]
    title = re.search(r"^# *(.+)$", text, re.M).group(1).split(" — ", 1)[-1].split(" (")[0].strip()
    files = {}
    takes = []
    for p in pieces:
        # matched on the whole stem, as common.source_file does (a glob reads [] in phone names as a pattern)
        f = files.setdefault(p["clip"], next(str(x) for x in sorted(footage.iterdir()) if x.stem == p["clip"] and x.suffix.lower() in {".mp4", ".mov", ".mxf"} and not x.name.startswith("._")))
        if takes and takes[-1]["file"] == f and 0 <= p["in"] - takes[-1]["to"] <= JOIN:
            takes[-1]["to"] = p["out"]
        else:
            takes.append({"file": f, "from": p["in"], "to": p["out"]})
    fps = json.loads((work_dir(footage) / f"{meta['name']}.editor.json").read_text())["state"]["fps"]
    runtime = (pieces[-1]["to"] - pieces[0]["from"]) / fps
    report = paper_edit.with_suffix(".report.md")
    scan = re.search(r"Edge scan: (.+)", report.read_text()).group(1) if report.exists() else "not compiled"
    clips = sorted({(re.search(r"C\d{3,4}", Path(t["file"]).stem) or re.search(r".+", Path(t["file"]).stem)).group(0) for t in takes})
    why = f"{int(runtime // 60)}:{runtime % 60:04.1f}, {len(takes)} takes from {', '.join(clips)}. Edge scan: {scan}"
    return {"n": n, "title": title, "why": why, "paper_edit": str(paper_edit), "sources": takes}


def main():
    a = argparse.ArgumentParser(description=__doc__)
    a.add_argument("paper_edits", nargs="+", type=Path, help="one compiled paper edit per video, in the order to propose them")
    a.add_argument("--out", type=Path, required=True, help="the proposal file, e.g. <footage>/edit/scripts.json")
    a.add_argument("--unit", default="scripts", help="the pack's unit: scripts, moments or videos")
    args = a.parse_args()
    out = [entry(i + 1, p.resolve()) for i, p in enumerate(args.paper_edits)]
    args.out.write_text(json.dumps({args.unit: out}, indent=1))
    for e in out:
        print(f"{e['n']}. {e['title']}: {e['why']}")
    print(f"-> {args.out}")


if __name__ == "__main__":
    main()
