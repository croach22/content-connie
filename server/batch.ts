// The project-wide side of a many-video project: Connie's proposed moments, the director's verdict on them, and
// which cut answers which moment. One append-only log per project in director/batch/, a folder the per-video
// loaders skip. Each cut keeps its own per-video conversation, written exactly as a one-video project's is.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { send, threads, type Origin, type Progress, type Thread } from "./director";
import { config } from "./config";
import { BATCH_DIR, workflowForProject, type Unit, type Workflow } from "./pack";
import { polishOf, type Stop } from "./polish";
import { workDir } from "./places";
import { readJson } from "./settings";
const DIR = BATCH_DIR;

// A moment is what Connie proposes to cut into one video: a stretch of a long recording, a script's takes, or a
// planned video's clips. The pack's `unit` names it; its sources are files with an in and out, in seconds.
export type Source = { file: string; from: number; to: number };
// A film day's script also carries the talking points it was matched to. `length` is Connie's estimate in seconds;
// `ref` is hers to point at her own files (a paper edit): stored and printed back untouched, never read here.
export type Moment = { n: number; title: string; why?: string; points?: string[]; length?: number; ref?: unknown; sources: Source[] };
// What Connie writes: `sources`, or one file with its in and out. Any other key is refused, so a typo isn't lost.
export type MomentInput = Omit<Moment, "sources"> & { sources?: Source[]; file?: string; from?: number; to?: number };
const UNIT_KEYS = ["n", "title", "why", "points", "length", "ref", "sources", "file", "from", "to"];
const SOURCE_KEYS = ["file", "from", "to"];
export type MomentNote = { n: number; text: string };
// A proposal says what Connie decided the footage is (`kind`), why, and the brief she used, if any.
export type Brief = { file: string; first: string };
// `via: "chat"`: the director answered in chat and Connie wrote it down, so it is read as it is written.
export type BatchMessage = { id: string; at: string; by: "director" | "claude"; text: string; moments?: Moment[]; kind?: Unit; why?: string; brief?: Brief; keep?: number[]; notes?: MomentNote[]; retry?: number; via?: "chat"; read?: boolean; readAt?: string; readAuto?: boolean; returned?: string; origin?: Origin };
type Link = { moment: number; path: string; at: string };
// A build agent claims a video before cutting it and either hands over its cut or says why it failed.
type Build = { moment: number; at: string } & ({ kind: "cut"; path: string } | { kind: "claim"; agent: string } | { kind: "fail"; reason: string });
type Event =
  | ({ type: "message" } & BatchMessage)
  | ({ type: "cut" } & Link)
  | { type: "read"; id: string; at: string; auto?: boolean }
  | { type: "unread"; id: string; at: string }
  | { type: "claim"; moment: number; agent: string; at: string }
  | { type: "fail"; moment: number; reason: string; at: string };
export type BatchLog = { id: string; messages: BatchMessage[]; cuts: Link[]; builds: Build[] };

const logFile = (id: string) => path.join(DIR, `${id}.jsonl`);
export const batchWaitFile = (id: string) => path.join(DIR, `${id}.wait`);
// A waiting session touches the file every 2 s, as with the per-video logs.
export const batchWaiting = (id: string) => {
  try {
    return Date.now() - fs.statSync(batchWaitFile(id)).mtimeMs < 8000;
  } catch {
    return false;
  }
};
const append = (id: string, e: Event) => {
  fs.mkdirSync(DIR, { recursive: true });
  fs.appendFileSync(logFile(id), `${JSON.stringify(e)}\n`);
};

