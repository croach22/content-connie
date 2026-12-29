// The Media tab's two scopes. Project = the footage folder a project's Connie/ folder sits in.
// Library = B-roll folders listed in ~/.connie/library.json, plus the hand-built ledgers.
// Search matches every query word against folder names, filenames, ledger tags and transcripts.
import fs from "node:fs";
import path from "node:path";
import { MEDIA_EXT, track } from "./media";
import { searchLedger } from "./library";
import { isWorkDir } from "./places";
import { readJson, writeJson } from "./settings";

export type MediaFile = { path: string; name: string; folder: string; size: number };
type Hit = MediaFile & { desc?: string; tags?: string[]; clean?: [number, number]; dur?: number; at?: number; quote?: string; exists: boolean };

const SKIP_DIRS = new Set(["edit", "proxies", "node_modules", ".cache"]);
const skipped = (name: string) => SKIP_DIRS.has(name) || isWorkDir(name);

export const libraryFolders = (): string[] => readJson("library", { folders: [] as string[] }).folders;
export const setLibraryFolders = (folders: string[]) => writeJson("library", { folders: [...new Set(folders)] });

// A project in <footage>/Connie/ covers <footage>; anywhere else it covers its own folder.
export const footageRootFor = (projectPath: string) => {
  const dir = path.dirname(projectPath);
  return isWorkDir(path.basename(dir)) ? path.dirname(dir) : dir;
};

const isMedia = (name: string) => MEDIA_EXT.has(path.extname(name).toLowerCase()) && !name.startsWith(".");

// Recursive listing, cached for 10 minutes so typing in the search box doesn't re-walk a drive.
// Async so a cold walk of an external drive doesn't stall playback and autosave on this server.
const walkCache = new Map<string, { at: number; files: MediaFile[] }>();
const walking = new Map<string, Promise<MediaFile[]>>();
export const walk = (root: string): Promise<MediaFile[]> => {
  const hit = walkCache.get(root);
  if (hit && Date.now() - hit.at < 600_000) return Promise.resolve(hit.files);
  const pending = walking.get(root);
  if (pending) return pending;
  const files: MediaFile[] = [];
  const visit = async (dir: string, depth: number): Promise<void> => {
    let entries: fs.Dirent[] = [];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith(".")) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (depth < 8 && !skipped(e.name)) await visit(p, depth + 1);
      } else if (isMedia(e.name)) {
        // No stat per file: on a busy external drive that alone took ~20 s per library walk.
        files.push({ path: p, name: e.name, folder: path.relative(root, dir), size: 0 });
      }
    }
  };
  const run = track("folders", visit(root, 0))
    .then(() => {
      walkCache.set(root, { at: Date.now(), files });
      return files;
    })
    .finally(() => walking.delete(root));
  walking.set(root, run);
  return run;
};
export const isWarm = (roots: string[]) => roots.every((r) => (walkCache.get(r)?.at ?? 0) > Date.now() - 600_000);

// One folder level, for browsing: subfolders with their clip counts, and the clips in it.
export const browse = async (roots: string[], dir?: string) => {
  if (!dir) {
    if (roots.length === 1) dir = roots[0];
    else return { dir: null, root: null, folders: await Promise.all(roots.map(async (r) => ({ name: path.basename(r), path: r, count: (await walk(r)).length }))), files: [] as MediaFile[] };
  }
  const root = roots.find((r) => dir === r || dir!.startsWith(r + "/")) ?? null;
  if (!root) throw new Error("Folder is outside this scope");
  const all = await walk(root);
  const rel = path.relative(root, dir);
  const entries = (await fs.promises.readdir(dir, { withFileTypes: true })).filter((e) => !e.name.startsWith("."));
  const folders = entries
    .filter((e) => e.isDirectory() && !skipped(e.name))
    .map((e) => {
      const sub = path.join(rel, e.name);
      return { name: e.name, path: path.join(dir!, e.name), count: all.filter((f) => f.folder === sub || f.folder.startsWith(sub + "/")).length };
    })
    .filter((f) => f.count > 0)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const files = all.filter((f) => f.folder === rel).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return { dir, root, parent: dir === root && roots.length === 1 ? null : dir === root ? "" : path.dirname(dir), folders, files };
};

