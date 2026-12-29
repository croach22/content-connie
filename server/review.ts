// Client review for clip episodes: versions, the approve gate, comments and the outbox manifest.
// Reads <episode>/project/ (clips.json, words/, compositions/, renders/) and writes only <episode>/Connie/.
// The manifest is the one thing an outside page may see: approved versions and public comments only.
import fs from "node:fs";
import { workDir } from "./places";
import { config } from "./config";
import os from "node:os";
import path from "node:path";
import type { Caption as RemotionCaption } from "@remotion/captions";
import type { EditorStarterAsset } from "../src/components/nle-editor/editor/assets/assets";
import type { CaptionsItem } from "../src/components/nle-editor/editor/items/captions/captions-item-type";
import type { EditorStarterItem } from "../src/components/nle-editor/editor/items/item-type";
import type { ReviewComment, TrackType } from "../src/components/nle-editor/editor/state/types";
import { PROJECT_VERSION, serializeProject, tracksToFile } from "../src/local/project-format";
import { nice, probe } from "./media";

// The folder of epNN episodes, from Settings. Empty when none is set, so no folder matches.
export const episodesRoot = () => config().reviewRoot ?? "";

type Seg = [number, number];
type Word = { text: string; start: number; end: number };
type Page = { start: number; duration: number; text: string; words: string[]; bottom: number };
export type Version = {
  id: string;
  publicN: number | null;
  internalName: string;
  duration: number;
  segments: Seg[];
  render: string;
  preview: string | null;
  createdAt: string;
  approvedAt?: string;
  timeline?: string;
};
export type ClipStatus = "internal" | "approved" | "changes_requested" | "client_approved";
export type ReviewClip = { key: string; rank: number; title: string; status: ClipStatus; sharedVersionId: string | null; versions: Version[] };
export type Review = { episode: string; title?: string; dir: string; source: { file: string; path: string; fps: number }; clips: ReviewClip[] };
export type Comment = {
  id: string;
  clip: string;
  versionId: string;
  clipSeconds: number;
  endSeconds?: number; // set on a range note; always after clipSeconds
  frame: number;
  fps: number;
  source: { file: string; seconds: number; segment: number } | null;
  text: string;
  author: { name: string; role: "editor" | "client" | "agent" };
  visibility: "public" | "internal";
  kind: "note" | "change_note" | "approval";
  parentId: string | null;
  number: number;
  resolved: boolean;
  near: string;
  origin: "local" | "outside" | "timeline";
  remoteId?: string;
  createdAt: string;
};

const reviewPath = (ep: string) => path.join(workDir(ep), "review.json");
const commentsPath = (ep: string) => path.join(workDir(ep), "comments.json");
const manifestPath = (ep: string) => path.join(workDir(ep), "outbox", "manifest.json");
const readJson = <T>(p: string, fallback: T): T => (fs.existsSync(p) ? (JSON.parse(fs.readFileSync(p, "utf8")) as T) : fallback);
const writeJson = (p: string, v: unknown) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(v, null, 2) + "\n");
  fs.renameSync(tmp, p);
};

// Only folders under the review folder with a project/clips.json count as episodes.
const episodeDir = (ep: string) => {
  const dir = /^ep\d+$/.test(ep) ? path.join(episodesRoot(), ep) : path.resolve(ep);
  if (path.dirname(dir) !== episodesRoot() || !fs.existsSync(path.join(dir, "project", "clips.json"))) throw new Error(`Not a clip episode: ${ep}`);
  return dir;
};
export const listEpisodes = () =>
  episodesRoot() && fs.existsSync(episodesRoot())
    ? fs
        .readdirSync(episodesRoot())
        .filter((n) => /^ep\d+$/.test(n) && fs.existsSync(path.join(episodesRoot(), n, "project", "clips.json")))
        .sort()
        .map((n) => ({ name: n, dir: path.join(episodesRoot(), n), registered: fs.existsSync(reviewPath(path.join(episodesRoot(), n))) }))
    : [];

