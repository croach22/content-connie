import { assetKeyFor } from "../../remotion/asset-key";
import type { AudioItem } from "../items/audio/audio-item-type";
import type { VideoItem } from "../items/video/video-item-type";
import type { EditorState } from "../state/types";
import { generateRandomId } from "../utils/generate-random-id";
import {
  getMainTrackIndex,
  ripplePrimaryTrack,
} from "../utils/magnetic-timeline";
import { cutRangeFromClip, insertTimeGap } from "../utils/ripple-edit";
import type { TranscriptWord } from "./transcript-model";

/**
 * Edit-by-text timeline edits, all pure `(state) => EditorState`.
 * Cuts and restores go through the same time-range engine as timeline trims
 * (`ripple-edit.ts`), so linked items and a clip's own sound follow the words.
 */

/** A frame range on one timeline clip that a word-selection maps to. */
export interface TimelineCut {
  itemId: string;
  /** Inclusive-start timeline frame. */
  startFrame: number;
  /** Exclusive-end timeline frame (== next content's start). */
  endFrame: number;
}

/**
 * Map a contiguous transcript word-selection (`[fromIndex, toIndex]`, inclusive,
 * in either order) to the per-clip frame ranges it covers.
 *
 * Only INCLUDED words contribute — already-cut (excluded) words in the range have
 * no timeline presence and are skipped, so selecting across a previously-cut gap
 * Just Works. A selection that spans multiple clips yields one cut per clip.
 *
 * The returned cuts are the exact ranges `exclude` removes; `exclude` decides
 * per cut whether that means splitting the clip or deleting it whole (when the
 * cut covers the clip's full extent).
 */
export const wordRangeToTimelineCuts = (
  words: TranscriptWord[],
  fromIndex: number,
  toIndex: number,
): TimelineCut[] => {
  const lo = Math.min(fromIndex, toIndex);
  const hi = Math.max(fromIndex, toIndex);

  // Per-clip min start / max end across the selected, on-timeline words.
  const byItem = new Map<string, { startFrame: number; endFrame: number }>();

  for (const word of words) {
    if (word.index < lo || word.index > hi) continue;
    if (!word.included || word.itemId == null) continue;
    if (word.timelineFromFrame == null || word.timelineToFrame == null)
      continue;

    const existing = byItem.get(word.itemId);
    if (existing) {
      existing.startFrame = Math.min(
        existing.startFrame,
        word.timelineFromFrame,
      );
      existing.endFrame = Math.max(existing.endFrame, word.timelineToFrame);
    } else {
      byItem.set(word.itemId, {
        startFrame: word.timelineFromFrame,
        endFrame: word.timelineToFrame,
      });
    }
  }

  return [...byItem.entries()]
    .map(([itemId, range]) => ({
      itemId,
      startFrame: range.startFrame,
      // Guarantee at least one frame: sub-frame words (e.g. a 9ms token at a
      // clip boundary) round to a zero-length range, which applyCut would skip —
      // making them impossible to cut. Removing one frame cuts the word.
      endFrame: Math.max(range.endFrame, range.startFrame + 1),
    }))
    .sort((a, b) => a.startFrame - b.startFrame);
};

// One cut, taken out of its clip by the shared engine: captions, text, B-roll
// and reframes after it move with their clips instead of being left behind.
const applyCut = (state: EditorState, cut: TimelineCut): EditorState =>
  cutRangeFromClip({
    state,
    clipId: cut.itemId,
    start: cut.startFrame,
    end: cut.endFrame,
  });

/**
 * Remove arbitrary timeline frame-ranges (each split-out + ripple-deleted).
 * Applied right-to-left so a later cut's ripple can't invalidate an earlier
 * (leftward) cut's frame positions. Used by both word-cuts and pause-cuts.
 */
export const excludeTimelineRanges = (
  state: EditorState,
  cuts: TimelineCut[],
): EditorState => {
  const rightToLeft = [...cuts].sort((a, b) => b.startFrame - a.startFrame);
  return rightToLeft.reduce(applyCut, state);
};

/**
 * Non-destructive "cut": exclude a contiguous transcript word-selection from the
 * cut by removing its timeline ranges (ripple-left). The full transcript is
 * untouched, so the words remain restorable via `include`.
 */
export const exclude = (
  state: EditorState,
  words: TranscriptWord[],
  fromIndex: number,
  toIndex: number,
): EditorState =>
  excludeTimelineRanges(
    state,
    wordRangeToTimelineCuts(words, fromIndex, toIndex),
  );

