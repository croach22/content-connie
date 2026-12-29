// Projects, their clips and each clip's versions: a record in ~/.connie/projects.json that points at
// timelines wherever they are. Filing a timeline never moves, renames or writes the timeline itself.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { footageRootFor } from "./catalog";
import { allowed, config, grantFolder } from "./config";
import { approvedFiles, progressFor, threads, type Progress } from "./director";
import { loadBatch, projectProgress } from "./batch";
import { packProblem } from "./pack";
import { isWorkDir, workDir } from "./places";
import * as review from "./review";
import { readJson, withFileLock, writeJson } from "./settings";
import * as trends from "./trends";

// finished: delivered before this app kept a record of its steps (an older install's videos); shown as done.
type Version = { file: string; label: string; stages: string[]; polished?: boolean; finished?: boolean };
type Clip = { id: string; name: string; versions: Version[] };
// `pack`: the client pack folder a many-video project is made with; absent for a one-video project.
export type Project = { id: string; name: string; client: string | null; folders: string[]; inspiration: string | null; createdAt: string; clips: Clip[]; hidden: string[]; pack?: string };
export type Hints = { project?: string; clip?: string; client?: string; continues?: string; builtOn?: string; finished?: boolean; pack?: string };

export type VersionView = { file: string; open: string; steps: string[]; label: string; at: string | null; missing: boolean; export: string | null; approved: boolean; progress: Progress | null; redo?: boolean };
export type ClipView = { id: string; name: string; versions: VersionView[]; thumb: string | null; at: string | null };
// problem: why the project's pack can't be read; it then runs on the default steps.
export type ProjectView = Omit<Project, "clips" | "hidden"> & { clips: ClipView[]; hidden: string[]; at: string | null; problem: string | null };
export type Card = { id: string; kind: "project" | "episode" | "trend"; name: string; client: string | null; clips: number; thumb: string | null; at: string; missing: boolean; approved: boolean; href: string; progress?: Progress | null; problem?: string | null };

// Polish steps saved beside the cut they finish. A version opens at its furthest step, or once steps have been
// handed over (`polished`), at the latest one handed over.
const STAGES = ["reframe", "captions", "memes", "sounds"];
const EXT = ".editor.json";
// A step's file is <cut>-<step>, and a redo of it <cut>-<step>-2, -3…: the stop tools never write over a version.
const STEP_NOTE = /^(reframe|captions|memes|sounds)(?:-\d+)?$/;
const stepOf = (f: string) => path.basename(f).replace(/\.editor\.json$/, "").match(/-(reframe|captions|memes|sounds)(?:-\d+)?$/)?.[1] ?? null;
const base = (f: string) => path.basename(f).replace(/\.editor\.json$/, "");
const human = (s: string) => {
  const t = s.replace(/[-_]+/g, " ").trim();
  return t ? t[0].toUpperCase() + t.slice(1) : "Untitled";
};
const byStep = (a: string, b: string) => STAGES.indexOf(stepOf(a) ?? "") - STAGES.indexOf(stepOf(b) ?? "");
const newId = (name: string) => `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || "item"}-${crypto.randomBytes(3).toString("hex")}`;

// "<clip>.v3-note" and "<clip>-v3-note" are version 3 of <clip>; "<clip>-hooks" and a cut's "-LOCKED" record copy
// are working files, never versions.
export const parse = (file: string) => {
  const name = base(file);
  const hooks = name.match(/^(.+)[-.](?:hooks|LOCKED)$/);
  if (hooks) return { key: hooks[1], n: 0, label: "hooks", stageOf: null, working: true };
  const m = name.match(/^(.+?)([.-])v(\d+)(?:[-.](.+))?$/);
  if (!m) return { key: name, n: 0, label: "original", stageOf: null, working: false };
  const [, key, sep, n, note] = m;
  const cut = path.join(path.dirname(file), `${key}${sep}v${n}${EXT}`);
  const stageOf = note && STEP_NOTE.test(note) && fs.existsSync(cut) ? cut : null;
  return { key, n: Number(n), label: note && !stageOf ? `v${n} ${note.replace(/-/g, " ")}` : `v${n}`, stageOf, working: false };
};

