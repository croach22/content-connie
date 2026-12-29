"""Burn-in style captions for a cut, in the pack's look (look/captions.json): two or so words a page by default,
or phrase pages, flow blocks and pills, with the host's close-ups in their own colours when the pack sets them.

Reads <name>.editor.json (normally the -reframe one); word timings follow its A-roll track as it plays (cut.py).
Runs the names pass (names.py -> edit/names.json) when it is missing or stale: high/medium names fix caption text
only, low ones stay as heard and are listed for the hand-off; edit/caption-fixes.json {"heard": "right"} still wins.
Writes <base>-captions.editor.json (a redo: -captions-2, -3…, or --name) with a Captions track on top; never over an
existing version. Pictures and audio are untouched.
Style "flow" (a pack setting) draws pages word by word with accent words and one big punchline block, marked in
<footage>/edit/caption-plan.json: {"accent": ["which ones are the [makers] and the [managers.]"], "big": ["[They were a maker]"]}
(each entry quotes the cut's words; the [bracketed] ones get the colour).
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import names as N  # noqa: E402
from common import STOP_TAIL, is_filler, load_words, norm, stop_out  # noqa: E402
from cut import cut_of  # noqa: E402

from look import pack_arg, resolve  # noqa: E402

SETTINGS = Path(__file__).with_name("captions.settings.json")


def timeline_words(state: dict, pieces: dict, fps: float, join_hyphens: bool = False) -> list[dict]:
    """Every kept word on the cut's clock: piece by piece, source time shifted to where the piece sits.
    join_hyphens: Whisper's "hard" "-working" read as one word, "hard-working"."""
    footage = Path(pieces["footage"])
    words, cache, run, last = [], {}, 0, set()
    ps = pieces["pieces"]
    for n, p in enumerate(ps):
        ws = cache.setdefault(p["clip"], load_words(footage, p["clip"]))
        t0 = p["from"] / fps
        nxt = ps[n + 1] if n + 1 < len(ps) else None
        joined_next = nxt is not None and nxt["clip"] == p["clip"] and abs(nxt["in"] - p["out"]) < 0.01
        prv = ps[n - 1] if n else None
        joined_prev = prv is not None and prv["clip"] == p["clip"] and abs(p["in"] - prv["out"]) < 0.01
        # a run is one stretch of speech: pieces that only had a pause trimmed out between them
        if not (prv is not None and prv["clip"] == p["clip"] and 0 <= p["in"] - prv["out"] <= 1.0):
            run += 1
        last, here = (here if n else set()), set()
        for k, w in enumerate(ws):
            w = w | {"end": max(w["end"], w["start"] + 0.02)}   # Whisper gives some words zero length; they still count
            overlap = min(w["end"], p["out"]) - max(w["start"], p["in"])
            if overlap <= 0 or is_filler(w["text"]):
                continue
            # A word belongs to the piece it ends in (a line's first word often carries the pause before it),
            # if enough of it survives the cut; a word on the seam of back-to-back pieces lands in exactly one.
            kept = overlap >= 0.15 or overlap >= 0.5 * (w["end"] - w["start"])
            if p["in"] < w["end"] <= p["out"]:
                if not (kept or joined_prev):
                    continue
            elif joined_next or not kept:
                continue
            if (p["clip"], k) in last:   # stretched over a closed pause into the piece before: shown there only
                continue
            here.add((p["clip"], k))
            s = t0 + max(w["start"], p["in"]) - p["in"]
            e = t0 + min(w["end"], p["out"]) - p["in"]
            words.append({"text": w["text"].replace(" -", "").strip(), "start": s, "end": max(e, s + 0.05), "piece": n,
                          "run": run})
            if any(k < b and all(is_filler(x["text"]) for x in ws[k + 1:b]) for b in p.get("breaks", [])):
                words[-1]["brk"] = True   # the last word of a line the cut joined to the next
    words = [w for w in words if w["text"] and w["text"] != "-"]
    if join_hyphens:
        out = []
        for w in words:
            if w["text"].startswith("-") and out and out[-1]["piece"] == w["piece"]:
                out[-1] = out[-1] | {"text": re.sub(r"[,.!?]+$", "", out[-1]["text"]) + w["text"], "end": w["end"]}
            else:
                out.append(w)
        words = out
    return words


