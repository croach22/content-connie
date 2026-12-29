"""The interview.md lines inside a video's approved takes, so a build agent's brief carries only those.
Usage: lines.py <interview.md> <clip stem>:<from>-<to> [...]   (times in seconds or mm:ss.s)
The connie-batch planner pastes the output into each build brief."""
import re
import sys
from pathlib import Path


def sec(x: str) -> float:
    m, _, s = x.rpartition(":")
    return (int(m) * 60 if m else 0) + float(s)


def main() -> None:
    want: dict[str, list[tuple[float, float]]] = {}
    for a in sys.argv[2:]:
        # the span is read from the end: a phone clip's name can hold spaces, dashes and colons
        m = re.fullmatch(r"(.+?):([\d:.]+)-([\d:.]+)", a)
        if not m:
            sys.exit(f"{a}: expected <clip stem>:<from>-<to>")
        want.setdefault(m[1], []).append((sec(m[2]), sec(m[3])))
    clip = None
    for line in Path(sys.argv[1]).read_text().splitlines():
        if line.startswith("## "):
            # ingest writes "## <stem>  (<length>, <n> words)": the stem is everything before that
            clip = re.sub(r"\s+\(\d+:\d+(?:\.\d+)?, \d+ words\).*$", "", line[3:])
            if clip in want:
                print(f"## {clip}")
            continue
        m = re.match(r"\[[^\]]*\]\s+(\d+):(\d+\.\d)\s", line)
        if clip in want and m and any(a - 0.5 <= int(m[1]) * 60 + float(m[2]) <= b for a, b in want[clip]):
            print(line)


if __name__ == "__main__":
    main()
