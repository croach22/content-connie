"""Names pass: how every proper noun in a cut should read on screen, written to names.json for the caption step.
A fuzzy glossary pre-pass runs first, so a pack's own terms are fixed even when the one headless Claude call fails;
glossary terms always win over the model. Everything above "Editor adapter" names no client.
Usage: names.py <x.editor.json | transcript.md> [--glossary g.json] [--out names.json] [--guest "Name"] [--no-model]
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from difflib import SequenceMatcher
from pathlib import Path

MODEL = "claude-opus-5-5"
LEVELS_SHOWN = ("high", "medium")          # confidence levels whose display goes on screen
FUZZY = 0.85                               # whole-phrase similarity for a multi-word glossary term
FUZZY_WORD = 0.5                           # every word must also resemble its term word ("the" never becomes "TCS")

SCHEMA = {"type": "object", "required": ["names"], "properties": {
    "names": {"type": "array", "items": {"type": "object", "required": ["heard", "display", "who", "confidence"],
              "properties": {"heard": {"type": "string"}, "display": {"type": "string"}, "who": {"type": "string"},
                             "confidence": {"type": "string", "enum": ["high", "medium", "low"]}}}}}}

SYSTEM = """You are the names pass for a short video's burned-in captions. Whisper mishears proper nouns, and the
captions show whatever it wrote. Read the transcript for every proper noun: show and brand terms, the guest's name
and club, people, places, races, songs, shows, products. Return each one in `names` as
{"heard", "display", "who", "confidence"}:
- `heard`: the words exactly as the transcript has them (no surrounding punctuation). `display`: how they should
  read on screen (the same as heard when it's already right). Fix spelling and capitals only; never add words that
  weren't said.
- `who`: public figure, the guest, the guest's friend or family, the host, a brand, a race, a place, a song or show.
- `confidence`: `high` when the context settles it, `medium` when it's the likely reading, `low` when you're
  guessing. A friend or a local person you can't verify stays low, and you keep the spelling as heard.
Glossary terms are always spelled the glossary's way. Use the episode's context for the rest; a name said twice is
spelled one way. List each heard form once. Everything you need is in the message: don't use tools."""


def norm(t: str) -> str:
    return re.sub(r"[^a-z0-9']", "", t.lower().replace("’", "'"))


def toks(phrase: str) -> list[str]:
    return [k for k in (norm(x) for x in phrase.split()) if k]


def sha(s: str) -> str:
    return hashlib.sha1(s.encode()).hexdigest()[:12]


def load_glossary(path: Path | None) -> dict:
    return json.loads(path.read_text()) if path and path.exists() else {"terms": []}


def runs(words: list[dict], heard: str) -> list[tuple[int, int]]:
    """[i, j) word spans whose normalised text is `heard`."""
    pat, keys = toks(heard), [norm(w["text"]) for w in words]
    return [(i, i + len(pat)) for i in range(len(words) - len(pat) + 1) if pat and keys[i:i + len(pat)] == pat]


def prepass(words: list[dict], glossary: dict) -> list[dict]:
    """Code-only glossary match: aliases and exact (case-fixed) terms, and multi-word terms heard close enough
    ("Round Your Mouth"). Runs before the model, so a pack's own terms survive a failed call."""
    keys = [norm(w["text"]) for w in words]
    found: dict[str, dict] = {}
    for term in glossary.get("terms", []):
        if term.get("prepass") is False:
            continue
        disp = term["display"]
        forms = [disp] + term.get("aliases", [])
        for form in forms:
            pat = toks(form)
            n = len(pat)
            for i in range(len(words) - n + 1):
                win = keys[i:i + n]
                if win == pat:
                    hit = True
                elif n >= 2 and form == disp:
                    hit = (SequenceMatcher(None, " ".join(win), " ".join(pat)).ratio() >= FUZZY
                           and all(SequenceMatcher(None, a, b).ratio() >= FUZZY_WORD for a, b in zip(win, pat)))
                else:
                    hit = False
                if not hit:
                    continue
                heard = " ".join(re.sub(r"^[^\w']+|[^\w']+$", "", w["text"]) for w in words[i:i + n])
                if heard != disp:
                    found.setdefault(norm(heard) + "|" + str(n), {"heard": heard, "display": disp, "who": term.get("who", ""),
                                                                  "confidence": "high", "source": "glossary"})
    return list(found.values())


def ask_model(transcript: str, glossary: dict, context: str, model: str = MODEL) -> tuple[list[dict], str | None]:
    """One headless `claude -p` call on the CLI's own login. Returns (entries, error)."""
    gl = "\n".join(f"- **{t['display']}**" + (f" (also heard as: {', '.join(t['aliases'])})" if t.get("aliases") else "")
                   + (f": {t['note']}" if t.get("note") else "") for t in glossary.get("terms", []))
    system = "\n\n".join(x for x in [SYSTEM, glossary.get("about", ""), "Glossary (always spelled this way):\n" + gl if gl else "",
                                     "\n".join(glossary.get("hints", []))] if x)
    task = f"{context}\n\nTranscript:\n{transcript}\n\nReturn the names as the structured output."
    cmd = ["claude", "-p", "--model", model, "--append-system-prompt", system, "--no-session-persistence", "--safe-mode",
           "--strict-mcp-config", "--tools", "Read,Glob,Grep", "--permission-mode", "dontAsk", "--output-format", "json",
           "--json-schema", json.dumps(SCHEMA), task]
    # A parent Claude Code session exports its own proxy/bare-mode variables; the child must use the CLI's plan login.
    env = {k: v for k, v in os.environ.items() if not k.startswith(("CLAUDE", "ANTHROPIC", "USE_"))}
    try:
        with tempfile.TemporaryDirectory() as cwd:
            p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=900, stdin=subprocess.DEVNULL, env=env)
        res = json.loads(p.stdout)
        out = res.get("structured_output") or {}
        if res.get("is_error") or "names" not in out:
            why = str(res.get("result") or "").strip()[:200] or "no names returned"   # e.g. "Not logged in · Please run /login"
            return [], f"{why} (exit {p.returncode})"
        return out["names"], None
    except (subprocess.TimeoutExpired, json.JSONDecodeError, OSError) as e:
        return [], f"{type(e).__name__}: {str(e)[:200]}"