type ClipsEntry = { name: string; title: string; segments: Seg[]; words_src?: string; exact?: boolean };
// Stable clip key across drafts: "4-no-big-authority-tight" and "-v5a" variants share "4-no-big-authority".
const clipKey = (c: ClipsEntry) =>
  c.words_src ? path.basename(c.words_src).replace(/-(merged|tight|fillers)\.json$/, "") : c.name.replace(/-(tight|v\d+[a-z]?)$/, "");

const decode = (s: string) => s.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
// Caption pages exactly as build.py wrote them: start, duration, final text, and the pill's distance from the bottom.
export const parsePages = (html: string): Page[] => {
  const pages: Page[] = [];
  const re = /class="clip cap" data-start="([\d.]+)" data-duration="([\d.]+)"([^>]*)><div class="pill">(.*?)<\/div><\/div>/g;
  for (const m of html.matchAll(re)) {
    const words = [...m[4].matchAll(/<span[^>]*>(.*?)<\/span>/g)].map((w) => decode(w[1]));
    const pad = m[3].match(/padding-bottom:\s*(\d+)px/);
    pages.push({ start: +m[1], duration: +m[2], text: words.join(" "), words, bottom: pad ? +pad[1] : 138 });
  }
  return pages;
};

const projectDir = (ep: string) => path.join(ep, "project");
const loadClipsJson = (ep: string) => readJson<ClipsEntry[]>(path.join(projectDir(ep), "clips.json"), []);
const wordsFor = (ep: string, name: string) => readJson<{ duration: number; segments: Seg[]; words: Word[] }>(path.join(projectDir(ep), "words", `${name}.json`), { duration: 0, segments: [], words: [] });
const previewFor = (ep: string, key: string) => {
  const p = path.join(ep, "previews", `${path.basename(ep)}-${key}-preview.mp4`);
  return fs.existsSync(p) ? p : null;
};

// Adds the episode, or a new internal draft for any clip whose render or cut changed since its last version.
export const register = async (epArg: string): Promise<Review> => {
  const ep = episodeDir(epArg);
  const src = fs.readdirSync(path.join(ep, "src")).find((f) => /\.(mp4|mov)$/i.test(f) && !f.startsWith("."));
  if (!src) throw new Error(`No source video in ${ep}/src`);
  const srcPath = path.join(ep, "src", src);
  const prev = readJson<Review | null>(reviewPath(ep), null);
  const review: Review = prev ?? { episode: path.basename(ep), dir: ep, source: { file: src, path: srcPath, fps: (await probe(srcPath)).fps }, clips: [] };
  const entries = loadClipsJson(ep);
  entries.forEach((c, i) => {
    const key = clipKey(c);
    const w = wordsFor(ep, c.name);
    const segments = w.segments.length ? w.segments : c.segments;
    const render = path.join(projectDir(ep), "renders", `clip-${c.name}.mp4`);
    let clip = review.clips.find((x) => x.key === key);
    if (!clip) {
      clip = { key, rank: Number(key.split("-")[0]) || i + 1, title: c.title, status: "internal", sharedVersionId: null, versions: [] };
      review.clips.push(clip);
    }
    const last = clip.versions.at(-1);
    if (last && last.internalName === c.name && JSON.stringify(last.segments) === JSON.stringify(segments)) return;
    const id = `v${clip.versions.length + 1}`;
    const v: Version = { id, publicN: null, internalName: c.name, duration: w.duration || segments.reduce((s, [a, b]) => s + b - a, 0), segments, render, preview: previewFor(ep, key), createdAt: new Date().toISOString() };
    freeze(ep, key, v, c);
    clip.versions.push(v);
  });
  review.clips.sort((a, b) => a.rank - b.rank);
  writeJson(reviewPath(ep), review);
  return review;
};

