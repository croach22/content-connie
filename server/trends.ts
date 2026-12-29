// Trends: template catalog (templates/catalog.json), builds and their rendered versions.
// A build is a folder in the Trends folder with a build.json Claude can edit like a project file;
// renders run the template's Python script through the one job queue.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { libraryFolders } from "./catalog";
import { config, python } from "./config";
import { importDraft, type Draft } from "./import-draft";
import { MEDIA_EXT, enqueue, jobState, probe } from "./media";
import { serializeProject } from "../src/local/project-format";

const ROOT = path.resolve(import.meta.dirname, "..");
const TEMPLATES = path.join(ROOT, "templates");

export type Field = { flag: string; label: string; type: "text" | "number" | "choice"; default: string | number; choices?: string[]; min?: number; max?: number; step?: number; maxLength?: number };
export type Template = {
  id: string; name: string; script: string; aspect: string; accepts: ("photo" | "video")[]; min: number; max?: number; most?: number; best: string; blurb: string;
  credit: { handle: string; url: string }; song: string; fields: Field[]; editable?: boolean; subject?: boolean;
};
export type Version = { id: string; file: string; createdAt: string; status: "rendering" | "ready" | "failed"; error?: string; options: Record<string, string | number>; media: string[]; timeline?: string };
export type Note = { id: string; versionId: string; at: number; text: string; createdAt: string; resolved: boolean };
export type Build = {
  version: 1; id: string; name: string; template: string; createdAt: string;
  media: string[]; subject: string | null; song: string | null; songStart: number;
  options: Record<string, string | number>; versions: Version[]; notes: Note[];
};

const PHOTO = new Set([".jpg", ".jpeg", ".png", ".webp", ".heic"]);
const VIDEO = new Set([".mp4", ".mov", ".m4v"]);
const AUDIO = new Set([".m4a", ".mp3", ".wav", ".aac", ".flac"]);
const kindOf = (p: string): "photo" | "video" | null => (PHOTO.has(path.extname(p).toLowerCase()) ? "photo" : VIDEO.has(path.extname(p).toLowerCase()) ? "video" : null);

export const templates = (): Template[] => JSON.parse(fs.readFileSync(path.join(TEMPLATES, "catalog.json"), "utf8"));
const template = (id: string) => {
  const t = templates().find((x) => x.id === id);
  if (!t) throw new Error(`No template called ${id}`);
  return t;
};

const dir = () => config().trendsDir;
const refsDir = () => path.join(dir(), "References");
const buildDir = (id: string) => {
  if (!/^[\w-]+$/.test(id)) throw new Error("Bad build id");
  return path.join(dir(), id);
};
const buildFile = (id: string) => path.join(buildDir(id), "build.json");

// A reference is the creator's original, saved by the user as References/<template>.mp4. Never shipped with the app.
export const refFor = (id: string) => {
  const f = path.join(refsDir(), `${id}.mp4`);
  return fs.existsSync(f) ? f : null;
};
export const setRef = (id: string, file: string) => {
  template(id);
  if (kindOf(file) !== "video" || !fs.existsSync(file)) throw new Error("Pick a video file");
  fs.mkdirSync(refsDir(), { recursive: true });
  fs.copyFileSync(file, path.join(refsDir(), `${id}.mp4`));
  return refFor(id);
};

export const readBuild = (id: string): Build => JSON.parse(fs.readFileSync(buildFile(id), "utf8"));
const writeBuild = (b: Build) => {
  const f = buildFile(b.id);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(b, null, 2) + "\n");
  fs.renameSync(`${f}.tmp`, f);
  return b;
};
// Re-reads before every change so a render finishing and a note being added don't overwrite each other.
const change = (id: string, fn: (b: Build) => void) => {
  const b = readBuild(id);
  fn(b);
  return writeBuild(b);
};

const versionState = (b: Build, v: Version): Version =>
  v.status === "rendering" && !jobState(`trend:${b.id}:${v.id}`) ? { ...v, status: "failed", error: v.error ?? "The render stopped before it finished." } : v;
const withState = (b: Build): Build => ({ ...b, versions: b.versions.map((v) => versionState(b, v)) });

export const listBuilds = () =>
  fs.existsSync(dir())
    ? fs
        .readdirSync(dir())
        .filter((n) => fs.existsSync(path.join(dir(), n, "build.json")))
        .map((n) => withState(readBuild(n)))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    : [];

export const overview = () => ({
  dir: dir(),
  templates: templates().map((t) => ({ ...t, ref: refFor(t.id) })),
  builds: listBuilds().map((b) => ({ id: b.id, name: b.name, template: b.template, createdAt: b.createdAt, versions: b.versions.length, openNotes: b.notes.filter((n) => !n.resolved).length, latest: [...b.versions].reverse().find((v) => v.status === "ready")?.file ?? null, rendering: b.versions.some((v) => v.status === "rendering") })),
});

