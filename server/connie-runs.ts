// Notes reach Connie by themselves: when a round is saved and no Claude session is listening on that conversation,
// the editor runs Connie (claude-run.ts) on it with its skill. One run per conversation (a batch's cuts share one);
// a round saved mid-run starts the next run when this one ends. Writes are held to the shoot's work folders.
import fs from "node:fs";
import path from "node:path";
import { batchIds, batchWaiting, loadBatch, markBatchUnread, unreadBatch } from "./batch";
import { chatBusy } from "./chat";
import { ROOT, claudeCheck, runClaude, type Running } from "./claude-run";
import { actedOn, markUnread, someoneWaiting, threads, unread, type Origin, type Thread } from "./director";
import { packFor } from "./pack";
import { workDir } from "./places";
import { USER_DIR, readJson } from "./settings";

type Target = { key: string; batch: string | null; thread: Thread | null; project: string };
export type RunState = { running: boolean; activity: string | null; error: string | null; said: string | null; at: string | null; cost: number | null; queued: boolean; elsewhere: boolean; missing: boolean };

const runs = new Map<string, Running & { started: string; target: Target }>();
// setup: the run never started because Claude Code needs an update or a sign-in; the sweep keeps trying until it can.
const last = new Map<string, Omit<RunState, "running" | "activity" | "queued" | "elsewhere" | "missing"> & { setup?: boolean }>();
const queued = new Set<string>();
const ELSEWHERE_MS = 2 * 60 * 60 * 1000;

// The one place that decides whether a round starts Connie at once. Only the person at this Mac's do today; a
// round from another origin would wait in the thread and go with the next run.
export const startsConnie = (origin: Origin | undefined) => (origin ?? "local") === "local";

const batchOfThread = (t: Thread) => batchIds().find((id) => loadBatch(id).cuts.some((c) => t.projects.includes(c.path))) ?? null;

const targetFor = (project: string): Target | null => {
  const thread = threads().find((t) => t.projects.includes(project)) ?? null;
  if (!thread) return null;
  const batch = batchOfThread(thread);
  return { key: batch ? `batch:${batch}` : thread.id, batch, thread, project: thread.messages.filter((m) => m.by === "claude").at(-1)?.project ?? project };
};
const batchTarget = (batch: string): Target => ({ key: `batch:${batch}`, batch, thread: null, project: loadBatch(batch).cuts.at(-1)?.path ?? "" });

// Rounds nobody has picked up, by conversation: the video's own, or every cut's in a batch plus the batch's.
const cutThreads = (batch: string) => {
  const cuts = loadBatch(batch).cuts.map((c) => c.path);
  return threads().filter((t) => t.projects.some((p) => cuts.includes(p)));
};
const pending = (t: Target) => {
  const own = (th: Thread) => unread(th.id).filter((m) => !actedOn(th.id, m));
  return t.batch ? [...unreadBatch(t.batch), ...cutThreads(t.batch).flatMap(own)] : own(t.thread!);
};
const listening = (t: Target) => (t.batch ? batchWaiting(t.batch) : someoneWaiting(t.thread!.id));
// A session that read the last round itself and hasn't handed over since is still on it: leave the new round to it.
const elsewhere = (t: Target) => {
  const msgs = t.batch ? [...loadBatch(t.batch).messages, ...cutThreads(t.batch).flatMap((x) => x.messages)].sort((a, b) => a.at.localeCompare(b.at)) : t.thread!.messages;
  const read = msgs.filter((m) => m.by === "director" && m.read && !m.readAuto).at(-1);
  if (!read?.readAt || Date.now() - Date.parse(read.readAt) > ELSEWHERE_MS) return false;
  return !msgs.some((m) => m.by === "claude" && m.at > read.readAt!);
};

// A run's notes are done only once it answers: a version handed over, a plan or cut written, or (below) a reply.
// Notes it read and never answered go back to unread, for Retry or the next run.
const answeredSince = (t: Target, since: string) => {
  const said = (th: Thread) => th.messages.some((m) => m.by === "claude" && m.at > since);
  if (!t.batch) return said(threads().find((x) => x.id === t.thread!.id) ?? t.thread!);
  const log = loadBatch(t.batch);
  return log.messages.some((m) => m.by === "claude" && m.at > since) || log.cuts.some((c) => c.at > since) || cutThreads(t.batch).some(said);
};
const giveBack = (t: Target, since: string) => {
  const took = (m: { by: string; read?: boolean; readAuto?: boolean; readAt?: string }) => m.by === "director" && !!m.read && !!m.readAuto && (m.readAt ?? "") >= since;
  if (t.batch) markBatchUnread(t.batch, loadBatch(t.batch).messages.filter(took));
  for (const th of t.batch ? cutThreads(t.batch) : threads().filter((x) => x.id === t.thread!.id)) markUnread(th.id, th.messages.filter(took));
};

const footageOf = (t: Target) => {
  if (t.batch) return readJson<{ projects: { id: string; folders: string[] }[] }>("projects", { projects: [] }).projects.find((p) => p.id === t.batch)?.folders[0] ?? null;
  return path.dirname(path.dirname(t.project));
};