/** A contiguous run of currently-excluded words to restore as one clip. */
interface RestoreRun {
  assetKey: string;
  firstIndex: number;
  lastIndex: number;
  sourceStartMs: number;
  sourceEndMs: number;
}

/** Group selected excluded words into contiguous, same-asset runs. */
const groupRestoreRuns = (selected: TranscriptWord[]): RestoreRun[] => {
  const ordered = [...selected].sort((a, b) => a.index - b.index);
  const runs: RestoreRun[] = [];
  for (const word of ordered) {
    const open = runs[runs.length - 1];
    const contiguous =
      open != null &&
      open.assetKey === word.assetKey &&
      word.index === open.lastIndex + 1;
    if (contiguous) {
      open.lastIndex = word.index;
      open.sourceEndMs = word.sourceEndMs;
    } else {
      runs.push({
        assetKey: word.assetKey,
        firstIndex: word.index,
        lastIndex: word.index,
        sourceStartMs: word.sourceStartMs,
        sourceEndMs: word.sourceEndMs,
      });
    }
  }
  return runs;
};

/** The `assetKeyFor` key of a main-track video item, or null. */
const itemAssetKey = (state: EditorState, item: VideoItem): string | null => {
  const asset = state.undoableState.assets[item.assetId];
  return asset ? assetKeyFor(asset.filename, asset.size) : null;
};

/** A still-present main-track clip of the same source asset, to clone from. */
const findSiblingByAssetKey = (
  state: EditorState,
  assetKey: string,
): VideoItem | null => {
  const tracks = state.undoableState.tracks;
  const mainTrack = tracks[getMainTrackIndex(tracks)];
  if (!mainTrack) return null;
  for (const id of mainTrack.items) {
    const item = state.undoableState.items[id];
    if (item?.type === "video" && itemAssetKey(state, item) === assetKey) {
      return item;
    }
  }
  return null;
};

/** Largest end frame on the main track (where an appended clip would go). */
const mainTrackEnd = (state: EditorState): number => {
  const tracks = state.undoableState.tracks;
  const mainTrack = tracks[getMainTrackIndex(tracks)];
  if (!mainTrack) return 0;
  return mainTrack.items.reduce((max, id) => {
    const item = state.undoableState.items[id];
    return item ? Math.max(max, item.from + item.durationInFrames) : max;
  }, 0);
};

// Open room for restored A-roll: the inverse of a cut. Linked items from the
// insert point on move right with their clips; beds keep their own time.
const shiftItemsFromFrame = (
  state: EditorState,
  frame: number,
  delta: number,
  skipId: string | null,
): EditorState =>
  insertTimeGap({
    state,
    at: frame,
    length: delta,
    skipIds: new Set(skipId ? [skipId] : []),
  });

// The sound cut to exactly a clip's range (its mic track), if it has one.
const ownSoundOf = (
  items: EditorState["undoableState"]["items"],
  clip: VideoItem,
): AudioItem | null => {
  for (const item of Object.values(items)) {
    if (
      item.type === "audio" &&
      item.from === clip.from &&
      item.durationInFrames === clip.durationInFrames
    ) {
      return item;
    }
  }
  return null;
};

// When two clips become one again their own sounds must too, or the restored
// stretch plays silent. Only when the right sound continues the left one.
const mergeOwnSound = ({
  items,
  leftSound,
  rightSound,
  gapFrames,
  newDuration,
  fps,
}: {
  items: EditorState["undoableState"]["items"];
  leftSound: AudioItem | null;
  rightSound: AudioItem | null;
  gapFrames: number;
  newDuration: number;
  fps: number;
}): string | null => {
  if (!leftSound || !rightSound || leftSound.assetId !== rightSound.assetId) {
    return null;
  }
  const rate = leftSound.playbackRate || 1;
  const expectedRightStart =
    leftSound.audioStartFromInSeconds +
    ((leftSound.durationInFrames + gapFrames) * rate) / fps;
  if (
    Math.abs(expectedRightStart - rightSound.audioStartFromInSeconds) >
    1.5 / fps
  ) {
    return null;
  }
  items[leftSound.id] = { ...leftSound, durationInFrames: newDuration };
  delete items[rightSound.id];
  return rightSound.id;
};

/**
 * Reconstruct a source range as a clip and insert it before `insertBeforeId`
 * (or append when null). Everything from the insert point on, on every track,
 * shifts right by the clip's length first, so the neighbour and its overlays
 * move with it.
 */
