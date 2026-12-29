// What changed in a version by hand since Connie handed it over. A hand-over records the version's shape (its cut,
// and every other item's place, text and look) under a fingerprint; when the director's round is read, the file is
// compared with that record and each change is said in words, so Connie builds the next version from the file.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { USER_DIR } from "./settings";

const DIR = path.join(USER_DIR, "director", "handed");

type Clip = { clip: string; footage: string; from: number; to: number; in: number; out: number; db: number };
type Layer = { id: string; label: string; kind: string; from: number; to: number; src: number; box: string; text: string; db: number };
type Shape = { fps: number; aroll: Clip[]; layers: Layer[] };
type Item = Record<string, unknown> & { id: string; type: string; assetId?: string; from: number; durationInFrames: number };
type State = { fps: number; tracks: { type?: string; label?: string; name?: string; items: string[] }[]; items: Record<string, Item>; assets: Record<string, { path?: string; filename?: string; captions?: { text: string }[] }> };

const num = (x: unknown, d = 0) => (typeof x === "number" ? Math.round(x * 1000) / 1000 : d);

const shapeOf = (st: State): Shape => {
  const span = (i: Item) => `${i.from}:${i.durationInFrames}`;
  const pt = st.tracks.findIndex((t) => t.type !== "audio");
  const pic = (st.tracks[pt]?.items ?? []).map((id) => st.items[id]).filter(Boolean);
  const spans = new Set(pic.map(span));
  // the dialogue: the audio track that plays alongside the picture, clip for clip
  const audio = st.tracks.map((t, k) => ({ t, k, n: t.type === "audio" ? t.items.filter((id) => st.items[id] && spans.has(span(st.items[id]))).length : -1 }));
  const dt = audio.sort((a, b) => b.n - a.n)[0];
  const dia = new Map((dt && dt.n > 0 ? dt.t.items : []).map((id) => st.items[id]).filter(Boolean).map((i) => [span(i), i]));
  const aroll = pic
    .map((it) => {
      const a = st.assets[it.assetId ?? ""] ?? {};
      const file = a.path ?? a.filename ?? "";
      const t0 = num(it.videoStartFromInSeconds);
      return { clip: path.parse(file).name, footage: path.dirname(file), from: it.from, to: it.from + it.durationInFrames, in: t0, out: num(t0 + (it.durationInFrames * num(it.playbackRate, 1)) / st.fps), db: num(dia.get(span(it))?.decibelAdjustment) };
    })
    .sort((a, b) => a.from - b.from);
  const skip = new Set([...(st.tracks[pt]?.items ?? []), ...(dt && dt.n > 0 ? dt.t.items : [])]);
  const layers = st.tracks.flatMap((t) =>
    t.items
      .filter((id) => !skip.has(id) && st.items[id])
      .map((id) => {
        const it = st.items[id];
        const a = st.assets[it.assetId ?? ""] ?? {};
        const text = it.type === "captions" ? (a.captions ?? []).map((w) => w.text).join("").trim() : String(it.text ?? path.parse(a.path ?? a.filename ?? "").name);
        return { id, label: t.label ?? t.name ?? "", kind: it.type, from: it.from, to: it.from + it.durationInFrames, src: num(it.videoStartFromInSeconds ?? it.audioStartFromInSeconds), box: ["left", "top", "width", "height"].map((k) => num(it[k])).join(","), text, db: num(it.decibelAdjustment) };
      }),
  );
  return { fps: st.fps, aroll, layers };
};

const read = (file: string): Shape | null => {
  try {
    return shapeOf(JSON.parse(fs.readFileSync(file, "utf8")).state as State);
  } catch {
    return null;
  }
};
const printOf = (s: Shape) => crypto.createHash("sha256").update(JSON.stringify(s)).digest("hex").slice(0, 16);

// A version's fingerprint as the file is now, read again only when the file changes. Undefined when unreadable.
const nowCache = new Map<string, { at: string; print: string | undefined }>();
export const printNow = (file: string): string | undefined => {
  const st = fs.statSync(file, { throwIfNoEntry: false });
  if (!st) return undefined;
  const at = `${st.mtimeMs}:${st.size}`;
  const hit = nowCache.get(file);
  if (hit?.at === at) return hit.print;
  const s = read(file);
  const print = s ? printOf(s) : undefined;
  nowCache.set(file, { at, print });
  return print;
};

// At hand-over: the version's fingerprint, with its shape kept for the comparison.
export const fingerprint = (file: string): string | undefined => {
  const s = read(file);
  if (!s) return undefined;
  const id = printOf(s);
  fs.mkdirSync(DIR, { recursive: true });
  const out = path.join(DIR, `${id}.json`);
  if (!fs.existsSync(out)) fs.writeFileSync(out, JSON.stringify(s));
  return id;
};