// Each version keeps its own copy of the cut, words and caption pages, so later re-cuts can't rewrite history.
const freeze = (ep: string, key: string, v: Version, entry: ClipsEntry) => {
  const dir = path.join(workDir(ep), "versions", key, v.id);
  const html = path.join(projectDir(ep), "compositions", `clip-${v.internalName}.html`);
  writeJson(path.join(dir, "clip.json"), entry);
  writeJson(path.join(dir, "words.json"), wordsFor(ep, v.internalName));
  writeJson(path.join(dir, "pages.json"), fs.existsSync(html) ? parsePages(fs.readFileSync(html, "utf8")) : []);
};
const frozen = <T>(ep: string, key: string, vid: string, file: string, fallback: T) => readJson<T>(path.join(workDir(ep), "versions", key, vid, file), fallback);

export const load = (epArg: string) => {
  const ep = episodeDir(epArg);
  const review = readJson<Review | null>(reviewPath(ep), null);
  if (!review) throw new Error(`Episode not registered yet: ${ep}`);
  return { ep, review };
};
const findVersion = (review: Review, key: string, vid?: string) => {
  const clip = review.clips.find((c) => c.key === key);
  if (!clip) throw new Error(`No clip ${key}`);
  const v = vid ? clip.versions.find((x) => x.id === vid) : clip.versions.at(-1);
  if (!v) throw new Error(`No version ${vid} of ${key}`);
  return { clip, v };
};

// Clip time → source time through the version's segments (the clip→source map).
export const toSource = (segments: Seg[], t: number) => {
  let acc = 0;
  for (let k = 0; k < segments.length; k++) {
    const [a, b] = segments[k];
    if (t < acc + (b - a) || k === segments.length - 1) return { seconds: +(a + Math.min(t - acc, b - a)).toFixed(3), segment: k };
    acc += b - a;
  }
  return null;
};
const nearText = (words: Word[], t: number) => words.filter((w) => w.end >= t - 10 && w.start <= t + 10).map((w) => w.text).join(" ");

// Timeline notes typed in the editor's Comments tab, read in as internal comments.
const timelineComments = (review: Review, clip: ReviewClip): Comment[] =>
  clip.versions.flatMap((v) => {
    if (!v.timeline || !fs.existsSync(v.timeline)) return [];
    const st = JSON.parse(fs.readFileSync(v.timeline, "utf8")).state as { fps: number; comments?: ReviewComment[] };
    return (st.comments ?? []).map((c, i) => ({
      id: `tl-${c.id}`, clip: clip.key, versionId: v.id, clipSeconds: +(c.frame / st.fps).toFixed(3), frame: c.frame, fps: st.fps,
      source: c.source ? { file: c.source.file, seconds: c.source.seconds, segment: -1 } : null,
      text: c.text, author: { name: "Editor", role: "editor" as const }, visibility: "internal" as const, kind: "note" as const,
      parentId: null, number: 1000 + i, resolved: Boolean(c.resolved), near: "", origin: "timeline" as const, createdAt: c.createdAt,
    }));
  });

export const allComments = (ep: string) => readJson<{ comments: Comment[] }>(commentsPath(ep), { comments: [] }).comments;

export const view = (epArg: string) => {
  const { ep, review } = load(epArg);
  const stored = allComments(ep);
  const clips = review.clips.map((clip) => ({
    ...clip,
    versions: clip.versions.map((v) => ({ ...v, timelineDiff: v.timeline ? timelineDiff(v) : null })),
    comments: [...stored.filter((c) => c.clip === clip.key), ...timelineComments(review, clip)],
  }));
  return { ...review, clips, manifest: readJson(manifestPath(ep), null) };
};