const SYSTEM = [
  "You are Connie, the video editor on this Mac, started by the editor because the director saved notes in it.",
  "Nobody is at a terminal: never ask questions and never wait for an answer. The director reads only what you hand over.",
  "Never play sound, never `open` a file or a URL, never start Chrome. Footage is read-only: never move, rename or change a camera file.",
].join(" ");

const promptFor = (t: Target, work: string[]) => {
  const pack = (t.project && packFor(t.project)) || (t.batch ? (readJson<{ projects: { id: string; pack?: string }[] }>("projects", { projects: [] }).projects.find((p) => p.id === t.batch)?.pack ?? null) : null);
  const E = ROOT;
  const wait = t.batch ? `npm run -s director -- wait --batch ${t.batch}` : `npm run -s director -- wait "${t.project}"`;
  return [
    `The director just saved notes in the editor on ${t.batch ? `the many-video project ${t.batch}` : `"${t.project}"`}.`,
    `Use the ${t.batch ? "connie-batch" : "connie-video"} skill (its SKILL.md is in ${E}/skill/${t.batch ? "connie-batch" : "connie-video"}/; E is ${E}${pack ? `, the pack is ${pack}` : ""}).`,
    `1. Run \`cd "${E}" && ${wait}\` now: it returns at once with the unread notes and marks them read.`,
    "2. Act on them exactly as the skill's revise, lock and polish sections say, and hand the result over with the skill's hand-over command, its message in plain words for someone who doesn't edit.",
    "3. Then stop. Do not start another wait and do not run anything in the background: the editor starts you again when the next notes arrive.",
    "If a note can't be done, hand over the current version unchanged with a message saying why, so the director sees an answer.",
    `Write only inside ${work.join(", ")} and ${USER_DIR}; anything else is refused.`,
  ].join("\n");
};

const start = (t: Target) => {
  const footage = footageOf(t);
  if (!footage || !fs.existsSync(footage)) return void last.set(t.key, { error: "Connie couldn't start: the footage folder isn't on this Mac right now.", said: null, at: new Date().toISOString(), cost: null });
  fs.mkdirSync(workDir(footage), { recursive: true }); // a plan's first cut has nowhere to go otherwise
  const work = [...new Set([path.join(footage, "edit"), ...(t.batch ? loadBatch(t.batch).cuts.map((c) => path.dirname(c.path)) : [path.dirname(t.project)]), workDir(footage)])].filter((d) => fs.existsSync(d));
  const run = runClaude(
    {
      prompt: promptFor(t, work),
      system: SYSTEM,
      cwd: USER_DIR, // Claude Code keeps a small bookkeeping folder in its working folder: here, not in the shoot
      addDirs: work,
      // Edits and every shell command write only in these folders and reach only this app and Wikipedia (people
      // photos for graphics); setup.sh downloads the models, so no run needs anything else.
      settings: {
        permissions: { blockWritesOutsideWorkingDirectories: true },
        sandbox: { enabled: true, allowUnsandboxedCommands: false, filesystem: { allowWrite: [...work, USER_DIR] }, network: { allowedDomains: ["en.wikipedia.org", "upload.wikimedia.org"], allowLocalBinding: true } },
      },
      env: { CONNIE_AUTO_RUN: "1", HF_HUB_OFFLINE: "1" },
      nice: 19,
    },
    (turn) => {
      runs.delete(t.key);
      const handed = answeredSince(t, started);
      const said = handed || turn.stopped || turn.error ? null : (turn.done.at(-1) ?? null);
      const error = turn.stopped ? "Stopped. Your notes are saved." : turn.error ? `Connie stopped: ${turn.error}. Your notes are saved.` : !handed && !said ? "Connie stopped without an answer. Your notes are saved." : null;
      if (!handed && !said) giveBack(t, started);
      last.set(t.key, { error, said, at: new Date().toISOString(), cost: turn.cost ?? null });
      fs.appendFileSync(path.join(USER_DIR, "connie-runs.jsonl"), `${JSON.stringify({ key: t.key, project: t.project, started, ended: new Date().toISOString(), cost: turn.cost ?? null, session: turn.session, error })}\n`);
      // A round saved during the run (and not taken by it) gets the next run; a failed or stopped run waits for the director.
      const again = queued.delete(t.key) && !error;
      if (again) kick(t.project, t.batch);
    },
  );
  const started = new Date().toISOString();
  runs.set(t.key, Object.assign(run, { started, target: t }));
  last.delete(t.key);
};

// Called after every round the director saves, from the page or from a batch screen.
export const kick = (project: string | null, batch: string | null = null) => {
  const t = batch ? batchTarget(batch) : project ? targetFor(project) : null;
  if (!t || (!t.project && !t.batch)) return; // a many-video project's plan rounds come before any cut

  if (runs.has(t.key)) return void queued.add(t.key);
  if (chatBusy()) return; // Home's chat may be working on this very shoot; the sweep tries again
  if (listening(t) || elsewhere(t) || !pending(t).some((m) => startsConnie(m.origin))) return;
  const claude = claudeCheck();
  if (claude.state === "missing") return void last.set(t.key, { error: null, said: null, at: new Date().toISOString(), cost: null });
  if (claude.state !== "ok") return void last.set(t.key, { error: `Connie can't start yet. ${claude.say}. Your notes are saved and go to Connie once that's done.`, said: null, at: new Date().toISOString(), cost: null, setup: true });
  start(t);
};

