// Installed client packs, read-only, for the Workflows, Brand and Sounds pages and the Library shelves: the folders Settings lists (a pack,
// or a folder of packs) plus any pack a project names. Looks resolve the way the tools do (pack.ts), so a page
// shows what a render would use. Nothing here writes to a pack; a pack that fails to read shows its error.
import fs from "node:fs";
import path from "node:path";
import { config } from "./config";
import { isPack, resolve, workflowOf } from "./pack";
import { readJson } from "./settings";

const TOOLS = path.resolve(import.meta.dirname, "..", "tools");
const AUDIO = new Set([".mp3", ".m4a", ".wav", ".aac", ".aif", ".aiff"]);
const PICTURE = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".mp4", ".mov"]);
type Obj = Record<string, unknown>;

const readJ = (f: string): Obj | null => {
  try {
    return JSON.parse(fs.readFileSync(f, "utf8")) as Obj;
  } catch {
    return null;
  }
};
const attempt = <T>(fn: () => T): { value?: T; error?: string } => {
  try {
    return { value: fn() };
  } catch (e) {
    return { error: (e as Error).message };
  }
};
const subdirs = (d: string) =>
  fs
    .readdirSync(d, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith("."))
    .map((e) => path.join(d, e.name));

type Proj = { id: string; name: string; pack?: string };
const projects = () => readJson<{ projects: Proj[] }>("projects", { projects: [] }).projects;

export const packDirs = (): string[] => {
  const listed = (config().packs ?? []).flatMap((d) => (!fs.existsSync(d) ? [] : isPack(d) ? [d] : subdirs(d).filter(isPack)));
  const named = projects()
    .map((p) => p.pack)
    .filter((p): p is string => !!p && isPack(p));
  return [...new Set([...listed, ...named])];
};

// The README's first paragraph after its heading: the pack owner's own summary.
const intro = (dir: string) => {
  const f = path.join(dir, "README.md");
  if (!fs.existsSync(f)) return null;
  const paras = fs
    .readFileSync(f, "utf8")
    .split(/\n\s*\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith("#"));
  return paras[0] ?? null;
};

type Sound = {
  file: string;
  name: string;
  group: string;
  role: string | null;
  tags: string[];
};
// Every audio file in the pack, named by the role cues.json gives it; the meme bank's clips with sound, by mood.
const soundsOf = (dir: string, cues: Obj | undefined): Sound[] => {
  const roles = new Map<string, string>();
  const music = cues?.music as Obj | null | undefined;
  if (music && typeof music.file === "string") roles.set(path.resolve(dir, music.file), "music bed");
  for (const [role, v] of Object.entries((cues?.sounds as Obj | null) ?? {})) if (v && typeof (v as Obj).file === "string") roles.set(path.resolve(dir, (v as Obj).file as string), role);
  const bankDir = typeof cues?.bank === "string" ? path.resolve(dir, cues.bank) : null;
  const out: Sound[] = [];
  const walk = (d: string, depth: number) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith(".")) continue;
      const f = path.join(d, e.name);
      if (e.isDirectory() && depth < 3 && f !== bankDir) walk(f, depth + 1);
      else if (e.isFile() && AUDIO.has(path.extname(e.name).toLowerCase()))
        out.push({
          file: f,
          name: path.parse(e.name).name,
          group: path.relative(dir, d) || "pack",
          role: roles.get(f) ?? null,
          tags: [],
        });
    }
  };
  walk(dir, 0);
  const bank = bankDir ? readJ(path.join(bankDir, "index.json")) : null;
  for (const it of (Array.isArray(bank) ? bank : []) as Obj[])
    if (it.has_audio && typeof it.file === "string")
      out.push({
        file: path.join(bankDir!, it.file),
        name: String(it.name ?? it.id),
        group: "meme bank",
        role: null,
        tags: (it.moods as string[]) ?? [],
      });
  return out;
};