// Media files in a folder, and with depth its sub-folders too (B-roll favorites keep their clips a level or two down).
const mediaIn = (folder: string, depth = 0): string[] =>
  fs
    .readdirSync(folder, { withFileTypes: true })
    .filter((e) => !e.name.startsWith("."))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    .flatMap((e) => (e.isDirectory() ? (depth > 0 ? mediaIn(path.join(folder, e.name), depth - 1) : []) : MEDIA_EXT.has(path.extname(e.name).toLowerCase()) || PHOTO.has(path.extname(e.name).toLowerCase()) ? [path.join(folder, e.name)] : []));

// What folders hold for a template, so the Make step can say "8 photos, 3 clips" before anything is made.
// `uses` is how many a build takes: the template's maximum, or for favorites the top of its "best with" range.
const scanFiles = (files: string[], t: Template, favorites: boolean) => {
  const all = files.map((p) => ({ path: p, kind: kindOf(p) })).filter((f) => f.kind);
  const usable = all.filter((f) => t.accepts.includes(f.kind!)).map((f) => f.path);
  const cap = t.max ?? (favorites ? t.most : undefined);
  return { photos: all.filter((f) => f.kind === "photo").length, videos: all.filter((f) => f.kind === "video").length, usable, uses: Math.min(usable.length, cap ?? usable.length), audio: files.filter((p) => AUDIO.has(path.extname(p).toLowerCase())), min: t.min, max: t.max ?? null };
};
export const scanFolder = (folder: string, templateId: string) => scanFiles(mediaIn(folder), template(templateId), false);
export const scanFavorites = (templateId: string) => {
  const folders = libraryFolders().filter((f) => fs.existsSync(f));
  return { folders, ...scanFiles(folders.flatMap((f) => mediaIn(f, 2)), template(templateId), true) };
};
// n files spread evenly across the list, so a big favorites folder gives a mix rather than its first few clips.
const spread = (list: string[], n: number) => (n >= list.length ? list : Array.from({ length: n }, (_, i) => list[Math.floor((i * list.length) / n)]));

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "trend";

export const createBuild = (input: { template: string; name: string; folder?: string; favorites?: boolean; song?: string | null }) => {
  const t = template(input.template);
  if (!input.favorites && !input.folder) throw new Error("Pick a folder or your B-roll favorites");
  const scan = input.favorites ? scanFavorites(t.id) : scanFolder(input.folder!, t.id);
  if (scan.usable.length < t.min) throw new Error(`${t.name} needs at least ${t.min} ${t.accepts.join(" or ")} files; ${input.favorites ? "your favorites have" : "this folder has"} ${scan.usable.length}.`);
  let id = slug(input.name);
  for (let n = 2; fs.existsSync(buildDir(id)); n++) id = `${slug(input.name)}-${n}`;
  const media = input.favorites ? spread(scan.usable, scan.uses) : t.max ? scan.usable.slice(0, t.max) : scan.usable;
  return writeBuild({
    version: 1, id, name: input.name.trim() || t.name, template: t.id, createdAt: new Date().toISOString(),
    media: t.subject ? media.slice(1) : media, subject: t.subject ? media[0] : null,
    song: input.song || null, songStart: 0,
    options: Object.fromEntries(t.fields.map((f) => [f.flag, f.default])),
    versions: [], notes: [],
  });
};

export const updateBuild = (id: string, patch: Partial<Pick<Build, "name" | "media" | "subject" | "song" | "songStart" | "options">>) =>
  withState(change(id, (b) => Object.assign(b, patch)));

// Templates run in the venv setup.sh makes; the older skill's own env works too.
const templatePython = () => {
  const own = path.join(ROOT, ".venv/bin/python");
  const skill = path.join(process.env.HOME ?? "", ".year-in-pictures/venv/bin/python");
  return fs.existsSync(own) ? own : fs.existsSync(skill) ? skill : python();
};

const args = (b: Build, t: Template, out: string) => [
  path.join(TEMPLATES, "year-in-pictures", t.script),
  "--media", ...b.media,
  ...(t.subject && b.subject ? ["--subject", b.subject] : []),
  "--out", out,
  ...(b.song ? ["--song", b.song, "--song-start", String(b.songStart)] : []),
  ...t.fields.flatMap((f) => (b.options[f.flag] === undefined || b.options[f.flag] === "" ? [] : [f.flag, String(b.options[f.flag])])),
];

const runScript = (argv: string[]) =>
  new Promise<string>((resolve, reject) => {
    const child = spawn("nice", ["-n", "19", templatePython(), ...argv], { env: { ...process.env, OMP_NUM_THREADS: "2", OPENCV_FOR_THREADS_NUM: "2" }, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err = (err + d).slice(-2000)));
    child.on("error", (e) => reject(new Error(`Couldn't start Python (${e.message}). Run setup.sh.`)));
    child.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(err.trim().split("\n").pop() || `Template exited ${code}`))));
  });

