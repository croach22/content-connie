// Everything machine-specific, kept in ~/.connie/config.json so the repo runs on any Mac.
// allowed() is the gate every route that takes a path goes through: inside a listed folder,
// no hidden segments, symlinks resolved first.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readJson, writeJson, USER_DIR } from "./settings";

export type Config = {
  roots: string[]; // folders the app may read and write
  packs: string[]; // client packs, or folders of packs, the Workflows, Brand and Sounds pages read
  reviewRoot: string | null; // folder of epNN episodes for Review
  musicDir: string | null; // music beds Review timelines look up by filename; the Library's Music shelf
  sfxDir: string | null; // Library shelves: sound effects, pictures & memes, brand assets
  picturesDir: string | null;
  brandDir: string | null;
  ledgerDir: string | null; // B-roll ledgers (*.json) the Library searches
  python: string | null; // interpreter with Pillow, for selects contact sheets
  builders: number; // how many of a batch's videos Connie's build agents cut at once
  trendsDir: string; // where trend builds and their versions are kept
  reviewBrand: { name: string; initials: string; show: string }; // white-label name on the client review page
};

const HOME = os.homedir();
const APP_ROOT = path.resolve(import.meta.dirname, "..");

const defaults = (): Config => ({
  roots: ["Movies", "Desktop", "Documents", "Downloads", "Pictures"].map((d) => path.join(HOME, d)).filter((d) => fs.existsSync(d)),
  packs: [],
  reviewRoot: null,
  musicDir: null,
  sfxDir: null,
  picturesDir: null,
  brandDir: null,
  ledgerDir: null,
  python: null,
  builders: 2,
  trendsDir: path.join(HOME, "Movies", "Connie Trends"),
  reviewBrand: { name: "Review", initials: "R", show: "Clips" },
});

const clean = (p: string) => path.resolve(p.replace(/^~(?=\/|$)/, HOME));

let cached: { at: number; value: Config } | null = null;
export const config = (): Config => {
  if (cached && Date.now() - cached.at < 2000) return cached.value;
  const saved = readJson<Partial<Config>>("config", {});
  const value = { ...defaults(), ...saved };
  cached = { at: Date.now(), value };
  return value;
};

export const saveConfig = (patch: Partial<Config>): Config => {
  const before = config();
  const added = [...(patch.roots ?? []).filter((r) => !before.roots.includes(r)), ...(patch.packs ?? []).filter((r) => !(before.packs ?? []).includes(r))];
  if (added.some(cloudSynced)) throw new Error(CLOUD);
  const next = { ...before, ...patch };
  next.roots = [...new Set(next.roots.map(clean))];
  next.packs = [...new Set((next.packs ?? []).map(clean))];
  for (const k of ["reviewRoot", "musicDir", "sfxDir", "picturesDir", "brandDir", "ledgerDir", "python"] as const) next[k] = next[k] ? clean(next[k]!) : null;
  next.trendsDir = clean(next.trendsDir);
  if (!Number.isInteger(next.builders) || next.builders < 1 || next.builders > 4) throw new Error("Videos built at once is a whole number from 1 to 4");
  writeJson("config", next);
  cached = null;
  return next;
};

// Resolves symlinks through the deepest part of the path that exists, so a new file is judged by its folder.
const real = (p: string): string => {
  const abs = path.resolve(p);
  try {
    return fs.realpathSync(abs);
  } catch {
    const parent = path.dirname(abs);
    return parent === abs ? abs : path.join(real(parent), path.basename(abs));
  }
};

const inside = (p: string, root: string) => p === root || p.startsWith(root + path.sep);

// Cloud-synced folders (iCloud Drive, and Google Drive, Dropbox or OneDrive under CloudStorage) aren't supported
// yet: their files can be placeholders that aren't on this Mac. Refused wherever a folder is added.
export const cloudSynced = (p: string) => [path.join(HOME, "Library/CloudStorage"), path.join(HOME, "Library/Mobile Documents")].some((root) => inside(real(clean(p)), root));
export const CLOUD = "This folder syncs from the cloud (iCloud Drive, Google Drive, Dropbox), which the app doesn't support yet. Copy the folder to this Mac or an external drive first, then add the copy.";

// Folders the app reads without being listed: its own bundled projects and whatever config points at.
export const allRoots = (): string[] => {
  const c = config();
  const library = readJson<{ folders: string[] }>("library", { folders: [] }).folders;
  return [...new Set([...c.roots, ...(c.packs ?? []), ...library, c.reviewRoot, c.musicDir, c.sfxDir, c.picturesDir, c.brandDir, c.ledgerDir, c.trendsDir, path.join(APP_ROOT, "projects"), path.join(APP_ROOT, "templates")].filter(Boolean) as string[])];
};

export const allowed = (p: string): boolean => {
  if (!p || !path.isAbsolute(p)) return false;
  const r = real(p);
  if (r.split(path.sep).some((seg) => seg.startsWith("."))) return false;
  if (inside(r, path.join(HOME, "Library"))) return false;
  return allRoots().some((root) => inside(r, real(root)));
};

// A project's footage folder joins Settings → Folders when the project is made, so a fresh install can open and
// export it without a Settings visit. Never home, a disk's top or a hidden folder; false when it stays closed.
export const grantFolder = (dir: string): boolean => {
  const d = clean(dir);
  if (cloudSynced(d)) throw new Error(CLOUD);
  if (allowed(d)) return true;
  if (!fs.existsSync(d) || !fs.statSync(d).isDirectory() || [path.sep, HOME, path.dirname(HOME), "/Volumes"].includes(d) || path.dirname(d) === path.sep) return false;
  saveConfig({ roots: [...config().roots, d] });
  return allowed(d);
};

// Settings can point at any interpreter; otherwise the venv setup.sh makes, then the system python3.
export const python = () => {
  const venv = path.join(APP_ROOT, ".venv/bin/python");
  return config().python ?? (fs.existsSync(venv) ? venv : "python3");
};

export const DENIED = "This folder isn't one the app can open. Add it under Settings → Folders.";
export { USER_DIR };
