// Converts a Remotion draft (Draft JSON: tracks, items and captions) into a project
// file with the same V1..Vn / A1..An tracks; the draft's track names become labels. Zoom/x/y become item geometry with the same cover-fit maths the draft renderer uses; each
// caption becomes one caption page with the draft's caption style.
import fs from "node:fs";
import path from "node:path";
import type { Caption as RemotionCaption } from "@remotion/captions";
import type { EditorStarterAsset } from "../src/components/nle-editor/editor/assets/assets";
import type { EditorStarterItem } from "../src/components/nle-editor/editor/items/item-type";
import type { CaptionsItem } from "../src/components/nle-editor/editor/items/captions/captions-item-type";
import type { TrackType } from "../src/components/nle-editor/editor/state/types";
import { pairAlignedItems } from "../src/components/nle-editor/editor/utils/linking";
import { PROJECT_VERSION, serializeProject, tracksToFile, type ProjectFile } from "../src/local/project-format";
import { probe } from "./media";

// Same shapes as remotion-drafts/src/timeline.ts; copied so the two repos stay independent.
type Source = { path: string; width?: number; height?: number };
type Grade = { contrast?: number; saturation?: number; brightness?: number };
type Clip = { source: string; in: number; out: number; at: number; zoom?: number; x?: number; y?: number; volume?: number; fadeIn?: number; fadeOut?: number; grade?: Grade; note?: string };
type Caption = { text: string; start: number; end: number };
type CaptionStyle = {
  fontFamily?: string; fontWeight?: string; color?: string; scale?: number; positionX?: number; positionY?: number;
  textCase?: "none" | "uppercase" | "capitalize" | "lowercase"; letterSpacing?: number; lineHeight?: number;
  shadowColor?: string; shadowOpacity?: number; shadowBlur?: number; shadowOffsetX?: number; shadowOffsetY?: number;
};
type Track = { name: string; kind: "video" | "audio"; muted?: boolean; clips: Clip[] };
export type Draft = { name: string; fps: number; width: number; height: number; sources: Record<string, Source>; tracks: Track[]; captions?: Caption[]; captionStyle?: CaptionStyle; flashes?: unknown[] };

const DEFAULT_FADE = 0.03; // the draft renderer's default audio fade at every cut
const toDb = (v: number) => (v <= 0.001 ? -60 : Math.max(-60, Math.min(20, +(20 * Math.log10(v)).toFixed(2))));
// "V1 A-roll" → "A-roll": the position becomes the track's name, the rest its label.
const labelFor = (name: string) => name.replace(/^[VA]\d+\s*/i, "").trim() || undefined;