def merge(pre: list[dict], model: list[dict], glossary: dict) -> list[dict]:
    """Glossary always wins: pre-pass entries replace the model's for the same words, and a model display that is
    a glossary term (or one of its aliases) takes the glossary spelling."""
    forms = {tuple(toks(f)): t for t in glossary.get("terms", []) for f in [t["display"]] + t.get("aliases", [])}
    out = {" ".join(toks(e["heard"])): e for e in pre}
    for e in model:
        e = {k: e.get(k, "") for k in ("heard", "display", "who", "confidence")} | {"source": "model"}
        h, d = toks(e["heard"]), e["display"].split()
        if not h:
            continue
        dk = toks(e["display"])
        if len(dk) > len(h) and any(dk[k:k + len(h)] == h for k in range(len(dk))):   # an expansion: keep what was said
            k = next(k for k in range(len(dk)) if dk[k:k + len(h)] == h)
            e["display"] = " ".join(d[k:k + len(h)])
        t = forms.get(tuple(toks(e["display"])))
        if t:
            e |= {"display": t["display"], "confidence": "high", "source": "model+glossary"}
        out.setdefault(" ".join(toks(e["heard"])), e)
    return list(out.values())


def build(words: list[dict], transcript: str, glossary: dict, context: str, use_model: bool = True) -> dict:
    pre = prepass(words, glossary)
    model, err = ask_model(transcript, glossary, context) if use_model else ([], "model pass skipped")
    names = merge(pre, model, glossary)
    for e in names:
        e["found"] = len(runs(words, e["heard"]))
    return {"names": names, "source": {"model": MODEL if use_model else None, "model_ok": err is None, "error": err,
                                       "made": time.strftime("%Y-%m-%d %H:%M"), "context": context,
                                       "note": "glossary pre-pass (code) + one headless Claude names pass; glossary wins"}}


def ensure(out: Path, input_path: Path, words: list[dict], transcript: str, glossary_path: Path, context: str,
           use_model: bool = True) -> dict:
    """names.json for this input: rebuilt only when the words or glossary changed, or when the model pass is wanted
    and was never tried on them. One attempt per set of words: a failed call is kept, not retried on every re-run
    (`names.py <cut>` forces a new one)."""
    glossary = load_glossary(glossary_path)
    key = {"input": str(input_path), "text_sha1": sha(" ".join(w["text"] for w in words)),
           "glossary_sha1": sha(json.dumps(glossary, sort_keys=True))}
    if out.exists():
        old = json.loads(out.read_text())
        src = old.get("source", {})
        same = all(src.get(k) == v for k, v in key.items() if k != "input")
        if same and (src.get("model") or not use_model):
            if out.stat().st_mtime < input_path.stat().st_mtime:
                out.touch()
            return old
    data = build(words, transcript, glossary, context, use_model)
    data["source"] |= key | {"glossary": str(glossary_path)}
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(data, indent=1, ensure_ascii=False))
    return data


def apply(words: list[dict], names: list[dict], protect: str = "fix") -> tuple[list[dict], list[dict]]:
    """Caption text only: high/medium names replace their heard words (keeping the run's timing and end punctuation);
    low ones keep the heard words, marked `unsure`. Words tagged `protect` (manual fixes) are never touched."""
    unsure = []
    for e in sorted(names, key=lambda e: -len(toks(e["heard"]))):
        if not toks(e["heard"]):
            continue
        i = 0
        while True:
            hit = next(((a, b) for a, b in runs(words, e["heard"]) if a >= i), None)
            if not hit:
                break
            a, b = hit
            i = b
            run = words[a:b]
            if any(w.get(protect) or w.get("name") for w in run):
                continue
            if e["confidence"] not in LEVELS_SHOWN:
                for w in run:
                    w["unsure"] = e["display"]
                unsure.append({"heard": e["heard"], "who": e.get("who", ""), "t": run[0].get("start")})
                continue
            if e["display"].split() == [re.sub(r"[,.!?]+$", "", w["text"]) for w in run]:
                continue                                    # already reads right
            words[a:b] = replace_run(run, e["display"], tag={"name": e["display"]})
            i = a + len(e["display"].split())
    return words, unsure


