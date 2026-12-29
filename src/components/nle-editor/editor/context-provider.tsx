import { keepLinkedSoundWithPicture } from "./utils/selection-utils";
import React, {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePostHogTracking } from "@/context/posthog.context";
import { type TimelineEditSource } from "@/lib/analytics";
import {
  CaptionPreviewContext,
  type CaptionPreviewConfig,
} from "./caption-preview-context";
import {
  TextPresetPreviewContext,
  type TextPresetPreviewConfig,
} from "./text-preset-preview-context";
import {
  AssetState,
  AudioAsset,
  EditorStarterAsset,
  GifAsset,
  ImageAsset,
  VideoAsset,
} from "./assets/assets";
import { getKeys } from "./caching/indexeddb";
import { isAssetCached, loadToBlobUrlOnce } from "./caching/load-to-blob-url";
import { CaptioningTask } from "./captioning/caption-state";
import { EditModeProvider } from "./edit-mode";
import { FEATURE_SAVE_BUTTON } from "./flags";
import { EditorStarterItem } from "./items/item-type";
import { TextItemHoverPreview } from "./items/text/override-text-item-with-hover-preview";
import { ItemBeingTrimmed } from "./items/trim-indicator";
import { RenderingTask } from "./rendering/render-state";
import { getInitialState } from "./state/initial-state";
import { loadLoop } from "./state/loop-persistance";
import { loadState } from "./state/persistance";
import { loadLinkageEnabled } from "./state/linkage-persistance";
import { loadLinkedSelectionEnabled } from "./state/linked-selection-persistance";
import { loadSnappingEnabled } from "./state/snapping-persistance";
import { getStateFromUrl } from "./state/state-from-url";
import {
  DEFAULT_TIMELINE_HEIGHT,
  loadTimelineHeight,
} from "./state/timeline-height-persistance";
import { EditorState, TrackType } from "./state/types";
import { DragPreviewProvider } from "./timeline/drag-preview-provider";
import { SnapPoint } from "./timeline/utils/snap-points";
import {
  ensureCanonicalTrackLayout,
  migrateTrackKinds,
} from "./tracks/track-kinds";
import { removeEmptyTracks } from "./utils/remove-empty-tracks";
import { normalizeTimelineText } from "./state/actions/normalize-text-on-hydrate";
import { loadFontFromTextItem } from "./utils/text/load-font-from-text-item";
import { updateAssetStatusAfterCleanup } from "./utils/asset-cleanup-utils";
import { createAssetStatusFromUndoableState } from "./utils/asset-status-utils";
import { getCompositionDuration } from "./utils/get-composition-duration";
import { TimelineZoomProvider } from "./utils/timeline-zoom-provider";
import { useUndoRedo } from "./utils/undo-redo";
import {
  IsAnImageError,
  parseMediaOnWebWorker,
} from "@remotion/media-parser/worker";
import { registerAutoSaveValidator } from "./state/auto-save-guard";

// Poll document.fonts until every required face is loaded (so measureText won't
// silently cache a fallback-face width). Returns false if they never load —
// caller then skips fitting and retries on a later hydrate.
const waitForFontsMeasurable = async (
  specs: Array<{ family: string; weight: string; size: number }>,
  { tries = 25, gapMs = 120 }: { tries?: number; gapMs?: number } = {},
): Promise<boolean> => {
  if (typeof document === "undefined" || document.fonts === undefined) {
    return false;
  }
  for (let i = 0; i < tries; i++) {
    const allLoaded = specs.every((s) => {
      try {
        return document.fonts.check(`${s.weight} ${s.size}px "${s.family}"`);
      } catch {
        return false;
      }
    });
    if (allLoaded) return true;
    await new Promise((resolve) => setTimeout(resolve, gapMs));
  }
  return false;
};

const isVideoAsset = (asset: EditorStarterAsset): asset is VideoAsset =>
  asset.type === "video";

const isGifAsset = (asset: EditorStarterAsset): asset is GifAsset =>
  asset.type === "gif";

const isImageAsset = (asset: EditorStarterAsset): asset is ImageAsset =>
  asset.type === "image";

const isAudioAsset = (asset: EditorStarterAsset): asset is AudioAsset =>
  asset.type === "audio";