export const render = (id: string) => {
  const b = readBuild(id);
  const t = template(b.template);
  const vid = `v${String(b.versions.length + 1).padStart(2, "0")}`;
  const file = path.join(buildDir(id), `${id}-${vid}.mp4`);
  change(id, (x) => x.versions.push({ id: vid, file, createdAt: new Date().toISOString(), status: "rendering", options: { ...b.options }, media: [...b.media] }));
  void enqueue(`trend:${id}:${vid}`, 8, async () => {
    try {
      await runScript(args(b, t, file));
      change(id, (x) => (x.versions.find((v) => v.id === vid)!.status = "ready"));
    } catch (e) {
      change(id, (x) => Object.assign(x.versions.find((v) => v.id === vid)!, { status: "failed", error: (e as Error).message }));
    }
  }).catch(() => {});
  return withState(readBuild(id));
};

export const addNote = (id: string, n: { versionId: string; at: number; text: string }) => {
  if (!n.text?.trim()) throw new Error("Empty note");
  return withState(change(id, (b) => b.notes.push({ id: `n${Date.now().toString(36)}`, versionId: n.versionId, at: Math.max(0, +n.at || 0), text: n.text.trim(), createdAt: new Date().toISOString(), resolved: false })));
};
export const resolveNote = (id: string, noteId: string, resolved: boolean) =>
  withState(change(id, (b) => {
    const n = b.notes.find((x) => x.id === noteId);
    if (n) n.resolved = resolved;
  }));

// Editable templates: the script's own plan (same beat detection as the render) becomes a draft of plain cuts,
// then a project file. Moves the editor can't draw yet (photo push-ins) are left out.
const GRADES: Record<string, { contrast: number; saturation: number; brightness: number }> = {
  warm: { contrast: 1.08, saturation: 1.12, brightness: 1.02 },
  teal: { contrast: 1.1, saturation: 0.92, brightness: 0.98 },
};
const SIZES: Record<string, [number, number]> = { "9:16": [1080, 1920], "16:9": [1920, 1080], "4:3": [1440, 1080], "1:1": [1080, 1080], "4:5": [1080, 1350] };

export const toTimeline = async (id: string) => {
  const b = readBuild(id);
  const t = template(b.template);
  if (!t.editable) throw new Error(`${t.name} can't be opened as a timeline yet.`);
  const plan = JSON.parse(await runScript([...args(b, t, path.join(buildDir(id), "plan.mp4")), "--plan-only"]));
  const [W, H] = SIZES[t.aspect];
  const total: number = plan.total_seconds;
  const byName = new Map(b.media.map((m) => [path.basename(m), m]));
  const sources: Draft["sources"] = {};
  const key = (file: string) => {
    const k = path.basename(file, path.extname(file)).replace(/\W+/g, "_");
    sources[k] = { path: file };
    return k;
  };
  const picture = String(b.options["--picture"] ?? "full");
  const pictureH = picture === "16:9" ? (W * 9) / 16 : picture === "4:3" ? (W * 3) / 4 : H;
  const clips: Draft["tracks"][number]["clips"] = [];
  const cuts: { at: number; file: string }[] =
    t.id === "crosscut" ? plan.cuts.map(([at, name]: [number, string]) => ({ at, file: byName.get(name)! })) : plan.shots.map((s: { at: number; media: string }) => ({ at: s.at, file: byName.get(s.media)! }));
  for (const [i, c] of cuts.entries()) {
    const end = cuts[i + 1]?.at ?? total;
    const info = await probe(c.file);
    // Cross-cut keeps every clip on one clock, so a return is further along; a montage starts each shot at its top.
    const start = t.id === "crosscut" ? c.at : 0;
    // The draft importer cover-fits the frame; a zoom below 1 makes it cover the letterboxed picture instead.
    const cover = Math.max(W / info.width, H / info.height);
    const zoom = t.id === "crosscut" ? Math.max(W / info.width, pictureH / info.height) / cover : 1;
    clips.push({ source: key(c.file), in: start, out: start + (end - c.at), at: c.at, zoom, volume: b.song ? 0 : 1, ...(GRADES[String(b.options["--grade"])] ? { grade: GRADES[String(b.options["--grade"])] } : {}) });
  }
  const tracks: Draft["tracks"] = [{ name: "V1 Cuts", kind: "video", clips }];
  if (b.song) tracks.push({ name: "A1 Song", kind: "audio", clips: [{ source: key(b.song), in: b.songStart, out: b.songStart + total, at: 0 }] });
  const { project } = await importDraft({ name: b.name, fps: 30, width: W, height: H, sources, tracks });
  // Crop each cut to the letterboxed picture, as the render does, instead of showing the whole source.
  if (t.id === "crosscut" && picture !== "full") {
    for (const it of Object.values(project.state.items)) {
      if (it.type !== "video") continue;
      it.cropTop = it.cropBottom = Math.max(0, (it.height - pictureH) / 2 / it.height);
      it.cropLeft = it.cropRight = Math.max(0, (it.width - W) / 2 / it.width);
    }
  }
  const out = path.join(buildDir(id), `${id}.editor.json`);
  fs.writeFileSync(out, serializeProject(project));
  return out;
};