// Transcript words for a clip, from video-use's edit/transcripts (read once per server run).
const wordsCache = new Map<string, { text: string; start: number }[] | null>();
const transcriptWords = async (file: string) => {
  if (wordsCache.has(file)) return wordsCache.get(file)!;
  const stem = path.basename(file, path.extname(file));
  const p = path.join(path.dirname(file), "edit/transcripts", `${stem}.json`);
  let words: { text: string; start: number }[] | null = null;
  try {
    words = (JSON.parse(await fs.promises.readFile(p, "utf8")).words ?? []).filter((w: { type?: string }) => (w.type ?? "word") === "word");
  } catch {}
  wordsCache.set(file, words);
  return words;
};

// Words match by stem (running → run) and a few close words count (run also finds jog, race, marathon).
const CLOSE: Record<string, string[]> = { run: ["jog", "race", "marathon", "sprint"], lift: ["gym", "weight", "squat"], cook: ["kitchen", "chef", "food"] };
export const stem = (w: string) => {
  let s = w.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (s.length > 3 && !s.endsWith("ss")) s = s.replace(/s$/, "");
  if (s.length > 4) s = s.replace(/(ing|er|ed)$/, "");
  return s.length > 2 && /([^aeiouls])\1$/.test(s) ? s.slice(0, -1) : s;
};
const alternates = (term: string) => {
  const t = stem(term);
  return [t, ...(CLOSE[t] ?? []).map(stem)];
};
// True when the token (a word of a description or transcript) answers one query term.
const answers = (token: string, alts: string[]) => alts.some((a) => token.startsWith(a) || (token.length >= 3 && a.startsWith(token)));
const tokens = (hay: string) => hay.split(/[^a-zA-Z0-9]+/).filter(Boolean).map(stem);
export const matchesAll = (hay: string, terms: string[]) => {
  const words = tokens(hay);
  return terms.every((t) => words.some((w) => answers(w, alternates(t))));
};

const quoteHit = async (file: string, terms: string[]): Promise<{ at: number; quote: string } | null> => {
  const words = await transcriptWords(file);
  if (!words?.length) return null;
  const phrase = terms.map(alternates);
  for (let i = 0; i < words.length; i++) {
    if (phrase.every((alts, k) => answers(stem(words[i + k]?.text ?? ""), alts))) {
      return { at: words[i].start, quote: words.slice(Math.max(0, i - 4), i + phrase.length + 6).map((w) => w.text.trim()).join(" ") };
    }
  }
  return null;
};

// "all" is the Library page: B-roll favorites plus every project's footage, by what's seen and what's said.
export const search = async (scope: "project" | "library" | "all", roots: string[], q: string) => {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return { results: [] as Hit[] };
  const files = (await Promise.all(roots.map(walk))).flat();
  const byPath = new Map<string, Hit>();
  const ledger = new Map(searchLedger("").results.map((c) => [c.path, c]));

  for (const f of files) {
    const l = ledger.get(f.path);
    const hay = [f.folder, f.name, l?.desc, l?.shot, ...(l?.themes ?? [])].join(" ");
    if (matchesAll(hay, terms)) {
      byPath.set(f.path, { ...f, desc: l?.desc, tags: l ? [l.shot ?? "", ...(l.themes ?? [])].filter(Boolean) : undefined, clean: l?.clean, dur: l?.dur, exists: true });
    }
  }
  // Ledger clips can live outside the library folders; they still belong to the library.
  if (scope !== "project") {
    for (const c of searchLedger("").results.filter((c) => matchesAll([c.desc, c.shot, c.set, c.notes, ...(c.themes ?? []), path.basename(c.path)].join(" "), terms))) {
      if (byPath.has(c.path)) continue;
      byPath.set(c.path, { path: c.path, name: path.basename(c.path), folder: path.basename(path.dirname(c.path)), size: 0, desc: c.desc, tags: [c.shot ?? "", ...(c.themes ?? [])].filter(Boolean), clean: c.clean, dur: c.dur, exists: c.exists });
    }
  }
  // Spoken words: a phrase match points at the moment it's said.
  if (scope !== "library") {
    for (const f of files) {
      if (byPath.has(f.path)) continue;
      const hit = await quoteHit(f.path, terms);
      if (hit) byPath.set(f.path, { ...f, ...hit, exists: true });
    }
  }
  return { results: [...byPath.values()].slice(0, 200) };
};
