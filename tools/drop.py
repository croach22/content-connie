#!/usr/bin/env python3
"""Take words out of a cut, on any version, as its A-roll track plays (cut.py; captions and B-roll move with it). The
edge before the words and the edge after them each sit in a gap between words and pass pauses.py's edge check on the
audio as real silence (breath never counts here).
With no clean edge it writes nothing: it says which edge failed and lists the nearest cuts that would be clean.
Exit 0 when the new version is written, 2 when the cut was refused."""
import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from look import pack_arg  # noqa: E402
from common import HOP  # noqa: E402
from pauses import GAP, aroll, assemble, collapsed, edge, heard, pieces_of, place, settings, spoken, tail_of  # noqa: E402

norm = lambda w: re.sub(r"[^a-z0-9']", "", w.lower())


def seconds(s: str) -> float:
    m, _, x = s.rpartition(":")
    return float(m or 0) * 60 + float(x)


def boundary(env, S: dict, a: dict, b: dict, kind: str) -> tuple[tuple | None, str | None]:
    """A cut between words a and b: (time, kind), or None and why. Only inside a gap between them and only in real
    silence on the audio: a dip inside joined words is a consonant, and breath never counts here."""
    aim = a["end"] + S["after"] if kind == "out" else b["start"] - S["before"]
    e = None if S["guard"] and (collapsed(a) or collapsed(b)) else place(env, a["end"] + GAP, b["start"] - GAP, kind, dict(S, breaths=False), aim)
    if e:
        return e, None
    mid, gap = (a["end"] + b["start"]) / 2, b["start"] - a["end"]
    low = float(env.db[max(0, int((mid - 0.05) / HOP)): int((mid + 0.05) / HOP) + 1].min() - env.floor)
    return None, (f"no silence between \"{a['text'].strip()}\" and \"{b['text'].strip()}\" ("
                  + (f"a {gap:.2f}s gap" if gap > 0.005 else "the words run together")
                  + f"; the quietest moment there is {low:.0f} dB over room tone)")


def main():
    argv, pack = pack_arg(sys.argv[1:])
    a = argparse.ArgumentParser(description=__doc__)
    a.add_argument("timeline", type=Path, help="the version to change (<name>.editor.json)")
    a.add_argument("--words", required=True, help="the words to take out, as said (\"like\", \"you know\")")
    a.add_argument("--near", required=True, help="about where they are in the video (0:09 or 9.5)")
    a.add_argument("--name", required=True, help="the new version's name")
    args = a.parse_args(argv)
    src = args.timeline.resolve()
    proj = json.loads(src.read_text())
    st = proj["state"]
    fps = st["fps"]
    pt, dt, pic, dia = aroll(st)
    side, _ = pieces_of(src, st)
    S = settings(side, pack)
    envs, words = heard(st, dia, side)
    pieces = side["pieces"]

    want = [norm(w) for w in args.words.split() if norm(w)]
    near = seconds(args.near)
    found = []
    for n, p in enumerate(pieces):
        ws = spoken(p, words[p["clip"]])
        at = st["items"][pic[n]]["from"] / fps - p["in"]
        for i in range(len(ws) - len(want) + 1):
            if [norm(w["text"]) for w in ws[i:i + len(want)]] == want:
                found.append((abs(at + ws[i]["start"] - near), n, i, at + ws[i]["start"]))
    if not found:
        raise SystemExit(f"\"{args.words}\" isn't said in this cut (words that play, in one clip)")
    _, n, i, t = min(found)
    j = i + len(want) - 1
    p, ws, env = pieces[n], spoken(pieces[n], words[pieces[n]["clip"]]), envs[pieces[n]["clip"]]
    text = lambda a_, b_: " ".join(w["text"].strip() for w in ws[a_:b_ + 1])
    clean = lambda k, kind: boundary(env, S, ws[k - 1], ws[k], kind)[0] is not None
    out, why_out = boundary(env, S, ws[i - 1], ws[i], "out") if i > 0 else (None, None)
    into, why_in = boundary(env, S, ws[j], ws[j + 1], "in") if j < len(ws) - 1 else (None, None)
    print(f"\"{text(i, j)}\" at {int(t // 60)}:{t % 60:05.2f}, in \"{text(max(0, i - 4), min(len(ws) - 1, j + 4))}\"")
    if why_out or why_in:
        print("Not cut: " + "; ".join(x for x in (why_out, why_in) if x) + ". A cut there would clip a word.")
        # The smallest clean cut around them: the nearest clean boundary each way, or the clip's own edge (checked
        # when the clip was laid).
        l = next(k for k in range(i, -1, -1) if k == 0 or clean(k, "out"))
        r = next(k for k in range(j, len(ws)) if k == len(ws) - 1 or clean(k + 1, "in"))
        reads = f"\"… {text(max(0, l - 3), l - 1)} | {text(r + 1, min(len(ws) - 1, r + 3))} …\"".replace("…  |", "|").replace("|  …", "|")
        print(f"Clean instead: leave it as it is, or take out \"{text(l, r)}\"" + (", the whole clip." if (l, r) == (0, len(ws) - 1) else f", so it reads {reads}."))
        sys.exit(2)

    new = []
    for m, q in enumerate(pieces):
        if m != n:
            new.append((m, q["in"], q["out"], None, None))
            continue
        if out:
            new.append((n, q["in"], out[0], None, out[1]))
        if into:
            new.append((n, into[0], q["out"], into[1], None))
    if not new:
        raise SystemExit("That would leave nothing of the cut")
    st2, side_out, moved, run = assemble(st, pt, dt, pic, dia, pieces, new, S, tail_of(st, pic, pieces), words_cut=True)
    dest = src.with_name(f"{args.name}.editor.json")
    if dest == src:
        raise SystemExit("--name is the timeline's own name: give the new version a new one")
    dest.write_text(json.dumps(dict(proj, name=args.name, state=st2), indent=1))
    dest.with_name(f"{args.name}.pieces.json").write_text(json.dumps(dict(side, pieces=side_out), indent=1))
    kinds = [k[1] for k in (out, into) if k]
    print(f"Cut \"{text(i, j)}\": {len(kinds)} new edge{'s' * (len(kinds) != 1)}, {', '.join(f'in {k}' for k in kinds)}; "
          f"runtime -> {int(run // 60)}:{run % 60:04.1f}")
    print(f"Moved with the cut: {moved['captions']} caption pages, {moved['items']} other items"
          + (f"; {len(moved['dropped'])} dropped: {', '.join(moved['dropped'])}" if moved["dropped"] else ""))
    print(f"-> {dest}")


if __name__ == "__main__":
    main()