const insertSourceClip = (
  state: EditorState,
  params: {
    sibling: VideoItem;
    sourceStartMs: number;
    sourceEndMs: number;
    insertBeforeId: string | null;
  },
): EditorState => {
  const fps = state.undoableState.fps;
  const durationInFrames = Math.round(
    ((params.sourceEndMs - params.sourceStartMs) / 1000) * fps,
  );
  if (durationInFrames <= 0) return state;

  const insertFrom =
    params.insertBeforeId != null
      ? (state.undoableState.items[params.insertBeforeId]?.from ??
        mainTrackEnd(state))
      : mainTrackEnd(state);

  const shifted = shiftItemsFromFrame(
    state,
    insertFrom,
    durationInFrames,
    null,
  );
  const newItem: VideoItem = {
    ...params.sibling,
    id: generateRandomId(),
    from: insertFrom,
    durationInFrames,
    videoStartFromInSeconds: params.sourceStartMs / 1000,
  };

  const mainTrackIndex = getMainTrackIndex(shifted.undoableState.tracks);
  const tracks = shifted.undoableState.tracks.map((track, index) => {
    if (index !== mainTrackIndex) return track;
    const pos =
      params.insertBeforeId != null
        ? track.items.indexOf(params.insertBeforeId)
        : -1;
    const items =
      pos === -1
        ? [...track.items, newItem.id]
        : [...track.items.slice(0, pos), newItem.id, ...track.items.slice(pos)];
    return { ...track, items };
  });

  const withInserted: EditorState = {
    ...shifted,
    undoableState: {
      ...shifted.undoableState,
      tracks,
      items: { ...shifted.undoableState.items, [newItem.id]: newItem },
    },
  };

  return ripplePrimaryTrack({
    state: withInserted,
    primaryTrackIndex: mainTrackIndex,
  });
};

/**
 * Restore a cut gap by MERGING the surrounding clips: extend the left clip to
 * swallow the source range up through the right clip, then drop the right clip.
 * The before/after clips become one continuous clip — no inserted element, so no
 * seam/flicker at playback where two clips would otherwise abut. Returns null
 * when the two aren't a mergeable same-asset video pair (caller falls back).
 */
const mergeAcrossGap = (
  state: EditorState,
  leftId: string,
  rightId: string,
): EditorState | null => {
  const left = state.undoableState.items[leftId];
  const right = state.undoableState.items[rightId];
  if (
    left?.type !== "video" ||
    right?.type !== "video" ||
    left.assetId !== right.assetId
  ) {
    return null;
  }

  const fps = state.undoableState.fps;
  const rightSourceEndSec =
    right.videoStartFromInSeconds + right.durationInFrames / fps;
  const newDuration = Math.round(
    (rightSourceEndSec - left.videoStartFromInSeconds) * fps,
  );
  if (newDuration <= left.durationInFrames) return null;

  // Push the right clip and everything after the gap over by the restored span.
  const restored = newDuration - left.durationInFrames - right.durationInFrames;
  const leftSound = ownSoundOf(state.undoableState.items, left);
  const rightSound = ownSoundOf(state.undoableState.items, right);
  const shifted = shiftItemsFromFrame(
    state,
    left.from + left.durationInFrames,
    restored,
    leftId,
  );
  const items = {
    ...shifted.undoableState.items,
    [leftId]: { ...left, durationInFrames: newDuration },
  };
  delete items[rightId];
  const removed = new Set([rightId]);
  const removedSound = mergeOwnSound({
    items,
    leftSound,
    rightSound,
    gapFrames: restored,
    newDuration,
    fps,
  });
  if (removedSound) removed.add(removedSound);
  const tracks = shifted.undoableState.tracks.map((track) =>
    track.items.some((id) => removed.has(id))
      ? { ...track, items: track.items.filter((id) => !removed.has(id)) }
      : track,
  );
  const merged: EditorState = {
    ...shifted,
    undoableState: { ...shifted.undoableState, items, tracks },
  };
  return ripplePrimaryTrack({
    state: merged,
    primaryTrackIndex: getMainTrackIndex(merged.undoableState.tracks),
  });
};

/**
 * Restore part of a cut gap by growing the clip beside it: its end out to `sourceMs`, or its start back to it.
 * The clip keeps its place; what follows moves right by the frames gained, and its own sound grows with it.
 */