const assetNeedsMetadataRepair = (asset: EditorStarterAsset): boolean => {
  if (!asset.remoteUrl) return false;

  if (!asset.size || asset.size <= 0) {
    return true;
  }

  if (isVideoAsset(asset) || isGifAsset(asset)) {
    return (
      !asset.durationInSeconds ||
      asset.durationInSeconds <= 0 ||
      asset.width <= 0 ||
      asset.height <= 0
    );
  }

  if (isImageAsset(asset)) {
    return asset.width <= 0 || asset.height <= 0;
  }

  if (isAudioAsset(asset)) {
    return !asset.durationInSeconds || asset.durationInSeconds <= 0;
  }

  return false;
};

const repairAssetMetadata = async (
  asset: EditorStarterAsset,
): Promise<EditorStarterAsset | null> => {
  if (!asset.remoteUrl) {
    return null;
  }

  try {
    const response = await fetch(asset.remoteUrl, { cache: "no-cache" });
    if (!response.ok) {
      throw new Error(`Failed to fetch asset: ${response.status}`);
    }

    const blob = await response.blob();
    const size = blob.size > 0 ? blob.size : Number(asset.size);

    // Handle image assets separately via the IsAnImageError helper
    if (isImageAsset(asset)) {
      try {
        const metadata = await parseMediaOnWebWorker({
          src: blob,
          fields: { dimensions: true },
          acknowledgeRemotionLicense: true,
        });
        const width = metadata.dimensions?.width ?? asset.width;
        const height = metadata.dimensions?.height ?? asset.height;
        return {
          ...asset,
          width,
          height,
          size,
        } as ImageAsset;
      } catch (error) {
        if (error instanceof IsAnImageError && error.dimensions) {
          return {
            ...asset,
            width: error.dimensions.width ?? asset.width,
            height: error.dimensions.height ?? asset.height,
            size,
          } as ImageAsset;
        }
        throw error;
      }
    }

    try {
      const metadata = await parseMediaOnWebWorker({
        src: blob,
        fields: {
          slowDurationInSeconds: true,
          dimensions: true,
          videoCodec: true,
          audioCodec: true,
        },
        acknowledgeRemotionLicense: true,
      });

      if (isAudioAsset(asset)) {
        const duration =
          metadata.slowDurationInSeconds ?? asset.durationInSeconds;
        return {
          ...asset,
          durationInSeconds: duration,
          size,
        } as AudioAsset;
      }

      const width = metadata.dimensions?.width;
      const height = metadata.dimensions?.height;
      const duration = metadata.slowDurationInSeconds;

      if (isVideoAsset(asset)) {
        return {
          ...asset,
          width: width ?? asset.width,
          height: height ?? asset.height,
          durationInSeconds: duration ?? asset.durationInSeconds,
          hasAudioTrack: metadata.audioCodec !== null,
          size,
        } as VideoAsset;
      }

      if (isGifAsset(asset)) {
        return {
          ...asset,
          width: width ?? asset.width,
          height: height ?? asset.height,
          durationInSeconds: duration ?? asset.durationInSeconds,
          size,
        } as GifAsset;
      }
    } catch (error) {
      if (
        error instanceof IsAnImageError &&
        error.dimensions &&
        isGifAsset(asset)
      ) {
        return {
          ...asset,
          width: error.dimensions.width ?? asset.width,
          height: error.dimensions.height ?? asset.height,
          size,
        } as GifAsset;
      }
      throw error;
    }

    return {
      ...asset,
      size,
    } as EditorStarterAsset;
  } catch (error) {
    // eslint-disable-next-line no-console
    console.warn("Failed to repair asset metadata", error);
    return null;
  }
};

export type SetState = (options: {
  update: EditorState | ((state: EditorState) => EditorState);
  commitToUndoStack: boolean;
  source?: TimelineEditSource;
  agentRunId?: string;
}) => void;

export type TimelineWriteOnlyContext = {
  setState: SetState;
  undo: () => void;
  redo: () => void;
};

export interface TimelineContext {
  durationInFrames: number;
}

export interface TracksContext {
  tracks: TrackType[];
}

export interface FpsContext {
  fps: number;
}

export interface DimensionsContext {
  compositionWidth: number;
  compositionHeight: number;
}

export interface SelectedItemsContext {
  selectedItems: string[];
}

export interface AssetsContext {
  assets: Record<string, EditorStarterAsset>;
}

