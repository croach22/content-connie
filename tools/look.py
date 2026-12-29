"""Settings for a polish tool, resolved core default -> pack -> project -> video, each layer writing only what differs.
A tool keeps its defaults in <tool>.settings.json ("_about" keys document knobs and are ignored); a pack in
<pack>/look/<tool>.json; a project in <footage>/edit/look/<tool>.json; one video of a folder that holds several in
<footage>/edit/look/<video>/<tool>.json (<video> = its paper edit's stem; the batch planner writes it). Unknown keys
or wrong types are refused.
"""
from __future__ import annotations

import json
from pathlib import Path


def _merge(base: dict, over: dict, where: str) -> dict:
    out = dict(base)
    for k, v in over.items():
        if k.startswith("_"):
            continue
        if k not in base:
            raise SystemExit(f"{where}: unknown setting {k!r} (known: {', '.join(x for x in base if not x.startswith('_'))})")
        b = base[k]
        if v is None:
            out[k] = None  # a pack turns a group off
        elif isinstance(b, dict) and not b.get("_open"):
            if not isinstance(v, dict):
                raise SystemExit(f"{where}: {k!r} must be an object")
            out[k] = _merge(b, v, f"{where}.{k}")
        elif b is not None and not isinstance(v, type(b)) and not (isinstance(b, (int, float)) and isinstance(v, (int, float))):
            raise SystemExit(f"{where}: {k!r} must be {type(b).__name__}, got {type(v).__name__}")
        else:
            out[k] = v
    return out


def _strip(d):
    return {k: _strip(v) if isinstance(v, dict) else v for k, v in d.items() if not k.startswith("_")} if isinstance(d, dict) else d


def video_keys(footage: Path) -> set[str]:
    """The videos a folder already keys its own files on: look folders, names, caption fixes and plans."""
    e = Path(footage) / "edit"
    keys = {d.name for d in (e / "look").glob("*/") if d.is_dir()}
    keys |= {f.stem for d in ("names", "caption-fixes") for f in (e / d).glob("*.json")}
    keys |= {f.name.split(".")[0] for f in e.glob("*.caption-plan.json")} | {f.name.split(".")[0] for f in e.glob("*.graphics-plan.json")}
    return {k for k in keys if k and not k.startswith(".")}   # "._x" are macOS's shadow files on exFAT drives


def check_video(footage: Path, video: str) -> None:
    """A redo named <video>-v2 would silently lose <video>'s look, names and plans: refuse it instead."""
    keys = video_keys(footage)
    lost = sorted((k for k in keys if video.startswith(k + "-")), key=len) if video not in keys else []
    if lost:
        k = lost[-1]
        raise SystemExit(f"paper edit '{video}': this folder keys its look, names and plans on '{k}', and '{video}' would "
                         f"lose them. A redo keeps the stem: write edit/paper-edits/v2/{k}.md with 'name: {k}-v2'. "
                         f"If '{video}' is a video of its own, make edit/look/{video}/ first.")


# Keys that were once a pack's or a shoot's and are now the tools' own: an old file still loads, without them.
RETIRED = {"compile": {"audio_suffix"}, "pauses": {"guard"}}


def resolve(defaults: Path, tool: str, pack: str | Path | None = None, footage: Path | None = None, video: str | None = None) -> dict:
    """The tool's settings with the pack's, the project's and the video's changes applied."""
    if footage and video:
        check_video(footage, video)
    s = json.loads(Path(defaults).read_text())
    layers = []
    if pack:
        layers.append(Path(pack) / "look" / f"{tool}.json")
    if footage:
        layers.append(Path(footage) / "edit" / "look" / f"{tool}.json")
        if video:
            layers.append(Path(footage) / "edit" / "look" / video / f"{tool}.json")
    for f in layers:
        if f.exists():
            over = {k: v for k, v in json.loads(f.read_text()).items() if k not in RETIRED.get(tool, ())}
            s = _merge(s, over, str(f))
    return _strip(s)


def pack_arg(argv: list[str]) -> tuple[list[str], str | None]:
    """Pulls `--pack <dir>` out of argv; without one the tools use their neutral defaults."""
    if "--pack" in argv:
        i = argv.index("--pack")
        if not (Path(argv[i + 1]) / "pack.json").is_file():      # a wrong path would quietly fall back to the defaults
            raise SystemExit(f"--pack {argv[i + 1]}: no pack.json there")
        return argv[:i] + argv[i + 2:], argv[i + 1]
    return argv, None
