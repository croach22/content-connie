// Director mode's conversation between the person in the editor and the Claude session cutting the video.
// One append-only log per deliverable in ~/.connie/director, so this server and scripts/director.ts can
// both write it without overwriting each other. Versions of a cut share a log.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isStop, polishOf, stopName, type HandedOver, type Polish, type Stop, type StopDef } from "./polish";
import { changesSince, fingerprint, printNow } from "./hand-edits";
import { finishedFile, packFor, workflowFor } from "./pack";
import { USER_DIR } from "./settings";

const DIR = path.join(USER_DIR, "director");
const FRESH_MS = 8000; // a waiting session touches its .wait file every 2 s

export type Edit = { frame: number | null; seconds: number | null; text: string; about?: string; segment?: string; source?: { file: string; seconds: number }; point?: { x: number; y: number }; under?: { id: string; type: string; name: string }[] };
export type Message = {
  id: string;
  at: string;
  by: "director" | "claude";
  project: string;
  text: string;
  edits?: Edit[];
  approved?: boolean;
  print?: string; // with an approval: the version's fingerprint as approved
  stop?: Stop; // the Polish stop the project was at
  polish?: boolean; // asks for the first stop
  read?: boolean;
  readAt?: string;
  readAuto?: boolean; // read by a run the editor started itself (server/connie-runs.ts)
  returned?: string; // when a run that read it ended without an answer, which put it back as unread
  origin?: Origin; // who left it; none on older rows means the person at this Mac
};
export type Origin = "local";
type Event = ({ type: "message" } & Message) | { type: "project"; path: string; at: string; stop?: Stop; parent?: string; print?: string; parentPrint?: string } | { type: "read"; id: string; at: string; auto?: boolean } | { type: "unread"; id: string; at: string };
export type Beat = { role: string; title: string; from: number; to: number };
export type Thread = { id: string; projects: string[]; handed: HandedOver[]; messages: Message[] };
export type Status = "waiting" | "working" | "offline";

const logFile = (id: string) => path.join(DIR, `${id}.jsonl`);
export const waitFile = (id: string) => path.join(DIR, `${id}.wait`);

const append = (id: string, e: Event) => {
  fs.mkdirSync(DIR, { recursive: true });
  fs.appendFileSync(logFile(id), `${JSON.stringify(e)}\n`);
};

const load = (id: string): Thread => {
  const t: Thread = { id, projects: [], handed: [], messages: [] };
  if (!fs.existsSync(logFile(id))) return t;
  for (const line of fs.readFileSync(logFile(id), "utf8").split("\n")) {
    if (!line) continue;
    let e: Event;
    try {
      e = JSON.parse(line);
    } catch {
      continue; // a line caught mid-write; the next read has it whole
    }
    if (e.type === "project") {
      const known = t.handed.find((h) => h.path === e.path); // an answer on a version already shown changes nothing
      // A stop handed over again with different contents (rebuilt in place) is a new hand-over of that stop.
      const redone = e.stop && e.print && known?.print && e.print !== known.print;
      if (!known || redone || (e.stop && (known.stop !== e.stop || known.parent !== e.parent))) t.handed = [...t.handed.filter((h) => h !== known), { path: e.path, at: e.at, stop: e.stop, parent: e.parent, print: e.print, parentPrint: e.parentPrint }];
      else if (e.print) t.handed = t.handed.map((h) => (h === known ? { ...h, print: e.print } : h)); // handed over again as it is now
      t.projects = [...t.projects.filter((p) => p !== e.path), e.path];
    }
    else if (e.type === "read") t.messages = t.messages.map((m) => (m.id === e.id ? { ...m, read: true, readAt: e.at, readAuto: e.auto } : m));
    else if (e.type === "unread") t.messages = t.messages.map((m) => (m.id === e.id ? { ...m, read: false, readAt: undefined, readAuto: undefined, returned: e.at } : m));
    else {
      const { type: _type, ...m } = e;
      t.messages.push(m);
    }
  }
  t.handed = t.handed.map((h) => (h.stop ? { ...h, now: printNow(h.path), parentNow: h.parentPrint && h.parent ? printNow(h.parent) : undefined } : h));
  return t;
};

const find = (project: string): Thread | null => {
  if (!fs.existsSync(DIR)) return null;
  for (const f of fs.readdirSync(DIR)) {
    if (!f.endsWith(".jsonl")) continue;
    const t = load(f.slice(0, -".jsonl".length));
    if (t.projects.includes(project)) return t;
  }
  return null;
};