export const loadBatch = (id: string): BatchLog => {
  const log: BatchLog = { id, messages: [], cuts: [], builds: [] };
  if (!fs.existsSync(logFile(id))) return log;
  for (const line of fs.readFileSync(logFile(id), "utf8").split("\n")) {
    if (!line) continue;
    let e: Event;
    try {
      e = JSON.parse(line);
    } catch {
      continue; // a line caught mid-write; the next read has it whole
    }
    if (e.type === "cut") {
      log.cuts.push({ moment: e.moment, path: e.path, at: e.at });
      log.builds.push({ moment: e.moment, at: e.at, kind: "cut", path: e.path });
    } else if (e.type === "claim") log.builds.push({ moment: e.moment, at: e.at, kind: "claim", agent: e.agent });
    else if (e.type === "fail") log.builds.push({ moment: e.moment, at: e.at, kind: "fail", reason: e.reason });
    else if (e.type === "read") log.messages = log.messages.map((m) => (m.id === e.id ? { ...m, read: true, readAt: e.at, readAuto: e.auto } : m));
    else if (e.type === "unread") log.messages = log.messages.map((m) => (m.id === e.id ? { ...m, read: false, readAt: undefined, readAuto: undefined, returned: e.at } : m));
    else {
      const { type: _type, ...m } = e;
      log.messages.push(m);
    }
  }
  return log;
};

// queued: approved, no agent on it yet. building: an agent claimed it. failed: its agent gave up, with the reason.
export type CutState = "queued" | "building" | "failed" | "to review" | "redo" | "approved";
export type CutView = { n: number; title: string; project: string | null; state: CutState; version: number; note?: string; agent?: string; since?: string; reason?: string };
export type Batch = { here: "moments" | "cuts" | null; waiting: "you" | "connie" | null; round: number; moments: Moment[]; kept: number[] | null; notes: MomentNote[]; cuts: CutView[] };

// A cut's state comes from its own conversation, on that very file, and the director's latest word counts: approved
// until a note comes after the approval, which reopens the video as one redo. A redo is a new file, so it starts over.
const cutState = (file: string, t: Thread | null): { state: CutState; note?: string } => {
  const said = t?.messages.filter((m) => m.by === "director" && m.project === file && !m.polish) ?? [];
  const after = said.slice(said.findLastIndex((m) => m.approved) + 1);
  if (said.some((m) => m.approved) && !after.length) return { state: "approved" };
  return after.length ? { state: "redo", note: after.map((m) => m.text).filter(Boolean).join("\n") || undefined } : { state: "to review" };
};

// A claim with nothing written for its video this long is taken as a build agent that stopped: the video reads as
// failed, frees its slot, and its card offers Retry.
export const CLAIM_IDLE_MS = 30 * 60 * 1000;
const IDLE_REASON = "no progress for 30 minutes; the build agent seems to have stopped";

export const batchOf = (log: BatchLog, wf: Workflow, threadOf: (file: string) => Thread | null, lastWork: (n: number) => number = () => 0, now = Date.now()): Batch => {
  const proposals = log.messages.filter((m) => m.by === "claude" && m.moments);
  const latest = proposals.at(-1);
  // By order in the log, not time: two lines can share a millisecond.
  const after = latest ? log.messages.slice(log.messages.indexOf(latest) + 1).filter((m) => m.by === "director") : [];
  const verdict = after.findLast((m) => m.keep);
  const base = { round: proposals.length, moments: latest?.moments ?? [], kept: verdict?.keep ?? null, notes: after.at(-1)?.notes ?? [], cuts: [] as CutView[] };
  // No proposal yet, or the director asked for another round: Connie's move. A proposal unanswered: the director's.
  if (!verdict) return { ...base, here: "moments", waiting: latest && !after.length ? "you" : "connie" };
  if (!wf.batch.includes("cuts")) return { ...base, here: null, waiting: null };
  const cuts = verdict.keep!.map((n): CutView => {
    const handed = log.cuts.filter((c) => c.moment === n);
    const file = handed.at(-1)?.path ?? null;
    const title = base.moments.find((m) => m.n === n)?.title ?? `Moment ${n}`;
    // Matched by n only: across rounds n stays the same video, whatever its title becomes.
    const last = log.builds.findLast((x) => x.moment === n);
    const cut = { n, title, project: file, version: handed.length };
    if (last?.kind === "claim" && now - Math.max(Date.parse(last.at), lastWork(n)) > CLAIM_IDLE_MS) return { ...cut, state: "failed", reason: IDLE_REASON };
    if (last?.kind === "claim") return { ...cut, state: "building", agent: last.agent, since: last.at };
    // A Retry pressed after the failure puts the video back in the queue.
    if (last?.kind === "fail" && !log.messages.some((m) => m.retry === n && m.at >= last.at)) return { ...cut, state: "failed", reason: last.reason };
    if (last?.kind === "fail") return { ...cut, state: "queued" as const };
    return { ...cut, ...(file ? cutState(file, threadOf(file)) : { state: "queued" as const }) };
  });
  if (cuts.every((c) => c.state === "approved")) return { ...base, cuts, here: null, waiting: null };
  return { ...base, cuts, here: "cuts", waiting: cuts.some((c) => c.state === "to review") ? "you" : "connie" };
};