const growClip = (
  state: EditorState,
  clipId: string,
  edge: "start" | "end",
  sourceMs: number,
): EditorState | null => {
  const clip = state.undoableState.items[clipId];
  if (clip?.type !== "video") return null;
  const fps = state.undoableState.fps;
  const added =
    edge === "end"
      ? Math.round((sourceMs / 1000 - clip.videoStartFromInSeconds) * fps) - clip.durationInFrames
      : Math.round((clip.videoStartFromInSeconds - sourceMs / 1000) * fps);
  if (added <= 0) return null;
  const sound = ownSoundOf(state.undoableState.items, clip);
  const shifted = insertTimeGap({
    state,
    at: edge === "end" ? clip.from + clip.durationInFrames : clip.from,
    length: added,
    skipIds: new Set(sound ? [clipId, sound.id] : [clipId]),
  });
  const back = edge === "start" ? added / fps : 0;
  const items = {
    ...shifted.undoableState.items,
    [clipId]: {
      ...clip,
      durationInFrames: clip.durationInFrames + added,
      videoStartFromInSeconds: clip.videoStartFromInSeconds - back,
    },
    ...(sound
      ? {
          [sound.id]: {
            ...sound,
            durationInFrames: sound.durationInFrames + added,
            audioStartFromInSeconds: sound.audioStartFromInSeconds - back * (sound.playbackRate || 1),
          },
        }
      : {}),
  };
  const grown: EditorState = { ...shifted, undoableState: { ...shifted.undoableState, items } };
  return ripplePrimaryTrack({
    state: grown,
    primaryTrackIndex: getMainTrackIndex(grown.undoableState.tracks),
  });
};

/** The nearest still-on-timeline word before / after a given transcript index. */
const includedNeighbor = (
  state: EditorState,
  words: TranscriptWord[],
  atIndex: number,
  dir: "before" | "after",
): TranscriptWord | undefined => {
  const ok = (w: TranscriptWord) =>
    w.included &&
    w.itemId != null &&
    state.undoableState.items[w.itemId] != null;
  return dir === "before"
    ? [...words].reverse().find((w) => w.index < atIndex && ok(w))
    : words.find((w) => w.index > atIndex && ok(w));
};

/**
 * Restore one excluded run. Prefer merging the clips on either side into a
 * single continuous clip (no seam); fall back to inserting a reconstructed clip
 * only at the very start/end of the timeline or when the neighbours are on
 * different assets.
 */
const restoreRun = (
  state: EditorState,
  words: TranscriptWord[],
  run: RestoreRun,
): EditorState => {
  const left = includedNeighbor(state, words, run.firstIndex, "before");
  const right = includedNeighbor(state, words, run.lastIndex, "after");

  // Only the words asked for come back: a run that fills the whole gap joins the two clips; one that touches a
  // single side grows that side's clip and leaves the rest of the gap cut.
  const meetsLeft = left?.itemId != null && left.index === run.firstIndex - 1 && left.assetKey === run.assetKey;
  const meetsRight = right?.itemId != null && right.index === run.lastIndex + 1 && right.assetKey === run.assetKey;
  if (meetsLeft && meetsRight) {
    const merged = mergeAcrossGap(state, left!.itemId!, right!.itemId!);
    if (merged) return merged;
  } else if (meetsLeft) {
    const grown = growClip(state, left!.itemId!, "end", run.sourceEndMs);
    if (grown) return grown;
  } else if (meetsRight) {
    const grown = growClip(state, right!.itemId!, "start", run.sourceStartMs);
    if (grown) return grown;
  }

  // Fallback: no clip on one side (run at an edge) or cross-asset neighbours.
  const sibling = findSiblingByAssetKey(state, run.assetKey);
  if (!sibling) return state; // asset fully orphaned — spec §10
  return insertSourceClip(state, {
    sibling,
    sourceStartMs: run.sourceStartMs,
    sourceEndMs: run.sourceEndMs,
    insertBeforeId: right?.itemId ?? null,
  });
};

/**
 * Restore a previously-cut pause by merging the clip before the gap (`leftItemId`)
 * with the clip after it (`rightItemId`) into one continuous clip — the silence
 * comes back and the seam disappears. The inverse of a pause-cut.
 */
export const restoreSilence = (
  state: EditorState,
  params: { leftItemId: string; rightItemId: string },
): EditorState =>
  mergeAcrossGap(state, params.leftItemId, params.rightItemId) ?? state;

/**
 * Non-destructive "restore": re-include a contiguous transcript word-selection
 * that is currently cut out. Reconstructs each excluded run as a clip (cloning a
 * surviving sibling clip of the same asset, with the run's source in-point and
 * duration), inserts it at its transcript-order position, and ripples-right.
 * The exact inverse of `exclude` at the per-word timeline-mapping level.
 *
 * Runs are restored right-to-left so an earlier insertion's ripple doesn't move
 * a later run's right-neighbor before we read it.
 */
