// A client pack's settings, resolved as the skill's look.py does: core default, then <pack>/look/<tool>.json,
// then <footage>/edit/look/<tool>.json, each writing only what differs. A pack is a folder holding pack.json;
// a project names its pack in projects.json. Unknown keys and wrong types are refused, so a typo can't fall back.
import fs from "node:fs";
import path from "node:path";
import { STOP_DEFS, type StopDef } from "./polish";
import { USER_DIR, readJson } from "./settings";

type Settings = Record<string, unknown>;
const isObj = (v: unknown): v is Settings => !!v && typeof v === "object" && !Array.isArray(v);
const kind = (v: unknown) => (Array.isArray(v) ? "list" : v === null ? "null" : typeof v);

const merge = (base: Settings, over: Settings, where: string): Settings => {
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) {
    if (k.startsWith("_")) continue;
    if (!(k in base)) throw new Error(`${where}: unknown setting "${k}" (known: ${Object.keys(base).filter((x) => !x.startsWith("_")).join(", ")})`);
    const b = base[k];
    if (v === null) out[k] = null;
    else if (isObj(b) && !b._open) {
      if (!isObj(v)) throw new Error(`${where}: "${k}" must be an object`);
      out[k] = merge(b, v, `${where}.${k}`);
    } else if (b !== null && kind(v) !== kind(b)) throw new Error(`${where}: "${k}" must be ${kind(b)}, got ${kind(v)}`);
    else out[k] = v;
  }
  return out;
};
const strip = (s: Settings): Settings => Object.fromEntries(Object.entries(s).filter(([k]) => !k.startsWith("_")).map(([k, v]) => [k, isObj(v) ? strip(v) : v]));

export const isPack = (dir: string) => fs.existsSync(path.join(dir, "pack.json"));
// Keys packs once set that are now the app's own (review, builders): an old pack still loads, without them.
const RETIRED: Record<string, string[]> = { workflow: ["review", "builders"] };
export const resolve = (defaults: string, tool: string, pack?: string | null, footage?: string | null): Settings => {
  let s = JSON.parse(fs.readFileSync(defaults, "utf8")) as Settings;
  const layers = [pack && path.join(pack, "look", `${tool}.json`), footage && path.join(footage, "edit", "look", `${tool}.json`)].filter(Boolean) as string[];
  for (const f of layers) {
    if (!fs.existsSync(f)) continue;
    const over = JSON.parse(fs.readFileSync(f, "utf8")) as Settings;
    for (const k of RETIRED[tool] ?? []) delete over[k];
    s = merge(s, over, f);
  }
  return strip(s);
};

export type Unit = "moments" | "scripts" | "videos";
// The Workflows page's own words and filmstrip for a pack; the steps here are shown, never run (`stops` runs).
export type PageStep = { name: string; line: string; approver: string; still: string | null; sound: boolean };
export type WorkflowPage = { for: string | null; shape: string | null; approvers: Record<string, string>; steps: PageStep[] | null; wave: string | null };
export type Workflow = WorkflowPage & { name: string | null; from: string | null; to: string | null; videos: "one" | "many"; batch: ("moments" | "cuts")[]; unit: Unit; kinds: Unit[]; stops: readonly StopDef[]; finish: "each" | "batch" };
// What Connie calls the batch she decided on, and the unit each one is made of.
export const KINDS = { podcast: "moments", "film-day": "scripts", selects: "videos" } as const satisfies Record<string, Unit>;
export const BATCH_DIR = path.join(USER_DIR, "director", "batch");
const WORKFLOW = path.resolve(import.meta.dirname, "workflow.settings.json");
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], where: string): T => {
  if (!allowed.includes(v as T)) throw new Error(`${where}: "${String(v)}" is not one of ${allowed.join(", ")}`);
  return v as T;
};

// The project holding a timeline, by its record in projects.json (filing.ts owns that file; this only reads it).
type Entry = { id: string; pack?: string; folders: string[]; clips: { versions: { file: string; stages: string[]; finished?: boolean }[] }[] };
const entryOf = (file: string) => readJson<{ projects: Entry[] }>("projects", { projects: [] }).projects.find((p) => p.clips.some((c) => c.versions.some((v) => v.file === file || v.stages.includes(file))));

