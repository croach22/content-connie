// The project file on disk: the editor's UndoableState plus a name, with media referenced by absolute `path`
// and tracks in NLE order (V1..Vn, then A1..An). Inside the editor V1 is the magnetic A-roll row,
// higher V tracks overlays, and every A track a generic audio row. URLs are derived from `path` on
// load and stripped on save, so Claude only ever writes paths. Shared by browser, server and render.
import type { EditorStarterAsset } from "@/components/nle-editor/editor/assets/assets";
import type { TrackType, UndoableState } from "@/components/nle-editor/editor/state/types";
import { isAudioKind } from "@/components/nle-editor/editor/tracks/track-kinds";

export const PROJECT_VERSION = 1;
export const PEAKS_PER_SEC = 100;

export type FileTrack = {
  id: string;
  /** Positional, rewritten on every save: V1 is the bottom video track, A1 the first audio track. */
  name?: string;
  type: "video" | "audio";
  /** Free description, e.g. "Music". */
  label?: string;
  items: string[];
  hidden?: boolean;
  muted?: boolean;
  height?: number;
};

export type FileState = Omit<UndoableState, "tracks"> & { tracks: FileTrack[] };

export type ProjectFile = {
  version: number;
  name: string;
  state: FileState;
};

const isFileTrack = (t: FileTrack | TrackType): t is FileTrack => "type" in t && (t.type === "video" || t.type === "audio");

// File order (V1..Vn, A1..An) → editor order (top video row first, V1 lowest, then audio).
const tracksToEditor = (tracks: (FileTrack | TrackType)[]): TrackType[] => {
  if (!tracks.some(isFileTrack)) return tracks as TrackType[];
  const video = tracks.filter((t) => isFileTrack(t) && t.type === "video") as FileTrack[];
  const audio = tracks.filter((t) => isFileTrack(t) && t.type === "audio") as FileTrack[];
  const toTrack = (t: FileTrack, kind: TrackType["kind"]): TrackType => ({
    id: t.id, items: t.items, hidden: Boolean(t.hidden), muted: Boolean(t.muted), kind, ...(t.label ? { label: t.label } : {}), ...(t.height ? { height: t.height } : {}),
  });
  return [...video.map((t, i) => toTrack(t, i === 0 ? "a-roll" : "overlay")).reverse(), ...audio.map((t) => toTrack(t, "sounds"))];
};

// Editor order → file order, with positional names.
export const tracksToFile = (tracks: TrackType[]): FileTrack[] => {
  const video = tracks.filter((t) => !isAudioKind(t.kind)).reverse();
  const audio = tracks.filter((t) => isAudioKind(t.kind));
  const toFile = (t: TrackType, type: "video" | "audio", name: string): FileTrack => ({
    id: t.id, name, type, ...(t.label ? { label: t.label } : {}), items: t.items, hidden: t.hidden, muted: t.muted, ...(t.height ? { height: t.height } : {}),
  });
  return [...video.map((t, i) => toFile(t, "video", `V${i + 1}`)), ...audio.map((t, i) => toFile(t, "audio", `A${i + 1}`))];
};

const DERIVED_FIELDS = ["remoteUrl", "trickplayUrl", "waveformIndex", "highResUrl", "fullUrl"] as const;

export const encodePath = (p: string) => p.split("/").map(encodeURIComponent).join("/");
export const mediaUrl = (origin: string, p: string) => `${origin}/media${encodePath(p)}`;
export const proxyUrl = (origin: string, p: string) => `${origin}/api/proxy/file?path=${encodeURIComponent(p)}`;
export const trickplayUrl = (origin: string, p: string) => `${origin}/api/trickplay/index.m3u8?path=${encodeURIComponent(p)}`;
export const waveformUrl = (origin: string, p: string) => `${origin}/api/waveform?path=${encodeURIComponent(p)}`;

const withUrls = (asset: EditorStarterAsset, origin: string): EditorStarterAsset => {
  if (!asset.path) return asset;
  const base = { ...asset, remoteUrl: mediaUrl(origin, asset.path), remoteFileKey: "local" };
  if (base.type === "video" || base.type === "audio") {
    const waveformIndex = {
      version: 2 as const,
      assetId: base.id,
      durationSec: base.durationInSeconds,
      numPeaks: Math.ceil(base.durationInSeconds * PEAKS_PER_SEC),
      peaksPerSec: PEAKS_PER_SEC,
      format: "float32_peak_mono",
      audioSampleRate: 48000,
      waveformUrl: waveformUrl(origin, asset.path),
    };
    if (base.type === "video") {
      return { ...base, trickplayUrl: trickplayUrl(origin, asset.path), waveformIndex: base.hasAudioTrack ? waveformIndex : null };
    }
    return { ...base, waveformIndex };
  }
  return base;
};

// File → editor state: every asset with a path gets its URLs for this server.
export const hydrateState = (state: FileState | UndoableState, origin: string): UndoableState => ({
  ...state,
  tracks: tracksToEditor(state.tracks),
  deletedAssets: state.deletedAssets ?? [],
  assets: Object.fromEntries(Object.entries(state.assets).map(([id, a]) => [id, withUrls(a, origin)])),
});

// Editor state → file: drop the derived URLs and transient flags so the JSON is stable and hand-editable.
export const dehydrateState = (state: UndoableState): FileState => ({
  ...state,
  tracks: tracksToFile(state.tracks),
  deletedAssets: [],
  assets: Object.fromEntries(
    Object.entries(state.assets).map(([id, a]) => {
      if (!a.path) return [id, a];
      const copy: Record<string, unknown> = { ...a };
      for (const f of DERIVED_FIELDS) delete copy[f];
      delete copy.remoteFileKey;
      return [id, copy as EditorStarterAsset];
    }),
  ),
  items: Object.fromEntries(
    Object.entries(state.items).map(([id, it]) => [id, { ...it, isDraggingInTimeline: false }]),
  ),
});

export const serializeProject = (p: ProjectFile) => JSON.stringify(p, null, 2) + "\n";

export const emptyProject = (name: string, width = 1080, height = 1920, fps = 30): ProjectFile => ({
  version: PROJECT_VERSION,
  name,
  state: { tracks: [], assets: {}, items: {}, fps, compositionWidth: width, compositionHeight: height, deletedAssets: [] },
});