const read = (): Project[] => readJson<{ projects: Project[] }>("projects", { projects: [] }).projects;
const write = (projects: Project[]) => writeJson("projects", { projects });
const change = <T>(fn: (all: Project[]) => T): T =>
  withFileLock("projects", () => {
    const all = read();
    const out = fn(all);
    write(all);
    return out;
  });

const holds = (v: Version, file: string) => v.file === file || v.stages.includes(file);
const locate = (all: Project[], file: string) => {
  for (const project of all) {
    for (const clip of project.clips) if (clip.versions.some((v) => holds(v, file))) return { project, clip };
    if (project.hidden.includes(file)) return { project, clip: null };
  }
  return null;
};
const sameCut = (clip: Clip, file: string, key: string) => clip.versions.some((v) => path.dirname(v.file) === path.dirname(file) && parse(v.file).key === key);
// Oldest first. A new version goes after the earlier ones of its own cut, so versions combined in by hand keep their place.
const insert = (c: Clip, v: Version) => {
  const { key, n } = parse(v.file);
  const mine = c.versions.map((x) => ({ x, ...parse(x.file) })).filter((x) => x.key === key);
  const later = mine.find((x) => x.n > n);
  c.versions.splice(later ? c.versions.indexOf(later.x) : c.versions.length, 0, v);
};

// A shoot folder called "Raw Footage" says nothing; its parent has the name.
const folderName = (dir: string): string => (/^(raw )?footage$|^raw$/i.test(path.basename(dir)) || isWorkDir(path.basename(dir)) ? folderName(path.dirname(dir)) : path.basename(dir));
const clientFor = (all: Project[], folder: string) => {
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(workDir(folder), "selects.json"), "utf8")).client;
    if (saved) return String(saved);
  } catch {}
  return all.find((p) => p.client && p.folders.some((f) => path.dirname(f) === path.dirname(folder)))?.client ?? null;
};

// Trend builds and review episodes keep their own records, so their timelines aren't filed twice.
const ownedElsewhere = (file: string) => [config().trendsDir, review.episodesRoot()].filter(Boolean).some((d) => file.startsWith(path.resolve(d) + path.sep));

const place = (all: Project[], file: string, hints: Hints) => {
  const known = locate(all, file);
  if (known) return known;
  const p = parse(file);
  const folder = footageRootFor(file);
  const prev = hints.continues ? locate(all, hints.continues) : null;
  const named = hints.project?.toLowerCase();
  // A project made by hand for this footage (its folder, or one around it) and still empty takes the first cut.
  const waiting = all.find((x) => x.clips.length === 0 && x.folders.some((f) => folder === f || folder.startsWith(f + path.sep)));
  let project = (named ? all.find((x) => x.id === hints.project || x.name.toLowerCase() === named) : null) ?? (named ? (waiting ?? null) : (prev?.project ?? all.find((x) => x.folders.includes(folder)) ?? waiting ?? null));
  if (!project) {
    const name = hints.project ?? human(folderName(folder));
    project = { id: newId(name), name, client: hints.client ?? clientFor(all, folder), folders: [folder], inspiration: null, createdAt: new Date().toISOString(), clips: [], hidden: [] };
    all.push(project);
  }
  if (!project.folders.includes(folder)) project.folders.push(folder);
  try {
    grantFolder(folder);
  } catch {
    // A cloud-synced folder stays closed; filing the version still goes ahead.
  }
  if (hints.client) project.client = hints.client;
  if (p.working) {
    project.hidden.push(file);
    return { project, clip: null };
  }
  let clip = (hints.clip ? project.clips.find((c) => c.name.toLowerCase() === hints.clip!.toLowerCase()) : (prev?.clip ?? project.clips.find((c) => sameCut(c, file, p.key)))) ?? null;
  if (!clip) {
    const name = hints.clip ?? human(p.key);
    clip = { id: newId(name), name, versions: [] };
    project.clips.push(clip);
  }
  const cut = p.stageOf ?? file;
  // Built on a version already here, or on its locked copy, which is never handed over itself.
  const under = hints.builtOn ? (clip.versions.find((v) => holds(v, hints.builtOn!) || (hints.continues && holds(v, hints.continues))) ?? null) : null;
  const version = under ?? clip.versions.find((v) => v.file === cut) ?? null;
  if (under) {
    if (!under.polished) under.stages.sort(byStep);
    under.polished = true;
  }
  if (version) version.stages.push(file);
  else {
    const { label } = parse(cut);
    // A later cut saved under a new name is told apart by that name.
    const renamed = clip.versions.length > 0 && !sameCut(clip, cut, p.key);
    insert(clip, { file: cut, label: renamed ? `${human(p.key)} ${label}`.replace(/ original$/, "") : label, stages: p.stageOf ? [file] : [] });
  }
  return { project, clip };
};