def apply_fixes(words: list[dict], fixes: dict[str, str]) -> list[dict]:
    """Replace misheard runs ("Mom Donnie" -> "Mamdani"), keeping the run's timing and end punctuation.
    Replaced words are tagged `fix`, so the names pass never overrides a manual fix."""
    for heard, right in fixes.items():
        pat = [norm(x) for x in heard.split()]
        i = 0
        while i <= len(words) - len(pat):
            if [norm(w["text"]) for w in words[i:i + len(pat)]] == pat:
                words[i:i + len(pat)] = N.replace_run(words[i:i + len(pat)], right, tag={"fix": right})
                i += len(right.split())
            else:
                i += 1
    return words


def fixes_for(footage: Path, video: str | None) -> dict[str, str]:
    """Manual caption fixes: the folder's edit/caption-fixes.json, then this video's edit/caption-fixes/<video>.json."""
    out = {}
    for f in (footage / "edit" / "caption-fixes.json", footage / "edit" / "caption-fixes" / f"{video}.json" if video else None):
        if f and f.exists():
            out |= json.loads(f.read_text())
    return out


def names_file(footage: Path, own: str | None) -> Path:
    """The shoot's edit/names.json, or with names_per_video one per video (edit/names/<video>.json), so videos cut
    from one folder never rewrite each other's names."""
    return footage / "edit" / "names" / f"{own}.json" if own else footage / "edit" / "names.json"


def shown_words(heard: list[dict], footage: Path, video: str | None = None, own: str | None = None) -> tuple[list[dict], list[dict], dict]:
    """The words as they read on screen: manual caption-fixes first, then names.json (if any) on what is left.
    memes.py calls this too, so captions and anchors agree. Returns (words, unsure names, names.json)."""
    fixes = fixes_for(footage, video)
    nf = names_file(footage, own)
    nf = nf if nf.exists() else names_file(footage, None)    # a video captioned before names were kept per video
    names = json.loads(nf.read_text()) if nf.exists() else {"names": []}
    words = apply_fixes([dict(w) for w in heard], fixes)
    words, unsure = N.apply(words, names["names"])
    return words, unsure, names


def names_pass(editor_path: Path, heard: list[dict], pieces: dict, base: str, glossary: Path | None = N.PACK_GLOSSARY, own: str | None = None,
               use_model: bool = True) -> dict:
    """Run (or reuse) the names pass in lockstep with the captions. A failed model call still leaves the glossary
    pre-pass in names.json, so captions always build."""
    footage = Path(pieces["footage"])
    ctx = N.context_for(base.split("-aroll")[0], pieces.get("paper_edit"), footage)
    try:
        return N.ensure(names_file(footage, own), editor_path, heard, N.lines(heard), glossary, ctx, use_model)
    except Exception as e:  # noqa: BLE001  names must never stop the captions
        data = N.build(heard, "", N.load_glossary(glossary), ctx, use_model=False)
        data["source"]["error"] = f"{type(e).__name__}: {e}"
        names_file(footage, own).parent.mkdir(parents=True, exist_ok=True)
        names_file(footage, own).write_text(json.dumps(data, indent=1, ensure_ascii=False))
        return data


