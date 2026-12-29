import type { Caption } from "@remotion/captions";
import { assetKeyFor } from "../../../remotion/asset-key";
import type { VideoAsset } from "../../assets/assets";
import type { VideoItem } from "../../items/video/video-item-type";
import type { EditorState, TrackType } from "../../state/types";
import type { TranscriptClip } from "../transcript-model";

export const FPS = 30;

/** A source-transcript word. */
export const w = (text: string, startMs: number, endMs: number): Caption => ({
  text,
  startMs,
  endMs,
  timestampMs: null,
  confidence: null,
});

/** A fully-formed VideoItem with only the fields under test overridden. */
export const makeVideoItem = (
  o: Pick<VideoItem, "id" | "from" | "durationInFrames"> & {
    videoStartFromInSeconds: number;
    assetId?: string;
  },
): VideoItem => ({
  type: "video",
  id: o.id,
  from: o.from,
  durationInFrames: o.durationInFrames,
  videoStartFromInSeconds: o.videoStartFromInSeconds,
  assetId: o.assetId ?? "asset-1",
  cropLeft: 0,
  cropTop: 0,
  cropRight: 0,
  cropBottom: 0,
  top: 0,
  left: 0,
  width: 1080,
  height: 1920,
  opacity: 1,
  isDraggingInTimeline: false,
  borderRadius: 0,
  rotation: 0,
  decibelAdjustment: 0,
  playbackRate: 1,
  audioFadeInDurationInSeconds: 0,
  audioFadeOutDurationInSeconds: 0,
  fadeInDurationInSeconds: 0,
  fadeOutDurationInSeconds: 0,
  keepAspectRatio: true,
});

export const makeVideoAsset = (id: string): VideoAsset => ({
  type: "video",
  id,
  filename: `${id}.mp4`,
  size: 1000,
  remoteUrl: `https://example.test/${id}.mp4`,
  remoteFileKey: `key/${id}`,
  mimeType: "video/mp4",
  durationInSeconds: 60,
  hasAudioTrack: true,
  width: 1080,
  height: 1920,
});

/**
 * Build a minimal EditorState with a single a-roll track holding `items`
 * (in the given order) plus their assets. Enough for the state actions
 * (`splitItem`, `deleteItems`, ripple) exercised by edit-by-text.
 */
export const makeState = (
  items: VideoItem[],
  assets: VideoAsset[] = [makeVideoAsset("asset-1")],
): EditorState => {
  const track: TrackType = {
    id: "a-roll",
    kind: "a-roll",
    hidden: false,
    muted: false,
    items: items.map((i) => i.id),
  };
  return {
    undoableState: {
      tracks: [track],
      items: Object.fromEntries(items.map((i) => [i.id, i])),
      assets: Object.fromEntries(assets.map((a) => [a.id, a])),
      fps: FPS,
      compositionWidth: 1080,
      compositionHeight: 1920,
      deletedAssets: [],
    },
    selectedItems: [],
    textItemEditing: null,
    textItemHoverPreview: null,
    renderingTasks: [],
    captioningTasks: [],
    initialized: true,
    itemsBeingTrimmed: [],
    loop: false,
    timelineHeight: 200,
    assetStatus: {},
    isSnappingEnabled: true,
    isLinkedSelectionEnabled: true,
    isLinkageEnabled: true,
    activeSnapPoint: null,
    itemSelectedForCrop: null,
  };
};

/** Main (a-roll) track item ids, in track order. */
export const mainTrackIds = (state: EditorState): string[] =>
  state.undoableState.tracks[0].items;

/** Sum of durations on the main track (== timeline length when gapless). */
export const mainTrackDuration = (state: EditorState): number =>
  mainTrackIds(state).reduce(
    (sum, id) => sum + (state.undoableState.items[id]?.durationInFrames ?? 0),
    0,
  );

/** True when the main track has no gaps and no overlaps (from-sorted, contiguous). */
export const mainTrackIsContiguous = (state: EditorState): boolean => {
  const items = mainTrackIds(state)
    .map((id) => state.undoableState.items[id])
    .filter((i): i is VideoItem => Boolean(i))
    .sort((a, b) => a.from - b.from);
  let cursor = items.length ? items[0].from : 0;
  for (const item of items) {
    if (item.from !== cursor) return false;
    cursor = item.from + item.durationInFrames;
  }
  return true;
};

/** Every id referenced by any track exists in the items map (getItemHeight guard). */
export const everyTrackItemExists = (state: EditorState): boolean =>
  state.undoableState.tracks.every((t) =>
    t.items.every((id) => state.undoableState.items[id] != null),
  );

/** The `assetKeyFor` key of the asset `makeVideoAsset(assetId)` produces. */
export const assetKeyOf = (assetId: string): string =>
  assetKeyFor(`${assetId}.mp4`, 1000);

/**
 * Re-derive `TranscriptClip[]` from the current main-track video items, the way
 * the hook layer will (assetKey from the item's asset). Lets a test round-trip
 * exclude→include through `buildTranscript` against the mutated state.
 */
export const clipsFromState = (
  state: EditorState,
  captionsByAssetKey: Map<string, Caption[]>,
): TranscriptClip[] =>
  mainTrackIds(state).map((id) => {
    const item = state.undoableState.items[id] as VideoItem;
    const asset = state.undoableState.assets[item.assetId];
    const assetKey = assetKeyFor(asset.filename, asset.size);
    return {
      item,
      assetKey,
      fullCaptions: captionsByAssetKey.get(assetKey) ?? [],
    };
  });