export interface AssetStatusContext {
  assetStatus: Record<string, AssetState>;
}

export interface CanUseUndoStackContext {
  canUndo: boolean;
  canRedo: boolean;
}

export interface CurrentStateContext {
  state: React.RefObject<EditorState>;
}

export interface AllItemsContext {
  items: Record<string, EditorStarterItem>;
}

export interface ActiveTimelineSnap {
  activeSnapPoint: SnapPoint | null;
}

export const TimelineContext = createContext<TimelineContext | null>(null);
export const TimelineWriteOnlyContext =
  createContext<TimelineWriteOnlyContext | null>(null);
export const RenderingContext = createContext<RenderingTask[] | null>(null);
export const FpsContext = createContext<FpsContext | null>(null);
export const DimensionsContext = createContext<DimensionsContext | null>(null);
export const SelectedItemsContext = createContext<SelectedItemsContext | null>(
  null,
);
export const AssetsContext = createContext<AssetsContext | null>(null);
export const AssetStatusContext = createContext<AssetStatusContext | null>(
  null,
);
export const TracksContext = createContext<TracksContext | null>(null);
export const AllItemsContext = createContext<AllItemsContext | null>(null);
export const FullStateContext = createContext<EditorState | null>(null);
export const CanUseUndoStackContext =
  createContext<CanUseUndoStackContext | null>(null);
export const CurrentStateContext = createContext<CurrentStateContext | null>(
  null,
);
export const TextItemEditingContext = createContext<string | null>(null);
export const ItemSelectedForCropContext = createContext<string | null>(null);
export const TextItemHoverPreviewContext =
  createContext<TextItemHoverPreview | null>(null);
export const StateInitializedContext = createContext<boolean>(false);
export const CaptionStateContext = createContext<CaptioningTask[]>([]);
export const ItemsBeingTrimmedContext = createContext<ItemBeingTrimmed[]>([]);
export const LoopContext = createContext<boolean>(true);
export const TimelineHeightContext = createContext<number>(
  DEFAULT_TIMELINE_HEIGHT,
);
export const ActiveTimelineSnapContext =
  createContext<ActiveTimelineSnap | null>(null);

type ContextProviderProps = {
  children: React.ReactNode;
  projectId?: number;
};

