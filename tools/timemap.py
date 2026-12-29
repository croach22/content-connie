"""Carry a timeline's other layers (captions, B-roll, graphics, sounds, notes) through a change to its A-roll.
A change is a list of spans (old start, old end, new start) in seconds: what stayed, and where it now plays.
Time inside a removed stretch moves to the next kept moment (a start) or the last one (an end)."""


class TimeMap:
    def __init__(self, spans: list[tuple[float, float, float]]):
        self.spans = sorted(spans)

    def start(self, x: float) -> tuple[float, float]:
        """Where a start at old time x now plays, and the old seconds skipped to get there."""
        for a, b, n in self.spans:
            if x <= b:
                return (n + x - a, 0.0) if x >= a else (n, a - x)
        a, b, n = self.spans[-1]
        return n + x - a, 0.0

    def kept(self, x: float) -> bool:
        """Old time x still plays: inside a span, or in the tail past the last one."""
        return x >= self.spans[-1][0] or any(a <= x <= b for a, b, _ in self.spans)

    def end(self, x: float) -> float:
        """Where an end at old time x now falls. Past the last span the timeline runs on unchanged (its tail)."""
        a, b, n = self.spans[-1]
        if x >= a:
            return n + x - a
        for a, b, n in reversed(self.spans):
            if x >= a:
                return n + min(x, b) - a
        return self.spans[0][2]


def retime(state: dict, tm: TimeMap, skip: set[str], words_cut: bool = False) -> dict:
    """Moves every item not in `skip` (the A-roll, rebuilt by the caller) and every note through the map, in place.
    Caption words move one by one; with words_cut (words were taken out, not pauses) a caption word whose middle
    was cut goes too. An item left with no time or no words is dropped. Returns counts for the report."""
    fps, items = state["fps"], state["items"]
    f = lambda s: round(s * fps)
    out = {"captions": 0, "items": 0, "dropped": []}
    moved_assets = set()
    for track in state["tracks"]:
        keep = []
        for iid in track["items"]:
            if iid in skip:
                keep.append(iid)
                continue
            it = items[iid]
            a, b = it["from"] / fps, (it["from"] + it["durationInFrames"]) / fps
            if it["type"] == "captions":
                off = a - it["captionStartInSeconds"]           # caption words are in the item's own time
                asset = state["assets"][it["assetId"]]
                if it["assetId"] not in moved_assets:
                    if words_cut:
                        asset["captions"] = [w for w in asset["captions"] if tm.kept((w["startMs"] + w["endMs"]) / 2000 + off)]
                        if asset["captions"]:
                            asset["captions"][0]["text"] = asset["captions"][0]["text"].lstrip()
                    for w in asset["captions"]:
                        s = tm.start(w["startMs"] / 1000 + off)[0] - off
                        e = max(s, tm.end(w["endMs"] / 1000 + off) - off)
                        w["startMs"], w["endMs"], w["timestampMs"] = round(s * 1000), round(e * 1000), round(s * 1000)
                    moved_assets.add(it["assetId"])
                start = asset["captions"][0]["startMs"] / 1000 if asset["captions"] else tm.start(a)[0] - off
                new_from, new_end = f(start + off), f(tm.end(b))
                it["captionStartInSeconds"] = start
                out["captions"] += 1
            else:
                s, skipped = tm.start(a)
                new_from, new_end = f(s), f(tm.end(b))
                for k in ("videoStartFromInSeconds", "audioStartFromInSeconds"):
                    if k in it:
                        it[k] = round(it[k] + skipped * it.get("playbackRate", 1), 3)
                out["items"] += 1
            if new_end <= new_from or it["type"] == "captions" and not state["assets"][it["assetId"]]["captions"]:
                out["dropped"].append(iid)
                del items[iid]
                continue
            it["from"], it["durationInFrames"] = new_from, new_end - new_from
            keep.append(iid)
        track["items"] = keep
    for c in state.get("comments") or []:
        if isinstance(c.get("frame"), (int, float)):
            c["frame"] = f(tm.start(c["frame"] / fps)[0])
    return out
