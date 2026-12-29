// Claude's side of Director mode.
//   hand-over <project> --message "…" [--continues <earlier project>]   show a version with a chat message
//     [--project "…" --clip "…" --client "…"]                          where it sits on the home screen; a later version follows its clip
//     [--pack <dir>]                                                    the client's pack: the project's steps and look follow it
//     [--stop reframe|captions|memes --parent <project it was built on>]   a Polish stop; always with --continues
//   polish <project>                                                    the stops so far, as JSON
//   status [<project>]                                                  where each video stands, without waiting: read it first
//   wait <project>                                                      block until the director sends, print it, exit
// Footage holding several videos is reviewed in batches first; Connie decides the kind (podcast clipping, a film
// day's scripts, selects into videos) and why, and the brief in the footage folder is picked up unless --brief none:
//   moments <projectId> --kind podcast|film-day|selects --why "…" --file <units.json> --message "…" [--brief <file>] [--pack <dir>]
//   cut <project> --batch <projectId> --moment <n> --message "…"          hand over a kept moment's cut, or its redo
//   batch <projectId> [--plan | --status]                                 the batch as JSON, the plan as shown in chat, or each video's build status
//   batch --list                                                          every batch here, newest first
//   approve <projectId> all|1,2,3 [--message "…"]                         the director approved the plan in chat
//   notes <projectId> --message "…" [--note "2: …"]…                       the director asked for another round in chat
//   claim <projectId> --agent <name> [--moment <n>]                      a build agent takes a video (the next free one without --moment)
//   fail <projectId> --moment <n> --reason "…"                            a build agent gives one up, saying why
//   wait --batch <projectId>                                              block until the director answers moments or a cut
//   say <project> --message "…" [--approve]                              the director's note or approval on a cut, given in chat
// Run `wait` in the background: its exit is what wakes the session that started it.
import fs from "node:fs";
import path from "node:path";
import { answerMoments, assertKept, batchFor, listBatches, batchView, claimMoment, failMoment, planText, statusText, batchWaitFile, batchWaiting, linkCut, loadBatch, markBatchRead, previousCut, proposeMoments, unreadBatch, sourcesOf, unitFor, type BatchMessage, type Brief, type MomentInput } from "../server/batch";
import { actedOn, handEdits, handOver, markRead, polishNow, send, someoneWaiting, threadFor, threads, unread, waitFile, wholeVideo, type Message } from "../server/director";
import { config } from "../server/config";
import { fileTimeline, setPack } from "../server/filing";
import { probe } from "../server/media";
import { KINDS, isPack, packProblemFor, workflowFor, workflowForProject, type Unit } from "../server/pack";
import { stopName, type Stop } from "../server/polish";
import { readJson } from "../server/settings";

const [cmd, file, ...rest] = process.argv.slice(2);
const flag = (name: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};
const flags = (name: string) => rest.flatMap((x, i) => (x === `--${name}` && rest[i + 1] != null ? [rest[i + 1]] : []));
const die = (msg: string): never => {
  console.error(msg);
  process.exit(1);
};
const projectPath = (p: string | undefined) => {
  const full = path.resolve(p ?? "");
  if (!p?.endsWith(".editor.json") || !fs.existsSync(full)) die(`Not a project file: ${p}`);
  return full;
};
const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

// Hand edits made in the editor since the hand-over: the next version is built from the file, never over it.
const printHandEdits = (project: string) => {
  const lines = handEdits(threadFor(project), project);
  if (!lines.length) return;
  console.log(`CHANGED BY HAND since hand-over, in ${path.basename(project)}:`);
  lines.forEach((l) => console.log(`  - ${l}`));
  console.log("Build the next version FROM this file as it is now: pauses.py, drop.py and every stop tool read it as it plays. Never recompile from the paper edit over these edits; if a request truly needs a recompile, ask first.");
};