export const importDraft = async (d: Draft): Promise<{ project: ProjectFile; warnings: string[] }> => {
  const warnings: string[] = [];
  const fps = d.fps;
  const W = d.width, H = d.height;
  const f = (s: number) => Math.round(s * fps);
  const assets: Record<string, EditorStarterAsset> = {};
  const items: Record<string, EditorStarterItem> = {};

  for (const [key, s] of Object.entries(d.sources)) {
    if (!fs.existsSync(s.path)) throw new Error(`Missing source ${key}: ${s.path}`);
    const info = await probe(s.path);
    const base = { id: key, path: s.path, filename: path.basename(s.path), size: info.size, mimeType: info.mimeType, remoteUrl: null, remoteFileKey: null };
    assets[key] =
      info.kind === "video"
        ? { ...base, type: "video", durationInSeconds: info.durationInSeconds, hasAudioTrack: info.hasAudio, width: s.width ?? info.width, height: s.height ?? info.height }
        : info.kind === "image"
          ? { ...base, type: "image", width: s.width ?? info.width, height: s.height ?? info.height }
          : { ...base, type: "audio", durationInSeconds: info.durationInSeconds };
  }

  const tracks: TrackType[] = [];
  const videoTracks = d.tracks.filter((t) => t.kind === "video");
  let n = 0;
  const nextId = (prefix: string) => `${prefix}-${++n}`;

  // Draft video tracks are bottom to top; the editor lists tracks top to bottom.
  [...videoTracks].reverse().forEach((t) => {
    const isARoll = t === videoTracks[0];
    const ids: string[] = [];
    for (const c of t.clips) {
      const a = assets[c.source];
      if (!a || a.type !== "video") {
        warnings.push(`${t.name}: ${c.source} is not a video; skipped`);
        continue;
      }
      const sw = a.width, sh = a.height;
      const s = Math.max(W / sw, H / sh) * (c.zoom ?? 1);
      const w = sw * s, h = sh * s;
      const inF = f(c.in);
      const id = nextId("v");
      items[id] = {
        id, type: "video", assetId: c.source, from: f(c.at), durationInFrames: f(c.out) - inF, videoStartFromInSeconds: c.in,
        left: Math.round((W - w) / 2 + (c.x ?? 0)), top: Math.round((H - h) / 2 + (c.y ?? 0)), width: Math.round(w), height: Math.round(h),
        opacity: 1, borderRadius: 0, rotation: 0, playbackRate: 1, keepAspectRatio: true, isDraggingInTimeline: false,
        decibelAdjustment: toDb(c.volume ?? 1),
        audioFadeInDurationInSeconds: c.fadeIn ?? DEFAULT_FADE, audioFadeOutDurationInSeconds: c.fadeOut ?? DEFAULT_FADE,
        fadeInDurationInSeconds: 0, fadeOutDurationInSeconds: 0,
        cropLeft: 0, cropTop: 0, cropRight: 0, cropBottom: 0,
        ...(c.grade ? { grade: c.grade } : {}),
      };
      ids.push(id);
    }
    tracks.push({ id: `track-${t.name.replace(/\W+/g, "-")}`, label: labelFor(t.name), items: ids, hidden: false, muted: Boolean(t.muted), kind: isARoll ? "a-roll" : "overlay" });
  });

  // Captions go on their own overlay track above everything.
  if (d.captions?.length) {
    const st = d.captionStyle ?? {};
    // The basic single-line box (caption-full-video.tsx restyle): fixed width, 2-line reference height, placed by X/Y.
    const boxW = Math.min(W, 900) - 40, boxH = 80 * 1.2 * 2;
    const ids: string[] = [];
    d.captions.forEach((cap, i) => {
      const words = cap.text.split(/\s+/).filter(Boolean);
      const startMs = cap.start * 1000, endMs = cap.end * 1000;
      const step = (endMs - startMs) / Math.max(1, words.length);
      const tokens: RemotionCaption[] = words.map((w, wi) => ({
        text: wi === 0 ? w : ` ${w}`, startMs: Math.round(startMs + wi * step), endMs: Math.round(startMs + (wi + 1) * step), timestampMs: Math.round(startMs + wi * step), confidence: 1,
      }));
      const assetId = `caption-${i + 1}`;
      assets[assetId] = { id: assetId, type: "caption", filename: `caption ${i + 1}`, size: 0, mimeType: "application/json", remoteUrl: null, remoteFileKey: null, captions: tokens };
      const id = nextId("cap");
      const item: CaptionsItem = {
        id, type: "captions", assetId, from: f(cap.start), durationInFrames: Math.max(1, f(cap.end) - f(cap.start)),
        left: Math.round((W - boxW) * ((st.positionX ?? 50) / 100)), top: Math.round((H - boxH) * (1 - (st.positionY ?? 50) / 100)),
        width: boxW, height: boxH, scaleBaseWidth: boxW, scaleBaseHeight: boxH, opacity: 1, rotation: 0, isDraggingInTimeline: false,
        fontFamily: st.fontFamily ?? "Inter", fontStyle: { variant: "normal", weight: st.fontWeight ?? "600" },
        lineHeight: st.lineHeight ?? 1.2, letterSpacing: st.letterSpacing ?? 0, fontSize: 80, align: "center", color: st.color ?? "#ffffff",
        backgroundColor: "#000000", backgroundOpacity: 0, highlightColor: st.color ?? "#ffffff", highlightBackgroundColor: st.color ?? "#ffffff", highlightBackgroundEnabled: false,
        strokeWidth: 0, strokeColor: "#000000",
        shadowColor: st.shadowColor ?? "#000000", shadowOpacity: st.shadowOpacity ?? 0, shadowBlur: st.shadowBlur ?? 0, shadowOffsetX: st.shadowOffsetX ?? 0, shadowOffsetY: st.shadowOffsetY ?? 0,
        direction: "ltr", pageDurationInMilliseconds: 2000, captionStartInSeconds: cap.start, maxLines: 2,
        fadeInDurationInSeconds: 0, fadeOutDurationInSeconds: 0,
        bodyMode: "single-line", captionMode: "body", textTransform: st.textCase ?? "none",
        ...(st.scale && st.scale !== 100 ? { captionScale: st.scale } : {}),
      };
      items[id] = item;
      ids.push(id);
    });
    tracks.unshift({ id: "track-captions", label: "Captions", items: ids, hidden: false, muted: false, kind: "overlay" });
  }

  {
    for (const t of d.tracks.filter((x) => x.kind === "audio")) {
      const ids: string[] = [];
      for (const c of t.clips) {
        const a = assets[c.source];
        if (!a || (a.type !== "audio" && a.type !== "video")) {
          warnings.push(`${t.name}: ${c.source} has no audio; skipped`);
          continue;
        }
        if (a.type === "video") warnings.push(`${t.name}: ${c.source} is a video on an audio track; using it as audio`);
        const inF = f(c.in);
        const id = nextId("a");
        items[id] = {
          id, type: "audio", assetId: c.source, from: f(c.at), durationInFrames: f(c.out) - inF, audioStartFromInSeconds: c.in,
          top: 0, left: 0, width: 100, height: 100, opacity: 1, playbackRate: 1, isDraggingInTimeline: false,
          decibelAdjustment: toDb(c.volume ?? 1),
          audioFadeInDurationInSeconds: c.fadeIn ?? DEFAULT_FADE, audioFadeOutDurationInSeconds: c.fadeOut ?? DEFAULT_FADE,
        } as EditorStarterItem;
        ids.push(id);
      }
      tracks.push({ id: `track-${t.name.replace(/\W+/g, "-")}`, label: labelFor(t.name), items: ids, hidden: false, muted: Boolean(t.muted), kind: "sounds" });
    }
  }

  // An A-roll clip and the mic clip cut to the same range arrive linked, so the editor moves and trims them as one.
  const aRollIds = tracks.find((t) => t.kind === "a-roll")?.items ?? [];
  const soundIds = tracks.filter((t) => t.kind === "sounds").flatMap((t) => t.items);
  for (const [id, linkId] of pairAlignedItems({ items, tracks, ids: [...aRollIds, ...soundIds], newLinkId: () => nextId("link") })) {
    items[id] = { ...items[id], linkId };
  }

  if (d.flashes?.length) warnings.push(`${d.flashes.length} white flash(es) not imported: the editor has no flash item`);

  return {
    project: { version: PROJECT_VERSION, name: d.name, state: { tracks: tracksToFile(tracks), assets, items, fps, compositionWidth: W, compositionHeight: H, deletedAssets: [] } },
    warnings,
  };
};

// Writes <draft>.editor.json next to the draft unless `out` is given. Never overwrites the draft.
export const importDraftFile = async (draftPath: string, out?: string) => {
  const draft = JSON.parse(fs.readFileSync(draftPath, "utf8")) as Draft;
  const { project, warnings } = await importDraft(draft);
  const target = out ?? draftPath.replace(/\.json$/, "") + ".editor.json";
  if (path.resolve(target) === path.resolve(draftPath)) throw new Error("Refusing to overwrite the draft itself");
  fs.writeFileSync(target, serializeProject(project));
  for (const w of warnings) console.warn(`import: ${w}`);
  return target;
};