export const include = (
  state: EditorState,
  words: TranscriptWord[],
  fromIndex: number,
  toIndex: number,
): EditorState => {
  const lo = Math.min(fromIndex, toIndex);
  const hi = Math.max(fromIndex, toIndex);
  const selected = words.filter(
    (w) => w.index >= lo && w.index <= hi && !w.included,
  );
  const runs = groupRestoreRuns(selected).sort(
    (a, b) => b.firstIndex - a.firstIndex,
  );
  return runs.reduce((acc, run) => restoreRun(acc, words, run), state);
};

// What a clip looks and sounds like, apart from where it sits: two pieces merge only when these agree, so a
// punch-in, a reframe split or a volume change survives a cut elsewhere.
const look = (items: EditorState["undoableState"]["items"], v: VideoItem) => {
  const { id: _id, from: _from, durationInFrames: _d, videoStartFromInSeconds: _v, linkId: _l, ...rest } = v;
  const sound = ownSoundOf(items, v);
  return JSON.stringify([rest, sound?.decibelAdjustment ?? null, sound?.volumeKeyframes ?? null]);
};

/** True when `b` continues `a` seamlessly on both the timeline and the source. */
const canMerge = (a: VideoItem, b: VideoItem, fps: number): boolean => {
  if (a.assetId !== b.assetId) return false;
  const timelineContiguous = a.from + a.durationInFrames === b.from;
  const aSourceEnd = a.videoStartFromInSeconds + a.durationInFrames / fps;
  // Half-a-frame tolerance for float drift in the seconds-based source in-point.
  const sourceContiguous =
    Math.abs(aSourceEnd - b.videoStartFromInSeconds) < 0.5 / fps;
  return timelineContiguous && sourceContiguous;
};

/**
 * Merge adjacent main-track clips that are the same source AND pick up exactly
 * where the previous left off (timeline- and source-contiguous). Cut/restore
 * cycles otherwise fragment one clip into many source-contiguous pieces; this
 * collapses them back, so the timeline stays minimal and exclude∘include is
 * structurally reversible — not just frame-accurate. A no-op when nothing merges
 * (e.g. two genuinely-separate takes that happen to sit adjacent), because their
 * source ranges don't line up.
 */
export const coalesceMainTrack = (state: EditorState, before?: EditorState): EditorState => {
  const fps = state.undoableState.fps;
  const mainTrackIndex = getMainTrackIndex(state.undoableState.tracks);
  const mainTrack = state.undoableState.tracks[mainTrackIndex];
  if (!mainTrack) return state;

  const items = { ...state.undoableState.items };
  const orderedIds = [...mainTrack.items].sort(
    (a, b) => (items[a]?.from ?? 0) - (items[b]?.from ?? 0),
  );

  const removed = new Set<string>();
  let prevId: string | null = null;
  for (const id of orderedIds) {
    const cur = items[id];
    if (cur?.type !== "video") {
      prevId = null;
      continue;
    }
    const prev = prevId ? items[prevId] : null;
    // With `before`, only a seam the edit made (a piece new or changed in length or source) closes again.
    const was = (v: VideoItem) => before?.undoableState.items[v.id] as VideoItem | undefined;
    const untouched = (v: VideoItem) => was(v) !== undefined && was(v)!.durationInFrames === v.durationInFrames && was(v)!.videoStartFromInSeconds === v.videoStartFromInSeconds;
    if (prev?.type === "video" && canMerge(prev, cur, fps) && look(items, prev) === look(items, cur) && !(before && untouched(prev) && untouched(cur))) {
      const newDuration = prev.durationInFrames + cur.durationInFrames;
      const removedSound = mergeOwnSound({
        items,
        leftSound: ownSoundOf(items, prev),
        rightSound: ownSoundOf(items, cur),
        gapFrames: 0,
        newDuration,
        fps,
      });
      if (removedSound) removed.add(removedSound);
      items[prevId!] = { ...prev, durationInFrames: newDuration };
      delete items[id];
      removed.add(id);
      continue; // keep extending prevId
    }
    prevId = id;
  }

  if (removed.size === 0) return state;

  const tracks = state.undoableState.tracks.map((track) =>
    track.items.some((id) => removed.has(id))
      ? { ...track, items: track.items.filter((id) => !removed.has(id)) }
      : track,
  );

  return {
    ...state,
    undoableState: { ...state.undoableState, items, tracks },
  };
};