// Every 30 s, rounds left waiting (Home's chat was busy, another session's hold ran out) get their run. Only rounds
// saved since this server started, and never again after a run that failed or was stopped, until a newer round.
const SINCE = new Date().toISOString();
const sweep = () => {
  try {
    sweepNow();
  } catch (e) {
    console.error("connie sweep:", (e as Error).message); // a timer's throw would end the server
  }
};
const sweepNow = () => {
  const due = (key: string, rounds: { at: string; origin?: Origin }[]) => {
    const was = last.get(key);
    const after = was?.error && !was.setup ? was.at! : SINCE;
    return !runs.has(key) && rounds.some((m) => m.at > after && startsConnie(m.origin));
  };
  for (const b of batchIds()) {
    const t = batchTarget(b);
    if (due(t.key, pending(t))) kick(null, b);
  }
  for (const th of threads()) {
    if (batchOfThread(th)) continue;
    const latest = th.messages.filter((m) => m.by === "claude").at(-1)?.project ?? th.projects.at(-1);
    if (latest && due(th.id, unread(th.id).filter((m) => !actedOn(th.id, m)))) kick(latest);
  }
};
// At start: notes read by a run of the editor that ended with it (closed, crashed, restarted) and never answered.
// That run is gone, so they go back, and the page says so with a Retry.
const returnOrphans = () => {
  const now = new Date().toISOString();
  // Runs that ended while the server watched were settled then (connie-runs.jsonl): only notes read after the last
  // of them, by a run that never got that far, are looked at.
  const ended = new Map<string, string>();
  const log = path.join(USER_DIR, "connie-runs.jsonl");
  for (const line of fs.existsSync(log) ? fs.readFileSync(log, "utf8").split("\n") : []) {
    try {
      const r = JSON.parse(line) as { key: string; ended: string };
      if (r.ended > (ended.get(r.key) ?? "")) ended.set(r.key, r.ended);
    } catch {
      // a line caught mid-write
    }
  }
  const orphaned = (t: Target, msgs: { by: string; read?: boolean; readAuto?: boolean; readAt?: string }[]) => {
    const after = ended.get(t.key) ?? "";
    const since = msgs.filter((m) => m.by === "director" && m.read && m.readAuto && (m.readAt ?? "") > after).map((m) => m.readAt ?? "").sort().find((at) => !answeredSince(t, at));
    if (!since) return;
    giveBack(t, since);
    last.set(t.key, { error: "Connie stopped when the editor closed. Your notes are saved.", said: null, at: now, cost: null });
  };
  for (const b of batchIds()) orphaned(batchTarget(b), [...loadBatch(b).messages, ...cutThreads(b).flatMap((x) => x.messages)]);
  for (const th of threads()) if (!batchOfThread(th)) orphaned({ key: th.id, batch: null, thread: th, project: th.projects.at(-1) ?? "" }, th.messages);
};
export const startSweep = () => {
  try {
    returnOrphans();
  } catch (e) {
    console.error("connie runs:", (e as Error).message);
  }
  return setInterval(sweep, 30000).unref();
};

// Retry after a run stopped or failed: its notes are unread again, so this starts the next run on them.
export const retry = (project: string | null, batch: string | null = null) => {
  const t = batch ? batchTarget(batch) : project ? targetFor(project) : null;
  if (!t) return;
  last.delete(t.key);
  kick(project, batch);
};

export const stateFor = (project: string): RunState => stateOf(targetFor(project));
// A video's view with its run. A note an editor run read is being worked on only while that run is going.
export const withRun = <V extends { status: string; messages: { readAuto?: boolean }[] }>(project: string, v: V) => {
  const run = stateFor(project);
  return { ...v, status: v.status === "working" && !run.running && v.messages.at(-1)?.readAuto ? "offline" : v.status, run };
};
export const stateForBatch = (batch: string): RunState => stateOf(batchTarget(batch));
const stateOf = (t: Target | null): RunState => {
  const run = t && runs.get(t.key);
  const was = t ? last.get(t.key) : undefined;
  return {
    running: !!run,
    activity: run ? run.turn.activity : null,
    error: was?.error ?? null,
    said: was?.said ?? null,
    at: was?.at ?? null,
    cost: was?.cost ?? null,
    queued: !!t && queued.has(t.key),
    elsewhere: !!t && !run && (listening(t) || elsewhere(t)),
    missing: claudeCheck().state === "missing",
  };
};

export const stop = (project: string) => {
  const t = targetFor(project);
  if (!t) return;
  queued.delete(t.key);
  runs.get(t.key)?.stop();
};
