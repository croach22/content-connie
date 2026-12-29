// Probing and derived media: sprite sheets for the timeline/scrub, waveform peaks, 540p proxies.
// Everything heavy goes through one serial queue at nice 19 with capped ffmpeg threads, because
// parallel multi-input ffmpeg has crashed this Mac. Results are cached on disk by path+size+mtime.
import { spawn, execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PEAKS_PER_SEC } from "../src/local/project-format";

export const CACHE_DIR = path.resolve(import.meta.dirname, "../.cache");
const THREADS = ["-threads", "2", "-filter_threads", "1"];

export type Probe = {
  kind: "video" | "audio" | "image";
  durationInSeconds: number;
  width: number;
  height: number;
  hasAudio: boolean;
  fps: number;
  videoCodec: string | null;
  transfer: string | null;
  audioChannels: number;
  audioSampleRate: number;
  size: number;
  mimeType: string;
};

const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);
export const MEDIA_EXT = new Set([".mp4", ".mov", ".m4v", ".mxf", ".mkv", ".webm", ".m4a", ".wav", ".mp3", ".aac", ".aif", ".aiff", ".flac", ...IMAGE_EXT]);
export const MIME: Record<string, string> = {
  ".mp4": "video/mp4", ".m4v": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".mkv": "video/x-matroska",
  ".m4a": "audio/mp4", ".wav": "audio/wav", ".mp3": "audio/mpeg", ".aac": "audio/aac", ".aif": "audio/aiff", ".aiff": "audio/aiff", ".flac": "audio/flac",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".json": "application/json", ".xml": "application/xml",
};

const run = (cmd: string, args: string[]) =>
  new Promise<string>((resolve, reject) =>
    execFile(cmd, args, { maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve(stdout))),
  );

export const nice = (cmd: string, args: string[]) => run("nice", ["-n", "19", cmd, ...args]);

// How long a one-frame grab may take before it is killed, so one stuck file can't hold up every thumbnail queued
// behind it. SIGKILL, since a hung hardware decode ignores SIGTERM; the software retry gets longer, for slow drives.
export const frameLimit = (hw: boolean) => ({ timeout: hw ? 20_000 : 90_000, killSignal: "SIGKILL" as const });