export type NewComment = { clip: string; versionId?: string; clipSeconds: number; endSeconds?: number; text: string; author?: { name: string; role?: Comment["author"]["role"] }; visibility?: Comment["visibility"]; kind?: Comment["kind"]; parentId?: string | null; remoteId?: string; createdAt?: string };
const nextId = () => `c-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const addTo = (ep: string, review: Review, n: NewComment, origin: Comment["origin"]): Comment => {
  const text = String(n.text ?? "").trim();
  if (!text) throw new Error("Empty comment");
  const { clip, v } = findVersion(review, n.clip, n.versionId);
  const comments = allComments(ep);
  if (n.remoteId) {
    const dupe = comments.find((c) => c.remoteId === n.remoteId);
    if (dupe) return dupe;
  }
  const t = Math.max(0, Math.min(v.duration, Number(n.clipSeconds) || 0));
  const end = Math.min(v.duration, Number(n.endSeconds) || 0);
  const s = toSource(v.segments, t);
  const words = frozen<{ words: Word[] }>(ep, clip.key, v.id, "words.json", { words: [] }).words;
  const parent = n.parentId ? comments.find((c) => c.id === n.parentId) : undefined;
  if (n.parentId && !parent) throw new Error("Reply to a missing comment");
  const c: Comment = {
    id: nextId(), clip: clip.key, versionId: v.id, clipSeconds: +t.toFixed(3), ...(!n.parentId && end > t + 0.05 ? { endSeconds: +end.toFixed(3) } : {}), frame: Math.round(t * review.source.fps), fps: review.source.fps,
    source: s ? { file: review.source.file, ...s } : null, text,
    author: { name: (n.author?.name ?? "Editor").slice(0, 60), role: n.author?.role ?? "editor" },
    visibility: n.visibility === "public" ? "public" : "internal", kind: n.kind ?? "note",
    parentId: parent?.id ?? null, number: comments.filter((x) => x.clip === clip.key && x.versionId === v.id && !x.parentId).length + 1,
    resolved: false, near: nearText(words, t), origin, ...(n.remoteId ? { remoteId: n.remoteId } : {}), createdAt: n.createdAt ?? new Date().toISOString(),
  };
  if (c.parentId) c.number = parent!.number;
  writeJson(commentsPath(ep), { comments: [...comments, c] });
  return c;
};

export const addComment = (epArg: string, n: NewComment) => {
  const { ep, review } = load(epArg);
  const c = addTo(ep, review, n, "local");
  if (c.visibility === "public") writeManifest(ep, review);
  return c;
};

export const setResolved = (epArg: string, id: string, resolved: boolean) => {
  const { ep } = load(epArg);
  const comments = allComments(ep);
  const c = comments.find((x) => x.id === id);
  if (!c) throw new Error(`No comment ${id}`);
  c.resolved = resolved;
  writeJson(commentsPath(ep), { comments });
  return c;
};

// The approve gate. Approving numbers the version (the V the client sees) and puts it in the outbox.
export const approve = (epArg: string, key: string, vid: string) => {
  const { ep, review } = load(epArg);
  const { clip, v } = findVersion(review, key, vid);
  if (v.publicN == null) v.publicN = Math.max(0, ...clip.versions.map((x) => x.publicN ?? 0)) + 1;
  v.approvedAt = new Date().toISOString();
  clip.sharedVersionId = v.id;
  clip.status = "approved";
  writeJson(reviewPath(ep), review);
  return writeManifest(ep, review);
};
export const withdraw = (epArg: string, key: string) => {
  const { ep, review } = load(epArg);
  const { clip } = findVersion(review, key);
  clip.sharedVersionId = null;
  clip.status = "internal";
  writeJson(reviewPath(ep), review);
  return writeManifest(ep, review);
};

// What leaves the Mac. Built by filtering, so an internal note or an unapproved draft can't slip in.
export const buildManifest = (review: Review, comments: Comment[]) => ({
  episode: review.episode,
  generatedAt: new Date().toISOString(),
  clips: review.clips
    .filter((c) => c.sharedVersionId)
    .map((c) => {
      const v = c.versions.find((x) => x.id === c.sharedVersionId)!;
      const pub = comments.filter((x) => x.clip === c.key && x.versionId === v.id && x.visibility === "public");
      // Renumbered among public notes only, so a gap can't hint that internal ones exist.
      const roots = pub.filter((x) => !x.parentId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      const num = new Map(roots.map((x, i) => [x.id, i + 1]));
      return {
        key: c.key, rank: c.rank, title: c.title, status: c.status,
        version: { id: v.id, n: v.publicN, duration: v.duration, media: `${review.episode}-${c.key}-V${v.publicN}.mp4` },
        comments: pub
          .filter((x) => !x.parentId || num.has(x.parentId))
          .map(({ id, clipSeconds, endSeconds, text, author, kind, parentId, createdAt }) => ({ id, clipSeconds, ...(endSeconds ? { endSeconds } : {}), text, author: { name: author.name, role: author.role }, kind, parentId, number: num.get(parentId ?? id)!, createdAt })),
      };
    }),
});
export const writeManifest = (ep: string, review: Review) => {
  const m = buildManifest(review, allComments(ep));
  writeJson(manifestPath(ep), m);
  return m;
};
export const manifest = (epArg: string) => {
  const { ep, review } = load(epArg);
  return buildManifest(review, allComments(ep));
};
// The only media an outside viewer can fetch: the shared version's preview, else its cleaned 1080p copy
// (renders carry the renderer's name in their tags, so they never go out as they are).
export const sharedMedia = async (epArg: string, key: string) => {
  const { review } = load(epArg);
  const clip = review.clips.find((c) => c.key === key && c.sharedVersionId);
  const v = clip?.versions.find((x) => x.id === clip.sharedVersionId);
  if (!v) return null;
  return v.preview && fs.existsSync(v.preview) ? v.preview : ((await sharedDownload(epArg, key))?.file ?? null);
};

export const setTitle = (epArg: string, title: string) => {
  const { ep, review } = load(epArg);
  review.title = String(title).trim().slice(0, 120) || undefined;
  writeJson(reviewPath(ep), review);
  return review.title;
};

// White-label name on the client page, from config.json; the editor's public replies show under it.
export const brand = () => config().reviewBrand;

// Everything the client page receives, built field by field from the manifest. Outputs only: never paths,
// segments, words, internal notes, file names or anything about how a clip was made.
export const clientBundle = () => ({
  brand: brand(),
  episodes: listEpisodes()
    .filter((e) => e.registered)
    .map((e) => {
      const { ep, review } = load(e.dir);
      const m = buildManifest(review, allComments(ep));
      if (!m.clips.length) return null;
      const number = Number(review.episode.replace(/\D/g, ""));
      const clips = [...m.clips].sort((a, b) => a.rank - b.rank).map((c) => {
        const v = review.clips.find((x) => x.key === c.key)!.versions.find((x) => x.id === c.version.id)!;
        const pages = frozen<Page[]>(ep, c.key, v.id, "pages.json", []);
        return {
          id: c.key,
          title: c.title,
          version: c.version.n,
          shared: v.approvedAt ?? null,
          duration: +v.duration.toFixed(2),
          status: c.status === "client_approved" ? "approved" : c.status === "changes_requested" ? "notes" : "review",
          captions: pages.map((p) => [+p.start.toFixed(2), +p.duration.toFixed(2), p.text] as const),
          notes: c.comments.map((n) => ({
            id: n.id, n: n.number, at: +n.clipSeconds.toFixed(2), ...(n.endSeconds ? { end: +n.endSeconds.toFixed(2) } : {}), text: n.text, kind: n.kind, parent: n.parentId, at_iso: n.createdAt,
            by: n.author.role === "client" ? n.author.name : brand().name, client: n.author.role === "client",
          })),
        };
      });
      return { id: review.episode, number, title: review.title ?? `Episode ${number}`, shared: clips.map((c) => c.shared).filter(Boolean).sort()[0] ?? null, clips };
    })
    .filter((e) => e !== null),
});

const sharedVersion = (review: Review, key: string) => {
  const clip = review.clips.find((c) => c.key === key && c.sharedVersionId);
  const v = clip?.versions.find((x) => x.id === clip.sharedVersionId);
  return clip && v ? { clip, v } : null;
};
// A still for the clip card, from the shared version only.
export const sharedPoster = async (epArg: string, key: string) => {
  const { ep, review } = load(epArg);
  const sv = sharedVersion(review, key);
  const src = await sharedMedia(epArg, key);
  if (!sv || !src) return null;
  const out = path.join(workDir(ep), "outbox", "posters", `${key}-${sv.v.id}.jpg`);
  if (!fs.existsSync(out)) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    await nice("ffmpeg", ["-v", "error", "-y", "-ss", String(Math.min(2, sv.v.duration / 3)), "-i", src, "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "4", out]);
  }
  return out;
};
// The 1080p download: a stream copy of the render with every metadata tag dropped (renders carry the
// renderer's name). Kept beside the renders on the external drive, made on first request.
export const sharedDownload = async (epArg: string, key: string) => {
  const { review } = load(epArg);
  const sv = sharedVersion(review, key);
  if (!sv || !fs.existsSync(sv.v.render)) return null;
  const out = path.join(path.dirname(path.dirname(fs.realpathSync(sv.v.render))), "deliver", review.episode, `${key}-V${sv.v.publicN}.mp4`);
  if (!fs.existsSync(out)) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const tmp = out.replace(/\.mp4$/, ".tmp.mp4");
    await nice("ffmpeg", ["-v", "error", "-y", "-i", sv.v.render, "-map", "0", "-c", "copy", "-map_metadata", "-1", "-map_metadata:s", "-1", "-fflags", "+bitexact", "-movflags", "+faststart", tmp]);
    fs.renameSync(tmp, out);
  }
  const name = `Ep${String(review.episode.replace(/\D/g, "")).padStart(2, "0")} - ${sv.clip.title.replace(/[^\w ,.'-]/g, "")} - V${sv.v.publicN}.mp4`;
  return { file: out, name };
};

// Comments from the outside page (or pulled from the Artifact). Forced public, only on the shared version.
export const addOutsideComment = (epArg: string, n: NewComment) => {
  const { ep, review } = load(epArg);
  const clip = review.clips.find((c) => c.key === n.clip);
  if (!clip?.sharedVersionId) throw new Error("That clip isn't shared");
  const name = String(n.author?.name ?? "").trim();
  if (!name) throw new Error("Name required");
  if (n.parentId && allComments(ep).find((c) => c.id === n.parentId)?.visibility !== "public") throw new Error("Reply to a missing comment");
  const c = addTo(ep, review, { ...n, versionId: clip.sharedVersionId, visibility: "public", author: { name, role: "client" }, kind: n.kind === "approval" ? "approval" : "note" }, "outside");
  if (c.kind === "approval") clip.status = "client_approved";
  else if (!c.parentId) clip.status = "changes_requested";
  writeJson(reviewPath(ep), review);
  writeManifest(ep, review);
  return c;
};

// Editable timeline for one version, built from the source: picture and dialogue per segment, the bed, the pages.
export const importTimeline = async (epArg: string, key: string, vid: string) => {
  const { ep, review } = load(epArg);
  const { v } = findVersion(review, key, vid);
  const out = path.join(workDir(ep), "timelines", `${key}-${v.id}.editor.json`);
  if (!fs.existsSync(out)) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, serializeProject(await buildTimeline(ep, review, key, v)));
  }
  v.timeline = out;
  writeJson(reviewPath(ep), review);
  return out;
};

