import { useCallback, useEffect, useMemo, useState } from "react";
import { assetKeyFor } from "../../remotion/asset-key";
import {
  useEnsureTranscriptions,
  type TranscriptionMap,
} from "../captioning/transcription-map-context";
import type { UndoableState } from "../state/types";
import { getMainTrackIndex } from "../utils/magnetic-timeline";
import {
  useAllItems,
  useAssets,
  useFps,
  useTracks,
  useWriteContext,
} from "../utils/use-context";
import {
  coalesceMainTrack,
  exclude,
  excludeTimelineRanges,
  include,
  restoreSilence,
} from "./transcript-edit";
import {
  buildTranscript,
  itemSourceWindowMs,
  type TranscriptClip,
  type TranscriptWord,
} from "./transcript-model";
import {
  detectSnippets,
  type HookSnippet,
  type SnippetClip,
} from "./hook-snippets";

/**
 * Continuity kept on EACH side of a pause cut (ms). Same as the
 * audio refine step (continuityMs 250 → 125/side): the cut lands in retained
 * silence rather than butting the two takes flush, which prevents the clipped
 * feel and any pop at the seam.
 */
const PAUSE_CUT_PADDING_MS = 125;

/**
 * Adapter: derive the A-roll `TranscriptClip[]` (each main-track video item plus
 * its asset's FULL source transcript) from editor state + the transcription map.
 * V1 is A-roll video only; overlay/voiceover text is out of scope.
 */
const buildClips = (
  undoableState: Pick<UndoableState, "tracks" | "items" | "assets">,
  transcriptionMap: TranscriptionMap,
): TranscriptClip[] => {
  const { tracks, items, assets } = undoableState;
  const mainTrack = tracks[getMainTrackIndex(tracks)];
  if (!mainTrack) return [];

  const clips: TranscriptClip[] = [];
  for (const id of mainTrack.items) {
    const item = items[id];
    if (item?.type !== "video") continue;
    const asset = assets[item.assetId];
    if (!asset) continue;
    const key = assetKeyFor(asset.filename, asset.size);
    const info = transcriptionMap.get(key);
    const fullCaptions = info?.items ?? [];
    if (fullCaptions.length === 0) continue;
    clips.push({
      item,
      assetKey: key,
      fullCaptions,
      speakerSegments: info?.speakerSegments,
    });
  }
  return clips;
};

export interface UseTranscript {
  /** Transcripts are fetched on demand; true until the map has landed. */
  loading: boolean;
  /** The full-video transcript with per-word inclusion derived from the timeline. */
  words: TranscriptWord[];
  /** assetKey -> source filename, for file-section headers. */
  fileLabels: Map<string, string>;
  /** Cut a set of selected words (may be non-contiguous) out of the timeline. */
  cutWords: (indices: number[]) => void;
  /** Restore a set of selected cut words back onto the timeline. */
  restoreWords: (indices: number[]) => void;
  /** Cut the silence between word `beforeIndex` and the next word. */
  cutPause: (beforeIndex: number) => void;
  /** Restore a previously-cut pause after word `beforeIndex`. */
  restorePause: (beforeIndex: number) => void;
  /** Clips pulled out of source order (e.g. a hook duplicated to the front). */
  snippets: HookSnippet[];
}

/**
 * Drop any selected-item ids that no longer exist (our split/merge/coalesce
 * delete or replace item ids; a stale id crashes the inspector reading
 * `item.type`). Must wrap every transcript mutation's result.
 */
const withValidSelection = (
  state: Parameters<typeof exclude>[0],
): Parameters<typeof exclude>[0] => {
  const kept = state.selectedItems.filter(
    (id) => state.undoableState.items[id] != null,
  );
  return kept.length === state.selectedItems.length
    ? state
    : { ...state, selectedItems: kept };
};

/** Split a sorted index list into contiguous runs, e.g. [1,2,4] -> [[1,2],[4,4]]. */
const contiguousRuns = (sorted: number[]): [number, number][] => {
  const runs: [number, number][] = [];
  for (const i of sorted) {
    const last = runs[runs.length - 1];
    if (last && i === last[1] + 1) last[1] = i;
    else runs.push([i, i]);
  }
  return runs;
};

/**
 * Editor-context hook backing the Transcript tab. Reads the derived transcript
 * and exposes `cut`/`restore`, each committed to the undo stack. Both re-derive
 * the transcript inside the state update from the latest state (the transcription
 * map is stable), so word indices always match the state being mutated.
 */