const print = (id: string, m: Message) => {
  console.log(`FROM THE DIRECTOR, on ${m.project}`);
  printHandEdits(m.project);
  const polish = polishNow(id, m.project);
  if (m.polish) console.log(`POLISH: this A-roll is approved. Lock it, build the ${polish.stops[0].name} stop on it and hand that over with --stop ${polish.stops[0].id} --parent <the locked project>.`);
  else if (m.approved && m.stop) {
    const next = polish.stops.find((s) => s.id === polish.next);
    if (!next) console.log(`APPROVED: the ${stopName(m.stop)} stop. Polish is finished.`);
    else if (next.project && !next.stale) console.log(`APPROVED: the ${stopName(m.stop)} stop. ${next.name} is already built on it; nothing to build.`);
    else console.log(`APPROVED: the ${stopName(m.stop)} stop. ${next.project ? "Rebuild" : "Build"} ${next.name} on ${m.project} and hand it over with --stop ${next.id} --parent that project.`);
  } else if (m.approved) console.log("APPROVED: this cut is locked.");
  else if (m.stop && m.edits?.length) console.log(`NOTES ON THE ${stopName(m.stop).toUpperCase()} STOP: revise only this stop, keeping its parent ${polish.stops.find((s) => s.id === m.stop)?.parent}.`);
  m.edits?.forEach((e, i) => {
    const where = e.seconds == null ? "whole cut" : `${clock(e.seconds)}${e.segment ? `, ${e.segment}` : ""}${e.source ? `, ${e.source.file} at ${clock(e.source.seconds)}` : ""}`;
    console.log(`${i + 1}. [${where}]${e.about ? ` on ${e.about}:` : ""} ${e.text}`);
    if (e.point) console.log(`   pinned at x ${e.point.x}, y ${e.point.y} of the frame; under it, top to bottom: ${e.under?.map((u) => `${u.id} (${u.name})`).join(", ") || "nothing"}`);
  });
  if (m.text) console.log(`MESSAGE: ${m.text}`);
};

// Finished as one batch: every video's stop is built, then reviewed together, before any video starts the next.
const finishingNow = (id: string) => batchView(id)?.finishing ?? null;
const printStart = (id: string, b: ReturnType<typeof batchFor>) => {
  const f = finishingNow(id);
  console.log(`ALL ${b.cuts.length} CUTS APPROVED in batch ${id}. Lock each, build ${f?.name ?? "the first stop"} on every one, and hand each over with: hand-over <new project> --stop ${f?.stop} --continues <its cut> --parent <its cut>`);
  b.cuts.forEach((c) => console.log(`  ${c.n}. ${c.title}: ${c.project}`));
};
// One line per video; once every video has passed the stop, what to build next is said once, after them all.
const printStopApproved = (id: string, stop: Stop, n?: number) => {
  const f = finishingNow(id);
  const at = workflowForProject(id).stops.findIndex((s) => s.id === stop);
  if (!f || f.done || f.index > at) return void console.log(`APPROVED: the ${stopName(stop)} stop of ${n ?? "?"}.`);
  const left = f.videos.filter((v) => v.state !== "approved").length;
  console.log(`APPROVED: the ${stopName(stop)} stop of ${n ?? "?"}. ${left} still to approve at ${f.name}; build nothing new until they are.`);
};
const printAllPassed = (id: string, stop: Stop) => {
  const f = finishingNow(id);
  const at = workflowForProject(id).stops.findIndex((s) => s.id === stop);
  if (!f || f.done) return void console.log(`ALL APPROVED AT ${stopName(stop).toUpperCase()}: every video in the batch is finished.`);
  if (f.index <= at) return;
  console.log(`ALL APPROVED AT ${stopName(stop).toUpperCase()}. Build ${f.name} on each and hand each over with: hand-over <new project> --stop ${f.stop} --continues <its ${stopName(stop)}> --parent <its ${stopName(stop)}>`);
  const all = threads();
  const cuts = batchFor(id).cuts;
  for (const v of f.videos) {
    const t = all.find((x) => cuts.some((c) => c.n === v.n && c.project && x.projects.includes(c.project)));
    console.log(`  ${v.n}. ${v.title}: ${t?.handed.findLast((h) => h.stop === stop)?.path ?? "?"}`);
  }
};