const timelinesIn = (dir: string) =>
  fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(EXT) && !f.startsWith(".")).map((f) => path.join(dir, f)).sort((a, b) => parse(a).n - parse(b).n || a.length - b.length || a.localeCompare(b)) : [];

// Files one timeline and the other versions of the same cut beside it. Unrelated timelines in the folder
// are left alone, so Claude's scratch work only reaches the home screen once it is opened or handed over.
export const fileTimeline = (file: string, hints: Hints = {}) => {
  if (ownedElsewhere(file)) return null;
  return change((all) => {
    const found = place(all, file, hints);
    // Set on a file already filed too, so filing again can mark an older install's videos.
    if (hints.pack) found.project.pack = hints.pack;
    if (hints.finished) found.clip?.versions.filter((v) => holds(v, file)).forEach((v) => (v.finished = true));
    const key = parse(file).key;
    if (found.clip) for (const f of timelinesIn(path.dirname(file))) if (parse(f).key === key && !locate(all, f)) place(all, f, { project: found.project.id, clip: parse(f).working ? undefined : found.clip.name });
    return { project: found.project.id, clip: found.clip?.id ?? null };
  });
};
export const fileFolder = (dir: string, hints: Hints = {}) => {
  const files = timelinesIn(dir).filter((f) => !ownedElsewhere(f));
  change((all) => files.forEach((f) => place(all, f, hints)));
  return files.length;
};

// A many-video project names the pack it is made with; its workflow comes from there.
export const setPack = (id: string, pack: string) =>
  change((all) => {
    const p = all.find((x) => x.id === id);
    if (!p) throw new Error(`No project ${id}`);
    p.pack = pack;
  });

export const createProject = (input: { name: string; client?: string | null; folder?: string | null }) => {
  const name = input.name.trim();
  if (!name) throw new Error("Give the project a name");
  if (input.folder) grantFolder(input.folder);
  return change((all) => {
    const p: Project = { id: newId(name), name, client: input.client?.trim() || null, folders: input.folder ? [input.folder] : [], inspiration: null, createdAt: new Date().toISOString(), clips: [], hidden: [] };
    all.push(p);
    return p.id;
  });
};

export type EditOp =
  | { op: "project"; id: string; name?: string; client?: string }
  | { op: "remove-project"; id: string }
  | { op: "clip-name"; id: string; clip: string; name: string }
  | { op: "clip-move"; id: string; clip: string; to: string }
  | { op: "clip-merge"; id: string; clip: string; into: string }
  | { op: "clip-hide"; id: string; clip: string }
  | { op: "version-split"; id: string; clip: string; file: string }
  | { op: "version-hide"; id: string; clip: string; file: string }
  | { op: "unhide"; id: string; file: string };

