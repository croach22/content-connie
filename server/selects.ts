// Selects: moments (source + in/out) kept in <footage root>/Connie/selects.json, never cut files.
// Scan probes each source and makes labelled contact sheets by single-frame seeks; Claude tags
// moments from the sheets (propose); the editor approves and nudges in Assets → Selects (update).
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import { workDir } from "./places";
import { python } from "./config";
import os from "node:os";
import path from "node:path";
import { footageRootFor } from "./catalog";
import { CACHE_DIR, cacheDirFor, frameLimit, probe } from "./media";
import { recentProjects } from "./projects";

export type SelectSource = {
  fp: string;
  dur: number;
  res: string;
  fps: number;
  captureFps?: number;
  gamma?: string;
  step: number;
  sheets: string[];
  scannedAt: string;
};
export type Shot = "environment" | "people" | "detail";
export type Status = "candidate" | "approved" | "denied";
export type Select = {
  id: string;
  source: string;
  in: number;
  out: number;
  peak: number;
  status: Status;
  by: "claude" | "editor";
  shot: Shot;
  themes: string[];
  people: string[];
  host_in_shot: "yes" | "no" | "unknown";
  desc: string;
  notes: string;
  rating: "A" | "B" | "C";
  fits43: boolean;
  altOf: string | null;
};
export type SelectsFile = { version: 1; client?: string; shoot?: string; sources: Record<string, SelectSource>; selects: Select[] };

const SHEETS_PY = path.resolve(import.meta.dirname, "../scripts/selects_sheets.py");
const VIDEO = /\.(mp4|mov|m4v|mxf)$/i;
const SHOTS: Shot[] = ["environment", "people", "detail"];

export const selectsFile = (root: string) => path.join(workDir(root), "selects.json");

// Selects and ledgers written before the rename call the field `tyler_in_shot`; they read as `host_in_shot`.
export const hostInShot = (x: { host_in_shot?: string; tyler_in_shot?: string }) => x.host_in_shot ?? x.tyler_in_shot;

export const readSelects = (root: string): SelectsFile => {
  const f = selectsFile(root);
  if (!fs.existsSync(f)) return { version: 1, sources: {}, selects: [] };
  const data = JSON.parse(fs.readFileSync(f, "utf8")) as SelectsFile;
  data.selects = data.selects.map((x) => {
    const { tyler_in_shot, ...rest } = x as Select & { tyler_in_shot?: Select["host_in_shot"] };
    return { ...rest, host_in_shot: rest.host_in_shot ?? tyler_in_shot ?? "unknown" };
  });
  return data;
};

export const writeSelects = (root: string, data: SelectsFile) => {
  const f = selectsFile(root);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  fs.renameSync(tmp, f);
  rememberFolder(root);
};

// Folders the home page offers: every footage root that has a selects.json we've written, plus
// the roots of recent projects.
const FOLDERS = path.join(CACHE_DIR, "selects-folders.json");
const rememberFolder = (root: string) => {
  const list = knownFolders().filter((f) => f !== root);
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(FOLDERS, JSON.stringify([root, ...list].slice(0, 50)));
};
const knownFolders = (): string[] => {
  try {
    return JSON.parse(fs.readFileSync(FOLDERS, "utf8"));
  } catch {
    return [];
  }
};

// size + MD5 of the first and last 256 KB: the same key as the sd-import and B-roll ledgers.
export const fingerprint = (p: string) => {
  const size = fs.statSync(p).size;
  const fd = fs.openSync(p, "r");
  const h = crypto.createHash("md5");
  const n = Math.min(262144, size);
  const a = Buffer.alloc(n);
  fs.readSync(fd, a, 0, n, 0);
  h.update(a);
  const b = Buffer.alloc(n);
  fs.readSync(fd, b, 0, n, Math.max(0, size - 262144));
  h.update(b);
  fs.closeSync(fd);
  return `${size}:${h.digest("hex")}`;
};