// The pack's bank folders on the Library's shelves, sorted by what they hold; the logo's folder is Brand assets.
const shelvesOf = (dir: string, cues: Obj | undefined, logo: string | null) => {
  const out = { sfx: [] as string[], pictures: [] as string[], brand: [] as string[] };
  const bankDir = typeof cues?.bank === "string" ? path.resolve(dir, cues.bank) : null;
  if (!bankDir || !fs.existsSync(bankDir)) return out;
  const count = (d: string, depth = 0): { audio: number; pics: number } =>
    fs.readdirSync(d, { withFileTypes: true }).reduce(
      (n, e) => {
        if (e.name.startsWith(".")) return n;
        if (e.isDirectory()) {
          if (depth >= 2) return n;
          const m = count(path.join(d, e.name), depth + 1);
          return { audio: n.audio + m.audio, pics: n.pics + m.pics };
        }
        const x = path.extname(e.name).toLowerCase();
        return { audio: n.audio + (AUDIO.has(x) ? 1 : 0), pics: n.pics + (PICTURE.has(x) ? 1 : 0) };
      },
      { audio: 0, pics: 0 },
    );
  for (const sub of subdirs(bankDir)) {
    if (logo && path.dirname(logo) === sub) out.brand.push(sub);
    else {
      const n = count(sub);
      if (n.audio > n.pics) out.sfx.push(sub);
      else if (n.pics > 0) out.pictures.push(sub);
    }
  }
  return out;
};

// Image files directly in a folder, for the Brand page's logos and badges grid.
const images = (d: string | null) =>
  d && fs.existsSync(d)
    ? fs
        .readdirSync(d)
        .filter((n) => !n.startsWith(".") && [".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"].includes(path.extname(n).toLowerCase()))
        .sort()
        .map((n) => path.join(d, n))
    : [];

// The pack's brand guide; its Brand-page caption card may name a still inside the pack, returned as a full path.
const brandOf = (dir: string, file: string) => {
  const g = readJ(path.join(dir, file));
  const card = g?.captions as Obj | undefined;
  if (card && typeof card.still === "string") {
    const f = path.resolve(dir, card.still);
    card.still = f.startsWith(path.resolve(dir) + path.sep) && fs.existsSync(f) ? f : null;
  }
  return g;
};
export const packInfo = (dir: string) => {
  const meta = readJ(path.join(dir, "pack.json")) ?? {};
  const captions = attempt(() => resolve(path.join(TOOLS, "graphics", "captions.settings.json"), "captions", dir));
  const cues = attempt(() => resolve(path.join(TOOLS, "graphics", "cues.settings.json"), "cues", dir));
  const ownCues = readJ(path.join(dir, "look", "cues.json"));
  const logo = cues.value?.logo as Obj | string | null | undefined;
  const logoFile = typeof logo === "string" ? logo : typeof logo?.file === "string" ? logo.file : null;
  const logoPath = logoFile ? ([cues.value?.bank, "."].map((b) => path.resolve(dir, typeof b === "string" ? b : ".", logoFile)).find((f) => fs.existsSync(f)) ?? null) : null;
  return {
    dir,
    id: String(meta.pack ?? path.basename(dir)),
    client: typeof meta.client === "string" ? meta.client : null,
    name: typeof meta.name === "string" ? meta.name : null, // the short name pages show; client is the long one
    about: typeof meta.about === "string" ? meta.about : null,
    intro: intro(dir),
    workflow: {
      ...attempt(() => workflowOf(dir)),
      own: fs.existsSync(path.join(dir, "look", "workflow.json")),
    },
    captions,
    accent: typeof ownCues?.accent === "string" ? ownCues.accent : null, // the pack's own; the tools' default is no brand colour
    logo: logoPath, // where the graphics pass reads it from: the bank, else the pack
    shelves: attempt(() => shelvesOf(dir, cues.value, logoPath)).value ?? { sfx: [], pictures: [], brand: [] },
    // The logo's folder, then the round badges the graphics pass draws from the bank's badges folder.
    logos: images(logoPath && path.dirname(logoPath)),
    badges: images(typeof cues.value?.bank === "string" ? path.resolve(dir, cues.value.bank, "badges") : null),
    cuesError: cues.error ?? null,
    tagline: typeof meta.tagline === "string" ? meta.tagline : null, // the Brand page header's one line
    brand: typeof meta.brand === "string" ? brandOf(dir, meta.brand) : null,
    sounds: soundsOf(dir, cues.value),
    projects: projects()
      .filter((p) => p.pack === dir)
      .map((p) => ({ id: p.id, name: p.name })),
  };
};

export const packs = () => packDirs().map(packInfo);

// What a project with no pack gets: the tools' own workflow and caption look, for Workflows and Brand.
export const standard = () => ({
  workflow: attempt(() => workflowOf(null)),
  captions: attempt(() => resolve(path.join(TOOLS, "graphics", "captions.settings.json"), "captions", null)),
});