// Timelines whose conversation ends with the director approving that very version. Once Polish has begun,
// only its last stop counts: an approved stop on the way is not a finished video.
export const approvedFiles = (): Set<string> => {
  const out = new Set<string>();
  if (!fs.existsSync(DIR)) return out;
  for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith(".jsonl"))) {
    const t = load(f.slice(0, -".jsonl".length));
    const latest = latestOf(t, t.projects.at(-1) ?? "");
    if (latest && wholeVideo(latest, t)) {
      const end = t.messages.at(-1);
      if (!(end?.by === "director" && !end.approved)) out.add(latest);
      continue;
    }
    const last = t.messages.filter((m) => m.by === "director").at(-1);
    if (!last) continue;
    const chain = stopsFor(last.project);
    const polish = polishOf(t.handed, t.messages, last.project, chain);
    // After the last stop is approved, later redos ask nothing: the version approved stays the approved one.
    const final = chain.at(-1)!.id;
    if (polish.started) polish.done && out.add(polish.finished ? polish.stops.at(-1)!.project! : t.messages.findLast((m) => m.by === "director" && m.approved && m.stop === final)!.project);
    else if (last.approved) out.add(last.project);
  }
  return out;
};

// The stops a timeline goes through after its A-roll: its pack's, or the default chain without one.
export const stopsFor = (project: string): readonly StopDef[] => workflowFor(project).stops;

const baseName = (p: string) => path.basename(p).replace(/\.editor\.json$/, "");

export const threadFor = (project: string): Thread => {
  const found = find(project);
  if (found) return found;
  const id = `${baseName(project).replace(/[^\w-]+/g, "-").slice(0, 40)}-${crypto.createHash("sha1").update(project).digest("hex").slice(0, 6)}`;
  append(id, { type: "project", path: project, at: new Date().toISOString() });
  return load(id);
};

const isWaiting = (id: string) => {
  try {
    return Date.now() - fs.statSync(waitFile(id)).mtimeMs < FRESH_MS;
  } catch {
    return false;
  }
};

const statusOf = (t: Thread): Status => {
  if (isWaiting(t.id)) return "waiting";
  const last = t.messages.at(-1);
  return last?.by === "director" && last.read ? "working" : "offline";
};

const say = (t: Thread, m: Omit<Message, "id" | "at" | "read">) =>
  append(t.id, { type: "message", id: crypto.randomUUID().slice(0, 8), at: new Date().toISOString(), ...m });

// The cut's beats: each A-roll clip as it plays now, named by the section of the pieces record it came from
// (<name>.pieces.json, or a later stop's longest-named ancestor's), the same reading as tools/cut.py. So a hand
// edit moves the beats with it.
type Piece = { segment: string; clip: string; from: number; to: number; in: number; out: number };
const beatCache = new Map<string, { at: string; beats: Beat[] }>();
export const beatsFor = (project: string): Beat[] => {
  const dir = path.dirname(project);
  const name = baseName(project);
  if (!fs.existsSync(dir)) return [];
  const sidecar = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".pieces.json") && !f.startsWith("."))
    .map((f) => f.slice(0, -".pieces.json".length))
    .filter((n) => name === n || name.startsWith(`${n}-`))
    .sort((a, b) => b.length - a.length)[0];
  if (!sidecar) return [];
  const rec = path.join(dir, `${sidecar}.pieces.json`);
  const at = [project, rec].map((f) => fs.statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0).join(":");
  const hit = beatCache.get(project);
  if (hit?.at === at) return hit.beats;
  let pieces: Piece[];
  try {
    pieces = JSON.parse(fs.readFileSync(rec, "utf8")).pieces ?? [];
  } catch {
    return [];
  }
  let played: Piece[] = pieces;
  try {
    type It = { assetId: string; from: number; durationInFrames: number; videoStartFromInSeconds?: number; playbackRate?: number };
    const st = JSON.parse(fs.readFileSync(project, "utf8")).state as { fps: number; tracks: { type?: string; items: string[] }[]; items: Record<string, It>; assets: Record<string, { path?: string; filename?: string }> };
    const track = st.tracks.find((x) => x.type !== "audio");
    const items = (track?.items ?? []).map((id) => st.items[id]).filter(Boolean).sort((a, b) => a.from - b.from);
    let last = "";
    played = items.map((it) => {
      const a = st.assets[it.assetId] ?? {};
      const clip = path.parse(a.path ?? a.filename ?? "").name;
      const t0 = it.videoStartFromInSeconds ?? 0;
      const t1 = t0 + (it.durationInFrames * (it.playbackRate ?? 1)) / st.fps;
      const over = (p: Piece) => Math.min(p.out, t1) - Math.max(p.in, t0);
      const best = pieces.filter((p) => p.clip === clip && over(p) > 0).sort((x, y) => over(y) - over(x))[0];
      last = best?.segment ?? last;
      return { segment: last, clip, from: it.from, to: it.from + it.durationInFrames, in: t0, out: t1 };
    });
  } catch {
    // not readable yet: the record as compiled
  }
  const beats: (Beat & { segment: string })[] = [];
  for (const p of played) {
    const last = beats.at(-1);
    if (last?.segment === p.segment) last.to = p.to;
    else {
      const [role, ...rest] = p.segment.split(/\s+—\s+/);
      beats.push({ segment: p.segment, role: role.trim(), title: rest.join(" — ").trim(), from: p.from, to: p.to });
    }
  }
  const out = beats.map(({ segment: _segment, ...b }) => b);
  beatCache.set(project, { at, beats: out });
  return out;
};

