// Adds a file from disk to the open project at the playhead, by path. The server probes it; nothing
// is uploaded or copied. Pictures go on a new top track, sound on the first free Sounds/Music row.
import type { PlayerRef } from "@remotion/player";
import type { EditorStarterAsset } from "@/components/nle-editor/editor/assets/assets";
import type { SetState } from "@/components/nle-editor/editor/context-provider";
import type { EditorStarterItem } from "@/components/nle-editor/editor/items/item-type";
import { addItem } from "@/components/nle-editor/editor/state/actions/add-item";
import { findAvailableAudioTrack } from "@/components/nle-editor/editor/tracks/track-kinds";
import { calculateMediaDimensionsForCanvas } from "@/components/nle-editor/editor/utils/dimension-utils";
import { generateRandomId } from "@/components/nle-editor/editor/utils/generate-random-id";
import { hydrateState } from "./project-format";

type Probe = { kind: "video" | "audio" | "image"; durationInSeconds: number; width: number; height: number; hasAudio: boolean; size: number; mimeType: string };

// Probes a file on disk and builds its asset with the URLs a reload would derive from `path`.
const probeAsset = async (filePath: string, fps: number, compositionWidth: number, compositionHeight: number) => {
  const res = await fetch(`/api/probe?path=${encodeURIComponent(filePath)}`);
  if (!res.ok) throw new Error(await res.text());
  const info = (await res.json()) as Probe;
  const assetId = generateRandomId();
  const filename = filePath.split("/").pop()!;
  const base = { id: assetId, path: filePath, filename, size: info.size, mimeType: info.mimeType, remoteUrl: null, remoteFileKey: null };
  const asset: EditorStarterAsset =
    info.kind === "video"
      ? { ...base, type: "video", durationInSeconds: info.durationInSeconds, hasAudioTrack: info.hasAudio, width: info.width, height: info.height }
      : info.kind === "image"
        ? { ...base, type: "image", width: info.width, height: info.height }
        : { ...base, type: "audio", durationInSeconds: info.durationInSeconds };
  const hydrated = hydrateState({ tracks: [], items: {}, assets: { [assetId]: asset }, fps, compositionWidth, compositionHeight, deletedAssets: [] }, location.origin).assets[assetId];
  return { info, assetId, hydrated };
};

export const addLocalMedia = async ({
  filePath, setState, playerRef, fps, compositionWidth, compositionHeight, audioKind = "sounds", startSec = 0, durationSec, cover = false,
}: {
  filePath: string;
  setState: SetState;
  playerRef: React.RefObject<PlayerRef | null>;
  fps: number;
  compositionWidth: number;
  compositionHeight: number;
  audioKind?: "sounds" | "music" | "voiceover";
  /** Source in-point and length; a ledger clip passes its clean range. */
  startSec?: number;
  durationSec?: number;
  /** Fill the frame (B-roll) instead of fitting inside it. */
  cover?: boolean;
}) => {
  const { info, assetId, hydrated } = await probeAsset(filePath, fps, compositionWidth, compositionHeight);
  const from = playerRef.current?.getCurrentFrame() ?? 0;
  const seconds = info.kind === "image" ? 5 : Math.min(durationSec ?? Infinity, info.durationInSeconds - startSec);
  const durationInFrames = Math.max(1, Math.floor(seconds * fps));
  const id = generateRandomId();
  let item: EditorStarterItem;
  if (info.kind === "audio") {
    item = {
      id, type: "audio", assetId, from, durationInFrames, audioStartFromInSeconds: startSec, top: 0, left: 0, width: 100, height: 100, opacity: 1,
      decibelAdjustment: 0, playbackRate: 1, audioFadeInDurationInSeconds: 0, audioFadeOutDurationInSeconds: 0, isDraggingInTimeline: false,
    } as EditorStarterItem;
  } else {
    const scale = Math.max(compositionWidth / info.width, compositionHeight / info.height);
    const box = cover
      ? { width: info.width * scale, height: info.height * scale, left: (compositionWidth - info.width * scale) / 2, top: (compositionHeight - info.height * scale) / 2 }
      : calculateMediaDimensionsForCanvas({ mediaWidth: info.width, mediaHeight: info.height, containerWidth: compositionWidth, containerHeight: compositionHeight, dropPosition: null });
    const common = { id, assetId, from, durationInFrames, ...box, opacity: 1, borderRadius: 0, rotation: 0, isDraggingInTimeline: false, keepAspectRatio: true, cropLeft: 0, cropTop: 0, cropRight: 0, cropBottom: 0 };
    item =
      info.kind === "video"
        ? ({
            ...common, type: "video", videoStartFromInSeconds: startSec, decibelAdjustment: 0, playbackRate: 1,
            audioFadeInDurationInSeconds: 0, audioFadeOutDurationInSeconds: 0, fadeInDurationInSeconds: 0, fadeOutDurationInSeconds: 0, backgroundBlur: false,
          } as EditorStarterItem)
        : ({ ...common, type: "image", fadeInDurationInSeconds: 0, fadeOutDurationInSeconds: 0 } as EditorStarterItem);
  }

  setState({
    commitToUndoStack: true,
    update: (state) => {
      let next = state;
      if (item.type === "audio") {
        const { tracks, trackIndex } = findAvailableAudioTrack(state.undoableState.tracks, state.undoableState.items, audioKind, from, durationInFrames);
        const placed = tracks.map((t, i) => (i === trackIndex ? { ...t, items: [...t.items, item.id] } : t));
        next = { ...state, undoableState: { ...state.undoableState, tracks: placed, items: { ...state.undoableState.items, [item.id]: item } }, selectedItems: [item.id] };
      } else {
        next = addItem({ state, item, select: true, position: { type: "front" } });
      }
      return {
        ...next,
        undoableState: { ...next.undoableState, assets: { ...next.undoableState.assets, [assetId]: hydrated } },
        assetStatus: { ...next.assetStatus, [assetId]: { type: "uploaded" } },
      };
    },
  });
  return { item, asset: hydrated };
};

// Swaps a sound for another file: same start, volume and fades, the new file's length from its top.
export const swapSound = async ({ itemId, filePath, setState, fps, compositionWidth, compositionHeight }: {
  itemId: string; filePath: string; setState: SetState; fps: number; compositionWidth: number; compositionHeight: number;
}) => {
  const { info, assetId, hydrated } = await probeAsset(filePath, fps, compositionWidth, compositionHeight);
  if (info.kind !== "audio") throw new Error("Not a sound: " + filePath);
  setState({
    commitToUndoStack: true,
    update: (state) => {
      const old = state.undoableState.items[itemId];
      if (!old || old.type !== "audio") return state;
      const item = { ...old, assetId, audioStartFromInSeconds: 0, durationInFrames: Math.max(1, Math.floor(info.durationInSeconds * fps)) } as EditorStarterItem;
      return {
        ...state,
        undoableState: { ...state.undoableState, items: { ...state.undoableState.items, [itemId]: item }, assets: { ...state.undoableState.assets, [assetId]: hydrated } },
        assetStatus: { ...state.assetStatus, [assetId]: { type: "uploaded" } },
      };
    },
  });
};