def round_items(words: list[dict], rnd: dict | None) -> list[tuple[int, int]]:
    """A pack's three-word round (captions "round", e.g. a this-or-that game): each of its words and each of the three
    options after it is a page of its own. Returns [start, end) word spans that must each be exactly one page."""
    spans, i = [], 0
    if not rnd:
        return spans
    keys = [norm(w["text"]) for w in words]
    while i < len(words) - 2:
        if keys[i:i + 3] != rnd["words"]:
            i += 1
            continue
        spans += [(i, i + 1), (i + 1, i + 2), (i + 2, i + 3)]
        # the options are the rest of the host's line after "kill", up to a sentence end: in the same piece of
        # the cut, or, when that piece ends first, across pieces that only had pauses trimmed between them
        j = i + 3
        for scope in ("piece", "run"):
            k = j
            while k < len(words) and k - j < 12 and words[k].get(scope) == words[i + 2].get(scope):
                k += 1
                if re.search(r"[.?!]$", words[k - 1]["text"]):
                    break
            if k - j >= 3:
                break
        opts = list(range(j, k))
        cuts = [m + 1 for m in opts[:-1] if re.search(r",$", words[m]["text"])]
        if len(cuts) != 2 and opts and len(opts) % 3 == 0:  # "window seat middle seat aisle seat"
            cuts = [j + len(opts) // 3, j + 2 * len(opts) // 3]
        elif len(cuts) != 2 and len(opts) >= 3:            # otherwise split at the two longest pauses
            gaps = sorted(opts[1:], key=lambda m: words[m]["start"] - words[m - 1]["end"])[-2:]
            cuts = sorted(gaps)
        if len(cuts) == 2:
            spans += [(j, cuts[0]), (cuts[0], cuts[1]), (cuts[1], k)]
        i = k
    return spans


def pages(words: list[dict], fixed: list[tuple[int, int]] = (), max_chars: int = 14, max_words: int = 3,
          short_word: int = 3) -> list[list[dict]]:
    """Two words a page; a third only if it is short and fits; a page ends at punctuation or a pause.
    Spans in `fixed` are each one page, whatever their length."""
    starts = {a: b for a, b in fixed if b > a}             # an empty span would never advance
    out, cur, i = [], [], 0
    while i < len(words):
        if i in starts:
            if cur:
                out.append(cur)
                cur = []
            out.append(words[i:starts[i]])
            i = starts[i]
            continue
        w = words[i]
        chars = len(" ".join(x["text"] for x in cur + [w]))
        gap = cur and w["start"] - cur[-1]["end"] > 0.6
        full = len(cur) >= max_words or (len(cur) >= 2 and (len(w["text"]) > short_word or chars > max_chars)) or chars > max_chars
        if cur and (gap or full or re.search(r"[,.!?]$", cur[-1]["text"])):
            out.append(cur)
            cur = []
        cur.append(w)
        i += 1
    if cur:
        out.append(cur)
    return out


def phrase_pages(words: list[dict], marks: dict[int, str], max_words: int, max_chars: int, strict: bool) -> list[list[int]]:
    """Pages for the flow style: a phrase ends at . ? ! ; and where a piece or a paper-edit line ends; the big punchline is a
    page of its own; a longer phrase splits into even pages by max_words / max_chars (strict: until every page fits)."""
    phr, cur = [], []
    for i, w in enumerate(words):
        nxt = words[i + 1] if i + 1 < len(words) else None
        big = marks.get(i) == "big"
        if big and cur and marks.get(i - 1) != "big":
            phr.append(cur)
            cur = []
        cur.append(i)
        if nxt is None or nxt["piece"] != w["piece"] or w.get("brk") or re.search(r"[.?!;]$", w["text"]) or big != (marks.get(i + 1) == "big"):
            phr.append(cur)
            cur = []
    out = []
    for ph in phr:
        n, chars = len(ph), len(" ".join(words[i]["text"] for i in ph))
        k = 1 if marks.get(ph[0]) == "big" else max(-(-n // max_words), -(-chars // max_chars))
        while True:       # even split by words; one more page while any page is over max_chars
            b = [round(j * n / k) for j in range(k + 1)]
            pg = [ph[b[j]:b[j + 1]] for j in range(k) if ph[b[j]:b[j + 1]]]
            if not strict or k >= n or marks.get(ph[0]) == "big" or all(len(" ".join(words[i]["text"] for i in q)) <= max_chars for q in pg):
                break
            k += 1
        out += pg
    return out


def unsplit(text: str) -> str:
    """A plan quote written against Whisper's split compounds ("hard -working") as join_hyphens shows it ("hard-working")."""
    return re.sub(r"\s+(\[?)-(?=\w)", r"\1-", text).replace("[-", "-[")


def plan_marks(words: list[dict], footage: Path, video: str, join_hyphens: bool = False) -> dict[int, str]:
    """caption-plan.json -> {word index: "accent" | "big"}; each entry quotes the cut, its first place in it is used.
    Bracketed words show as the plan spells them ("[They were a maker]" capitalises the punchline).
    A folder holding several videos gives each its own edit/<paper edit name>.caption-plan.json."""
    f = next((x for x in (footage / "edit" / f"{video}.caption-plan.json", footage / "edit" / "caption-plan.json") if x.exists()), Path("/nonexistent"))
    plan = json.loads(f.read_text()) if f.exists() else {}
    keys = [norm(w["text"]) for w in words]
    marks = {}
    for kind, e in ((kind, e) for kind in ("accent", "big") for e in plan.get(kind, [])):
        toks = (unsplit(e) if join_hyphens else e).split()
        want = [norm(t.strip("[]")) for t in toks]
        hit = next((i for i in range(len(keys) - len(want) + 1) if keys[i:i + len(want)] == want), None)
        if hit is None:
            raise SystemExit(f"caption-plan.json: “{e}” isn't in the cut's words")
        inside = False
        for k, t in enumerate(toks):
            inside = inside or t.startswith("[")
            if inside:
                marks[hit + k] = kind
                words[hit + k]["text"] = t.replace("[", "").replace("]", "")
            inside = inside and not re.search(r"\]\W*$", t)   # "[possible]." closes too
    return marks


def host_closeup_at(state: dict, t: float, fps: float) -> bool:
    """Is the picture at timeline time t the host's close-up? (reframe keyframes, layout reason 'H talking')"""
    v1 = next(tr for tr in state["tracks"] if tr.get("name") == "V1")
    f = round(t * fps)
    for iid in v1["items"]:
        it = state["items"][iid]
        if it["from"] <= f < it["from"] + it["durationInFrames"]:
            src = it["videoStartFromInSeconds"] + (f - it["from"]) / fps
            kfs = [k for k in it.get("framingKeyframes", []) if k["sourceTime"] <= src + 1e-3] or it.get("framingKeyframes", [])[:1]
            lay = kfs[-1].get("layout", {}) if kfs else {}
            return lay.get("kind") == "iso" and lay.get("reason", "").startswith("H")
    return False


def main(editor_path: str, pack: str | None = None, out: Path | None = None) -> None:
    editor_path = Path(editor_path)
    name = editor_path.name.removesuffix(".editor.json")
    base = STOP_TAIL.sub("", name)
    out = out or stop_out(editor_path, base, "captions", [])[1]
    pieces, _ = cut_of(editor_path)
    video = Path(pieces["paper_edit"]).stem
    s = resolve(SETTINGS, "captions", pack, Path(pieces["footage"]), video)
    FONT_PX, HOLD = s["font_px"], s["hold"]
    doc = json.loads(editor_path.read_text())
    state = doc["state"]
    fps = state["fps"]
    W, H = state["compositionWidth"], state["compositionHeight"]
    heard = timeline_words(state, pieces, fps, s["join_hyphens"])
    gl = Path(pack) / "glossary.json" if pack and (Path(pack) / "glossary.json").exists() else N.PACK_GLOSSARY
    own = video if s["names_per_video"] else None
    names = names_pass(editor_path, heard, pieces, base, gl, own, s["names_model"])
    words, unsure, _ = shown_words(heard, Path(pieces["footage"]), video, own)
    flow = s["style"] == "flow"
    marks = plan_marks(words, Path(pieces["footage"]), video, s["join_hyphens"]) if flow else {}
    if s["paging"] == "phrase":
        idx = phrase_pages(words, marks, s["max_words"], s["max_chars"], s["page_fit"] == "strict")
        pgs = [[words[i] for i in ix] for ix in idx]
    else:
        idx = None
        pgs = pages(words, round_items(words, s["round"]), s["max_chars"], s["max_words"], s["short_word"])
    ends = []
    for n, pg in enumerate(pgs):
        nxt = pgs[n + 1][0]["start"] if n + 1 < len(pgs) else None
        ends.append(min(nxt, pg[-1]["end"] + HOLD) if nxt is not None else pg[-1]["end"] + HOLD)
    starts = [pg[0]["start"] for pg in pgs]
    if flow:       # the punchline block holds at least big_hold seconds; the next page opens late, its words already up
        for n in range(len(pgs) - 1):
            if idx and marks.get(idx[n][0]) == "big" and ends[n] - starts[n] < s["big_hold"]:
                ends[n] = starts[n] + s["big_hold"]
                starts[n + 1] = max(starts[n + 1], ends[n])
    box_w, box_h = W - 40, round(FONT_PX * 1.2 * 2)
    top = round(H * s["centre_y"] - box_h / 2)
    ids = []
    for n, pg in enumerate(pgs):
        end = ends[n]
        tokens = [{"text": (w["text"] if k == 0 else " " + w["text"]), "startMs": round(w["start"] * 1000),
                   "endMs": round(w["end"] * 1000), "timestampMs": round(w["start"] * 1000),
                   "confidence": 0.5 if w.get("unsure") else 1}      # a low-confidence name: kept as heard, marked
                  for k, w in enumerate(pg)]
        # the editor ends a page at its last word's end: stretch it so the page holds until the next one
        tokens[-1]["endMs"] = max(tokens[-1]["endMs"], round(end * 1000))
        # captionStartInSeconds must equal the first token's start exactly, or the editor drops that word
        start = tokens[0]["startMs"] / 1000
        if flow and starts[n] > start:       # opened late: the words already said show at once
            for t in tokens:
                t["startMs"] = max(t["startMs"], round(starts[n] * 1000))
                t["timestampMs"] = t["startMs"]
            start = tokens[0]["startMs"] / 1000
        aid, iid = f"caption-{n + 1}", f"cap-{n + 1}"
        state["assets"][aid] = {"id": aid, "type": "caption", "filename": f"caption {n + 1}", "size": 0,
                                "mimeType": "application/json", "remoteUrl": None, "remoteFileKey": None, "captions": tokens}
        host = s["host_closeup"] and host_closeup_at(state, (start + end) / 2, fps)
        colour, stroke = (s["host_closeup"]["fill"], s["host_closeup"]["stroke"]) if host else (s["fill"], s["stroke"])
        sh = s["shadow"]
        state["items"][iid] = {
            "id": iid, "type": "captions", "assetId": aid, "placement": "manual",
            "from": round(start * fps), "durationInFrames": max(1, round(end * fps) - round(start * fps)),
            "left": 20, "top": top, "width": box_w, "height": box_h, "scaleBaseWidth": box_w, "scaleBaseHeight": box_h,
            "opacity": 1, "rotation": 0, "isDraggingInTimeline": False,
            "fontFamily": s["font"], "fontStyle": {"variant": "normal", "weight": s["weight"]}, "fontPx": FONT_PX, "fontSize": FONT_PX,
            "lineHeight": 1.2, "letterSpacing": 0, "align": "center",
            "color": colour, "highlightColor": colour, "highlightBackgroundColor": colour, "highlightBackgroundEnabled": False,
            "backgroundColor": (s["pill"] or {}).get("color", "#000000"), "backgroundOpacity": (s["pill"] or {}).get("opacity", 0),
            "strokeWidth": s["stroke_px"], "strokeColor": stroke,
            "shadowColor": sh["color"], "shadowOpacity": sh["opacity"], "shadowBlur": sh["blur"], "shadowOffsetX": sh["x"], "shadowOffsetY": sh["y"],
            "direction": "ltr", "pageDurationInMilliseconds": 2000, "captionStartInSeconds": start, "maxLines": 1,
            "fadeInDurationInSeconds": 0, "fadeOutDurationInSeconds": 0,
            "bodyMode": "single-line", "captionMode": "body", "textTransform": s["text_transform"],
            "exactPage": True, "keepPages": True, "stripPunctuation": False,
        }
        if s["editor"]:      # a pack matching an existing caption look field for field
            state["items"][iid].update(s["editor"])
        if s["pill"]:
            state["items"][iid].update(backgroundCornerRadius=s["pill"]["radius"], backgroundPadding=s["pill"]["pad"])
        if s["upcoming"]:      # words still to come in this colour; said ones keep the fill
            state["items"][iid].update(color=s["upcoming"], highlightSpoken=True)
        if flow:
            heroes, q, ix = [], 0, idx[n]
            while q < len(ix):
                kind = marks.get(ix[q])
                if kind:
                    r = q
                    while r + 1 < len(ix) and marks.get(ix[r + 1]) == kind:
                        r += 1
                    heroes.append({"tone": "accent", "from": q, "to": r, **({"big": True} if kind == "big" else {})})
                    q = r + 1
                else:
                    q += 1
            props = {"reveal": "fade", "pageEnter": "drift"} if n == 0 else {}
            state["items"][iid]["flow"] = {**s["flow"], "heroes": heroes, "page": props}
        ids.append(iid)
    # a short gap between pages blinks, and a rounded frame can overlap them: hold each page to the next one's frame
    bridge = round(s["bridge"] * fps)
    for a_, b_ in zip(ids, ids[1:]) if bridge else ():
        it, nx = state["items"][a_], state["items"][b_]
        if nx["from"] - (it["from"] + it["durationInFrames"]) < bridge:
            it["durationInFrames"] = max(1, nx["from"] - it["from"])
            last = state["assets"][it["assetId"]]["captions"][-1]
            last["endMs"] = max(last["startMs"], round(nx["from"] / fps * 1000))
    state["tracks"] = [t for t in state["tracks"] if t["id"] != "track-captions"]
    # file format lists video tracks bottom-up (V1 first), so captions go right after the last video track
    vids = [t for t in state["tracks"] if t.get("type") == "video"]
    state["tracks"].insert(len(vids), {"id": "track-captions", "name": f"V{len(vids) + 1}", "type": "video",
                                       "label": "Captions", "items": ids, "hidden": False, "muted": False})
    doc["name"] = out.name.removesuffix(".editor.json")
    out.write_text(json.dumps(doc))
    for pg, iid in zip(pgs, ids):
        it = state["items"][iid]
        print(f"{it['from'] / fps:6.2f}  {'W' if it['color'] == '#FFFFFF' else 'B'}  {' '.join(w['text'] for w in pg)}")
    src = names["source"]
    applied = {w["name"] for w in words if w.get("name")}
    fixed = [e for e in names["names"] if e["confidence"] in N.LEVELS_SHOWN and e["display"] in applied and e["heard"] != e["display"]]
    print(f"names: {len(names['names'])} found, {len(fixed)} respelled in captions")
    if not src.get("model_ok"):   # the hand-over must say the names weren't checked by the model
        why = "the pack turns the model pass off" if not s["names_model"] else \
              f"the model pass failed: {src.get('error')}; `names.py <this cut>` tries again"
        print(f"names: GLOSSARY ONLY ({why}). Put this line in the hand-over.")
    for e in fixed:
        print(f"  {e['heard']} -> {e['display']}  ({e['confidence']}, {e.get('who', '')})")
    if unsure:
        print("check these names (kept as heard, marked unsure in the captions):")
        for u in unsure:
            print(f"  {int(u['t'] // 60)}:{u['t'] % 60:04.1f}  {u['heard']}  ({u['who']})")
    print(out)


if __name__ == "__main__":
    args, pack = pack_arg(sys.argv[1:])
    args, out = stop_out(Path(args[0]).resolve(), STOP_TAIL.sub("", Path(args[0]).name.removesuffix(".editor.json")), "captions", args)
    main(args[0], pack, out)