// Sony writes C0077M01.XML beside C0077.MP4: capture fps (slow motion) and gamma (HLG).
const sonyMeta = (p: string) => {
  const xml = path.join(path.dirname(p), `${path.basename(p, path.extname(p))}M01.XML`);
  if (!fs.existsSync(xml)) return {};
  const text = fs.readFileSync(xml, "utf8");
  const cap = /captureFps="([\d.]+)p"/.exec(text)?.[1];
  const fmt = /formatFps="([\d.]+)p"/.exec(text)?.[1];
  const gamma = /CaptureGammaEquation" value="([^"]+)"/.exec(text)?.[1];
  return {
    ...(cap && fmt && Number(cap) > Number(fmt) * 1.5 ? { captureFps: Number(cap) } : {}),
    ...(gamma ? { gamma: gamma.replace(/^rec2100-/, "") } : {}),
  };
};

// Video files directly in the root (sub-folders such as synced/ are scanned only when named).
export const sourcesIn = (root: string) =>
  fs.readdirSync(root).filter((f) => VIDEO.test(f) && !f.startsWith(".")).sort();

// "C0062-C0099,C0111,synced/C0100_mic-audio.mov" → relative paths that exist.
export const pickSources = (root: string, only?: string) => {
  if (!only) return sourcesIn(root);
  const all = sourcesIn(root);
  const out: string[] = [];
  for (const part of only.split(",").map((s) => s.trim()).filter(Boolean)) {
    const range = /^([A-Za-z]*)(\d+)-\1?(\d+)$/.exec(part);
    if (range) {
      const [, prefix, a, b] = range;
      for (const f of all) {
        const m = new RegExp(`^${prefix}(\\d+)\\.`, "i").exec(f);
        if (m && Number(m[1]) >= Number(a) && Number(m[1]) <= Number(b)) out.push(f);
      }
    } else if (fs.existsSync(path.join(root, part))) out.push(part);
    else out.push(...all.filter((f) => path.basename(f, path.extname(f)) === part));
  }
  return [...new Set(out)];
};

// Hardware decode (VideoToolbox) costs about a sixth of the CPU of software decode on 4K H.264;
// software is the fallback when it fails.
const ffmpegFrame = (src: string, t: number, dst: string) => {
  const args = (hw: boolean) => [
    "-n", "19", "ffmpeg", "-nostdin", "-v", "error", "-y", "-threads", "2", "-filter_threads", "1",
    ...(hw ? ["-hwaccel", "videotoolbox"] : []),
    "-ss", t.toFixed(2), "-i", src, "-frames:v", "1", "-vf", "scale=300:-2", "-q:v", "4", dst,
  ];
  const once = (hw: boolean) => new Promise<void>((resolve) => execFile("nice", args(hw), frameLimit(hw), () => resolve()));
  return once(true).then(() => (fs.existsSync(dst) ? undefined : once(false)));
};

const tile = (prefix: string, label: string, frames: [number, string][]) =>
  new Promise<string[]>((resolve, reject) =>
    execFile(
      "nice",
      ["-n", "19", python(), "-I", SHEETS_PY, prefix, label, ...frames.map(([t, f]) => `${t}=${f}`)],
      (err, stdout, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve(stdout.trim().split("\n").filter(Boolean))),
    ),
  );

// One frame every 2 s of file time; slow-motion files play 4x slow, so every 4 s there.
export const scanSource = async (root: string, rel: string, force = false) => {
  const abs = path.join(root, rel);
  const data = readSelects(root);
  const fp = fingerprint(abs);
  const prev = data.sources[rel];
  if (prev && prev.fp === fp && prev.sheets.length && !force) return prev;
  const pr = await probe(abs);
  const meta = sonyMeta(abs);
  const step = meta.captureFps ? 4 : 2;
  const frameDir = path.join(cacheDirFor(abs), `selframes-${step}`);
  fs.mkdirSync(frameDir, { recursive: true });
  const frames: [number, string][] = [];
  for (let t = step / 2; t < pr.durationInSeconds - 0.05; t += step) {
    const dst = path.join(frameDir, `${t.toFixed(1)}.jpg`);
    if (!fs.existsSync(dst)) await ffmpegFrame(abs, t, dst);
    frames.push([Number(t.toFixed(1)), dst]);
  }
  const stem = rel.replace(/\.[^.]+$/, "").replace(/[/\\]/g, "_");
  const sheetDir = path.join(workDir(root), "selects", "sheets");
  fs.mkdirSync(sheetDir, { recursive: true });
  const sheets = (await tile(path.join(sheetDir, stem), path.basename(stem), frames)).map((s) => path.relative(workDir(root), s));
  const src: SelectSource = {
    fp,
    dur: Number(pr.durationInSeconds.toFixed(3)),
    res: `${pr.width}x${pr.height}`,
    fps: Number(pr.fps.toFixed(3)),
    ...meta,
    step,
    sheets,
    scannedAt: new Date().toISOString(),
  };
  const fresh = readSelects(root);
  fresh.sources[rel] = src;
  writeSelects(root, fresh);
  return src;
};

let scanState: { root: string; done: number; total: number; current: string } | null = null;
export const scanStatus = () => scanState;

export const scan = async (root: string, rels: string[], force = false, log: (s: string) => void = () => {}) => {
  scanState = { root, done: 0, total: rels.length, current: "" };
  try {
    for (const rel of rels) {
      scanState.current = rel;
      const s = await scanSource(root, rel, force);
      scanState.done++;
      log(`${scanState.done}/${rels.length} ${rel}: ${s.sheets.length} sheet(s), ${s.dur.toFixed(1)} s${s.captureFps ? " slow-mo" : ""}`);
    }
  } finally {
    scanState = null;
  }
};

// Claude's tags → candidates. Replaces earlier Claude candidates for the same sources; never
// touches a row the editor has set (by not "claude") or any approved/denied row.
type Tag = Partial<Select> & { source: string; in: number; out: number; key?: string; altOf?: string | null };
export const propose = (root: string, tags: Tag[]) => {
  const data = readSelects(root);
  const before = data.selects.length;
  const errors: string[] = [];
  const ok: Tag[] = [];
  tags.forEach((t, i) => {
    const src = data.sources[t.source];
    const where = `#${i} ${t.source} ${t.in}-${t.out}`;
    if (!src) return void errors.push(`${where}: source not scanned`);
    if (!(t.in >= 0 && t.out > t.in && t.out <= src.dur + 0.05)) return void errors.push(`${where}: bad in/out (duration ${src.dur})`);
    if (t.peak != null && (t.peak < t.in || t.peak > t.out)) return void errors.push(`${where}: peak outside in/out`);
    if (t.shot && !SHOTS.includes(t.shot)) return void errors.push(`${where}: shot must be ${SHOTS.join("|")}`);
    ok.push(t);
  });
  const sources = new Set(ok.map((t) => t.source));
  const kept = data.selects.filter((s) => !(sources.has(s.source) && s.status === "candidate" && s.by === "claude"));
  const used = new Set(kept.map((s) => s.id));
  const nextId = (fp: string) => {
    const base = `s_${fp.split(":")[1].slice(0, 6)}_`;
    let n = 1;
    while (used.has(`${base}${String(n).padStart(2, "0")}`)) n++;
    const id = `${base}${String(n).padStart(2, "0")}`;
    used.add(id);
    return id;
  };
  const byKey = new Map<string, string>();
  const added: Select[] = ok.map((t) => {
    const id = nextId(data.sources[t.source].fp);
    if (t.key) byKey.set(t.key, id);
    return {
      id,
      source: t.source,
      in: round(t.in),
      out: round(t.out),
      peak: round(t.peak ?? (t.in + t.out) / 2),
      status: "candidate",
      by: "claude",
      shot: t.shot ?? "environment",
      themes: t.themes ?? [],
      people: t.people ?? [],
      host_in_shot: (hostInShot(t) ?? "unknown") as Select["host_in_shot"],
      desc: t.desc ?? "",
      notes: t.notes ?? "",
      rating: t.rating ?? "B",
      fits43: t.fits43 ?? true,
      altOf: t.altOf ?? null,
    };
  });
  for (const s of added) if (s.altOf && byKey.has(s.altOf)) s.altOf = byKey.get(s.altOf)!;
  data.selects = [...kept, ...added];
  writeSelects(root, data);
  return { added: added.length, replaced: before - kept.length, errors };
};

const round = (n: number) => Math.round(n * 100) / 100;

const EDITABLE = ["status", "in", "out", "peak", "themes", "desc", "notes", "shot", "rating"] as const;
export const updateSelect = (root: string, id: string, patch: Partial<Select>) => {
  const data = readSelects(root);
  const s = data.selects.find((x) => x.id === id);
  if (!s) throw new Error(`no select ${id}`);
  const next = { ...s };
  for (const k of EDITABLE) if (patch[k] !== undefined) (next as any)[k] = patch[k];
  const dur = data.sources[s.source]?.dur ?? Infinity;
  next.in = round(Math.max(0, next.in));
  next.out = round(Math.min(dur, next.out));
  if (!(next.out > next.in)) throw new Error("out must be after in");
  next.peak = round(Math.min(next.out, Math.max(next.in, next.peak)));
  next.by = "editor";
  Object.assign(s, next);
  writeSelects(root, data);
  return s;
};

// What the home page shows: the file, absolute paths, and video files in the root not yet scanned.
export const selectsView = (root: string) => {
  const data = readSelects(root);
  const scanned = new Set(Object.keys(data.sources));
  return {
    root,
    file: selectsFile(root),
    ...data,
    abs: Object.fromEntries(Object.keys(data.sources).map((rel) => [rel, path.join(root, rel)])),
    unscanned: sourcesIn(root).filter((f) => !scanned.has(f)),
    scanning: scanState?.root === root ? scanState : null,
  };
};