// What a timeline holds past its cut: captions, and anything over the cut (B-roll, graphics). Read again on a change.
const layers = new Map<string, { at: number; captions: boolean; over: boolean }>();
const layersOf = (file: string) => {
  const at = fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
  const hit = layers.get(file);
  if (hit?.at === at) return hit;
  const out = { at, captions: false, over: false };
  try {
    const st = JSON.parse(fs.readFileSync(file, "utf8")).state as { tracks: { type?: string; items: string[] }[]; items: Record<string, { type: string }> };
    const video = st.tracks.filter((x) => x.type !== "audio");
    out.captions = Object.values(st.items).some((i) => i.type === "captions");
    out.over = video.slice(1).some((x) => x.items.some((id) => st.items[id] && st.items[id].type !== "captions"));
  } catch {
    // not readable yet: a plain cut until it is
  }
  layers.set(file, out);
  return out;
};
// The file holds these steps' layers, and something past the cut. Reframe has no layer of its own.
const holds = (file: string, stops: readonly StopDef[]) => {
  const l = layersOf(file);
  return (l.captions || l.over) && stops.every((s) => (s.id === "captions" ? l.captions : s.id === "memes" ? l.over : true));
};
// A whole video, shown with no steps: no version of it was handed over at a step, and the latest is filed built
// (or made without a pack, not yet answered by Connie) or already holds every step's layer. A revision Connie
// makes of a whole video stays whole; one that drops a layer sits at the A-roll.
export const wholeVideo = (file: string, t: Thread | null) => {
  if (t?.handed.some((h) => h.stop)) return false;
  if ((!packFor(file) || finishedFile(file)) && !beatsFor(file).length && !t?.messages.some((m) => m.by === "claude")) return true;
  return holds(file, stopsFor(file));
};
const latestOf = (t: Thread, fallback: string) => t.messages.filter((m) => m.by === "claude").at(-1)?.project ?? fallback;

export const view = (project: string) => {
  const t = find(project);
  const beats = beatsFor(project);
  const wf = workflowFor(project);
  const current = t ? latestOf(t, project) : project;
  return {
    finished: wholeVideo(current, t),
    status: t ? statusOf(t) : ("offline" as Status),
    current,
    // Connie's lines carry the step their version was handed over at, so an older version keeps its step's name.
    messages: (t?.messages ?? []).map((m) => (m.by === "claude" && !m.stop ? { ...m, stop: t!.handed.findLast((h) => h.path === m.project)?.stop } : m)),
    beats,
    polish: polishOf(t?.handed ?? [], t?.messages ?? [], project, wf.stops) as Polish,
  };
};

export const send = (project: string, body: { text?: string; edits?: Edit[]; approved?: boolean; polish?: boolean }) => {
  const text = String(body.text ?? "").trim();
  const beats = beatsFor(project);
  const edits = (body.edits ?? [])
    .filter((e) => String(e.text ?? "").trim())
    .map((e) => {
      const b = e.frame == null ? undefined : beats.find((x) => e.frame! >= x.from && e.frame! < x.to);
      return { frame: e.frame, seconds: e.seconds, text: String(e.text).trim(), about: e.about ? String(e.about) : undefined, source: e.source, point: e.point, under: e.under, segment: b ? [b.role, b.title].filter(Boolean).join(" — ") : undefined };
    });
  if (!text && !edits.length && !body.approved && !body.polish) throw new Error("Nothing to send");
  const t = threadFor(project);
  const stop = polishOf(t.handed, t.messages, project, stopsFor(project)).here ?? undefined;
  say(t, { by: "director", project, text, edits: edits.length ? edits : undefined, approved: body.approved || undefined, print: body.approved ? printNow(project) : undefined, stop, polish: body.polish || undefined, origin: "local" });
  return view(project);
};

