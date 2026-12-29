"""Reframe an A-roll timeline to vertical. Default mode, a two-person street interview: a dual view of both
people and chest-up iso views cropped from it, cutting on who is talking.

Reads <name>.editor.json and its cut as the A-roll track plays (cut.py) and edit/faces/*.jsonl (faces_pass.py),
writes <name>-reframe.editor.json (a redo -reframe-2, -3…, or --name; never over a version) and its report in
edit/paper-edits/. Picture only: audio items are untouched. Run faces_pass.py first.
"""
from __future__ import annotations

import json
import re
import statistics as st
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import load_words, stop_out  # noqa: E402
from cut import cut_of  # noqa: E402

from look import pack_arg, resolve  # noqa: E402

SETTINGS = Path(__file__).with_name("reframe.settings.json")


def configure(s: dict) -> None:
    """Module-level knobs from the resolved settings (reframe.settings.json documents each one)."""
    global ISO_MAX_ZOOM, ISO_FACE, ISO_EYE_DOWN, DUAL_EYE_DOWN, DUAL_MAX_ZOOM, MAX_SRC_ZOOM, LOOSE, SPLIT_OVER
    global FPS_STILLS, HOST_SURE, GUEST_SURE, CW, CH, SHOTS, SECTION_VOICE, SPLIT_EDGE, PHRASE_EDGE
    ISO_MAX_ZOOM, ISO_FACE, ISO_EYE_DOWN = s["iso"]["max_zoom_over_dual"], s["iso"]["face"], s["iso"]["eye_down"]
    DUAL_EYE_DOWN, DUAL_MAX_ZOOM = s["dual"]["eye_down"], s["dual"]["max_zoom"]
    MAX_SRC_ZOOM, LOOSE, SPLIT_OVER = s["max_source_zoom"], s["loosen_repeat"], s["second_shot_after_s"]
    FPS_STILLS = s["stills_fps"]
    HOST_SURE, GUEST_SURE = s["voice"]["host_sure"], s["voice"]["guest_sure"]
    CW, CH = s["canvas"]
    SHOTS, SECTION_VOICE, SPLIT_EDGE, PHRASE_EDGE = s["shots"], s["voice"]["sections"], s["second_shot_edge_s"], s["shots"]["cut_after_edge_s"]


configure(resolve(SETTINGS, "reframe"))


def med(xs):
    return st.median(xs) if xs else None


def load_faces(faces_dir: Path, clip: str, t_in: float) -> list[tuple[float, list[dict]]]:
    f = faces_dir / f"{clip}_{t_in:.2f}.jsonl"
    out = []
    for line in f.read_text().splitlines():
        if not line.startswith("{"):
            continue
        j = json.loads(line)
        i = int(j["file"].split(".")[0])
        out.append((t_in + i / FPS_STILLS, j["faces"]))
    return out


def hires_motion(f: Path) -> float | None:
    """Mean frame-to-frame change in mouth opening (fraction of face height) over a piece."""
    if not f.exists():
        return None
    ms = []
    for line in f.read_text().splitlines():
        if line.startswith("{"):
            fs = json.loads(line)["faces"]
            if fs:
                m = max(fs, key=lambda x: x["h"]).get("mouth")
                if m is not None:
                    ms.append(m)
    return st.mean(abs(a - b) for a, b in zip(ms, ms[1:])) if len(ms) > 3 else None


def section_of(segment: str) -> str:
    """A paper-edit heading's first word, as settings name it: 'HOOK — the naked line' is HOOK."""
    return re.sub(r"[^A-Z0-9]", "", segment.split()[0].upper()) if segment and segment.split() else ""


def structure_guess(segment: str, text: str) -> str:
    """Who usually says a line in this section (voice.sections); otherwise the one asking is the host."""
    said_by = SECTION_VOICE.get(section_of(segment))
    if said_by in ("host", "guest"):
        return said_by[0].upper()
    return "H" if text.rstrip().endswith("?") else "G"


