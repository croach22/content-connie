// Exports of a saved project file: an MP4 rendered with @remotion/renderer from the originals and
// lifted to -14 LUFS (Instagram's level) behind a limiter, or a Premiere/FCP7 XML. Renders read the
// file on disk, so the editor flushes autosave first. One export at a time, through the media queue.
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { bundle } from "@remotion/bundler";
import crypto from "node:crypto";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { getAvailableFonts } from "@remotion/google-fonts";
import { hydrateState, type ProjectFile } from "../src/local/project-format";
import { CACHE_DIR, enqueue } from "./media";
import { projectToXml } from "./export-xml";

const ROOT = path.resolve(import.meta.dirname, "..");
const PORT = Number(process.env.PORT || 4800);
export const ORIGIN = `http://127.0.0.1:${PORT}`;
const TARGET_LUFS = -14;

type Status = { status: "queued" | "processing" | "completed" | "failed"; progress: number; downloadUrl?: string; outputPath?: string; error?: string; stage?: string; project?: string };
const exports = new Map<string, Status>();
export const exportStatus = (id: string) => exports.get(id) ?? null;

const run = (args: string[]) =>
  new Promise<string>((resolve, reject) =>
    execFile("nice", ["-n", "19", ...args], { maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve(stdout + stderr))),
  );

export const measureLufs = async (file: string) => {
  const out = await run(["ffmpeg", "-hide_banner", "-nostats", "-threads", "2", "-i", file, "-vn", "-af", "ebur128=peak=true", "-f", "null", "-"]);
  const all = [...out.matchAll(/I:\s+(-?[\d.]+) LUFS/g)];
  return all.length ? Number(all[all.length - 1][1]) : null;
};

let serveUrl: Promise<string> | null = null;
const getBundle = () =>
  (serveUrl ??= bundle({
    entryPoint: path.join(ROOT, "remotion/index.ts"),
    outDir: path.join(CACHE_DIR, "bundle"),
    webpackOverride: (config) => ({
      ...config,
      resolve: { ...config.resolve, alias: { ...(config.resolve?.alias ?? {}), "@": path.join(ROOT, "src") } },
    }),
  }).catch((e) => {
    serveUrl = null;
    throw e;
  }));

const fontInfosFor = async (items: ProjectFile["state"]["items"]) => {
  const infos: Record<string, unknown> = {};
  const available = getAvailableFonts();
  for (const item of Object.values(items)) {
    if (item.type !== "text" && item.type !== "captions") continue;
    if (infos[item.fontFamily]) continue;
    const font = available.find((f) => f.fontFamily === item.fontFamily);
    if (!font) throw new Error(`Font ${item.fontFamily} is not a Google font`);
    infos[item.fontFamily] = (await font.load()).getInfo();
  }
  return infos;
};

const SYSTEM_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

export const renderProject = async (projectPath: string, onProgress: (stage: string, p: number) => void, outPath?: string) => {
  const file = JSON.parse(fs.readFileSync(projectPath, "utf8")) as ProjectFile;
  const state = hydrateState(file.state, ORIGIN);
  const { exportBitrate, exportLoudness } = file.state as { exportBitrate?: string; exportLoudness?: number };
  const out = outPath ?? projectPath.replace(/(\.editor)?\.json$/, "") + ".mp4";
  const raw = path.join(CACHE_DIR, `render-${Date.now()}.mp4`);
  onProgress("bundling", 0);
  const url = await getBundle();
  const inputProps = {
    tracks: state.tracks, items: state.items, assets: state.assets,
    compositionWidth: state.compositionWidth, compositionHeight: state.compositionHeight,
    fps: state.fps, fontInfos: await fontInfosFor(state.items),
  };
  const timeoutInMilliseconds = 10 * 60 * 1000;
  // Remotion's headless shell can't decode HEVC (most camera/select files), so frames fell back
  // to slow ffmpeg extraction; the installed Chrome decodes it in hardware, like the preview does.
  const browser = fs.existsSync(SYSTEM_CHROME)
    ? { browserExecutable: SYSTEM_CHROME, chromeMode: "chrome-for-testing" as const }
    : {};
  const composition = await selectComposition({ serveUrl: url, id: "Main", inputProps, timeoutInMilliseconds, ...browser });
  onProgress("rendering", 0);
  // One tab: with two, captions blanked for single frames at random (a race between render tabs).
  await renderMedia({
    composition, serveUrl: url, inputProps, codec: "h264", outputLocation: raw, concurrency: Number(process.env.RENDER_CONCURRENCY) || 1, timeoutInMilliseconds, ...browser,
    // a pack can fix the bitrate (state.exportBitrate, e.g. "11M"); otherwise constant quality
    ...(exportBitrate ? { videoBitrate: exportBitrate } : { crf: 18 }),
    ...(process.env.RENDER_FRAMES ? { frameRange: process.env.RENDER_FRAMES.split("-").map(Number) as [number, number] } : {}),
    onProgress: ({ progress }) => onProgress("rendering", progress * 0.9),
  });
  onProgress("loudness", 0.92);
  const lufs = await measureLufs(raw);
  if (lufs === null || !Number.isFinite(lufs)) {
    fs.copyFileSync(raw, out); // silent render: nothing to normalise
    fs.rmSync(raw, { force: true });
  } else {
    const gain = (exportLoudness ?? TARGET_LUFS) - lufs; // a pack may set its delivery level
    await run([
      "ffmpeg", "-v", "error", "-y", "-threads", "2", "-i", raw, "-map", "0:v", "-map", "0:a", "-c:v", "copy",
      "-af", `volume=${gain.toFixed(2)}dB,alimiter=limit=0.84:attack=5:release=50:level=false,aresample=48000`,
      "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", out,
    ]);
    fs.rmSync(raw, { force: true });
  }
  return { out, lufsBefore: lufs, lufsAfter: await measureLufs(out) };
};