export const cacheKey = (p: string) => {
  const st = fs.statSync(p);
  return crypto.createHash("sha1").update(`${p}|${st.size}|${st.mtimeMs}`).digest("hex").slice(0, 16);
};
export const cacheDirFor = (p: string) => {
  const dir = path.join(CACHE_DIR, cacheKey(p));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

const probeCache = new Map<string, Probe>();
export const probe = async (p: string): Promise<Probe> => {
  const key = cacheKey(p);
  const hit = probeCache.get(key);
  if (hit) return hit;
  const file = path.join(cacheDirFor(p), "probe.json");
  if (fs.existsSync(file)) {
    const cached = JSON.parse(fs.readFileSync(file, "utf8")) as Probe;
    probeCache.set(key, cached);
    return cached;
  }
  const j = JSON.parse(await run("ffprobe", ["-v", "error", "-show_format", "-show_streams", "-of", "json", p]));
  const v = j.streams.find((s: any) => s.codec_type === "video" && s.disposition?.attached_pic !== 1);
  const a = j.streams.find((s: any) => s.codec_type === "audio");
  const ext = path.extname(p).toLowerCase();
  const rotation = Math.abs(Number(v?.side_data_list?.find((d: any) => d.rotation != null)?.rotation ?? v?.tags?.rotate ?? 0));
  const sideways = rotation === 90 || rotation === 270;
  const [num, den] = String(v?.avg_frame_rate || v?.r_frame_rate || "30/1").split("/").map(Number);
  const result: Probe = {
    kind: IMAGE_EXT.has(ext) && ext !== ".gif" ? "image" : v ? "video" : "audio",
    durationInSeconds: Number(j.format.duration) || 0,
    width: v ? (sideways ? v.height : v.width) : 0,
    height: v ? (sideways ? v.width : v.height) : 0,
    hasAudio: Boolean(a),
    fps: den ? num / den : 30,
    videoCodec: v?.codec_name ?? null,
    transfer: v?.color_transfer ?? null,
    audioChannels: a?.channels ?? 0,
    audioSampleRate: a ? Number(a.sample_rate) : 48000,
    size: fs.statSync(p).size,
    mimeType: MIME[ext] ?? "application/octet-stream",
  };
  fs.writeFileSync(file, JSON.stringify(result));
  probeCache.set(key, result);
  return result;
};

// One heavy job at a time. Interactive work (sprites, waveforms) jumps ahead of proxies and renders.
type Job = { key: string; priority: number; run: () => Promise<void>; done: Promise<void>; resolve: () => void; reject: (e: Error) => void };
const queue: Job[] = [];
const jobs = new Map<string, Job>();
let busy = false;
export let currentJob: string | null = null;

export const enqueue = (key: string, priority: number, fn: () => Promise<void>): Promise<void> => {
  const existing = jobs.get(key);
  if (existing) return existing.done;
  let resolve!: () => void, reject!: (e: Error) => void;
  const done = new Promise<void>((res, rej) => ((resolve = res), (reject = rej)));
  const job: Job = { key, priority, run: fn, done, resolve, reject };
  jobs.set(key, job);
  queue.push(job);
  queue.sort((a, b) => a.priority - b.priority);
  void pump();
  return done;
};

const pump = async () => {
  if (busy) return;
  const job = queue.shift();
  if (!job) return;
  busy = true;
  currentJob = job.key;
  currentSince = Date.now();
  try {
    await job.run();
    job.resolve();
  } catch (e) {
    job.reject(e as Error);
  } finally {
    jobs.delete(job.key);
    busy = false;
    currentJob = null;
    void pump();
  }
};
export const queueLength = () => queue.length + (busy ? 1 : 0);
let currentSince = 0;
export const listJobs = () => ({ current: currentJob, since: currentSince, queued: queue.map((j) => j.key) });

// Lighter work outside the queue (thumbnails, folder reads), counted so the header can show it.
export const activity = new Map<string, number>();
export const track = <T>(kind: string, work: Promise<T>): Promise<T> => {
  activity.set(kind, (activity.get(kind) ?? 0) + 1);
  return work.finally(() => {
    const n = (activity.get(kind) ?? 1) - 1;
    if (n > 0) activity.set(kind, n);
    else activity.delete(kind);
  });
};

// Thumbnails and waveforms read a file end to end, which ties up a slow drive for minutes on 4K camera files
// and stalls everything else on it. The preview copy has the same picture and sound, so read that when it exists.
const lightSource = (p: string): string => (fs.existsSync(proxyPath(p)) ? proxyPath(p) : p);

// Sprite sheets in the HLS-style manifest the editor's trickplay parser reads (src/utils/trickplay.ts).
// #EXTINF sums to the true duration, so the parser's rescale is a no-op.
const TILE_W = 160;
const COLS = 10;
const ROWS = 10;

export const ensureTrickplay = async (p: string): Promise<string> => {
  const dir = cacheDirFor(p);
  const manifest = path.join(dir, "index.m3u8");
  if (fs.existsSync(manifest)) return manifest;
  const info = await probe(p);
  if (info.kind !== "video") throw new Error("Not a video");
  await enqueue(`sprites:${p}`, 1, async () => {
    if (fs.existsSync(manifest)) return;
    const dur = Math.max(0.1, info.durationInSeconds);
    // Short clips get one sheet whose tiles exactly span the clip; long ones a fixed interval.
    const perSheet = COLS * ROWS;
    let interval = Math.max(1, Math.ceil(dur / 1200));
    let tiles = Math.ceil(dur / interval);
    let rows = ROWS;
    if (tiles <= perSheet) {
      rows = Math.max(1, Math.ceil(Math.min(tiles, perSheet) / COLS));
      tiles = COLS * rows;
      interval = dur / tiles;
    }
    const tileH = Math.max(2, Math.round((TILE_W * info.height) / Math.max(1, info.width) / 2) * 2);
    const tmp = path.join(dir, "sprites-tmp");
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp);
    // Keyframes only: far cheaper on camera files. Short clips need finer spacing, but a big original with
    // no light copy yet still decodes keyframes alone (tiles land within a keyframe gap, about a second).
    const bigOriginal = !fs.existsSync(proxyPath(p)) && info.width * info.height > 1920 * 1080;
    const skip = interval >= 1 || bigOriginal ? ["-skip_frame", "nokey"] : [];
    await nice("ffmpeg", [
      "-v", "error", ...THREADS, ...skip, "-i", lightSource(p), "-an",
      // Keyframes stop short of the end: hold the last one so the final tiles aren't black, trimmed exactly
      // at the clip's length so no extra sheet appears.
      "-vf", skip.length
        ? `tpad=stop_mode=clone:stop_duration=${Math.max(3, interval * 2)},fps=1/${interval},trim=end=${dur.toFixed(3)},scale=${TILE_W}:${tileH},tile=${COLS}x${rows}`
        : `fps=1/${interval},scale=${TILE_W}:${tileH},tile=${COLS}x${rows}`,
      "-fps_mode", "vfr", "-q:v", "5", path.join(tmp, "tiles_%05d.jpg"),
    ]);
    const sheets = fs.readdirSync(tmp).filter((f) => f.endsWith(".jpg")).sort();
    const sheetSpan = COLS * rows * interval;
    const lines = ["#EXTM3U", `#EXT-X-TARGETDURATION:${Math.ceil(sheetSpan)}`, "#EXT-X-VERSION:7", "#EXT-X-MEDIA-SEQUENCE:1", "#EXT-X-PLAYLIST-TYPE:VOD", "#EXT-X-IMAGES-ONLY"];
    sheets.forEach((f, i) => {
      const covered = i * sheetSpan;
      const span = i === sheets.length - 1 ? Math.max(0.001, dur - covered) : sheetSpan;
      lines.push(`#EXTINF:${span.toFixed(6)},`);
      lines.push(`#EXT-X-TILES:RESOLUTION=${TILE_W}x${tileH},LAYOUT=${COLS}x${rows},DURATION=${Math.max(1, Math.round(interval))}`);
      lines.push(`tile?path=${encodeURIComponent(p)}&name=${f}`);
    });
    lines.push("#EXT-X-ENDLIST");
    fs.rmSync(path.join(dir, "tiles"), { recursive: true, force: true });
    fs.renameSync(tmp, path.join(dir, "tiles"));
    fs.writeFileSync(manifest, lines.join("\n") + "\n");
  });
  return manifest;
};
export const trickplayTile = (p: string, name: string) => path.join(cacheDirFor(p), "tiles", path.basename(name));