// A brief beside the footage: --brief <file>, or a file named *brief* in the project's folder; --brief none skips it.
const BRIEF = /brief/i;
const briefFor = (id: string, given?: string): Brief | undefined => {
  if (given === "none") return undefined;
  let file = given ? path.resolve(given) : undefined;
  if (!file) {
    const folder = readJson<{ projects: { id: string; folders: string[] }[] }>("projects", { projects: [] }).projects.find((p) => p.id === id)?.folders[0];
    const found = folder && fs.existsSync(folder) ? fs.readdirSync(folder).find((f) => BRIEF.test(f) && /\.(md|txt|docx|pdf|rtf)$/i.test(f)) : undefined;
    file = found && path.join(folder!, found);
  }
  if (!file) return undefined;
  if (!fs.existsSync(file)) die(`--brief ${given}: no such file`);
  const plain = /\.(md|txt)$/i.test(file) ? fs.readFileSync(file, "utf8").split("\n").map((l) => l.replace(/^[#>*\-\s]+/, "").trim()).find(Boolean) : undefined;
  return { file, first: plain ?? path.basename(file) };
};

// What Connie decided names them: moments, scripts or videos. The commands keep their names whatever the unit.
const printBatch = (id: string, b: ReturnType<typeof batchFor>, m: BatchMessage) => {
  const unit = unitFor(id);
  const one = unit.slice(0, -1);
  console.log(`FROM THE DIRECTOR, on the ${unit} of ${id} (round ${b.round})`);
  if (m.retry != null) {
    const x = b.moments.find((y) => y.n === m.retry);
    console.log(`RETRY ${one} ${m.retry}${x ? ` (${x.title})` : ""}: its build stopped or failed. Start a build agent for it: claim ${id} --agent <name> --moment ${m.retry}, then cut <project.editor.json> --batch ${id} --moment ${m.retry}`);
    if (x?.ref !== undefined) console.log(`     ref: ${JSON.stringify(x.ref)}`);
    return;
  }
  if (m.keep) {
    console.log(`APPROVED: ${unit} ${m.keep.join(", ")} of ${b.moments.length}. Start build agents, at most ${config().builders} at a time; each runs: claim ${id} --agent <name>, then hands over with: cut <project.editor.json> --batch ${id} --moment <n>`);
    for (const k of m.keep) {
      const x = b.moments.find((y) => y.n === k);
      if (!x) continue;
      console.log(`  ${k}. ${x.title}`);
      if (x.ref !== undefined) console.log(`     ref: ${JSON.stringify(x.ref)}`);
      x.sources.forEach((s) => console.log(`     ${s.file} ${clock(s.from)}–${clock(s.to)}`));
    }
  } else console.log(`NOTES ON THE ${unit.toUpperCase()}: propose a new round, as the same kind or the one the notes point to, with: moments ${id} --kind podcast|film-day|selects --why "…" --file <${unit}.json> --message …`);
  m.notes?.forEach((x, i) => console.log(`${i + 1}. [${one} ${x.n}] ${x.text}`));
  if (m.text) console.log(`MESSAGE: ${m.text}`);
};

// The app shows a project whose pack can't be read on the default steps; Connie stops instead of working on them.
const badPack = file && !file.startsWith("-") ? packProblemFor(path.resolve(file)) ?? packProblemFor(file) : null;
if (badPack) die(`This project's pack can't be read: ${badPack}. Tell the director: the pack folder was moved or its files are broken. Once you know where it is, set it with: projects file <any of its timelines> --pack <dir>.`);

if (cmd === "hand-over") {
  const project = projectPath(file);
  const message = flag("message")?.trim() || die("--message is required");
  const prev = flag("continues");
  const continues = prev ? projectPath(prev) : undefined;
  const stop = flag("stop");
  const parent = flag("parent");
  if (!stop !== !parent) die("--stop and --parent go together");
  if (stop && !continues) die("A Polish stop needs --continues, so it stays in the same conversation");
  // The first stop is built on the approved cut as handed over; its -LOCKED copy is a record, never a version.
  if (parent && /-LOCKED\.editor\.json$/.test(parent)) die(`--parent is the approved cut as it was handed over (${path.basename(parent).replace("-LOCKED", "")}), not its -LOCKED copy`);
  const at = stop ? { stop, parent: projectPath(parent) } : undefined;
  const pack = flag("pack") && path.resolve(flag("pack")!);
  if (pack && !isPack(pack)) die(`--pack ${pack}: no pack.json there`);
  let placed: { parent?: string } = {};
  try {
    placed = handOver(project, message as string, continues, at);
  } catch (e) {
    die((e as Error).message);
  }
  fileTimeline(project, { continues, builtOn: placed.parent, project: flag("project"), clip: flag("clip"), client: flag("client"), pack: pack || undefined });
  const port = process.env.PORT || readJson<{ port?: number }>("server", {}).port || 4800;
  console.log(`http://127.0.0.1:${port}/?project=${encodeURIComponent(project)}&view=director`);
} else if (cmd === "status") {
  // Where things stand, without waiting: the latest version (build on it, never over it), its step and pack, and what
  // the director said that nobody has answered yet. A new or resumed session reads this before changing anything.
  const all = threads();
  const one = file ? projectPath(file) : undefined;
  const list = one ? all.filter((t) => t.projects.includes(one)) : all;
  if (one && !list.length) die(`No conversation has ${path.basename(one)} yet: it was never handed over`);
  const packs = readJson<{ projects: { pack?: string; clips: { versions: { file: string; stages: string[] }[] }[] }[] }>("projects", { projects: [] }).projects;
  for (const t of list) {
    const latest = t.messages.filter((m) => m.by === "claude").at(-1)?.project ?? t.projects.at(-1)!;
    const p = polishNow(t.id, latest);
    const pack = packs.find((x) => x.clips.some((c) => c.versions.some((v) => t.projects.some((f) => f === v.file || v.stages.includes(f)))))?.pack;
    const said = t.messages.filter((m) => m.by === "director");
    const open = said.filter((m) => !t.messages.some((x) => x.by === "claude" && x.at > m.at) && !actedOn(t.id, m));
    console.log(`latest version: ${latest}`);
    // The app shows a video handed over with every layer in it as finished, with no steps: say the same.
    if (wholeVideo(latest, t)) console.log("  step: none, a whole finished video (every step's layer is in it; nothing to rebuild). A change goes in as a new version of it: hand-over --continues, no --stop");
    else console.log(`  step: ${p.here ? stopName(p.here) : "A-roll"}${p.done ? " (finished)" : ""}${p.stops.some((x) => x.stale) ? `; to rebuild: ${p.stops.filter((x) => x.stale).map((x) => x.name).join(", ")}` : ""}`);
    console.log(`  pack: ${pack ?? "none linked"}${someoneWaiting(t.id) ? "; a session is waiting on it" : ""}`);
    for (const m of open) console.log(`  ${m.read ? "READ, NOT ANSWERED" : "UNREAD"}: ${m.approved ? `approved ${m.stop ? stopName(m.stop) : "the cut"}` : m.polish ? "go on to the next step" : [m.text, ...(m.edits ?? []).map((e) => e.text)].filter(Boolean).join(" | ")}`);
    const hand = handEdits(t, latest);
    if (hand.length) console.log(`  changed by hand since hand-over: ${hand.length} change${hand.length > 1 ? "s" : ""}`);
  }
} else if (cmd === "polish") {
  const project = projectPath(file);
  console.log(JSON.stringify(polishNow(threadFor(project).id, project), null, 2));
} else if (cmd === "moments") {
  const id = file || die("moments <projectId> --file <moments.json> --message …");
  const message = flag("message")?.trim() || die("--message is required");
  const pack = flag("pack");
  if (pack) {
    if (!isPack(path.resolve(pack))) die(`--pack ${pack}: no pack.json there`);
    setPack(id, path.resolve(pack));
  }
  const wf = (() => {
    try {
      return workflowForProject(id);
    } catch (e) {
      return die((e as Error).message);
    }
  })();
  if (batchFor(id).kept) die(`The moments of ${id} are approved; hand over their cuts with: cut <project.editor.json> --batch ${id} --moment <n>`);
  const kindName = flag("kind") || die(`--kind is required: podcast, film-day or selects (what you read this footage as)`);
  const kind = (KINDS as Record<string, Unit>)[kindName] ?? die(`--kind ${kindName}: podcast, film-day or selects`);
  if (!wf.kinds.includes(kind)) die(`${id}'s pack doesn't allow ${kindName} batches${wf.kinds.length ? ` (it allows: ${Object.entries(KINDS).filter(([, u]) => wf.kinds.includes(u)).map(([k]) => k).join(", ")})` : "; it keeps every project one video"}`);
  const why = flag("why")?.trim() || die(`--why is required: one line on why this footage reads as ${kindName}`);
  const brief = briefFor(id, flag("brief"));
  const src = flag("file") || die("--file <moments.json> is required");
  const raw = JSON.parse(fs.readFileSync(path.resolve(src), "utf8"));
  const moments: MomentInput[] = Array.isArray(raw) ? raw : (raw.moments ?? raw[kind]);
  const missing = moments.flatMap((m) => sourcesOf(m).filter((x) => !fs.existsSync(x.file)).map((x) => `${m.n}: ${x.file}`));
  if (missing.length) die(`These point at files that aren't there:\n${missing.join("\n")}`);
  // A range past its file's end plays nothing on the director's screen, so it's refused here.
  const ends = new Map<string, number>();
  for (const f of new Set(moments.flatMap((m) => sourcesOf(m).map((x) => x.file)))) ends.set(f, (await probe(f)).durationInSeconds);
  const past = moments.flatMap((m) => sourcesOf(m).filter((x) => x.to > ends.get(x.file)! + 0.5).map((x) => `${m.n}: ${path.basename(x.file)} ends at ${clock(ends.get(x.file)!)}; this runs to ${clock(x.to)}`));
  if (past.length) die(`These run past the end of their file:\n${past.join("\n")}`);
  // ingest marks a clip whose rotation flag stands it up unlike the rest of its shoot (a wrong flag plays it sideways)
  const turned = [...ends.keys()].filter((f) => {
    const md = path.join(path.dirname(f), "edit", "interview.md");
    return fs.existsSync(md) && fs.readFileSync(md, "utf8").split("\n").some((l) => l.startsWith(`## ${path.parse(f).name} `) && l.includes("ROTATION FLAG"));
  });
  // n is how every later step finds a video, so a number whose title changed is worth a second look.
  const before = batchFor(id).moments;
  const moved = moments.flatMap((m) => {
    const was = before.find((x) => x.n === m.n);
    return was && was.title !== m.title ? [`NOTE: ${m.n} was "${was.title}" last round and is now "${m.title}". Keep each video's n across rounds; renumber only if it is a different video.`] : [];
  });
  try {
    proposeMoments(id, moments, message, { kind, why, brief });
  } catch (e) {
    die((e as Error).message);
  }
  moved.forEach((l) => console.log(l));
  turned.forEach((f) => console.log(`WARNING: ${path.basename(f)} carries a rotation flag unlike the rest of its shoot (see interview.md): check a frame before the cuts are built, or point the plan at an upright copy in edit/upright/.`));
  if (brief) console.log(`USING BRIEF: ${brief.file}`);
  const port = process.env.PORT || readJson<{ port?: number }>("server", {}).port || 4800;
  console.log(`http://127.0.0.1:${port}/?p=${encodeURIComponent(id)}`);
} else if (cmd === "cut") {
  const project = projectPath(file);
  const id = flag("batch") || die("--batch <projectId> is required");
  const n = Number(flag("moment"));
  const message = flag("message")?.trim() || die("--message is required");
  const b = batchFor(id);
  try {
    assertKept(b, n);
  } catch (e) {
    die((e as Error).message);
  }
  // A redo continues the earlier cut's conversation, so its notes and versions stay together.
  const prev = previousCut(id, n);
  try {
    handOver(project, message, prev);
  } catch (e) {
    die((e as Error).message);
  }
  linkCut(id, b, n, project);
  fileTimeline(project, { project: id, clip: b.moments.find((m) => m.n === n)?.title, continues: prev });
  const port = process.env.PORT || readJson<{ port?: number }>("server", {}).port || 4800;
  console.log(`http://127.0.0.1:${port}/?project=${encodeURIComponent(project)}&view=director`);
} else if (cmd === "say") {
  // A note or approval said in chat, written as the editor's panel writes it and read already. A note makes the
  // cut a redo; approving an A-roll also starts its first stop, as the panel's approve does (a batch finish waits).
  const project = projectPath(file);
  const text = flag("message")?.trim() ?? "";
  const approved = rest.includes("--approve");
  if (!text && !approved) die("say needs --message and/or --approve");
  try {
    const before = polishNow(threadFor(project).id, project);
    send(project, { text, approved: approved || undefined });
    if (approved && !before.started && workflowFor(project).finish !== "batch") send(project, { polish: true });
  } catch (e) {
    die((e as Error).message);
  }
  const t = threadFor(project);
  markRead(t.id, t.messages.filter((m) => m.by === "director" && !m.read));
  const p = polishNow(t.id, project);
  // Past the cut, a note is made on this version with the finished-video tools; before it, the cut is redone.
  console.log(approved ? `APPROVED in chat: ${path.basename(project)}` : p.started ? `NOTE saved on ${path.basename(project)}; make the change on this version (pauses, drop, finish.py) and hand it over with --continues, no --stop` : `NOTE saved on ${path.basename(project)}; its video is a redo now`);
  printHandEdits(project);
} else if (cmd === "batch") {
  if (file === "--list") {
    const all = listBatches();
    console.log(all.length ? all.join("\n") : "No batches yet.");
    process.exit(0);
  }
  const id = file || die("batch <projectId> [--plan | --status] | batch --list");
  if (rest.includes("--plan")) console.log(planText(id));
  else if (rest.includes("--status")) console.log(statusText(id));
  else console.log(JSON.stringify(batchFor(id), null, 2));
} else if (cmd === "approve" || cmd === "notes") {
  // The director's answer given in chat, written as the proposal screen writes it; it counts as read already.
  const id = file || die(`${cmd} <projectId> …`);
  const notes = flags("note").map((x) => {
    const m = x.match(/^\s*(\d+)\s*:\s*(.+)$/s) ?? die(`--note "${x}": write it as "<n>: <note>"`);
    return { n: Number(m[1]), text: m[2] };
  });
  const text = flag("message") ?? "";
  let keep: number[] | undefined;
  if (cmd === "approve") {
    const which = rest[0] && !rest[0].startsWith("--") ? rest[0] : die("approve <projectId> all|1,2,3");
    keep = which === "all" ? batchFor(id).moments.map((m) => m.n) : which.split(",").map((x) => Number(x.trim()) || die(`${which}: numbers separated by commas, or all`));
  } else if (!text.trim() && !notes.length) die("notes needs --message or --note");
  try {
    answerMoments(id, { text, keep, notes }, "chat");
  } catch (e) {
    die((e as Error).message);
  }
  console.log(cmd === "approve" ? `APPROVED in chat: ${keep!.join(", ")}. Start build agents with: claim ${id} --agent <name>` : `NOTES saved for round ${batchFor(id).round}; propose the next round with: moments ${id} …`);
  console.log(statusText(id));
} else if (cmd === "claim") {
  const id = file || die("claim <projectId> --agent <name> [--moment <n>]");
  const agent = flag("agent")?.trim() || die("--agent <name> is required, so the status says who is on it");
  const asked = flag("moment");
  let n: number;
  try {
    n = await claimMoment(id, agent, asked == null ? undefined : Number(asked));
  } catch (e) {
    die((e as Error).message);
  }
  // All a build agent needs about its video, ref included untouched.
  const b = batchFor(id);
  const m = b.moments.find((x) => x.n === n!)!;
  const c = b.cuts.find((x) => x.n === n!)!;
  console.log(`CLAIMED ${n!}. ${m.title} for ${agent}. Hand it over with: cut <project.editor.json> --batch ${id} --moment ${n!}, or give it up with: fail ${id} --moment ${n!} --reason "…"`);
  if (m.why) console.log(`WHY: ${m.why}`);
  if (m.points?.length) console.log(`POINTS: ${m.points.join(" | ")}`);
  if (m.length) console.log(`LENGTH: ~${clock(m.length)}`);
  if (m.ref !== undefined) console.log(`REF: ${JSON.stringify(m.ref)}`);
  m.sources.forEach((s) => console.log(`SOURCE: ${s.file} ${s.from}–${s.to}`));
  if (c.project) console.log(`LAST CUT: ${c.project} (v${c.version})`);
  if (c.project) printHandEdits(c.project);
  const said = c.project ? threads().find((t) => t.projects.includes(c.project!))?.messages.filter((x) => x.by === "director" && x.project === c.project && !x.approved) : [];
  said?.forEach((x) => console.log(`NOTE ON v${c.version}: ${x.text}`));
} else if (cmd === "fail") {
  const id = file || die("fail <projectId> --moment <n> --reason \"…\"");
  try {
    await failMoment(id, Number(flag("moment")), flag("reason") ?? "");
  } catch (e) {
    die((e as Error).message);
  }
  console.log(statusText(id));
} else if (cmd === "wait" && file === "--batch") {
  const id = rest[0] || die("wait --batch <projectId>");
  workflowForProject(id);
  if (batchWaiting(id)) die("Another session is already waiting on this batch.");
  const beat = batchWaitFile(id);
  const stop = () => fs.rmSync(beat, { force: true });
  process.on("exit", stop);
  for (const s of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(s, () => process.exit(1));
  for (let n = 0; ; n++) {
    const said = unreadBatch(id);
    // Notes and approvals on the cuts arrive in each cut's own conversation.
    const cuts = loadBatch(id).cuts;
    const onCuts = threads()
      .filter((t) => t.projects.some((p) => cuts.some((c) => c.path === p)))
      .map((t) => {
        const all = unread(t.id);
        markRead(t.id, all.filter((m) => actedOn(t.id, m)));
        return { t, messages: all.filter((m) => !actedOn(t.id, m)) };
      })
      .filter((x) => x.messages.length);
    if (said.length || onCuts.length) {
      const b = batchFor(id);
      said.forEach((m) => printBatch(id, b, m));
      const one = unitFor(id).slice(0, -1);
      const batchFinish = workflowForProject(id).finish === "batch";
      let started = false;
      let passed: Stop | undefined;
      for (const { t, messages } of onCuts)
        for (const m of messages) {
          // A message on a cut or on one of its stops: either way the video is the cut its conversation holds.
          const c = b.cuts.find((x) => x.project && t.projects.includes(x.project));
          if (batchFinish && m.polish) {
            started = true;
            continue;
          }
          console.log(`${one.toUpperCase()} ${c?.n ?? "?"}${c ? ` (${c.title})` : ""}, in batch ${id}`);
          if (batchFinish && m.approved && m.stop) {
            printStopApproved(id, m.stop, c?.n);
            passed = m.stop;
          }
          else print(t.id, m);
          if (batchFinish && !m.approved && m.stop) console.log(`REDO: revise only ${one} ${c?.n ?? "?"}'s ${stopName(m.stop)} and hand it over with: hand-over <new project> --stop ${m.stop} --continues ${m.project} --parent ${t.handed.findLast((h) => h.path === m.project)?.parent}`);
          if (!m.approved && !m.polish && !m.stop && c?.project === m.project) {
            console.log(`REDO: claim ${id} --moment ${c.n} --agent <name>, cut ${one} ${c.n} again and hand it over with: cut <new project.editor.json> --batch ${id} --moment ${c.n}`);
            const ref = b.moments.find((x) => x.n === c.n)?.ref;
            if (ref !== undefined) console.log(`   ref: ${JSON.stringify(ref)}`);
          }
        }
      // Last, so it reads as what to do next once every note above is taken in.
      if (started) printStart(id, b);
      if (passed) printAllPassed(id, passed);
      markBatchRead(id, said);
      onCuts.forEach(({ t, messages }) => markRead(t.id, messages));
      break;
    }
    if (n % 2 === 0)
      try {
        fs.mkdirSync(path.dirname(beat), { recursive: true });
        fs.writeFileSync(beat, String(process.pid));
      } catch {
        // A full disk only costs the "listening" dot; keep waiting.
      }
    await new Promise((r) => setTimeout(r, 1000));
  }
} else if (cmd === "wait") {
  const { id } = threadFor(projectPath(file));
  if (someoneWaiting(id)) die("Another session is already waiting on this cut.");
  const beat = waitFile(id);
  const stop = () => fs.rmSync(beat, { force: true });
  process.on("exit", stop);
  for (const s of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(s, () => process.exit(1));
  for (let n = 0; ; n++) {
    const all = unread(id);
    markRead(id, all.filter((m) => actedOn(id, m)));
    const messages = all.filter((m) => !actedOn(id, m));
    if (messages.length) {
      messages.forEach((m) => print(id, m));
      markRead(id, messages);
      break;
    }
    if (n % 2 === 0)
      try {
        fs.writeFileSync(beat, String(process.pid));
      } catch {
        // A full disk only costs the "listening" dot; keep waiting.
      }
    await new Promise((r) => setTimeout(r, 1000));
  }
} else die("Usage: director hand-over <project> --message … [--continues <project>] [--stop <stop> --parent <project>] | director status [<project>] | director wait <project> | director polish <project> | director moments <projectId> --file <moments.json> --message … [--pack <dir>] | director cut <project> --batch <projectId> --moment <n> --message … | director wait --batch <projectId> | director batch <projectId> [--plan | --status] | director approve <projectId> all|1,2,3 | director notes <projectId> --message … [--note 'n: …'] | director claim <projectId> --agent <name> [--moment <n>] | director fail <projectId> --moment <n> --reason …");