export const workflowOf = (pack?: string | null, footage?: string | null): Workflow => {
  if (pack && !isPack(pack)) throw new Error(`${pack}: no pack.json there`);
  const s = resolve(WORKFLOW, "workflow", pack, footage);
  const where = pack ? path.join(pack, "look", "workflow.json") : "workflow";
  const videos = oneOf(s.videos, ["one", "many"] as const, `${where} videos`);
  const batch = (s.batch as unknown[]).map((b) => oneOf(b, ["moments", "cuts"] as const, `${where} batch`));
  const stops = (s.stops as unknown[]).map((id) => STOP_DEFS.find((d) => d.id === oneOf(id, STOP_DEFS.map((d) => d.id), `${where} stops`))!);
  if (videos === "one" && batch.length) throw new Error(`${where}: batch stops need videos: many`);
  if (batch.includes("cuts") && batch[0] !== "moments") throw new Error(`${where}: cuts are cut from moments, so batch starts with moments`);
  if (!stops.length) throw new Error(`${where}: stops is empty`);
  const units = ["moments", "scripts", "videos"] as const;
  const kinds = (s.kinds as unknown[]).map((k) => oneOf(k, units, `${where} kinds`));
  const words = (k: string) => (s[k] === null ? null : typeof s[k] === "string" && (s[k] as string).trim() ? (s[k] as string).trim() : (() => { throw new Error(`${where} ${k}: words, or null`); })());
  const inPack = (v: unknown, k: string) => {
    if (v === null || v === undefined) return null;
    if (typeof v !== "string" || !pack) throw new Error(`${where} ${k}: a picture inside the pack, or null`);
    const f = path.resolve(pack, v);
    if (!f.startsWith(path.resolve(pack) + path.sep) || !fs.existsSync(f)) throw new Error(`${where} ${k}: no ${v} inside the pack`);
    return f;
  };
  const shape = words("shape");
  if (shape && !/^\d+:\d+$/.test(shape)) throw new Error(`${where} shape: "${shape}" is not like 9:16`);
  const approvers = (s.approvers ?? {}) as Record<string, unknown>;
  if (!isObj(approvers) || Object.values(approvers).some((c) => typeof c !== "string" || !/^#[0-9a-f]{3,8}$/i.test(c))) throw new Error(`${where} approvers: names to colours like "#C2410C"`);
  if (s.steps !== null && !Array.isArray(s.steps)) throw new Error(`${where} steps: a list, or null`);
  const steps = (s.steps as unknown[] | null)?.map((x, i) => {
    const st = x as Settings;
    const w = `${where} steps[${i}]`;
    for (const k of ["name", "line", "approver"]) if (typeof st?.[k] !== "string" || !(st[k] as string).trim()) throw new Error(`${w}: ${k} is missing`);
    return { name: st.name as string, line: st.line as string, approver: st.approver as string, still: inPack(st.still, `${w} still`), sound: st.sound === true };
  }) ?? null;
  return { for: words("for"), shape, approvers: approvers as Record<string, string>, steps, wave: inPack(s.wave, "wave"), name: words("name"), from: words("from"), to: words("to"), videos, batch, unit: oneOf(s.unit, units, `${where} unit`), kinds, stops, finish: oneOf(s.finish, ["each", "batch"] as const, `${where} finish`) };
};
// Connie can decide a project holds several videos without a pack saying so: once she proposes a batch, its log
// makes the project a many-video one. Without a log it reads as its pack (or the defaults) say, except a project that
// already holds videos (handed over one at a time, or an older install's), which stays one video each, in its pack's look.
const asBatch = (p: Entry | undefined, wf: Workflow): Workflow => {
  const logged = !!p && fs.existsSync(path.join(BATCH_DIR, `${p.id}.jsonl`));
  if (wf.videos === "one" && logged) return { ...wf, videos: "many", batch: ["moments", "cuts"] };
  if (wf.videos === "many" && !logged && p?.clips.length) return { ...wf, videos: "one", batch: [] };
  return wf;
};
// A pack that can't be read (moved, renamed, a bad setting) never stops Home or the server: its project runs on the
// default steps, and packProblem names why for its card and page.
const safely = (pack?: string | null, footage?: string | null): Workflow => {
  try {
    return workflowOf(pack, footage);
  } catch {
    try {
      return workflowOf(null, footage);
    } catch {
      return workflowOf(null, null);
    }
  }
};
export const packProblem = (pack?: string | null, footage?: string | null): string | null => {
  try {
    workflowOf(pack, footage);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
};
export const packFor = (file: string) => entryOf(file)?.pack ?? null;
// A video filed as finished (an older install's delivered videos, server/filing.ts).
export const finishedFile = (file: string) =>
  !!entryOf(file)?.clips.some((c) => c.versions.some((v) => v.finished && (v.file === file || v.stages.includes(file))));
export const workflowFor = (file: string): Workflow => {
  const p = entryOf(file);
  return asBatch(p, safely(p?.pack, p?.folders[0]));
};
export const packProblemFor = (fileOrId: string) => {
  const p = entryOf(fileOrId) ?? readJson<{ projects: Entry[] }>("projects", { projects: [] }).projects.find((x) => x.id === fileOrId);
  return p ? packProblem(p.pack, p.folders[0]) : null;
};
export const workflowForProject = (id: string): Workflow => {
  const p = readJson<{ projects: Entry[] }>("projects", { projects: [] }).projects.find((x) => x.id === id);
  if (!p) throw new Error(`No project ${id}`);
  return asBatch(p, safely(p.pack, p.folders[0]));
};
