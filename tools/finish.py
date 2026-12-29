"""Small changes to a finished video (or any version), each written as a new version beside it, never over one:
  caption <version> --from "<words as shown>" --to "<new words>" [--near m:ss] --name <next version>
  broll <version> --at m:ss --video <a select> [--in <s>] --name <next version> [--pack <pack>]
  back <earlier version> --name <next version>     a copy of an earlier version, handed over as the newest
Hand the result over with --continues <the latest version> and no --stop, so the video keeps its step.
"""
from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent / "graphics"))
from common import norm  # noqa: E402
from cut import cut_of  # noqa: E402
from look import pack_arg, resolve  # noqa: E402


def arg(args: list[str], name: str, need: bool = True) -> str | None:
    if f"--{name}" in args:
        return args[args.index(f"--{name}") + 1]
    if need:
        raise SystemExit(f"--{name} is required")
    return None


def secs(t: str) -> float:
    m, _, s = t.rpartition(":")
    return int(m or 0) * 60 + float(s)


def out_path(src: Path, name: str) -> Path:
    out = src.with_name(f"{name}.editor.json")
    if out.exists():
        raise SystemExit(f"--name {name}: that version exists; give the new one its own name")
    return out


def write(doc: dict, out: Path) -> None:
    doc["name"] = out.name.removesuffix(".editor.json")
    out.write_text(json.dumps(doc))
    print(out)


def caption(src: Path, args: list[str]) -> None:
    """Retypes words on the caption pages: the same number of words keep their own timings; a different number puts the
    new words on the first word's timing, through the last one's end."""
    old = [norm(w) for w in arg(args, "from").split() if norm(w)]
    new = arg(args, "to").split()
    near = arg(args, "near", False)
    out = out_path(src, arg(args, "name"))
    doc = json.loads(src.read_text())
    st = doc["state"]
    fps = st["fps"]
    pages = [st["items"][i] for t in st["tracks"] for i in t["items"] if st["items"][i].get("type") == "captions"]
    hits = []
    for it in pages:
        words = st["assets"][it["assetId"]]["captions"]
        toks = [norm(w["text"]) for w in words]
        for k in range(len(toks) - len(old) + 1):
            if toks[k:k + len(old)] == old:
                hits.append((it["from"] / fps + words[k]["startMs"] / 1000 - it.get("captionStartInSeconds", 0), it, k))
    if not hits:
        raise SystemExit(f"No caption page shows \"{arg(args, 'from')}\" (words are matched within one page)")
    if len(hits) > 1 and near is None:
        raise SystemExit("Shown more than once; add --near m:ss: " + ", ".join(f"{int(t // 60)}:{t % 60:04.1f}" for t, *_ in hits))
    t, it, k = min(hits, key=lambda h: abs(h[0] - secs(near))) if near else hits[0]
    a = st["assets"][it["assetId"]]
    if sum(1 for x in st["items"].values() if x.get("assetId") == a["id"]) > 1:      # shared: this page gets its own copy
        a = {**a, "id": f"{a['id']}-fix-{k}", "captions": [dict(w) for w in a["captions"]]}
        st["assets"][a["id"]], it["assetId"] = a, a["id"]
        st.setdefault("assetStatus", {})[a["id"]] = {"type": "uploaded"}
    words = a["captions"]
    span = words[k:k + len(old)]
    was = " ".join(w["text"].strip() for w in span)
    lead = lambda w: " " if w["text"].startswith(" ") else ""
    if len(new) == len(span):
        for w, x in zip(span, new):
            w["text"] = lead(w) + x
    else:
        first = dict(span[0], text=lead(span[0]) + " ".join(new), endMs=span[-1]["endMs"])
        words[k:k + len(old)] = [first]
    write(doc, out)
    print(f"caption at {int(t // 60)}:{t % 60:04.1f}: \"{was}\" -> \"{' '.join(new)}\"")


def broll(src: Path, args: list[str], pack: str | None) -> None:
    """Puts another select in the B-roll shot playing at --at: same place and length, cover-fit to the same frame."""
    import memes as M  # noqa: E402  only this change needs the graphics code
    at, video = secs(arg(args, "at")), Path(arg(args, "video")).expanduser().absolute()
    src_in = float(arg(args, "in", False) or 0)
    out = out_path(src, arg(args, "name"))
    doc = json.loads(src.read_text())
    st = doc["state"]
    fps, W, H = st["fps"], st["compositionWidth"], st["compositionHeight"]
    footage = Path(cut_of(src, st)[0]["footage"])
    look = resolve(M.SETTINGS, "cues", Path(pack).expanduser() if pack else None, footage, None)
    if look["broll_from"]:
        ok = [(footage / d).resolve() for d in look["broll_from"]]
        if not any((video.parent.resolve() / video.name).is_relative_to(d) for d in ok):
            raise SystemExit(f"{video} is not in the pack's selects ({', '.join(map(str, ok))})")
    f = round(at * fps)
    shots = [st["items"][i] for t in st["tracks"] if t.get("label") == "B-roll" or t["id"].startswith("track-gfx-broll")
             for i in t["items"] if st["items"][i]["from"] <= f < st["items"][i]["from"] + st["items"][i]["durationInFrames"]]
    if len(shots) != 1:
        raise SystemExit(f"{len(shots)} B-roll shots play at {arg(args, 'at')}: point at a time inside exactly one")
    it = shots[0]
    tl = M.Timeline(st, fps, footage)
    aid = tl.asset(video, "video")
    a = st["assets"][aid]
    st.setdefault("assetStatus", {})[aid] = {"type": "uploaded"}
    if src_in + it["durationInFrames"] / fps > a["durationInSeconds"] + 1 / fps:
        raise SystemExit(f"{video.name} is {a['durationInSeconds']:.2f}s long: from {src_in:g}s it can't cover this "
                         f"{it['durationInFrames'] / fps:.2f}s shot; give an earlier --in")
    x0, y0 = max(0, it["left"]), max(0, it["top"])             # the frame the old shot filled
    x1, y1 = min(W, it["left"] + it["width"]), min(H, it["top"] + it["height"])
    w, h = x1 - x0, y1 - y0
    k = max(w / a["width"], h / a["height"])
    it.update(assetId=aid, videoStartFromInSeconds=src_in, left=round(x0 + (w - a["width"] * k) / 2),
              top=round(y0 + (h - a["height"] * k) / 2), width=round(a["width"] * k), height=round(a["height"] * k))
    write(doc, out)
    print(f"B-roll at {it['from'] / fps:.2f}s: now {video.name} from {src_in:g}s")


def back(src: Path, args: list[str]) -> None:
    out = out_path(src, arg(args, "name"))
    write(json.loads(src.read_text()), out)
    rec = src.with_name(src.name.replace(".editor.json", ".pieces.json"))
    if rec.exists():
        shutil.copy2(rec, out.with_name(out.name.replace(".editor.json", ".pieces.json")))


if __name__ == "__main__":
    args, pack = pack_arg(sys.argv[1:])
    if len(args) < 2 or args[0] not in ("caption", "broll", "back"):
        raise SystemExit(__doc__)
    src = Path(args[1]).expanduser().absolute()
    if not src.name.endswith(".editor.json") or not src.exists():
        raise SystemExit(f"Not a version: {args[1]}")
    {"caption": lambda: caption(src, args), "broll": lambda: broll(src, args, pack), "back": lambda: back(src, args)}[args[0]]()