export const useTranscript = (): UseTranscript => {
  const { tracks } = useTracks();
  const { items } = useAllItems();
  const { assets } = useAssets();
  const { fps } = useFps();
  const ensureTranscriptions = useEnsureTranscriptions();
  const { setState } = useWriteContext();

  /**
   * Transcripts are no longer on the editor's initial payload — they scale with
   * source length, so main fetches them on demand. This tab is the demand: the
   * request fires when the Transcript tab first mounts, and everything below
   * stays synchronous once the map has landed. `ensureTranscriptions` memoises
   * the in-flight promise, so mounting the tab repeatedly costs one request.
   */
  const [transcriptionMap, setTranscriptionMap] =
    useState<TranscriptionMap | null>(null);

  useEffect(() => {
    let cancelled = false;
    void ensureTranscriptions().then((loaded) => {
      if (!cancelled) setTranscriptionMap(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [ensureTranscriptions]);

  const loading = transcriptionMap === null;
  const map = useMemo(
    () => transcriptionMap ?? (new Map() as TranscriptionMap),
    [transcriptionMap],
  );

  const words = useMemo(
    () => buildTranscript(buildClips({ tracks, items, assets }, map), fps),
    [tracks, items, assets, map, fps],
  );

  const snippets = useMemo(() => {
    const clips = buildClips({ tracks, items, assets }, map);
    const snippetClips: SnippetClip[] = clips.map((c) => {
      const win = itemSourceWindowMs(c.item, fps);
      return {
        id: c.item.id,
        from: c.item.from,
        sourceStartMs: win.startMs,
        sourceEndMs: win.endMs,
      };
    });
    return detectSnippets(snippetClips, words);
  }, [tracks, items, assets, map, fps, words]);

  const fileLabels = useMemo(() => {
    const map = new Map<string, string>();
    const mainTrack = tracks[getMainTrackIndex(tracks)];
    if (mainTrack) {
      for (const id of mainTrack.items) {
        const item = items[id];
        if (item?.type !== "video") continue;
        const asset = assets[item.assetId];
        if (asset)
          map.set(assetKeyFor(asset.filename, asset.size), asset.filename);
      }
    }
    return map;
  }, [tracks, items, assets]);

  const deriveWords = useCallback(
    (state: Parameters<typeof exclude>[0]) =>
      buildTranscript(
        buildClips(state.undoableState, map),
        state.undoableState.fps,
      ),
    [map],
  );

  const cutWords = useCallback(
    (indices: number[]) => {
      if (indices.length === 0) return;
      const runs = contiguousRuns([...indices].sort((a, b) => a - b));
      setState({
        commitToUndoStack: true,
        update: (state) => {
          // Cut each contiguous run as ONE span (first word's start .. last
          // word's end per clip) so the inter-word silence/pauses are removed
          // too — not just the words. Right-to-left, re-deriving between so item
          // ids stay fresh after each split.
          let s = state;
          for (const [lo, hi] of [...runs].reverse()) {
            s = exclude(s, deriveWords(s), lo, hi);
          }
          return withValidSelection(coalesceMainTrack(s, state));
        },
      });
    },
    [setState, deriveWords],
  );

  const restoreWords = useCallback(
    (indices: number[]) => {
      if (indices.length === 0) return;
      const runs = contiguousRuns([...indices].sort((a, b) => a - b));
      setState({
        commitToUndoStack: true,
        update: (state) => {
          // Restore each contiguous run right-to-left, re-deriving between.
          let s = state;
          for (const [lo, hi] of [...runs].reverse()) {
            s = include(s, deriveWords(s), lo, hi);
          }
          return withValidSelection(coalesceMainTrack(s, state));
        },
      });
    },
    [setState, deriveWords],
  );

  const cutPause = useCallback(
    (beforeIndex: number) => {
      setState({
        commitToUndoStack: true,
        update: (state) => {
          const current = buildTranscript(
            buildClips(state.undoableState, map),
            state.undoableState.fps,
          );
          const a = current[beforeIndex];
          const b = current[beforeIndex + 1];
          // Only cut in-cut silence within one clip (same item, both on timeline).
          if (
            !a?.included ||
            !b?.included ||
            a.itemId == null ||
            a.itemId !== b.itemId ||
            a.timelineToFrame == null ||
            b.timelineFromFrame == null ||
            b.timelineFromFrame <= a.timelineToFrame
          ) {
            return state;
          }
          // Keep continuity padding on each side so the cut lands in silence.
          const pad = Math.round(
            (PAUSE_CUT_PADDING_MS / 1000) * state.undoableState.fps,
          );
          const startFrame = a.timelineToFrame + pad;
          const endFrame = b.timelineFromFrame - pad;
          if (endFrame <= startFrame) return state;
          return withValidSelection(
            coalesceMainTrack(
              excludeTimelineRanges(state, [
                { itemId: a.itemId, startFrame, endFrame },
              ]),
              state,
            ),
          );
        },
      });
    },
    [setState, map],
  );

  const restorePause = useCallback(
    (beforeIndex: number) => {
      setState({
        commitToUndoStack: true,
        update: (state) => {
          const current = buildTranscript(
            buildClips(state.undoableState, map),
            state.undoableState.fps,
          );
          const a = current[beforeIndex];
          const b = current[beforeIndex + 1];
          // A cut pause = consecutive included words, same recording, now on
          // different clips (a split), with source silence between them.
          if (
            !a?.included ||
            !b?.included ||
            a.itemId == null ||
            b.itemId == null ||
            a.assetKey !== b.assetKey ||
            a.itemId === b.itemId ||
            b.sourceStartMs <= a.sourceEndMs
          ) {
            return state;
          }
          return withValidSelection(
            coalesceMainTrack(
              restoreSilence(state, {
                leftItemId: a.itemId,
                rightItemId: b.itemId,
              }),
              state,
            ),
          );
        },
      });
    },
    [setState, map],
  );

  return {
    loading,
    words,
    fileLabels,
    cutWords,
    restoreWords,
    cutPause,
    restorePause,
    snippets,
  };
};