def replace_run(run: list[dict], right: str, tag: dict) -> list[dict]:
    tail = re.search(r"[,.!?]+$", run[-1]["text"])
    new = right.split()
    span = (run[-1]["end"] - run[0]["start"]) / len(new)
    rep = [{"text": t, "start": run[0]["start"] + k * span, "end": run[0]["start"] + (k + 1) * span,
            "piece": run[0].get("piece")} | tag for k, t in enumerate(new)]
    if tail and not re.search(r"[,.!?]$", rep[-1]["text"]):
        rep[-1]["text"] += tail.group()
    return rep


def lines(words: list[dict], per: int = 16) -> str:
    return "\n".join(f"{int(words[i]['start'] // 60):02d}:{words[i]['start'] % 60:04.1f}  "
                     + " ".join(w["text"] for w in words[i:i + per]) for i in range(0, len(words), per))


# ---- Editor adapter: where the words, guest name and pack glossary come from --------------------------------
PACK_GLOSSARY: Path | None = None   # no pack, no glossary: a pack's own is <pack>/glossary.json


def editor_input(editor_path: Path) -> tuple[list[dict], Path, str]:
    """The dialogue words the caption step uses, the shoot's names.json path and the episode context."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from captions import timeline_words   # noqa: E402  (lazy: captions imports this module)
    from cut import cut_of   # noqa: E402
    name = editor_path.name.removesuffix(".editor.json")
    base = re.sub(r"-(reframe|captions|memes)(-\d+)?$", "", name)
    pieces, _ = cut_of(editor_path)
    doc = json.loads(editor_path.read_text())
    words = timeline_words(doc["state"], pieces, doc["state"]["fps"])
    footage = Path(pieces["footage"])
    return words, footage / "edit" / "names.json", context_for(base.split("-aroll")[0], pieces.get("paper_edit"), footage)


def context_for(stem: str, paper_edit: str | None = None, footage: Path | None = None, guest: str | None = None) -> str:
    if not guest and paper_edit and Path(paper_edit).is_file():
        m = re.search(r"^guest:\s*(.+)$", Path(paper_edit).read_text(), re.M)
        guest = m and m.group(1).strip()
    bits = [f"Guest: {guest}" if guest else f"Guest, from the file names (may be partial or misspelled): {stem.replace('-', ' ').title()}"]
    if footage:
        bits.append(f"Shoot folder: {footage.parent.name}")
    return "Episode context. " + ". ".join(bits) + "."


def transcript_input(path: Path) -> tuple[list[dict], str]:
    """A locked-cut transcript.md (`[a–b] mm:ss.s  words` lines): words with their line's time, and the text."""
    words, keep = [], []
    for ln in path.read_text().splitlines():
        m = re.match(r"^\[\d+[–-]\d+\]\s+(\d+):(\d+(?:\.\d+)?)\s+(.*)$", ln)
        if m:
            t = int(m.group(1)) * 60 + float(m.group(2))
            words += [{"text": x, "start": t, "end": t} for x in m.group(3).split()]
            keep.append(f"{m.group(1)}:{m.group(2)}  {m.group(3)}")
    return words, "\n".join(keep)


def main(argv: list[str]) -> None:
    src = Path(argv[0])
    opt = {argv[k]: argv[k + 1] for k in range(1, len(argv) - 1) if argv[k].startswith("--") and argv[k] != "--no-model"}
    glossary_path = Path(opt["--glossary"]) if "--glossary" in opt else PACK_GLOSSARY
    if src.name.endswith(".editor.json"):
        words, out, context = editor_input(src)
        text = lines(words)
    else:
        words, text = transcript_input(src)
        out, context = src.with_name("names.json"), context_for(src.parent.name, guest=opt.get("--guest"))
    out = Path(opt.get("--out", out))
    if "--no-model" in argv:
        data = build(words, text, load_glossary(glossary_path), context, use_model=False)
        out.write_text(json.dumps(data, indent=1, ensure_ascii=False))
    else:
        out.unlink(missing_ok=True)
        data = ensure(out, src, words, text, glossary_path, context)
    for e in data["names"]:
        mark = "->" if e["heard"] != e["display"] else "  "
        print(f"  {e['confidence']:6} {e['heard']!r:32} {mark} {e['display']!r:32} {e.get('who', '')}  [{e.get('source')}]")
    print(("model pass ok" if data["source"]["model_ok"] else f"model pass FAILED ({data['source']['error']}); glossary pre-pass only"), "->", out)


if __name__ == "__main__":
    main(sys.argv[1:])