def phrase_end(ws: list[dict], phrase: str) -> float | None:
    """The gap after `phrase` in a piece's words (source seconds), or None when it isn't said or ends the piece."""
    norm = lambda t: re.sub(r"[^a-z0-9]", "", t.lower())  # noqa: E731
    want = [norm(w) for w in phrase.split() if norm(w)]
    said = [norm(w["text"]) for w in ws]
    for i in range(len(said) - len(want) + 1):
        if want and said[i:i + len(want)] == want and i + len(want) < len(ws):
            return (ws[i + len(want) - 1]["end"] + ws[i + len(want)]["start"]) / 2
    return None


def crop_box(cx: float, eye_y: float, eye_down: float, z: float) -> tuple[float, float, float]:
    """Crop of 1/z of the source (same 9:16 aspect), centred on cx with the eyes eye_down from the top."""
    c = 1 / z
    x0 = min(max(cx - c / 2, 0), 1 - c)
    y0 = min(max(eye_y - eye_down * c, 0), 1 - c)
    return x0, y0, c


def to_item_box(x0: float, y0: float, c: float) -> dict:
    w, h = CW / c, CH / c
    return {"left": round(-x0 * w), "top": round(-y0 * h), "width": round(w), "height": round(h)}


def main(editor_path: str, pack: str | None = None, out: Path | None = None) -> None:
    editor_path = Path(editor_path)
    name = editor_path.name.removesuffix(".editor.json")
    pieces, _ = cut_of(editor_path)
    out = out or stop_out(editor_path, name, "reframe", [])[1]
    name = out.name.removesuffix(".editor.json")      # what the stop's version and report are called
    footage = Path(pieces["footage"])
    settings = resolve(SETTINGS, "reframe", pack, footage, Path(pieces["paper_edit"]).stem)
    configure(settings)
    if settings["mode"] == "program-feed":
        from program_feed import reframe_program  # noqa: PLC0415
        return reframe_program(editor_path, name, pieces, footage, settings)
    if settings["mode"] == "fixed-crops":
        from fixed_crops import reframe_fixed  # noqa: PLC0415
        return reframe_fixed(editor_path, name, pieces, footage, settings)
    faces_dir = footage / "edit" / "faces"
    doc = json.loads(editor_path.read_text())
    state = doc["state"]
    v1 = next(t for t in state["tracks"] if t["name"] == "V1")
    items = sorted((state["items"][i] for i in v1["items"]), key=lambda it: it["from"])
    assert len(items) == len(pieces["pieces"]), "V1 items and pieces differ; recompile first"

    # 1. Faces per piece, split into left (guest, S7) and right (host) by x.
    obs = []
    for it, p in zip(items, pieces["pieces"]):
        assert it["assetId"] == p["clip"] and abs(it["videoStartFromInSeconds"] - p["in"]) < 0.02
        frames = load_faces(faces_dir, p["clip"], p["in"])
        two = [sorted(fs, key=lambda f: f["x"] + f["w"] / 2) for _, fs in frames if len(fs) == 2]
        per = {}
        for k, who in enumerate(("G", "H")):
            fs = [pair[k] for pair in two]
            mouths = [f["mouth"] for f in fs if "mouth" in f]
            motion = st.mean(abs(a - b) for a, b in zip(mouths, mouths[1:])) if len(mouths) > 2 else 0.0
            per[who] = {
                "cx": med([f["x"] + f["w"] / 2 for f in fs]),
                "eye_y": med([f["eye"][1] for f in fs if "eye" in f]),
                "h": med([f["h"] for f in fs]),
                "motion": motion,
            }
        obs.append({"two_face_frames": len(two), "frames": len(frames), **per})

    # One person on camera throughout (no pack, a talking head): there are no angles to cut between, so the cut keeps
    # its framing; a clip that never shows two faces inside a two-person cut is named instead of failing later.
    clips = list(dict.fromkeys(p["clip"] for p in pieces["pieces"]))
    solo = [c for c in clips if not any(o["two_face_frames"] for o, p in zip(obs, pieces["pieces"]) if p["clip"] == c)]
    if solo and len(solo) == len(clips):
        return keep_as_shot(editor_path, name, doc, footage)
    if solo:
        raise SystemExit(f"{', '.join(solo)}: never two faces on camera, and virtual-angles cuts between two people. "
                         "Leave those clips out, or set reframe mode fixed-crops for this video.")

    # 2. Dual view per clip (tripod): least punch that lifts the eyes to 78% up, centred on the pair.
    dual = {}
    for clip in {p["clip"] for p in pieces["pieces"]}:
        os_ = [o for o, p in zip(obs, pieces["pieces"]) if p["clip"] == clip and o["two_face_frames"]]
        eye = med([o[w]["eye_y"] for o in os_ for w in "GH"])
        mid = med([(o["G"]["cx"] + o["H"]["cx"]) / 2 for o in os_])
        face_h = med([o[w]["h"] for o in os_ for w in "GH"])
        c = min(1.0, (1 - eye) / (1 - DUAL_EYE_DOWN))
        z = min(max(1 / c, 1.0), DUAL_MAX_ZOOM)
        dual[clip] = {"z": z, "eye": eye, "mid": mid, "face_h": face_h, "box": crop_box(mid, eye, DUAL_EYE_DOWN, z)}

    words = {c: load_words(footage, c) for c in dual}

    # 3. Who is talking: mouth motion from the full-res crops (mouths.py), each person measured
    #    against their own typical motion. Too close to call -> the paper edit's structure decides.
    for o, p in zip(obs, pieces["pieces"]):
        for who in "GH":
            o[who]["hires"] = hires_motion(faces_dir / f"{p['clip']}_{p['in']:.2f}.{who}.jsonl")
    base = {w: med([o[w]["hires"] for o in obs if o[w]["hires"]]) or 1.0 for w in "GH"}
    piece_spk = []
    for o, p in zip(obs, pieces["pieces"]):
        ws = [w for w in words[p["clip"]] if w["start"] >= p["in"] - 0.05 and w["end"] <= p["out"] + 0.05]
        text = " ".join(w["text"] for w in ws)
        g, h = (o["G"]["hires"] or 0) / base["G"], (o["H"]["hires"] or 0) / base["H"]
        ratio = g / h if h else 9.9
        if ratio >= GUEST_SURE or ratio <= HOST_SURE:
            who, how = ("G" if ratio >= GUEST_SURE else "H"), "mouth"
        else:
            who, how = structure_guess(p["segment"], text), "paper edit"
        o["ratio"], o["who"], o["how"] = ratio, who, how
        piece_spk.append((who, ws))
    # 4. Shots. The settings' `shots` say which view a piece opens on; a section's own rule (a pack's, usually)
    #    wins over them and is reported when it can't be kept. Long pieces get a second shot.
    def view(kind: str, who: str) -> str:
        return {"dual": "D", "host": "H", "guest": "G"}.get(kind, who)

    seen, plan, unmet = set(), [], []
    for i, (o, p, (who, ws)) in enumerate(zip(obs, pieces["pieces"], piece_spk)):
        sec = section_of(p["segment"])
        rule = SHOTS["sections"].get(sec) if sec not in seen else None   # a section's rule is for its first piece
        seen.add(sec)
        question = " ".join(w["text"] for w in ws).rstrip().endswith("?")
        if not o["two_face_frames"]:
            kind, why = "D", "no two-face read"
            if rule:
                unmet.append(f"{sec}: no frame of this piece shows both faces, so it stays on the two-shot")
                rule = None
        elif rule and rule.get("open"):
            kind, why = view(rule["open"], who), f"{sec} rule"
        elif i == 0:
            kind = view(SHOTS["first_piece"], who)
            why = "open on the dual" if kind == "D" else "first piece"
        elif who == "H":
            kind, why = (view(SHOTS["host_question"], who), "host question") if question else (view(SHOTS["host_statement"], who), "host talking")
        else:
            kind, why = view(SHOTS["guest"], who), "guest talking"
        plan.append((kind, why, rule))
    # Which pieces open on the dual, so a split never hands the dual straight to another dual (a jump cut).
    opens_dual = [k == "D" for k, _, _ in plan]
    report = []
    last_iso = {"G": None, "H": None}  # zoom used on that person's last iso shot
    prev_shot = None
    for idx, (it, p, o, (who, ws)) in enumerate(zip(items, pieces["pieces"], obs, piece_spk)):
        mot = f"{o['ratio']:.2f} ({o['how']})"
        text = " ".join(w["text"] for w in ws)
        question = text.rstrip().endswith("?")
        d = dual[p["clip"]]

        def iso(person: str) -> tuple[str, dict, str]:
            tight = min(ISO_MAX_ZOOM * d["z"], ISO_FACE / o[person]["h"], MAX_SRC_ZOOM)
            z = tight / LOOSE if last_iso[person] is not None and abs(last_iso[person] - tight) < 1e-6 and prev_shot == person else tight
            last_iso[person] = z
            x0, y0, c = crop_box(o[person]["cx"], o[person]["eye_y"], ISO_EYE_DOWN, z)
            meta = {"z_src": z, "z_dual": z / d["z"], "face": o[person]["h"] * z,
                    "eye_up": 1 - (o[person]["eye_y"] - y0) / c, "crop_px": round(2160 * c)}
            return person, {**to_item_box(x0, y0, c), "layout": {"kind": "iso", "shot": "single", "reason": f"{person} talking"}}, meta

        def dual_shot(reason: str) -> tuple[str, dict, str]:
            x0, y0, c = d["box"]
            eye_up = 1 - (d["eye"] - y0) / c
            return "D", {**to_item_box(x0, y0, c), "layout": {"kind": "fill", "shot": "multi", "reason": reason}}, \
                {"z_src": d["z"], "z_dual": 1.0, "face": d["face_h"] * d["z"], "eye_up": eye_up, "crop_px": round(2160 * c)}

        kind, why, rule = plan[idx]
        sec = section_of(p["segment"])
        first = dual_shot(why) if kind == "D" else iso(kind)
        if kind != "D" and not why.endswith("talking"):   # captions read a close-up's person from the reason's first letter
            first[1]["layout"]["reason"] += f" ({why})"
        shots = [(p["in"], *first)]
        prev_shot = first[0] if first[0] != "D" else None

        dur = p["out"] - p["in"]
        cut_at = None
        if rule and rule.get("cut_after"):
            cut_at = phrase_end(ws, rule["cut_after"])
            if cut_at is None or cut_at - p["in"] < PHRASE_EDGE or p["out"] - cut_at < PHRASE_EDGE:
                unmet.append(f"{sec}: \"{rule['cut_after']}\" " + ("isn't said in its first line" if cut_at is None else f"sits within {PHRASE_EDGE} s of the line's edge") + ", so there is no cut after it")
                cut_at = None
        if cut_at is not None:
            then = view(rule.get("then", "speaker"), who)
            second = dual_shot(f"{sec} rule") if then == "D" else iso(then)
            if then != "D":
                second[1]["layout"]["reason"] += f" ({sec} rule)"
            shots.append((cut_at, *second))
            prev_shot = second[0] if second[0] != "D" else None
        elif dur > SPLIT_OVER and len(ws) > 3 and o["two_face_frames"]:
            mid = p["in"] + dur / 2
            gaps = [(ws[k]["end"] + ws[k + 1]["start"]) / 2 for k in range(len(ws) - 1)]
            gaps = [g for g in gaps if g - p["in"] > SPLIT_EDGE and p["out"] - g > SPLIT_EDGE]
            if gaps:
                t = min(gaps, key=lambda g: abs(g - mid))
                # a dual-opened piece goes to the talker; an iso piece goes back to the dual, or to the
                # other punch on the same person when the next piece opens on the dual anyway
                next_dual = idx + 1 < len(opens_dual) and opens_dual[idx + 1]
                if first[0] == "D":
                    second = iso(who) if who in "GH" else first
                elif next_dual:
                    prev_shot = first[0]
                    second = iso(first[0])
                    second[1]["layout"]["reason"] += ", other punch"
                else:
                    second = dual_shot("return to the dual")
                if second[2]["z_src"] != first[2]["z_src"]:
                    shots.append((t, *second))
                    prev_shot = second[0] if second[0] != "D" else None

        kfs = [{"sourceTime": round(t, 3), **box} for t, _, box, _ in shots]
        it.update({k: kfs[0][k] for k in ("left", "top", "width", "height")})
        it["framingKeyframes"] = kfs
        it["keepAspectRatio"] = True
        for t, kind, _, meta in shots:
            report.append((idx + 1, p["clip"], t, kind, who, mot, meta, text if t == p["in"] else "(second shot)"))

    doc["name"] = name
    out = editor_path.with_name(f"{name}.editor.json")
    out.write_text(json.dumps(doc))

    # Report: every shot against the page's numbers.
    lines = [f"# {name} — reframe report", "",
             "Dual view per clip: " + "; ".join(f"{c} {v['z']:.2f}× (faces {v['face_h']*100:.1f}% of source height, eyes {100-v['eye']*100:.0f}% up in source)" for c, v in sorted(dual.items())),
             "Voice: G guest, H host. Mouth = guest÷host mouth motion, each vs their own norm; "
             f"≥{GUEST_SURE} guest, ≤{HOST_SURE} host, otherwise the paper edit's structure decides.", "",
             "| # | clip | src t | shot | voice | mouth G÷H | zoom vs dual | face % (15–18) | eyes % up | crop px | words |",
             "|---|---|---|---|---|---|---|---|---|---|---|"]
    for n, clip, t, kind, who, mot, m, text in report:
        lines.append(f"| {n} | {clip} | {t:.2f} | {kind} | {who} | {mot} | {m['z_dual']:.2f} | "
                     f"{m['face']*100:.1f} | {m['eye_up']*100:.0f} | {m['crop_px']} | {text[:60]} |")
    kept = [f"{sec}: {r}" for sec, r in SHOTS["sections"].items() if sec in seen and not any(u.startswith(f"{sec}:") for u in unmet)]
    if kept or unmet:
        lines += ["", "## Section rules", *[f"- kept: {k}" for k in kept], *[f"- NOT KEPT: {u}" for u in unmet]]
    rep = footage / "edit" / "paper-edits" / f"{name}.report.md"
    rep.write_text("\n".join(lines) + "\n")
    for u in unmet:
        print(f"SECTION RULE NOT KEPT: {u}")
    print(out)
    print(rep)


def keep_as_shot(editor_path: Path, name: str, doc: dict, footage: Path) -> None:
    """The -reframe stop for a video with one person on camera: the cut's own framing, and a report that says why."""
    doc["name"] = name
    out = editor_path.with_name(f"{name}.editor.json")
    out.write_text(json.dumps(doc))
    rep = footage / "edit" / "paper-edits" / f"{name}.report.md"
    rep.write_text(f"# {name} — reframe report\n\nOne person on camera in every clip: kept as shot. Virtual angles cut "
                   "between two people; a pack can pick fixed-crops for a wide and a tight on one person.\n")
    print("one person on camera in every clip: kept as shot")
    print(out)
    print(rep)


if __name__ == "__main__":
    args, pack = pack_arg(sys.argv[1:])
    args, out = stop_out(Path(args[0]).resolve(), Path(args[0]).name.removesuffix(".editor.json"), "reframe", args)
    main(args[0], pack, out)