// When anything in the project was last written (transcripts, paper edits, versions), two folders deep. Coarse on
// purpose: a build that is transcribing writes nothing named after its video, and must not read as stopped.
const lastWorkOf = (id: string) => {
  const footage = readJson<{ projects: { id: string; folders: string[] }[] }>("projects", { projects: [] }).projects.find((p) => p.id === id)?.folders[0];
  const newest = (dir: string, depth: number): number => {
    if (!fs.existsSync(dir)) return 0;
    let t = 0;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) t = depth > 0 ? Math.max(t, newest(f, depth - 1)) : t;
      else t = Math.max(t, fs.statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0);
    }
    return t;
  };
  if (!footage) return 0;
  try {
    return Math.max(newest(path.join(footage, "edit"), 2), newest(workDir(footage), 0));
  } catch {
    return 0;
  }
};

export const batchFor = (id: string): Batch => {
  const all = threads();
  const work = lastWorkOf(id);
  return batchOf(loadBatch(id), workflowForProject(id), (f) => all.find((t) => t.projects.includes(f)) ?? null, () => work);
};

const say = (id: string, m: Omit<BatchMessage, "id" | "at">) =>
  append(id, { type: "message", id: crypto.randomUUID().slice(0, 8), at: new Date().toISOString(), ...m });

// Connie's side, from scripts/director.ts.
export const sourcesOf = (m: MomentInput): Source[] => m.sources ?? (m.file ? [{ file: m.file, from: Number(m.from), to: Number(m.to) }] : []);
export const proposeMoments = (id: string, input: MomentInput[], text: string, decided: { kind: Unit; why: string; brief?: Brief }) => {
  const ns = input.map((m) => m.n);
  if (!input.length) throw new Error("Nothing to propose");
  const odd = input.flatMap((m) => [
    ...Object.keys(m).filter((k) => !UNIT_KEYS.includes(k)).map((k) => `${m.n}: "${k}"`),
    ...(m.sources ?? []).flatMap((x) => Object.keys(x).filter((k) => !SOURCE_KEYS.includes(k)).map((k) => `${m.n}: source "${k}"`)),
  ]);
  if (odd.length) throw new Error(`Unknown keys (a unit takes ${UNIT_KEYS.join(", ")}; a source takes ${SOURCE_KEYS.join(", ")}):\n${odd.join("\n")}`);
  if (input.some((m) => m.length != null && !(Number(m.length) > 0))) throw new Error("length is the estimated length in seconds");
  if (new Set(ns).size !== ns.length) throw new Error("Each one needs its own n");
  const moments: Moment[] = input.map((m) => ({ n: m.n, title: m.title, why: m.why, points: m.points?.length ? m.points : undefined, length: m.length == null ? undefined : Number(m.length), ref: m.ref, sources: sourcesOf(m) }));
  const bad = moments.find((m) => !m.title || !m.sources.length || m.sources.some((x) => !x.file || !(x.to > x.from)));
  if (bad) throw new Error(`${bad.n} needs a title and at least one source, each a file with an out after its in`);
  if (!decided.why.trim()) throw new Error("Say in one line why you read the footage this way");
  say(id, { by: "claude", text, moments, ...decided });
};
export const assertKept = (b: Batch, n: number) => {
  if (!b.kept) throw new Error("The moments aren't approved yet");
  if (!b.kept.includes(n)) throw new Error(`Moment ${n} wasn't kept; kept: ${b.kept.join(", ")}`);
};
export const linkCut = (id: string, b: Batch, n: number, file: string) => {
  assertKept(b, n);
  append(id, { type: "cut", moment: n, path: file, at: new Date().toISOString() });
};
export const previousCut = (id: string, n: number) => loadBatch(id).cuts.findLast((c) => c.moment === n)?.path;