export const edit = (e: EditOp) =>
  change((all) => {
    const i = all.findIndex((p) => p.id === e.id);
    const project = all[i];
    if (!project) throw new Error("That project is gone");
    const clip = "clip" in e ? project.clips.find((c) => c.id === e.clip) : undefined;
    if ("clip" in e && !clip) throw new Error("That clip is gone");
    const drop = (c: Clip) => (project.clips = project.clips.filter((x) => x !== c));
    const take = (file: string) => {
      const v = clip!.versions.find((x) => x.file === file);
      if (!v) throw new Error("That version is gone");
      clip!.versions = clip!.versions.filter((x) => x !== v);
      if (!clip!.versions.length) drop(clip!);
      return v;
    };
    switch (e.op) {
      case "project":
        if (e.name?.trim()) project.name = e.name.trim();
        if (e.client !== undefined) project.client = e.client.trim() || null;
        break;
      case "remove-project":
        all.splice(i, 1);
        break;
      case "clip-name":
        if (e.name.trim()) clip!.name = e.name.trim();
        break;
      case "clip-move": {
        const to = all.find((p) => p.id === e.to);
        if (!to) throw new Error("That project is gone");
        if (to === project) break;
        drop(clip!);
        to.clips.push(clip!);
        for (const v of clip!.versions) if (!to.folders.includes(footageRootFor(v.file))) to.folders.push(footageRootFor(v.file));
        break;
      }
      case "clip-merge": {
        const into = project.clips.find((c) => c.id === e.into);
        if (!into || into === clip) throw new Error("Pick another clip");
        // A version from another cut keeps that cut's name, so two "v1"s can be told apart.
        into.versions.unshift(...clip!.versions.map((v) => ({ ...v, label: `${clip!.name} ${v.label}`.replace(/ original$/, "") })));
        drop(clip!);
        break;
      }
      case "clip-hide":
        project.hidden.push(...clip!.versions.flatMap((v) => [v.file, ...v.stages]));
        drop(clip!);
        break;
      case "version-split": {
        if (clip!.versions.length < 2) break;
        const v = take(e.file);
        const name = human(base(v.file));
        project.clips.push({ id: newId(name), name, versions: [{ ...v, label: parse(v.file).label }] });
        break;
      }
      case "version-hide": {
        const v = take(e.file);
        project.hidden.push(v.file, ...v.stages);
        break;
      }
      case "unhide":
        project.hidden = project.hidden.filter((f) => f !== e.file);
        if (parse(e.file).working) throw new Error("That is a working file, not a version");
        place(all, e.file, { project: project.id });
        break;
    }
  });

const mtime = async (f: string) => (await fs.promises.stat(f).catch(() => null))?.mtime.toISOString() ?? null;
const thumbOf = (f: string, at: string | null) => `/api/timeline/thumb?path=${encodeURIComponent(f)}&at=${encodeURIComponent(at ?? "")}`;