export const ContextProvider = ({
  children,
  projectId,
}: ContextProviderProps) => {
  const [state, setStateWithoutHistory] = useState<EditorState>(() =>
    getInitialState(),
  );

  const { track } = usePostHogTracking();

  const imperativeState = useRef(state);
  imperativeState.current = state;

  const repairingAssetsRef = useRef<Set<string>>(new Set());
  const failedRepairsRef = useRef<Set<string>>(new Set());
  const fittingTextRef = useRef<Set<string>>(new Set());

  const loadAssetsFromCache = useCallback(
    async (assets: Record<string, EditorStarterAsset>) => {
      const keys = await getKeys();
      const assetIds = Object.keys(assets);

      for (const assetId of assetIds) {
        const asset = assets[assetId];
        const isDownloaded = isAssetCached(keys, asset);
        if (isDownloaded) {
          await loadToBlobUrlOnce(asset);
        }
      }
    },
    [],
  );

  const initialize = useCallback(async () => {
    if (!FEATURE_SAVE_BUTTON) {
      setStateWithoutHistory((prev) => ({
        ...prev,
        initialized: true,
        loop: loadLoop(),
        timelineHeight: loadTimelineHeight(),
        isSnappingEnabled: loadSnappingEnabled(),
        isLinkedSelectionEnabled: loadLinkedSelectionEnabled(),
        isLinkageEnabled: loadLinkageEnabled(),
      }));
      return;
    }

    const loadedStateFromUrl = getStateFromUrl();

    const loadedState = loadedStateFromUrl ?? (await loadState());
    if (!loadedState) {
      setStateWithoutHistory((prev) => ({
        ...prev,
        initialized: true,
        loop: loadLoop(),
        timelineHeight: loadTimelineHeight(),
        isSnappingEnabled: loadSnappingEnabled(),
        isLinkedSelectionEnabled: loadLinkedSelectionEnabled(),
        isLinkageEnabled: loadLinkageEnabled(),
      }));
      return;
    }

    if (loadedStateFromUrl) {
      window.history.replaceState({}, "", window.location.pathname);
    }

    // Clean up items that reference missing assets
    for (const [itemId, item] of Object.entries(loadedState.items)) {
      if ("assetId" in item && !loadedState.assets[item.assetId]) {
        console.warn(
          `Removing item ${itemId}: references missing asset ${item.assetId}`,
        );
        delete loadedState.items[itemId];
      }
    }

    // Clean up tracks: remove orphaned item refs, then remove empty tracks
    // Clean up tracks: strip orphaned item refs, then migrate kinds, ensure
    // the canonical layout, and finally drop overflow empty rows.
    // Strip item IDs that no longer exist in items
    if (loadedState.tracks.length > 0) {
      loadedState.tracks = loadedState.tracks.map((track: TrackType) => {
        const validItems = track.items.filter(
          (id: string) => id in loadedState.items,
        );
        return validItems.length !== track.items.length
          ? { ...track, items: validItems }
          : track;
      });
      // Remove empty non-primary tracks (last track = primary, always keep)
      if (loadedState.tracks.length > 1) {
        const lastIdx = loadedState.tracks.length - 1;
        loadedState.tracks = loadedState.tracks.filter(
          (track: TrackType, idx: number) =>
            track.items.length > 0 || idx === lastIdx,
        );
      }
    }

    // Tag legacy tracks with their kind (a-roll/overlay/voiceover) and ensure
    // the canonical layout exists (a-roll + voiceover + sounds + music rows).
    // Migration runs BEFORE removeEmptyTracks so the cleanup can rely on
    // every track having a populated `kind` field.
    loadedState.tracks = migrateTrackKinds(loadedState.tracks);
    loadedState.tracks = ensureCanonicalTrackLayout(loadedState.tracks);
    loadedState.tracks = removeEmptyTracks(loadedState.tracks);

    setStateWithoutHistory((prev) => ({
      ...prev,
      undoableState: loadedState,
      initialized: true,
      loop: loadLoop(),
      timelineHeight: loadTimelineHeight(),
      isLinkedSelectionEnabled: loadLinkedSelectionEnabled(),
        isLinkageEnabled: loadLinkageEnabled(),
    }));

    // NOTE: unfitted agent text boxes are re-sized by a reactive effect below
    // (watches items), so both this hydrate and live in-band agent edits are
    // covered — not just the initial load.

    void loadAssetsFromCache(loadedState.assets).catch((error) => {
      console.error("Failed to load cached assets", error);
    });

    void (async () => {
      const assetStatus = await createAssetStatusFromUndoableState(loadedState);
      setStateWithoutHistory((prev) => {
        // Update asset status after cleanup (remove status for deleted assets)
        const updatedAssetStatus = updateAssetStatusAfterCleanup(
          assetStatus,
          prev.undoableState,
        );

        return {
          ...prev,
          assetStatus: {
            ...updatedAssetStatus,
            ...prev.assetStatus,
          },
        };
      });
    })().catch((error) => {
      console.error("Failed to build asset status", error);
    });
  }, [loadAssetsFromCache]);

  useEffect(() => {
    // eslint-disable-next-line no-console
    initialize().catch(console.error);
  }, [initialize]);

  // Re-size UNFITTED agent text boxes from real font metrics. Runs reactively on
  // any items change so it covers BOTH initial hydrate and live in-band agent
  // edits (which mutate items without re-running initialize). The backend can't
  // measure text, so agent boxes ship with a guessed width/height and no
  // `maxWidth`; editor-authored boxes carry `maxWidth` and are skipped.
  //
  // measureText caches its first measurement per (text, font, size) for the life
  // of the page, so a fallback-face measurement would poison the box (and its
  // `maxWidth`) permanently. We therefore only fit once the required fonts are
  // VERIFIED loaded; otherwise we skip and a later items change retries.
  useEffect(() => {
    if (!state.initialized) return;

    const targets: Array<{
      family: string;
      variant: string;
      weight: string;
      size: number;
    }> = [];
    const ids: string[] = [];
    for (const item of Object.values(state.undoableState.items)) {
      if (item.type !== "text") continue;
      if (!item.resizeOnEdit || item.widthFitting) continue;
      if (item.maxWidth !== undefined) continue; // editor / already-fitted
      if (fittingTextRef.current.has(item.id)) continue; // in flight
      ids.push(item.id);
      targets.push({
        family: item.fontFamily,
        variant: item.fontStyle?.variant ?? "normal",
        weight: item.fontStyle?.weight ?? "400",
        size: item.fontSize,
      });
    }
    if (ids.length === 0) return;
    ids.forEach((id) => fittingTextRef.current.add(id));

    void (async () => {
      try {
        const specs = new Map(
          targets.map((t) => [
            `${t.family}|${t.variant}|${t.weight}|${t.size}`,
            t,
          ]),
        );
        await Promise.all(
          [...specs.values()].map((s) =>
            loadFontFromTextItem({
              fontFamily: s.family,
              fontVariant: s.variant,
              fontWeight: s.weight,
              fontInfosDuringRendering: null,
            }),
          ),
        ).catch(() => {
          /* verified below regardless */
        });
        const ready = await waitForFontsMeasurable([...specs.values()]);
        if (!ready) return; // skip; a later items change retries
        setStateWithoutHistory((prev) => {
          const items = normalizeTimelineText(prev.undoableState.items);
          if (items === prev.undoableState.items) return prev;
          return { ...prev, undoableState: { ...prev.undoableState, items } };
        });
      } finally {
        // Clear in-flight either way: on success the fitted items now carry
        // `maxWidth` (no longer targets); on failure a later change can retry.
        ids.forEach((id) => fittingTextRef.current.delete(id));
      }
    })();
  }, [state.initialized, state.undoableState.items]);

  useEffect(() => {
    return registerAutoSaveValidator(() => {
      const undoable = imperativeState.current.undoableState;
      const hasItems = Object.keys(undoable.items).length > 0;
      const hasAssets = Object.keys(undoable.assets).length > 0;
      const hasDeleted = (undoable.deletedAssets ?? []).length > 0;
      return hasItems || hasAssets || hasDeleted;
    });
  }, []);

  useEffect(() => {
    if (!state.initialized) {
      return;
    }

    const entries = Object.entries(state.undoableState.assets);
    for (const [assetId, asset] of entries) {
      if (repairingAssetsRef.current.has(assetId)) {
        continue;
      }

      if (failedRepairsRef.current.has(assetId)) {
        continue;
      }

      if (!assetNeedsMetadataRepair(asset)) {
        continue;
      }

      repairingAssetsRef.current.add(assetId);

      void (async () => {
        const repaired = await repairAssetMetadata(asset);
        if (!repaired) {
          failedRepairsRef.current.add(assetId);
          repairingAssetsRef.current.delete(assetId);
          return;
        }

        setStateWithoutHistory((prev) => {
          const currentAsset = prev.undoableState.assets[assetId];
          if (!currentAsset) {
            repairingAssetsRef.current.delete(assetId);
            failedRepairsRef.current.delete(assetId);
            return prev;
          }

          const nextAssets = {
            ...prev.undoableState.assets,
            [assetId]: repaired,
          };

          repairingAssetsRef.current.delete(assetId);
          failedRepairsRef.current.delete(assetId);

          return {
            ...prev,
            undoableState: {
              ...prev.undoableState,
              assets: nextAssets,
            },
          };
        });
      })();
    }
  }, [setStateWithoutHistory, state.initialized, state.undoableState.assets]);

  const { undo, redo, pushHistory, canUndo, canRedo } = useUndoRedo(
    setStateWithoutHistory,
  );

  // Seed the undo stack with the project as loaded.
  //
  // Without this the FIRST edit of a session is unrecoverable: history starts
  // empty at index 0, that edit pushes the only entry — still index 0 — and
  // undo() bails at index 0 because there is nothing before it. Every action is
  // affected, and it bites hardest on the destructive ones, which are exactly
  // the ones a user reaches for undo after.
  //
  // Seeded on `initialized` rather than at mount, because the timeline is loaded
  // asynchronously and the state at mount is empty — baselining against that
  // would make the first undo wipe the project instead of restoring it.
  const historySeeded = useRef(false);
  useEffect(() => {
    if (historySeeded.current || !state.initialized) return;
    historySeeded.current = true;
    pushHistory(state.undoableState);
  }, [state.initialized, state.undoableState, pushHistory]);

  const isItemBeingTrimmed = state.itemsBeingTrimmed.length > 0;

  const durationInFrames = useMemo(() => {
    return getCompositionDuration(Object.values(state.undoableState.items));
  }, [state.undoableState.items]);

  const lastDurationWhileNotTrimming = useRef(durationInFrames);
  if (!isItemBeingTrimmed) {
    lastDurationWhileNotTrimming.current = durationInFrames;
  }

  const setStateWithPossibleStrictModeDoubleTrigger: SetState = useCallback(
    ({ update, commitToUndoStack }) => {
      setStateWithoutHistory((prev) => {
        const newState = keepLinkedSoundWithPicture(
          prev,
          typeof update === "function" ? update(prev) : update,
        );

        if (commitToUndoStack) {
          pushHistory(newState.undoableState);
        }

        if (newState === prev) {
          return prev;
        }

        return newState;
      });
    },
    [pushHistory],
  );

  const setState: SetState = useCallback(
    ({ update, commitToUndoStack, source = "user", agentRunId }) => {
      // The undo stack checks if the state was changed by reference.
      // If we have an action that changes the state and commits to the undo stack,
      // it could mutate the state twice due to the strict mode double trigger.

      // To avoid it, we first mutate the state, possibly twice.
      // Then we commit the undo stack without mutating the state.

      setStateWithPossibleStrictModeDoubleTrigger({
        update,
        commitToUndoStack: false,
      });
      if (commitToUndoStack) {
        setStateWithPossibleStrictModeDoubleTrigger({
          update: (s) => s,
          commitToUndoStack: true,
        });
        track("timeline_edit", {
          source,
          ...(projectId != null && { project_id: projectId }),
          ...(agentRunId != null && { agent_run_id: agentRunId }),
        });
      }
    },
    [setStateWithPossibleStrictModeDoubleTrigger, projectId, track],
  );

  const readContext = useMemo(
    (): TimelineContext => ({
      // We only re-draw the timeline once the trimming is done.
      durationInFrames: lastDurationWhileNotTrimming.current,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lastDurationWhileNotTrimming.current],
  );

  const fpsContext = useMemo(
    (): FpsContext => ({
      fps: state.undoableState.fps,
    }),
    [state.undoableState.fps],
  );

  const dimensionsContext = useMemo(
    (): DimensionsContext => ({
      compositionWidth: state.undoableState.compositionWidth,
      compositionHeight: state.undoableState.compositionHeight,
    }),
    [
      state.undoableState.compositionWidth,
      state.undoableState.compositionHeight,
    ],
  );

  const selectedItemsContext = useMemo(
    (): SelectedItemsContext => ({
      selectedItems: state.selectedItems,
    }),
    [state.selectedItems],
  );

  const assetsContext = useMemo(
    (): AssetsContext => ({
      assets: state.undoableState.assets,
    }),
    [state.undoableState.assets],
  );

  const assetStatusContext = useMemo(
    (): AssetStatusContext => ({
      assetStatus: state.assetStatus,
    }),
    [state.assetStatus],
  );

  const tracksContext = useMemo(
    (): TracksContext => ({
      tracks: state.undoableState.tracks,
    }),
    [state.undoableState.tracks],
  );

  const writeContext = useMemo(
    (): TimelineWriteOnlyContext => ({
      setState,
      undo,
      redo,
    }),
    [setState, undo, redo],
  );

  const canUseUndoStackContext = useMemo(
    (): CanUseUndoStackContext => ({
      canUndo,
      canRedo,
    }),
    [canUndo, canRedo],
  );

  const currentStateContext = useMemo(
    (): CurrentStateContext => ({
      state: imperativeState,
    }),
    [imperativeState],
  );

  const allItemsContext = useMemo(
    (): AllItemsContext => ({
      items: state.undoableState.items,
    }),
    [state.undoableState.items],
  );

  const textItemHoverPreviewContext = useMemo(
    (): TextItemHoverPreview | null => state.textItemHoverPreview,
    [state.textItemHoverPreview],
  );

  const renderingContext = useMemo(
    (): RenderingTask[] => state.renderingTasks,
    [state.renderingTasks],
  );

  const captionStateContext = useMemo(
    (): CaptioningTask[] => state.captioningTasks,
    [state.captioningTasks],
  );

  const itemsBeingTrimmedContext = useMemo(
    (): ItemBeingTrimmed[] => state.itemsBeingTrimmed,
    [state.itemsBeingTrimmed],
  );

  const activeTimelineSnapContext = useMemo(
    (): ActiveTimelineSnap => ({
      activeSnapPoint: state.activeSnapPoint,
    }),
    [state.activeSnapPoint],
  );

  const [captionPreview, setCaptionPreview] =
    useState<CaptionPreviewConfig>(null);

  const captionPreviewContextValue = useMemo(
    () => ({ config: captionPreview, setConfig: setCaptionPreview }),
    [captionPreview],
  );

  const [textPresetPreview, setTextPresetPreview] =
    useState<TextPresetPreviewConfig>(null);

  const textPresetPreviewContextValue = useMemo(
    () => ({ config: textPresetPreview, setConfig: setTextPresetPreview }),
    [textPresetPreview],
  );

  // Why there is such a deeply nested context provider:
  // https://remotion.dev/docs/editor-starter/state-management#contexts
  return (
    <TimelineContext.Provider value={readContext}>
      <TimelineWriteOnlyContext.Provider value={writeContext}>
        <FpsContext.Provider value={fpsContext}>
          <DimensionsContext.Provider value={dimensionsContext}>
            <SelectedItemsContext.Provider value={selectedItemsContext}>
              <AssetsContext.Provider value={assetsContext}>
                <AssetStatusContext.Provider value={assetStatusContext}>
                  <TracksContext.Provider value={tracksContext}>
                    <FullStateContext.Provider value={state}>
                      <CanUseUndoStackContext.Provider
                        value={canUseUndoStackContext}
                      >
                        <CurrentStateContext.Provider
                          value={currentStateContext}
                        >
                          <AllItemsContext.Provider value={allItemsContext}>
                            <TextItemEditingContext.Provider
                              value={state.textItemEditing}
                            >
                              <ItemSelectedForCropContext.Provider
                                value={state.itemSelectedForCrop}
                              >
                                <TextItemHoverPreviewContext.Provider
                                  value={textItemHoverPreviewContext}
                                >
                                  <RenderingContext.Provider
                                    value={renderingContext}
                                  >
                                    <CaptionStateContext.Provider
                                      value={captionStateContext}
                                    >
                                      <StateInitializedContext.Provider
                                        value={state.initialized}
                                      >
                                        <ItemsBeingTrimmedContext.Provider
                                          value={itemsBeingTrimmedContext}
                                        >
                                          <LoopContext.Provider
                                            value={state.loop}
                                          >
                                            <TimelineHeightContext.Provider
                                              value={state.timelineHeight}
                                            >
                                              <ActiveTimelineSnapContext.Provider
                                                value={
                                                  activeTimelineSnapContext
                                                }
                                              >
                                                <EditModeProvider>
                                                  <DragPreviewProvider>
                                                    <TimelineZoomProvider>
                                                      <CaptionPreviewContext.Provider
                                                        value={
                                                          captionPreviewContextValue
                                                        }
                                                      >
                                                        <TextPresetPreviewContext.Provider
                                                          value={
                                                            textPresetPreviewContextValue
                                                          }
                                                        >
                                                          {children}
                                                        </TextPresetPreviewContext.Provider>
                                                      </CaptionPreviewContext.Provider>
                                                    </TimelineZoomProvider>
                                                  </DragPreviewProvider>
                                                </EditModeProvider>
                                              </ActiveTimelineSnapContext.Provider>
                                            </TimelineHeightContext.Provider>
                                          </LoopContext.Provider>
                                        </ItemsBeingTrimmedContext.Provider>
                                      </StateInitializedContext.Provider>
                                    </CaptionStateContext.Provider>
                                  </RenderingContext.Provider>
                                </TextItemHoverPreviewContext.Provider>
                              </ItemSelectedForCropContext.Provider>
                            </TextItemEditingContext.Provider>
                          </AllItemsContext.Provider>
                        </CurrentStateContext.Provider>
                      </CanUseUndoStackContext.Provider>
                    </FullStateContext.Provider>
                  </TracksContext.Provider>
                </AssetStatusContext.Provider>
              </AssetsContext.Provider>
            </SelectedItemsContext.Provider>
          </DimensionsContext.Provider>
        </FpsContext.Provider>
      </TimelineWriteOnlyContext.Provider>
    </TimelineContext.Provider>
  );
};