// The director's side: keep some moments (approving the set), or notes that ask for another round.
export const answerMoments = (id: string, body: { text?: string; keep?: number[]; notes?: MomentNote[] }, via?: "chat") => {
  const text = String(body.text ?? "").trim();
  const notes = (body.notes ?? []).filter((x) => String(x.text ?? "").trim()).map((x) => ({ n: Number(x.n), text: String(x.text).trim() }));
  const keep = body.keep?.map(Number);
  if (keep && !keep.length) throw new Error("Keep at least one moment, or send a note for another round");
  if (!text && !notes.length && !keep) throw new Error("Nothing to send");
  const b = batchFor(id);
  if (b.kept) throw new Error(`Already approved: ${b.kept.join(", ")}`);
  if (!b.moments.length) throw new Error("Nothing proposed yet");
  const unknown = [...(keep ?? []), ...notes.map((x) => x.n)].filter((n) => !b.moments.some((m) => m.n === n));
  if (unknown.length) throw new Error(`Not in round ${b.round}: ${[...new Set(unknown)].join(", ")}; it has ${b.moments.map((m) => m.n).join(", ")}`);
  say(id, { by: "director", text, keep, notes: notes.length ? notes : undefined, via, read: via === "chat" || undefined, origin: "local" });
};

// Build agents: each claims a video before cutting it, so two never cut the same one, and no more than the
// workflow's `builders` cut at once. The claim, the check and the write happen under one lock file.
const withLock = async <T>(id: string, fn: () => T): Promise<T> => {
  const lock = path.join(DIR, `${id}.lock`);
  fs.mkdirSync(DIR, { recursive: true });
  for (let i = 0; ; i++) {
    try {
      fs.closeSync(fs.openSync(lock, "wx"));
      break;
    } catch {
      // A lock left by a killed process is cleared after 30 s.
      if (Date.now() - (fs.statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now()) > 30000) fs.rmSync(lock, { force: true });
      if (i > 100) throw new Error(`${lock} is held; try again`);
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  try {
    return fn();
  } finally {
    fs.rmSync(lock, { force: true });
  }
};
const FREE: CutState[] = ["queued", "redo", "failed"];
export const claimMoment = (id: string, agent: string, n?: number) =>
  withLock(id, () => {
    const b = batchFor(id);
    if (!b.kept) throw new Error("The plan isn't approved yet; nothing is built before it is");
    const cap = config().builders;
    const busy = b.cuts.filter((c) => c.state === "building");
    if (busy.length >= cap) throw new Error(`${busy.length} already building (${busy.map((c) => `${c.n} by ${c.agent}`).join(", ")}); the cap is ${cap}. Wait for one to hand over or fail.`);
    const c = n == null ? (b.cuts.find((x) => x.state === "queued") ?? b.cuts.find((x) => x.state !== "building" && FREE.includes(x.state))) : b.cuts.find((x) => x.n === n);
    if (!c) throw new Error(n == null ? "Nothing left to build" : `${n} isn't in the approved plan (${b.kept.join(", ")})`);
    if (!FREE.includes(c.state)) throw new Error(`${c.n} is ${c.state}${c.agent ? ` by ${c.agent}` : ""}; only a queued, redo or failed one can be claimed`);
    append(id, { type: "claim", moment: c.n, agent, at: new Date().toISOString() });
    return c.n;
  });
// Retry from a Failed or Being cut card: the claim (if any) is given up, and Connie is asked to cut that video again.
export const retryMoment = (id: string, n: number) =>
  withLock(id, () => {
    const c = batchFor(id).cuts.find((x) => x.n === n);
    if (!c || !["building", "failed"].includes(c.state)) throw new Error(`${n} isn't being cut or failed${c ? ` (it is ${c.state})` : ""}`);
    const last = loadBatch(id).builds.findLast((x) => x.moment === n);
    if (last?.kind === "claim") append(id, { type: "fail", moment: n, reason: "retried from the app", at: new Date().toISOString() });
    say(id, { by: "director", text: `Retry ${n}`, retry: n, origin: "local" });
  });
export const failMoment = (id: string, n: number, reason: string) =>
  withLock(id, () => {
    const c = batchFor(id).cuts.find((x) => x.n === n);
    if (c?.state !== "building") throw new Error(`${n} isn't being built${c ? ` (it is ${c.state})` : ""}`);
    if (!reason.trim()) throw new Error("Say why it failed");
    append(id, { type: "fail", moment: n, reason: reason.trim(), at: new Date().toISOString() });
  });

// The plan as Connie shows it in chat, the same for every pack: what she read the footage as, the brief, then
// one line per video. The editor's proposal screen shows the same log.
const KIND_NAME: Record<Unit, string> = { moments: "Podcast", scripts: "Film day", videos: "Selects" };
const clockOf = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const sourcesLine = (m: Moment) => {
  const total = m.sources.reduce((t, x) => t + x.to - x.from, 0);
  const files = [...new Set(m.sources.map((x) => path.parse(x.file).name))];
  if (m.sources.length <= 4) return m.sources.map((x) => `${path.parse(x.file).name} ${clockOf(x.from)}–${clockOf(x.to)}`).join(", ");
  return `${m.sources.length} takes in ${files.length} file${files.length > 1 ? "s" : ""} (${files.slice(0, 4).join(", ")}${files.length > 4 ? ", …" : ""}), ${clockOf(total)} in all`;
};
export const planText = (id: string): string => {
  const log = loadBatch(id);
  const proposal = log.messages.findLast((m) => m.by === "claude" && m.moments);
  if (!proposal) return `${id}: no plan yet.`;
  const b = batchFor(id);
  const unit = proposal.kind ?? workflowForProject(id).unit;
  const lines = [`${KIND_NAME[unit]}, ${proposal.moments!.length} ${unit}${proposal.brief ? ` (from "${proposal.brief.first}")` : ""}. Round ${b.round}.`, proposal.why ?? ""].filter(Boolean);
  for (const m of proposal.moments!) {
    const dropped = b.kept && !b.kept.includes(m.n) ? " [dropped]" : "";
    lines.push(`${m.n}. ${m.title}${dropped}: ${[m.why, sourcesLine(m), m.length ? `~${clockOf(m.length)}` : ""].filter(Boolean).join("; ")}`);
  }
  const asked = b.notes.map((x) => `${x.n}: ${x.text}`);
  lines.push(b.kept ? `Approved: ${b.kept.join(", ")}.` : b.waiting === "connie" ? `Notes sent${asked.length ? ` (${asked.join("; ")})` : ""}; Connie proposes round ${b.round + 1}.` : "Approve all, or tell me what to change.");
  return lines.join("\n");
};
const STATUS: Record<CutState, string> = { queued: "queued", building: "building", failed: "failed", "to review": "ready to review", redo: "redo asked", approved: "approved" };
// An approved cut goes on through the pack's stops: where it is, or finished once the last stop is approved.
const stopsLine = (c: CutView, wf: Workflow, t: Thread | null): string => {
  const p = t && c.project ? polishOf(t.handed, t.messages, c.project, wf.stops) : null;
  if (!wf.stops.length || p?.finished) return "finished";
  const s = p?.started ? p.stops.find((x) => !x.approved || x.stale) : undefined;
  return s ? `approved, ${s.name} ${s.project && !s.stale ? "to review" : "being built"}` : "approved";
};
export const statusText = (id: string): string => {
  const b = batchFor(id);
  if (!b.kept) return planText(id);
  const wf = workflowForProject(id);
  const all = threads();
  const cap = config().builders;
  const lines = b.cuts.map((c) => {
    const extra = c.state === "building" ? ` by ${c.agent}` : c.state === "failed" ? `: ${c.reason}` : c.state === "redo" && c.note ? `: ${c.note}` : c.version > 1 ? ` (v${c.version})` : "";
    const state = c.state === "approved" ? stopsLine(c, wf, all.find((t) => t.projects.includes(c.project!)) ?? null) : STATUS[c.state];
    return `${c.n}. ${c.title}: ${state}${extra}`;
  });
  return [...lines, `${b.cuts.filter((c) => c.state === "building").length} of ${cap} build slots in use.`].join("\n");
};

export const unreadBatch = (id: string) => loadBatch(id).messages.filter((m) => m.by === "director" && !m.read);
export const markBatchUnread = (id: string, messages: BatchMessage[]) => messages.forEach((m) => append(id, { type: "unread", id: m.id, at: new Date().toISOString() }));
export const markBatchRead = (id: string, messages: BatchMessage[]) => messages.forEach((m) => append(id, { type: "read", id: m.id, at: new Date().toISOString(), ...(process.env.CONNIE_AUTO_RUN ? { auto: true } : {}) }));

// With finish: batch every video passes a stop before any starts the next, so the batch sits at the first stop
// some video hasn't passed. Each video's stops come from its own conversation, exactly as one video's do.
export type FinishVideo = { n: number; title: string; project: string | null; version: number; state: "building" | "to review" | "redo" | "approved"; note?: string };
export type Finishing = { stop: Stop; name: string; next: string | null; index: number; of: number; started: boolean; done: boolean; videos: FinishVideo[] };
export const finishingOf = (batch: Batch, wf: Workflow, threadOf: (file: string) => Thread | null): Finishing | null => {
  if (wf.finish !== "batch" || batch.here || !batch.cuts.length) return null;
  const per = batch.cuts.map((c) => {
    const t = threadOf(c.project!);
    return { c, t, p: t ? polishOf(t.handed, t.messages, c.project!, wf.stops) : null };
  });
  const passed = (p: (typeof per)[number]["p"], i: number) => !!p && p.stops[i].approved && !p.stops[i].stale;
  // Past the last stop the batch is done, and its screen shows every video's finished version.
  const open = wf.stops.findIndex((_, i) => per.some(({ p }) => !passed(p, i)));
  const done = open < 0;
  const index = done ? wf.stops.length - 1 : open;
  const videos = per.map(({ c, t, p }): FinishVideo => {
    const version = t?.handed.filter((h) => h.stop === wf.stops[index].id).length ?? 0;
    const base = { n: c.n, title: c.title, project: p?.stops[index].project ?? null, version };
    if (passed(p, index)) return { ...base, state: "approved" };
    const s = p?.stops[index];
    if (!s?.project || s.stale) return { ...base, project: null, state: "building" };
    const said = t!.messages.filter((m) => m.by === "director" && m.project === s.project);
    return said.length ? { ...base, state: "redo", note: said.map((m) => m.text).filter(Boolean).join("\n") || undefined } : { ...base, state: "to review" };
  });
  return { stop: wf.stops[index].id, name: wf.stops[index].name, next: wf.stops[index + 1]?.name ?? null, index, of: wf.stops.length, started: per.every(({ p }) => p?.started), done, videos };
};

// Approving a cut from the batch screen or the editor. One video at a time starts its first stop with it; a
// batch starts every video's first stop together once the last cut is approved.
export const approveCut = (id: string, file: string) => {
  send(file, { approved: true });
  if (workflowForProject(id).finish === "each") send(file, { polish: true });
  else startStops(id);
};
export const startStops = (id: string) => {
  const b = batchFor(id);
  if (b.here || !b.cuts.length) return;
  const all = threads();
  for (const c of b.cuts) if (!all.find((t) => t.projects.includes(c.project!))?.messages.some((m) => m.polish && m.project === c.project)) send(c.project!, { polish: true });
};

// What a project's units are called: what Connie decided in her latest proposal, else the pack's default.
export const unitFor = (id: string, log = loadBatch(id)): Unit => log.messages.findLast((m) => m.by === "claude" && m.moments)?.kind ?? workflowForProject(id).unit;

// The batch screen's view of a project; null when its pack makes one video per project.
// The cuts' frame shape, so their tiles fit it (a 4:3 talk track isn't boxed in a portrait tile). Null before any cut.
const frameOf = (cuts: CutView[]) => {
  const file = cuts.find((c) => c.project && fs.existsSync(c.project))?.project;
  if (!file) return null;
  try {
    const { compositionWidth: w, compositionHeight: h } = JSON.parse(fs.readFileSync(file, "utf8")).state ?? {};
    return w > 0 && h > 0 ? { w: Number(w), h: Number(h) } : null;
  } catch {
    return null;
  }
};
export const batchView = (id: string) => {
  let wf: Workflow;
  try {
    wf = workflowForProject(id);
  } catch {
    return null;
  }
  if (wf.videos !== "many" || !wf.batch.length) return null;
  const log = loadBatch(id);
  const last = log.messages.at(-1);
  // As with a cut's chat: listening, working on what was sent, or not connected.
  const status = batchWaiting(id) ? "waiting" : last?.by === "director" && last.read ? "working" : "offline";
  const all = threads();
  const batch = batchFor(id);
  const finishing = finishingOf(batch, wf, (f) => all.find((t) => t.projects.includes(f)) ?? null);
  return { batch, finishing, status, messages: log.messages, workflow: { batch: wf.batch, unit: unitFor(id, log), stops: wf.stops.map((s) => s.id), finish: wf.finish }, frame: frameOf(batch.cuts) };
};
export type BatchView = NonNullable<ReturnType<typeof batchView>>;

// A many-video project's line on its Home card: the batch stop with a count, then its videos' own stops with how
// many are done. Null for one video per project, whose card keeps its video's line.
export const projectProgress = (id: string, videos: Progress[]): Progress | null => {
  const v = batchView(id);
  if (!v) return null;
  const { batch } = v;
  if (batch.here === "moments") return { step: v.workflow.unit[0].toUpperCase() + v.workflow.unit.slice(1), waiting: batch.waiting, approved: false };
  const n = batch.cuts.length;
  if (batch.here === "cuts") return { step: `Cuts · ${batch.cuts.filter((c) => c.state === "approved").length} of ${n}`, waiting: batch.waiting, approved: false };
  const f = v.finishing;
  if (f && !f.done) return { step: `${f.name} · ${f.videos.filter((x) => x.state === "approved").length} of ${n}`, waiting: !f.started || f.videos.some((x) => x.state === "to review") ? "you" : "connie", approved: false };
  const done = videos.filter((x) => x.approved).length;
  const at = videos.find((x) => x.waiting === "you") ?? videos.find((x) => x.waiting === "connie") ?? videos.find((x) => !x.approved);
  return at ? { step: `${at.step} · ${done} of ${videos.length} done`, waiting: at.waiting, approved: false } : { step: "Done", waiting: null, approved: true };
};

// Every batch's id on this machine.
export const batchIds = (): string[] =>
  fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith(".jsonl") && !f.startsWith("._")).map((f) => f.slice(0, -6)) : [];

// One line per batch, newest first, so a fresh chat finds its own without reading logs.
export const listBatches = (): string[] =>
  batchIds()
    .map((id) => ({ id, at: fs.statSync(logFile(id)).mtime }))
    .sort((a, b) => +b.at - +a.at)
    .map(({ id, at }) => {
      const b = batchFor(id);
      const where = !b.kept ? `plan, round ${b.round || 1}${b.waiting === "you" ? ", waiting for the director" : ""}` : `${b.cuts.filter((c) => c.state === "approved").length} of ${b.cuts.length} approved`;
      return `${id}  ${where}  (last change ${at.toISOString().slice(0, 16).replace("T", " ")})`;
    });