// The newest step any conversation knows about says where the version stands.
type Seen = { approved: Set<string>; threads: ReturnType<typeof threads> };
const seen = (): Seen => ({ approved: approvedFiles(), threads: threads() });
// A step handed over again (a second Graphics & sounds) starts a new round, listed as its own version, so the
// version label always names the file that is open. Rounds are views only; the saved version is unchanged.
const STEP_NAMES: Record<string, string> = { reframe: "Reframe", captions: "Captions", memes: "Graphics & sounds", sounds: "Sounds" };
const stageOf = stepOf;
const rounds = (steps: string[]) => {
  const out: string[][] = [[]];
  for (const f of steps) {
    const st = stageOf(f);
    if (st && out.at(-1)!.some((x) => stageOf(x) === st)) out.push([f]);
    else out.at(-1)!.push(f);
  }
  return out;
};
const viewVersion = async (v: Version, { approved, threads: all }: Seen): Promise<VersionView[]> =>
  Promise.all(
    rounds([v.file, ...(v.polished ? v.stages : [...v.stages].sort(byStep))]).map(async (steps, i) => {
      const times = await Promise.all(steps.map(mtime));
      const last = times.findLastIndex(Boolean);
      const open = steps[Math.max(0, last)];
      const mp4 = open.replace(/\.editor\.json$/, ".mp4");
      const talked = [...steps].reverse().map((s) => progressFor(s, all)).find(Boolean) ?? null;
      const progress = talked ?? (v.finished ? { step: "Done", waiting: null, approved: true } : null);
      const label = i === 0 ? v.label : `New ${[...new Set(steps.map((f) => STEP_NAMES[stageOf(f)!]))].join(", ")}`;
      return { file: steps[0], open, steps, label, at: times[last] ?? null, missing: last < 0, export: (await mtime(mp4)) ? mp4 : null, approved: steps.some((s) => approved.has(s)) || (!!v.finished && !talked), progress, ...(i > 0 && { redo: true }) };
    }),
  );
// A batch's video lists what Connie handed over for review, from its conversation: each cut is a version and the
// stops built on it are its steps. Other timelines filed beside it (tool outputs, older files) stay out of view.
const threadOf = (c: Clip, all: Seen["threads"], cuts: Set<string>) => all.find((x) => x.handed.some((h) => cuts.has(h.path)) && x.handed.some((h) => c.versions.some((v) => holds(v, h.path))));
const reviewed = (c: Clip, all: Seen["threads"], cuts: Set<string>): Version[] | null => {
  const t = threadOf(c, all, cuts);
  if (!t) return null;
  const out: Version[] = [];
  for (const h of [...t.handed].sort((a, b) => a.at.localeCompare(b.at))) {
    if (!h.stop) out.push({ file: h.path, label: `v${out.length + 1}`, stages: [], polished: true });
    else (out.find((v) => v.file === h.parent || v.stages.includes(h.parent ?? "")) ?? out.at(-1))?.stages.push(h.path);
  }
  return out.length ? out : null;
};
const viewClip = async (c: Clip, known: Seen, cuts?: Set<string>): Promise<ClipView> => {
  const shown = (cuts?.size && reviewed(c, known.threads, cuts)) || c.versions;
  const versions = (await Promise.all(shown.map((v) => viewVersion(v, known)))).flat().reverse();
  const at = versions.map((v) => v.at).filter(Boolean).sort().at(-1) ?? null;
  const here = versions.filter((v) => !v.missing);
  const pictured = here.find((v) => v.export) ?? here[0];
  return { id: c.id, name: c.name, versions, at, thumb: pictured ? thumbOf(pictured.open, pictured.at) : null };
};
const viewProject = async (p: Project, known: Seen): Promise<ProjectView> => {
  const cuts = new Set(loadBatch(p.id).cuts.map((x) => x.path));
  // One card per batch video: a stop filed apart from its cut (it lost its place in the record) joins its video.
  const first = new Map<string, Clip>();
  for (const c of p.clips) {
    const t = cuts.size ? threadOf(c, known.threads, cuts) : undefined;
    if (t && (!first.has(t.id) || t.handed.some((h) => !h.stop && c.versions.some((v) => holds(v, h.path))))) first.set(t.id, c);
  }
  const shown = p.clips.filter((c) => {
    const t = cuts.size ? threadOf(c, known.threads, cuts) : undefined;
    return !t || first.get(t.id) === c;
  });
  const clips = (await Promise.all(shown.map((c) => viewClip(c, known, cuts)))).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const bad = packProblem(p.pack, p.folders[0]);
  return { ...p, clips, at: clips.map((c) => c.at).filter(Boolean).sort().at(-1) ?? null, problem: bad && `Pack can't be read, so this project runs on the standard steps: ${bad}. Put the pack folder back, or ask Connie to point the project at it.` };
};