// One frame of a timeline as it plays, captions and graphics included, for a stop's review card. Cached until
// the file changes, and rendered through the media queue like an export, one at a time.
export const renderLook = async (projectPath: string, seconds = 1.5) => {
  const stat = fs.statSync(projectPath);
  const key = crypto.createHash("sha1").update(`${projectPath}:${stat.mtimeMs}:${seconds}`).digest("hex").slice(0, 16);
  const out = path.join(CACHE_DIR, "look", `${key}.jpg`);
  if (fs.existsSync(out)) return out;
  await enqueue(`look:${key}`, 6, async () => {
    if (fs.existsSync(out)) return;
    const file = JSON.parse(fs.readFileSync(projectPath, "utf8")) as ProjectFile;
    const state = hydrateState(file.state, ORIGIN);
    const url = await getBundle();
    const inputProps = { tracks: state.tracks, items: state.items, assets: state.assets, compositionWidth: state.compositionWidth, compositionHeight: state.compositionHeight, fps: state.fps, fontInfos: await fontInfosFor(state.items) };
    const browser = fs.existsSync(SYSTEM_CHROME) ? { browserExecutable: SYSTEM_CHROME, chromeMode: "chrome-for-testing" as const } : {};
    const composition = await selectComposition({ serveUrl: url, id: "Main", inputProps, timeoutInMilliseconds: 120000, ...browser });
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const frame = Math.min(Math.round(seconds * state.fps), composition.durationInFrames - 1);
    // Half size: a card never shows more, and the frame renders faster.
    await renderStill({ composition, serveUrl: url, inputProps, frame, output: `${out}.tmp.jpg`, imageFormat: "jpeg", jpegQuality: 80, scale: 0.5, timeoutInMilliseconds: 120000, ...browser });
    fs.renameSync(`${out}.tmp.jpg`, out);
  });
  return out;
};

// The export queued or running for a file, if any: a reloaded editor picks its progress back up.
export const activeExport = (project: string, format = "mp4") =>
  [...exports].find(([k, x]) => k.startsWith(`${format}-`) && x.project === project && (x.status === "queued" || x.status === "processing"))?.[0] ?? null;

export const startExport = ({ project, format }: { project: string; format: string }) => {
  if (!project || !fs.existsSync(project)) throw new Error("Project file not found");
  // A second click, or a second tab, joins the export already queued or running for this file.
  const running = activeExport(project, format);
  if (running) return { id: running };
  const id = `${format}-${Date.now()}`;
  const status: Status = { status: "queued", progress: 0, project };
  exports.set(id, status);
  void enqueue(`export:${id}`, 9, async () => {
    status.status = "processing";
    try {
      if (format === "mp4") {
        const { out, lufsBefore, lufsAfter } = await renderProject(project, (stage, p) => {
          status.stage = stage;
          status.progress = Math.round(p * 100);
        });
        console.log(`render: ${out} (${lufsBefore?.toFixed(1)} → ${lufsAfter?.toFixed(1)} LUFS)`);
        status.outputPath = out;
      } else {
        const out = project.replace(/(\.editor)?\.json$/, "") + ".xml";
        fs.writeFileSync(out, await projectToXml(JSON.parse(fs.readFileSync(project, "utf8")) as ProjectFile));
        status.outputPath = out;
      }
      status.progress = 100;
      status.downloadUrl = `/api/export/download?path=${encodeURIComponent(status.outputPath)}`;
      status.status = "completed";
    } catch (e) {
      console.error("export failed", e);
      status.status = "failed";
      status.error = (e as Error).message;
    }
  });
  return { id };
};