// Mono peak envelope, float32, PEAKS_PER_SEC values per second: the editor's WaveformIndexV2 format.
export const ensureWaveform = async (p: string): Promise<string> => {
  const out = path.join(cacheDirFor(p), "waveform.f32");
  if (fs.existsSync(out)) return out;
  const info = await probe(p);
  await enqueue(`waveform:${p}`, 1, async () => {
    if (fs.existsSync(out)) return;
    const rate = 8000;
    const perPeak = rate / PEAKS_PER_SEC;
    const n = Math.ceil(info.durationInSeconds * PEAKS_PER_SEC);
    const peaks = new Float32Array(n);
    await new Promise<void>((resolve, reject) => {
      const ff = spawn("nice", ["-n", "19", "ffmpeg", "-v", "error", ...THREADS, "-i", lightSource(p), "-vn", "-ac", "1", "-ar", String(rate), "-f", "f32le", "-"]);
      let idx = 0, carry: Buffer = Buffer.alloc(0), count = 0, peak = 0;
      ff.stdout.on("data", (chunk: Buffer) => {
        const buf = carry.length ? Buffer.concat([carry, chunk]) : chunk;
        const usable = buf.length - (buf.length % 4);
        for (let o = 0; o < usable; o += 4) {
          const v = Math.abs(buf.readFloatLE(o));
          if (v > peak) peak = v;
          if (++count >= perPeak) {
            if (idx < n) peaks[idx++] = peak;
            count = 0;
            peak = 0;
          }
        }
        carry = buf.subarray(usable);
      });
      ff.on("error", reject);
      ff.on("close", (code) => {
        if (count > 0 && idx < n) peaks[idx++] = peak;
        code === 0 ? resolve() : reject(new Error(`ffmpeg waveform exited ${code}`));
      });
    });
    fs.writeFileSync(out + ".tmp", Buffer.from(peaks.buffer));
    fs.renameSync(out + ".tmp", out);
  });
  return out;
};

// 540p H.264 proxy for smooth playback of 4K / HEVC / HLG camera files. Hardware encoder keeps the
// CPU free; colour metadata passes through untouched. Renders and exports never use it.
export const proxyPath = (p: string) => path.join(cacheDirFor(p), "proxy.mp4");
export const proxyStatus = (p: string): "ready" | "queued" | "none" =>
  fs.existsSync(proxyPath(p)) ? "ready" : jobs.has(`proxy:${p}`) ? "queued" : "none";

export const ensureProxy = async (p: string): Promise<string> => {
  const out = proxyPath(p);
  if (fs.existsSync(out)) return out;
  const info = await probe(p);
  if (info.kind !== "video") throw new Error("Not a video");
  await enqueue(`proxy:${p}`, 5, async () => {
    if (fs.existsSync(out)) return;
    await nice("ffmpeg", [
      "-v", "error", "-y", ...THREADS, "-hwaccel", "videotoolbox", "-i", p,
      "-vf", "scale=-2:540", "-c:v", "h264_videotoolbox", "-b:v", "3M", "-g", "15",
      "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", out + ".tmp.mp4",
    ]);
    fs.renameSync(out + ".tmp.mp4", out);
  });
  return out;
};

export const jobState = (key: string): "running" | "queued" | null => (currentJob === key ? "running" : jobs.has(key) ? "queued" : null);
