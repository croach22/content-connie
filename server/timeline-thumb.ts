// A timeline's picture: a frame of its MP4 when one has been exported, otherwise the camera frame showing
// near the start, cropped the way the timeline frames it. Nothing is rendered.
import fs from "node:fs";
import { ensureThumb, transcriptStatus } from "./library";

const AT = 1.5;
type Item = { type: string; assetId?: string; from: number; durationInFrames: number; left: number; top: number; width: number; height: number; rotation?: number; videoStartFromInSeconds?: number; playbackRate?: number };

export const timelineThumb = async (file: string, gone?: () => boolean) => {
  const mp4 = file.replace(/\.editor\.json$/, ".mp4");
  if (mp4 !== file && fs.existsSync(mp4)) return ensureThumb(mp4, AT, undefined, gone);
  const { state } = JSON.parse(await fs.promises.readFile(file, "utf8"));
  const W = state.compositionWidth, H = state.compositionHeight, at = Math.round(AT * state.fps);
  const items: Item[] = state.tracks.filter((t: { hidden?: boolean }) => !t.hidden).flatMap((t: { items: string[] }) => t.items.map((id) => state.items[id])).filter((i: Item) => i && (i.type === "video" || i.type === "image") && i.width * i.height > W * H * 0.3 && state.assets[i.assetId ?? ""]?.path);
  const showing = items.filter((i) => at >= i.from && at < i.from + i.durationInFrames).at(-1) ?? [...items].sort((a, b) => a.from - b.from)[0];
  if (!showing) throw new Error("Nothing to picture yet");
  const into = Math.min(Math.max(0, at - showing.from), showing.durationInFrames - 1) / state.fps;
  // Footage stood up when the cut was built (sideways with no camera flag) is turned the same way here, then cropped.
  const turn = ((Math.round((showing.rotation ?? 0) / 90) % 4) + 4) % 4;
  const bw = turn % 2 ? showing.height : showing.width, bh = turn % 2 ? showing.width : showing.height;
  const bl = showing.left + (showing.width - bw) / 2, bt = showing.top + (showing.height - bh) / 2;
  const x = Math.max(0, -bl) / bw, y = Math.max(0, -bt) / bh;
  const right = Math.min(1, (W - bl) / bw), bottom = Math.min(1, (H - bt) / bh);
  const crop = right > x && bottom > y && (x > 0 || y > 0 || right < 1 || bottom < 1) ? { x, y, w: right - x, h: bottom - y } : undefined;
  return ensureThumb(state.assets[showing.assetId!].path, showing.type === "image" ? 0 : (showing.videoStartFromInSeconds ?? 0) + into * (showing.playbackRate ?? 1), crop, gone, turn);
};

// What a video card says about a cut: its length, and its first spoken line (to the first full stop, at most 14
// words). Cached by the file's time, since every batch view asks for every card.
type Clip = { type: string; assetId?: string; from: number; durationInFrames: number; videoStartFromInSeconds?: number; playbackRate?: number };
const facts = new Map<string, { at: number; seconds: number; hook: string | null }>();
export const timelineFacts = (file: string) => {
  const at = fs.statSync(file).mtimeMs;
  const hit = facts.get(file);
  if (hit?.at === at) return hit;
  const { state } = JSON.parse(fs.readFileSync(file, "utf8"));
  const all: Clip[] = state.tracks.flatMap((t: { items: string[] }) => t.items.map((id) => state.items[id])).filter(Boolean);
  const seconds = Math.max(0, ...all.map((i) => i.from + i.durationInFrames)) / state.fps;
  // On disk the A-roll is the first video track (V1); the editor names it "a-roll" once loaded.
  const main = state.tracks.find((t: { kind?: string; type?: string }) => t.kind === "a-roll" || t.type === "video");
  const clips: Clip[] = (main?.items ?? []).map((id: string) => state.items[id]).filter((i: Clip) => i?.type === "video").sort((a: Clip, b: Clip) => a.from - b.from);
  const words: string[] = [];
  for (const c of clips) {
    const t = transcriptStatus(state.assets[c.assetId ?? ""]?.path ?? "");
    if (t.status !== "ready") break;
    const from = c.videoStartFromInSeconds ?? 0, to = from + (c.durationInFrames / state.fps) * (c.playbackRate ?? 1);
    for (const w of t.words) if ((w.startMs + w.endMs) / 2000 >= from && (w.startMs + w.endMs) / 2000 < to) words.push(w.text);
    if (words.some((w) => /[.?!]["”]?$/.test(w)) || words.length >= 14) break;
  }
  const end = words.findIndex((w) => /[.?!]["”]?$/.test(w));
  const line = words.slice(0, end >= 0 ? Math.min(end + 1, 14) : 14);
  const out = { at, seconds, hook: line.length ? line.join(" ").replace(/\s+(-)(?=\w)/g, "$1") + (end < 0 || end >= 14 ? "…" : "") : null };
  facts.set(file, out);
  return out;
};
