// Transcripts and media search on this Mac: word transcripts from local Whisper,
// B-roll search over the hand-built ledgers in the Settings ledger folder, and poster thumbnails.
// Whisper runs in the shared serial queue at nice 19 with 2 threads.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import { config, python } from "./config";
import os from "node:os";
import path from "node:path";
import { cacheDirFor, enqueue, frameLimit, jobState, track } from "./media";
import { hostInShot } from "./selects";

const ledgerDir = () => process.env.LEDGER_DIR ?? config().ledgerDir ?? "";
const WHISPER_SCRIPT = path.resolve(import.meta.dirname, "../scripts/transcribe.py");

export type Word = { text: string; startMs: number; endMs: number; speaker?: string };

// tools/ingest.py and video-use write <folder>/edit/transcripts/<stem>.json; reuse
// those before transcribing again.
const transcriptFiles = (p: string) => {
  const stem = path.basename(p, path.extname(p));
  return [path.join(path.dirname(p), "edit/transcripts", `${stem}.json`), path.join(cacheDirFor(p), "transcript.json")];
};

const readWords = (file: string): Word[] => {
  const j = JSON.parse(fs.readFileSync(file, "utf8")) as { words?: { text: string; start: number; end: number; type?: string; speaker_id?: string }[] };
  return (j.words ?? [])
    .filter((w) => (w.type ?? "word") === "word" && w.text.trim())
    .map((w) => ({ text: w.text.trim(), startMs: Math.round(w.start * 1000), endMs: Math.round(w.end * 1000), speaker: w.speaker_id }));
};

export const transcriptStatus = (p: string) => {
  const file = transcriptFiles(p).find((f) => fs.existsSync(f));
  if (file) return { status: "ready" as const, source: file, words: readWords(file) };
  return { status: jobState(`whisper:${p}`) ?? ("missing" as const) };
};

export const queueTranscript = (p: string) => {
  const out = transcriptFiles(p)[1];
  const work = path.join(path.dirname(out), "whisper");
  void enqueue(`whisper:${p}`, 3, async () => {
    if (fs.existsSync(out)) return;
    await new Promise<void>((resolve, reject) => {
      const child = spawn("nice", ["-n", "19", python(), WHISPER_SCRIPT, p, out], {
        env: { ...process.env, OMP_NUM_THREADS: "2" },
        stdio: ["ignore", "ignore", "pipe"],
      });
      let err = "";
      child.stderr.on("data", (d) => (err = (err + d).slice(-4000)));
      child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(err || `whisper exited ${code}`))));
    });
  }).catch((e) => console.error("whisper failed", p, e.message));
  return { status: jobState(`whisper:${p}`) ?? "queued" };
};

type LedgerClip = { path: string; set?: string; shot?: string; themes?: string[]; desc?: string; notes?: string; dur?: number; clean?: [number, number]; res?: string; host_in_shot?: string; tyler_in_shot?: string };
let ledgerCache: { stamp: string; clips: (LedgerClip & { ledger: string; hay: string })[] } | null = null;

const loadLedgers = () => {
  const files = ledgerDir() && fs.existsSync(ledgerDir()) ? fs.readdirSync(ledgerDir()).filter((f) => f.endsWith(".json")).map((f) => path.join(ledgerDir(), f)) : [];
  const stamp = files.map((f) => `${f}:${fs.statSync(f).mtimeMs}`).join("|");
  if (ledgerCache?.stamp === stamp) return ledgerCache.clips;
  const clips = files.flatMap((f) => {
    try {
      const j = JSON.parse(fs.readFileSync(f, "utf8"));
      const list: LedgerClip[] = Array.isArray(j) ? j : (j.clips ?? []);
      const ledger = path.basename(f, ".json");
      return list.map(({ tyler_in_shot, ...c }) => ({
        ...c,
        host_in_shot: hostInShot({ ...c, tyler_in_shot }),
        ledger,
        hay: [c.desc, c.shot, c.set, c.notes, ...(c.themes ?? []), path.basename(c.path)].join(" ").toLowerCase(),
      }));
    } catch {
      return [];
    }
  });
  ledgerCache = { stamp, clips };
  return clips;
};

// Every query word has to appear somewhere in the clip's description, tags or filename.
export const searchLedger = (q: string) => {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const clips = loadLedgers();
  const hits = terms.length ? clips.filter((c) => terms.every((t) => c.hay.includes(t))) : clips;
  return {
    ledgers: [...new Set(clips.map((c) => c.ledger))],
    total: clips.length,
    results: hits.slice(0, 200).map(({ hay: _hay, ...c }) => ({ ...c, exists: fs.existsSync(c.path) })),
  };
};

let thumbChain: Promise<unknown> = Promise.resolve();
// `gone` says nobody is waiting any more, so a folder that was left doesn't hold up the next screen.
// `crop` is the part of the frame to keep, as fractions of its width and height. `turn` is quarter turns clockwise,
// applied before the crop.
export const ensureThumb = (p: string, t: number, crop?: { x: number; y: number; w: number; h: number }, gone?: () => boolean, turn = 0): Promise<string> => {
  const cut = crop ? [crop.w, crop.h, crop.x, crop.y].map((n) => n.toFixed(4)) : null;
  const out = path.join(cacheDirFor(p), `thumb-${t.toFixed(2)}${turn ? `-r${turn}` : ""}${cut ? `-${cut.join("-")}` : ""}.jpg`);
  const spin = ["", "transpose=1,", "hflip,vflip,", "transpose=2,"][turn] ?? "";
  const filter = `${spin}${cut ? `crop=iw*${cut[0]}:ih*${cut[1]}:iw*${cut[2]}:ih*${cut[3]},` : ""}scale=320:-2`;
  if (fs.existsSync(out)) return Promise.resolve(out);
  const next = thumbChain.then(
    () =>
      new Promise<string>((resolve, reject) => {
        if (fs.existsSync(out)) return resolve(out);
        if (gone?.()) return reject(new Error("no longer wanted"));
        // Hardware decode first (a sixth of the CPU on 4K H.264); software if it fails.
        const args = (hw: boolean) => ["-n", "19", "ffmpeg", "-v", "error", "-y", "-threads", "2", "-filter_threads", "1", ...(hw ? ["-hwaccel", "videotoolbox"] : []), "-ss", String(t), "-i", p, "-frames:v", "1", "-vf", filter, "-q:v", "5", out];
        execFile("nice", args(true), frameLimit(true), (hwErr) => {
          if (!hwErr && fs.existsSync(out)) return resolve(out);
          execFile("nice", args(false), frameLimit(false), (err, _o, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve(out)));
        });
      }),
  );
  thumbChain = next.catch(() => {});
  return track("thumbs", next);
};