const clock = (frames: number, fps: number) => {
  const s = frames / fps;
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
};
type Span = [number, number];
const minus = (a: Span[], b: Span[]): Span[] =>
  b.reduce<Span[]>((acc, [b0, b1]) => acc.flatMap(([a0, a1]): Span[] => (b1 <= a0 || b0 >= a1 ? [[a0, a1]] : ([[a0, Math.min(a1, b0)], [Math.max(a0, b1), a1]] as Span[]).filter(([x, y]) => y - x > 0.001))), a);
const said = (footage: string, clip: string, [t0, t1]: Span) => {
  try {
    const ws = (JSON.parse(fs.readFileSync(path.join(footage, "edit", "transcripts", `${clip}.json`), "utf8")).words as { text: string; start: number; end: number; type?: string }[]).filter((w) => w.type === "word" && (w.start + w.end) / 2 >= t0 && (w.start + w.end) / 2 <= t1);
    return ws.length ? ` (“${ws.map((w) => w.text.trim()).join(" ")}”)` : " (no words)";
  } catch {
    return "";
  }
};

// Each change since the hand-over that recorded `print`, in words. Empty when the file is as handed over, or when
// either side can't be read.
export const changesSince = (file: string, print: string | undefined): string[] => {
  if (!print) return [];
  const now = read(file);
  if (!now || printOf(now) === print) return [];
  let was: Shape;
  try {
    was = JSON.parse(fs.readFileSync(path.join(DIR, `${print}.json`), "utf8"));
  } catch {
    return ["the file differs from the hand-over (its record is gone, so what changed can't be said)"];
  }
  const fps = now.fps;
  const out: string[] = [];
  const frame = 1 / fps;
  // The A-roll as camera time per clip: what stopped playing and what started.
  for (const clip of new Set([...was.aroll, ...now.aroll].map((c) => c.clip))) {
    const of = (s: Shape) => s.aroll.filter((c) => c.clip === clip).map((c): Span => [c.in, c.out]);
    const foot = [...now.aroll, ...was.aroll].find((c) => c.clip === clip)!.footage;
    for (const sp of minus(of(was), of(now)).filter(([a, b]) => b - a >= frame)) out.push(`A-roll: ${clip} ${sp[0].toFixed(2)}–${sp[1].toFixed(2)} s taken out${said(foot, clip, sp)}`);
    for (const sp of minus(of(now), of(was)).filter(([a, b]) => b - a >= frame)) out.push(`A-roll: ${clip} ${sp[0].toFixed(2)}–${sp[1].toFixed(2)} s added${said(foot, clip, sp)}`);
  }
  const key = (c: Clip) => `${c.clip}@${c.in}`;
  const wasDb = new Map(was.aroll.map((c) => [key(c), c.db]));
  now.aroll.filter((c) => wasDb.has(key(c)) && wasDb.get(key(c)) !== c.db).forEach((c) => out.push(`A-roll: ${c.clip} at ${clock(c.from, fps)} volume ${wasDb.get(key(c))} → ${c.db} dB`));
  const cutMoved = !out.length && was.aroll.map(key).join() !== now.aroll.map(key).join() ? ["A-roll: clips reordered or moved on the timeline"] : [];
  out.push(...cutMoved);
  // Every other item, by id: gone, new, or changed in text, place on the picture, volume or timing.
  const old = new Map(was.layers.map((l) => [l.id, l]));
  const cur = new Map(now.layers.map((l) => [l.id, l]));
  const name = (l: Layer) => `${l.label || l.kind}${l.text ? ` “${l.text.slice(0, 60)}”` : ""}`;
  const retimed = new Map<string, number>();
  for (const l of was.layers) if (!cur.has(l.id)) out.push(`removed: ${name(l)} at ${clock(l.from, fps)}`);
  for (const l of now.layers) {
    const o = old.get(l.id);
    if (!o) {
      out.push(`added: ${name(l)} at ${clock(l.from, fps)}`);
      continue;
    }
    if (o.text !== l.text) out.push(`${l.label || l.kind} at ${clock(l.from, fps)}: now “${l.text.slice(0, 60)}” (was “${o.text.slice(0, 60)}”)`);
    if (o.box !== l.box) out.push(`${name(l)} at ${clock(l.from, fps)}: moved or resized on the picture`);
    if (o.db !== l.db) out.push(`${name(l)} at ${clock(l.from, fps)}: volume ${o.db} → ${l.db} dB`);
    if (o.from !== l.from || o.to !== l.to || o.src !== l.src) retimed.set(l.label || l.kind, (retimed.get(l.label || l.kind) ?? 0) + 1);
  }
  // Timing moves are counted, not listed: a hand cut in the A-roll moves everything after it.
  if (retimed.size) out.push(`retimed: ${[...retimed].map(([k, n]) => `${n} ${k}`).join(", ")}`);
  return out.length > 14 ? [...out.slice(0, 13), `and ${out.length - 13} more changes`] : out;
};