export const project = async (id: string) => {
  const p = read().find((x) => x.id === id);
  return p ? viewProject(p, seen()) : null;
};
// The project around an open timeline, for the editor's header.
export const around = async (file: string) => {
  const found = locate(read(), file);
  if (!found) return null;
  return { project: await viewProject(found.project, seen()), clip: found.clip?.id ?? null };
};

// Everything on the home screen. A source that can't be read leaves its cards out, never the whole screen.
export const cards = async (): Promise<Card[]> => {
  const known = seen();
  const views = await Promise.all(read().map((p) => viewProject(p, known)));
  const out: Card[] = views.map((p) => {
    const newest = [...p.clips].sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
    const only = p.clips.length === 1 ? p.clips[0].versions[0] : null;
    const all = p.clips.map((c) => c.versions[0]?.progress).filter(Boolean) as Progress[];
    // A many-video project always opens on its page, where its batch is reviewed.
    const batch = projectProgress(p.id, all);
    return {
      problem: p.problem,
      id: p.id, kind: "project", name: p.name, client: p.client, clips: p.clips.length, thumb: newest.find((c) => c.thumb)?.thumb ?? null, at: p.at ?? (p.clips.length ? "" : p.createdAt),
      missing: p.clips.length > 0 && p.clips.every((c) => c.versions.every((v) => v.missing)), approved: batch ? batch.approved : p.clips.length > 0 && p.clips.every((c) => c.versions[0].approved),
      href: only && !only.missing && !batch ? `/?project=${encodeURIComponent(only.open)}` : `/?p=${encodeURIComponent(p.id)}`,
      // A project waits on you if any of its videos does; otherwise on Connie if any is with her.
      progress: batch ?? (() => {
        return all.find((x) => x.waiting === "you") ?? all.find((x) => x.waiting === "connie") ?? all[0] ?? null;
      })(),
    };
  });
  const frame = (f: string | null | undefined) => (f ? `/api/thumb?path=${encodeURIComponent(f)}&t=2.00` : null);
  try {
    for (const e of review.listEpisodes()) {
      if (!e.registered || !allowed(e.dir)) continue;
      const { review: r } = review.load(e.dir);
      const clips = r.clips.filter((c) => c.versions.length);
      const at = clips.flatMap((c) => c.versions.map((v) => v.createdAt)).sort().at(-1) ?? "";
      out.push({ id: `episode:${r.episode}`, kind: "episode", name: r.title ?? `Episode ${Number(r.episode.replace(/\D/g, ""))}`, client: review.brand().name, clips: clips.length, thumb: frame(clips[0]?.versions.at(-1)?.render), at, missing: false, approved: false, href: `/?board=${encodeURIComponent(r.episode)}` });
    }
  } catch (e) {
    console.error("home episodes:", (e as Error).message);
  }
  try {
    if (allowed(config().trendsDir))
      for (const b of trends.listBuilds())
        out.push({ id: `trend:${b.id}`, kind: "trend", name: b.name, client: null, clips: 1, thumb: frame([...b.versions].reverse().find((v) => v.status === "ready")?.file), at: b.versions.at(-1)?.createdAt ?? b.createdAt, missing: false, approved: false, href: `/?trend=${encodeURIComponent(b.id)}` });
  } catch (e) {
    console.error("home trends:", (e as Error).message);
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
};

// Footage folders the projects use, for Assets.
// The project a footage folder already belongs to, so Home's chat reuses it instead of making a second one.
export const projectForFolder = (folder: string) => read().find((p) => p.folders.includes(folder))?.id ?? null;
export const projectFolders = () => read().flatMap((p) => p.folders.map((folder) => ({ folder, project: p.name, client: p.client }))).filter((f, i, all) => all.findIndex((x) => x.folder === f.folder) === i);