// Claude's side, called from scripts/director.ts.
export const handOver = (project: string, text: string, continues?: string, at?: { stop: string; parent: string }) => {
  const own = find(project);
  const t = continues ? threadFor(continues) : (own ?? threadFor(project));
  if (own && own.id !== t.id) throw new Error(`${baseName(project)} already belongs to another conversation`);
  let stop: Stop | undefined;
  let parent = at?.parent;
  // A version without --stop takes the place of the one it continues when it still holds that step's layers: a
  // revision at a step stays there, a fresh cut goes back to the A-roll.
  const was = continues && !at ? t.handed.findLast((h) => h.path === continues) : undefined;
  const chain = was?.stop ? stopsFor(was.path) : [];
  if (was?.stop && holds(project, chain.slice(0, chain.findIndex((s) => s.id === was.stop) + 1))) [stop, parent] = [was.stop, was.parent];
  if (at) {
    const chain = stopsFor(at.parent);      // the new stop isn't filed yet; its parent's project has the pack's stops
    if (!isStop(at.stop, chain)) throw new Error(`--stop is one of ${chain.map((s) => s.id).join(", ")}`);
    stop = at.stop;
    const before = polishOf(t.handed, t.messages, project, chain).stops[chain.findIndex((s) => s.id === stop) - 1];
    if (before && before.project !== at.parent) throw new Error(`${stopName(stop)} has to be built on the latest ${before.name} version: ${before.project ?? "none handed over yet"}`);
  }
  append(t.id, { type: "project", path: project, at: new Date().toISOString(), stop, parent, print: fingerprint(project), parentPrint: stop && parent ? printNow(parent) : undefined });
  say(t, { by: "claude", project, text });
  return { stop, parent };
};
// Where a timeline stands for the home screen: its step, and whose move it is. Null when no conversation has it.
export type Progress = { step: string; waiting: "you" | "connie" | null; approved: boolean };
export const progressFor = (file: string, all: Thread[] = threads()): Progress | null => {
  const t = all.find((x) => x.projects.includes(file));
  if (!t) return null;
  const last = t.messages.at(-1);
  const latest = latestOf(t, file);
  const asked = last?.by === "director" && !last.approved;
  if (wholeVideo(latest, t)) return { step: "Done", waiting: asked ? "connie" : null, approved: !asked };
  const polish = polishOf(t.handed, t.messages, latest, stopsFor(latest));
  // In a many-video project a video's A-roll is its cut, one of the batch.
  const step = polish.here ? stopName(polish.here) : workflowFor(latest).videos === "many" ? "Cut" : "A-roll";
  const approved = polish.started ? polish.done : !!t.messages.filter((m) => m.by === "director").at(-1)?.approved;
  if (approved) return { step, waiting: null, approved };
  // Finished as a batch, a video approved at its stop waits for the others, not for Connie.
  if (last?.by === "director" && last.approved && polish.here && last.stop === polish.here && workflowFor(latest).finish === "batch") return { step: `${step} approved`, waiting: null, approved: false };
  return { step, waiting: last?.by === "director" ? "connie" : last ? "you" : null, approved };
};
// What the person changed by hand in a version since Connie handed it over, in words; empty when nothing.
export const handEdits = (t: Thread, project: string) => changesSince(project, t.handed.findLast((h) => h.path === project)?.print);
export const threads = (): Thread[] => (fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith(".jsonl")).map((f) => load(f.slice(0, -".jsonl".length))) : []);

export const unread = (id: string) => load(id).messages.filter((m) => m.by === "director" && !m.read);
// An approval (or polish ask) with a hand-over after it on its thread was already acted on, say after an approval
// in chat or from the page while no wait ran: a wait marks it read without waking. Notes always wake.
export const actedOn = (id: string, m: Message) => (m.approved || m.polish) && load(id).handed.some((h) => h.at > m.at);
export const markRead = (id: string, messages: Message[]) => messages.forEach((m) => append(id, { type: "read", id: m.id, at: new Date().toISOString(), ...(process.env.CONNIE_AUTO_RUN ? { auto: true } : {}) }));
// Notes a run read and never answered go back to unread, so the next run (or Retry) takes them again.
export const markUnread = (id: string, messages: Message[]) => messages.forEach((m) => append(id, { type: "unread", id: m.id, at: new Date().toISOString() }));
export const polishNow = (id: string, project: string) => {
  const t = load(id);
  return polishOf(t.handed, t.messages, project, stopsFor(project));
};
export const someoneWaiting = isWaiting;