const musicFor = (ep: string, name: string) => {
  const mix = path.join(projectDir(ep), "mix.py");
  if (!fs.existsSync(mix)) return null;
  const m = fs.readFileSync(mix, "utf8").match(new RegExp(`"${name}":\\s*"([^"]+)"`));
  return m && config().musicDir && fs.existsSync(path.join(config().musicDir!, m[1])) ? path.join(config().musicDir!, m[1]) : null;
};

const buildTimeline = async (ep: string, review: Review, key: string, v: Version) => {
  const fps = review.source.fps;
  const f = (s: number) => Math.round(s * fps);
  const W = 1920, H = 1080;
  const src = await probe(review.source.path);
  const assets: Record<string, EditorStarterAsset> = {
    SRC: { id: "SRC", path: review.source.path, filename: review.source.file, size: src.size, mimeType: src.mimeType, remoteUrl: null, remoteFileKey: null, type: "video", durationInSeconds: src.durationInSeconds, hasAudioTrack: src.hasAudio, width: src.width, height: src.height },
  } as Record<string, EditorStarterAsset>;
  const items: Record<string, EditorStarterItem> = {};
  const tracks: TrackType[] = [];
  const pic: string[] = [], dia: string[] = [];
  let at = 0;
  v.segments.forEach(([a, b], i) => {
    const dur = f(at + (b - a)) - f(at);
    items[`v${i + 1}`] = {
      id: `v${i + 1}`, type: "video", assetId: "SRC", from: f(at), durationInFrames: dur, videoStartFromInSeconds: a,
      left: 0, top: 0, width: W, height: H, opacity: 1, borderRadius: 0, rotation: 0, playbackRate: 1, keepAspectRatio: true, isDraggingInTimeline: false,
      decibelAdjustment: -60, audioFadeInDurationInSeconds: 0, audioFadeOutDurationInSeconds: 0, fadeInDurationInSeconds: 0, fadeOutDurationInSeconds: 0,
      cropLeft: 0, cropTop: 0, cropRight: 0, cropBottom: 0,
    } as EditorStarterItem;
    items[`d${i + 1}`] = {
      id: `d${i + 1}`, type: "audio", assetId: "SRC", from: f(at), durationInFrames: dur, audioStartFromInSeconds: a,
      top: 0, left: 0, width: 100, height: 100, opacity: 1, playbackRate: 1, isDraggingInTimeline: false,
      decibelAdjustment: 0, audioFadeInDurationInSeconds: 0.012, audioFadeOutDurationInSeconds: 0.012,
    } as EditorStarterItem;
    pic.push(`v${i + 1}`);
    dia.push(`d${i + 1}`);
    at += b - a;
  });

  // The white pill: Manrope 600, white box radius 10 / pad 22, spoken words dark, the rest grey.
  const pages = frozen<Page[]>(ep, key, v.id, "pages.json", []);
  const words = frozen<{ words: Word[] }>(ep, key, v.id, "words.json", { words: [] }).words;
  const capIds: string[] = [];
  pages.forEach((pg, i) => {
    // Pages merge words ("data for SEO" → "DataForSEO"), so match by the page's time window, not by index.
    const inPage = words.filter((w) => w.start >= pg.start - 0.02 && w.start < pg.start + pg.duration - 0.01);
    const exact = inPage.length === pg.words.length;
    const tokens: RemotionCaption[] = pg.words.map((text, j) => {
      const start = exact ? inPage[j].start : pg.start + (j * pg.duration) / pg.words.length;
      const end = exact ? inPage[j].end : pg.start + ((j + 1) * pg.duration) / pg.words.length;
      return { text: j === 0 ? text : ` ${text}`, startMs: Math.round(Math.max(start, pg.start) * 1000), endMs: Math.round(end * 1000), timestampMs: Math.round(start * 1000), confidence: 1 };
    });
    const assetId = `caption-${i + 1}`;
    assets[assetId] = { id: assetId, type: "caption", filename: `page ${i + 1}`, size: 0, mimeType: "application/json", remoteUrl: null, remoteFileKey: null, captions: tokens } as EditorStarterAsset;
    const boxW = 1600, boxH = 96;
    const item: CaptionsItem = {
      id: `cap${i + 1}`, type: "captions", assetId, from: f(pg.start), durationInFrames: Math.max(1, f(pg.start + pg.duration) - f(pg.start)),
      left: (W - boxW) / 2, top: H - (pg.bottom ?? 138) - boxH, width: boxW, height: boxH, scaleBaseWidth: boxW, scaleBaseHeight: boxH,
      opacity: 1, rotation: 0, isDraggingInTimeline: false,
      fontFamily: "Manrope", fontStyle: { variant: "normal", weight: "600" }, lineHeight: 1.2, letterSpacing: 0, fontSize: 53, fontPx: 53, align: "center",
      color: "#c4c4c4", backgroundColor: "#ffffff", backgroundOpacity: 1, backgroundCornerRadius: 10, backgroundPadding: 22,
      highlightColor: "#111111", highlightBackgroundColor: "#ffffff", highlightBackgroundEnabled: false,
      strokeWidth: 0, strokeColor: "#000000", shadowColor: "#000000", shadowOpacity: 0, shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
      direction: "ltr", pageDurationInMilliseconds: Math.round(pg.duration * 1000), captionStartInSeconds: pg.start, maxLines: 1,
      fadeInDurationInSeconds: 0, fadeOutDurationInSeconds: 0, bodyMode: "single-line", captionMode: "body", textTransform: "none",
      exactPage: true, keepPages: true, linesPerPage: 1, lineBreaks: [],
    };
    items[item.id] = item;
    capIds.push(item.id);
  });

  tracks.push({ id: "track-V2", label: "Captions", items: capIds, hidden: false, muted: false, kind: "overlay" } as TrackType);
  tracks.push({ id: "track-V1", label: "Picture", items: pic, hidden: false, muted: true, kind: "a-roll" } as TrackType);
  tracks.push({ id: "track-A1", label: "Dialogue", items: dia, hidden: false, muted: false, kind: "sounds" } as TrackType);

  // Bed level is approximate: mix.py sets it from measured loudness and doesn't save the gain.
  const bed = musicFor(ep, v.internalName);
  if (bed) {
    const m = await probe(bed);
    assets.BED = { id: "BED", path: bed, filename: path.basename(bed), size: m.size, mimeType: m.mimeType, remoteUrl: null, remoteFileKey: null, type: "audio", durationInSeconds: m.durationInSeconds } as EditorStarterAsset;
    items.bed = {
      id: "bed", type: "audio", assetId: "BED", from: 0, durationInFrames: Math.min(f(v.duration), f(m.durationInSeconds)), audioStartFromInSeconds: 0,
      top: 0, left: 0, width: 100, height: 100, opacity: 1, playbackRate: 1, isDraggingInTimeline: false,
      decibelAdjustment: -26, audioFadeInDurationInSeconds: 1, audioFadeOutDurationInSeconds: 2,
    } as EditorStarterItem;
    tracks.push({ id: "track-A2", label: "Music", items: ["bed"], hidden: false, muted: false, kind: "music" } as TrackType);
  }

  return { version: PROJECT_VERSION, name: `${review.episode} ${key} ${v.id}`, state: { tracks: tracksToFile(tracks), assets, items, fps, compositionWidth: W, compositionHeight: H, deletedAssets: [] } };
};

// How the editor's timeline edits differ from the render's cut, in source seconds: the input to a re-cut.
export const timelineSegments = (timeline: string): Seg[] => {
  const st = JSON.parse(fs.readFileSync(timeline, "utf8")).state;
  const v1 = (st.tracks as { id: string; items: string[] }[]).find((t) => t.id === "track-V1");
  return (v1?.items ?? [])
    .map((id) => st.items[id])
    .filter((it) => it?.type === "video")
    .sort((a, b) => a.from - b.from)
    .map((it) => [+it.videoStartFromInSeconds.toFixed(3), +(it.videoStartFromInSeconds + it.durationInFrames / st.fps).toFixed(3)] as Seg);
};
const timelineDiff = (v: Version) => {
  if (!v.timeline || !fs.existsSync(v.timeline)) return null;
  const now = timelineSegments(v.timeline);
  const tol = 0.04; // timeline edges land on whole frames
  const same = now.length === v.segments.length && now.every(([a, b], i) => Math.abs(a - v.segments[i][0]) < tol && Math.abs(b - v.segments[i][1]) < tol);
  return same ? { changed: false as const } : { changed: true as const, segments: now, duration: +now.reduce((s, [a, b]) => s + b - a, 0).toFixed(3) };
};
