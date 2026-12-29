import React, { useCallback, useMemo } from "react";
import { Caption } from "@remotion/captions";
import { measureText } from "@remotion/layout-utils";
import { taskIndicatorRef } from "../action-row/tasks-indicator/tasks-indicator";
import { TextButton } from "../action-row/text-button";
import { getAssetStartInSeconds } from "../assets/utils";
import { InspectorLabel } from "../inspector/components/inspector-label";
import { InspectorSection } from "../inspector/components/inspector-section";
import { AudioItem } from "../items/audio/audio-item-type";
import {
  CaptionsItem,
  CaptionTemplate,
} from "../items/captions/captions-item-type";
import {
  createContextAwareCaptions,
  DEFAULT_LINES_PER_PAGE,
  DEFAULT_MAX_CHARS_PER_LINE,
  stripDisplayPunctuation,
} from "../items/captions/create-context-aware-captions";
import { VideoItem } from "../items/video/video-item-type";
import { addCaptionAsset } from "../state/actions/add-caption-asset";
import { deleteItems } from "../state/actions/delete-items";
import { changeItems } from "../state/actions/change-items";
import { recutCaptionPages } from "../state/actions/caption-pages";
import { TrackType } from "../state/types";
import { generateRandomId } from "../utils/generate-random-id";
import {
  useAllItems,
  useAssets,
  useCaptionState,
  useDimensions,
  useFps,
  useTracks,
  useWriteContext,
} from "../utils/use-context";
import { getCaptions } from "./caption-state";
import { useEnsureTranscriptions } from "./transcription-map-context";
import { assetKeyFor } from "@/components/nle-editor/remotion/asset-key";
import { usePostHogTracking } from "@/context/posthog.context";
import { findAssetById } from "../utils/find-asset-by-id";
import { useVoiceoverContext } from "../voiceover/voiceover-provider";
import { isVoiceoverTrack } from "../voiceover/voiceover-track-utils";
import type {
  BodyMode,
  CaptionMode,
} from "../items/captions/templates/shared/caption-types";
import type { AnimationType } from "../items/captions/templates/shared/caption-animations";
import { getStyleMetrics } from "../items/captions/templates/shared/caption-sizing";
import { getTemplateEntry } from "../items/captions/templates/manifest";

const DEFAULT_HIGHLIGHT_COLOR = "#39E508";

export function useCaptionAllItems(opts?: {
  template?: CaptionTemplate;
  captionMode?: CaptionMode;
  bodyMode?: BodyMode;
  colorPaletteId?: string;
  customPaletteColors?: string[];
  emphasisEnabled?: boolean;
  emphasisFrequency?: number;
  animationType?: AnimationType;
  positionX?: number;
  positionY?: number;
  scale?: number;
  textCase?: "none" | "uppercase" | "capitalize" | "lowercase";
  fontFamily?: string;
  fontWeight?: string;
  fontSize?: number;
  color?: string;
  highlightColor?: string;
  highlightBackgroundEnabled?: boolean;
  highlightBackgroundColor?: string;
  stripPunctuation?: boolean;
  maxCharsPerLine?: number;
  linesPerPage?: number;
  letterSpacing?: number;
  lineHeight?: number;
  strokeWidth?: number;
  strokeColor?: string;
  shadowMode?: "none" | "soft" | "hard";
  // Granular shadow (Custom builder). When shadowOpacity is provided these take
  // precedence over the shadowMode preset above.
  shadowColor?: string;
  shadowOpacity?: number;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  emphasisStrokeWidth?: number;
  emphasisStrokeColor?: string;
  emphasisShadowMode?: "none" | "soft" | "hard";
  highlightCornerRadius?: number;
  highlightPadding?: number;
  backgroundColor?: string;
  backgroundOpacity?: number;
  backgroundCornerRadius?: number;
  backgroundPadding?: number;
}) {
  const template = opts?.template;
  const captionMode = opts?.captionMode;
  const bodyMode = opts?.bodyMode;
  const emphasisEnabled = opts?.emphasisEnabled ?? false;
  const emphasisFrequency = opts?.emphasisFrequency ?? 5;
  const animationType = opts?.animationType;
  const positionX = opts?.positionX ?? 50;
  const positionY = opts?.positionY ?? 50;
  const captionScale = opts?.scale ?? 100;
  const textCase = opts?.textCase ?? "none";
  const stripPunctuation = opts?.stripPunctuation ?? false;
  const maxCharsPerLine = opts?.maxCharsPerLine ?? DEFAULT_MAX_CHARS_PER_LINE;
  const linesPerPage = opts?.linesPerPage ?? DEFAULT_LINES_PER_PAGE;
  const optFontFamily = opts?.fontFamily;
  const optFontWeight = opts?.fontWeight;
  const optFontSize = opts?.fontSize;
  const optColor = opts?.color;
  const optHighlightColor = opts?.highlightColor;
  const optHighlightBgEnabled = opts?.highlightBackgroundEnabled;
  const optHighlightBgColor = opts?.highlightBackgroundColor;
  const optStrokeWidth = opts?.strokeWidth;
  const optStrokeColor = opts?.strokeColor;
  const optShadowColor = opts?.shadowColor;
  const optShadowOpacity = opts?.shadowOpacity;
  const optShadowBlur = opts?.shadowBlur;
  const optShadowOffsetX = opts?.shadowOffsetX;
  const optShadowOffsetY = opts?.shadowOffsetY;
  const optLetterSpacing = opts?.letterSpacing;
  const optLineHeight = opts?.lineHeight;
  const optEmphasisStrokeWidth = opts?.emphasisStrokeWidth;
  const optEmphasisStrokeColor = opts?.emphasisStrokeColor;
  const optEmphasisShadowMode = opts?.emphasisShadowMode;
  const optHighlightCornerRadius = opts?.highlightCornerRadius;
  const optHighlightPadding = opts?.highlightPadding;
  const optBackgroundColor = opts?.backgroundColor;
  const optBackgroundOpacity = opts?.backgroundOpacity;
  const optBackgroundCornerRadius = opts?.backgroundCornerRadius;
  const optBackgroundPadding = opts?.backgroundPadding;
  const captionState = useCaptionState();
  const { setState } = useWriteContext();
  const { track } = usePostHogTracking();
  const { tracks } = useTracks();
  const { compositionWidth, compositionHeight } = useDimensions();
  const { fps } = useFps();
  const { assets } = useAssets();
  const { items } = useAllItems();
  const ensureTranscriptions = useEnsureTranscriptions();

  const allMediaItems = useMemo(() => {
    const mediaItems: Array<{
      item: VideoItem | AudioItem;
      trackIndex: number;
    }> = [];

    tracks.forEach((track, trackIndex) => {
      if (track.muted) return;
      track.items.forEach((itemId) => {
        const item = items[itemId];
        if (item && (item.type === "video" || item.type === "audio")) {
          mediaItems.push({ item, trackIndex });
        }
      });
    });

    return mediaItems.sort((a, b) => a.item.from - b.item.from);
  }, [tracks, items]);

  const captionAllItems = useCallback(async () => {
    if (allMediaItems.length === 0) {
      return;
    }

    const defaultLineHeight = 1.2;
    const defaultLetterSpacing = 0;
    const defaultFontSize = 80;
    const defaultMaxLines = 2;

    const templateEntry = getTemplateEntry(template);
    const isStyledTemplate = templateEntry != null && template !== "default";

    // Per-page mode assignment function
    const getModeForPage = (pageIndex: number): CaptionMode => {
      if (!isStyledTemplate) return "body";
      if (captionMode) return captionMode; // legacy single-mode pass-through
      if (!emphasisEnabled) return "body";
      // Emphasis every Nth page, starting at floor(N/2)
      const offset = Math.floor(emphasisFrequency / 2);
      return (pageIndex - offset) % emphasisFrequency === 0 &&
        pageIndex >= offset
        ? "emphasis"
        : "body";
    };

    const isOverlayMode = false; // Overlay is now a toggle within emphasis, not a separate mode
    const bodyWidth = Math.round(compositionWidth * 0.8);
    const bodyMetrics = getStyleMetrics(
      compositionWidth,
      compositionHeight,
      "body",
    );
    const minBodyHeight = Math.round(
      bodyMetrics.fontSize * bodyMetrics.lineHeight * 2 +
        bodyMetrics.paddingV * 2,
    );

    // Estimate body container height from page token count
    const getBodyHeight = (pageTokens: Caption[]) => {
      const totalChars = pageTokens.reduce(
        (sum, c) => sum + c.text.length + 1,
        0,
      );
      const avgCharWidth = bodyMetrics.fontSize * 0.55; // approximate character width
      const textWidth = totalChars * avgCharWidth;
      const maxWrapWidth = bodyMetrics.maxWrapWidth;
      const estimatedLines = Math.max(1, Math.ceil(textWidth / maxWrapWidth));
      const textHeight =
        estimatedLines * bodyMetrics.fontSize * bodyMetrics.lineHeight;
      const paddedHeight = Math.round(textHeight + bodyMetrics.paddingV * 2);
      return Math.max(minBodyHeight, paddedHeight);
    };

    // Sizing helpers per mode — only templates flagged as full-frame
    // (currently just Split) fill the entire viewport in emphasis mode.
    const isFullFrameEmphasis = (t: string | undefined, mode: CaptionMode) =>
      mode === "emphasis" &&
      (getTemplateEntry(t)?.isFullFrameEmphasis ?? false);

    const getSizeForMode = (mode: CaptionMode, pageTokens?: Caption[]) => {
      const isEmphasis = isStyledTemplate && mode === "emphasis";
      const isBody = isStyledTemplate && mode === "body";
      const isFullFrame = isFullFrameEmphasis(template, mode);
      const w = isFullFrame
        ? compositionWidth
        : isEmphasis
          ? compositionWidth * 0.8
          : isBody
            ? bodyWidth
            : Math.min(compositionWidth, 900) - 40;
      const isClaireEmph = isEmphasis && template === "claire-explains";
      const getClaireEmphHeight = (tokens: Caption[]) => {
        const claireFontSize = Math.round(compositionWidth / 6);
        const lineHeightRatio = 0.9;
        const containerW = w * 0.92; // matches emphasis component's inner width
        // Measure each word and simulate wrapping
        let currentLineWidth = 0;
        let lineCount = 1;
        const wordGap = claireFontSize * 0.12;
        for (const token of tokens) {
          const { width: wordWidth } = measureText({
            text: token.text.trim(),
            fontSize: claireFontSize,
            fontFamily: "'DM Serif Display', serif",
            fontWeight: "400",
            additionalStyles: {
              fontStyle: "italic",
              display: "inline",
              whiteSpace: "pre",
            },
          });
          if (
            currentLineWidth > 0 &&
            currentLineWidth + wordGap + wordWidth > containerW
          ) {
            lineCount++;
            currentLineWidth = wordWidth;
          } else {
            currentLineWidth +=
              (currentLineWidth > 0 ? wordGap : 0) + wordWidth;
          }
        }
        // Height = lines * fontSize * lineHeight + one line of padding
        return Math.round((lineCount + 1) * claireFontSize * lineHeightRatio);
      };
      const h = isFullFrame
        ? compositionHeight
        : isClaireEmph
          ? getClaireEmphHeight(pageTokens ?? [])
          : isEmphasis
            ? compositionHeight * 0.8
            : isBody
              ? getBodyHeight(pageTokens ?? [])
              : defaultFontSize *
                defaultLineHeight *
                Math.max(defaultMaxLines, linesPerPage);
      return { w, h };
    };

    // A multicam take plays its recorder, so its words come from the recorder,
    // moved onto the camera's clock (camera time + offset = recorder time) — the
    // same source MulticamAudioLayer plays and the agent edits against.
    const recorderFor = (item: VideoItem | AudioItem) => {
      const recorderId =
        item.type === "video" ? item.multicam?.audio?.assetId : undefined;
      if (!recorderId || !findAssetById(assets, recorderId)) return undefined;
      const offsetSeconds =
        item.type === "video"
          ? (item.multicam?.cameras.find((c) => c.assetId === item.assetId)
              ?.offsetSeconds ?? 0)
          : 0;
      return { assetId: recorderId, offsetMs: offsetSeconds * 1000 };
    };

    const assetIds = new Set(
      allMediaItems.flatMap(({ item }) => {
        const recorder = recorderFor(item);
        return recorder ? [recorder.assetId, item.assetId] : [item.assetId];
      }),
    );
    const captionsByAssetId = new Map<string, Caption[]>();

    const taskId = generateRandomId();
    setState({
      commitToUndoStack: false,
      update: (state) => ({
        ...state,
        captioningTasks: [
          ...state.captioningTasks,
          {
            id: taskId,
            type: "captioning",
            totalAssets: assetIds.size,
            processedAssets: 0,
            status: { type: "captioning" },
            startedAt: Date.now(),
          },
        ],
      }),
    });

    taskIndicatorRef.current?.open();

    // Transcripts are excluded from the initial editor payload, so pull them
    // now — this is the only thing that reads them.
    const transcriptionMap = await ensureTranscriptions();

    let processedCount = 0;
    for (const assetId of assetIds) {
      const asset = findAssetById(assets, assetId);
      if (!asset || (asset.type !== "audio" && asset.type !== "video")) {
        continue;
      }

      const key = assetKeyFor(asset.filename, asset.size);
      const transcriptionInfo = transcriptionMap.get(key) ?? null;
      const inMemoryCaptions =
        asset.type === "audio" ? (asset.transcribedCaptions ?? null) : null;
      const captionItems = transcriptionInfo?.items ?? inMemoryCaptions ?? null;

      try {
        const captions = await getCaptions({
          setState,
          asset,
          captions: captionItems ?? undefined,
        });

        if (captions && captions.length > 0) {
          captionsByAssetId.set(assetId, captions);
        }

        processedCount++;

        // Update progress
        setState({
          commitToUndoStack: false,
          update: (state) => ({
            ...state,
            captioningTasks: state.captioningTasks.map((task) =>
              task.id === taskId && task.type === "captioning"
                ? { ...task, processedAssets: processedCount }
                : task,
            ),
          }),
        });
      } catch (error) {
        console.error(
          `Failed to generate captions for asset ${assetId}:`,
          error,
        );
        processedCount++;
      }
    }

    // Build per-page caption data for all media items
    const perPageResults: Array<{
      item: VideoItem | AudioItem;
      pageCaptions: Caption[];
      pageStartMs: number;
      pageEndMs: number;
    }> = [];

    for (const { item } of allMediaItems) {
      // Falls back to the camera's own words while the recorder has none.
      const recorder = recorderFor(item);
      const recorderCaptions = recorder
        ? captionsByAssetId.get(recorder.assetId)
        : undefined;
      const captions =
        recorder && recorderCaptions && recorderCaptions.length > 0
          ? recorderCaptions.map((c) => ({
              ...c,
              startMs: c.startMs - recorder.offsetMs,
              endMs: c.endMs - recorder.offsetMs,
              timestampMs:
                c.timestampMs == null
                  ? c.timestampMs
                  : c.timestampMs - recorder.offsetMs,
            }))
          : captionsByAssetId.get(item.assetId);
      if (!captions || captions.length === 0) {
        continue;
      }

      // Only use captions that fall within this media item's visible range
      const mediaStartSec = getAssetStartInSeconds(item) ?? 0;
      const mediaEndSec = mediaStartSec + item.durationInFrames / fps;
      const mediaStartMs = mediaStartSec * 1000;
      const mediaEndMs = mediaEndSec * 1000;

      // Include any word that OVERLAPS the clip's visible range — not just words
      // whose start is inside it. A word that begins a hair before the clip's
      // in-point (classically the very first word) is still being spoken into
      // the clip, so a strict `startMs >= mediaStartMs` cutoff wrongly drops it.
      const visibleCaptions = captions.filter(
        (c) => c.endMs > mediaStartMs && c.startMs < mediaEndMs,
      );
      if (visibleCaptions.length === 0) {
        continue;
      }

      // One item per on-screen page, so the Pages rows are what's shown: in
      // Single Line that's one item per line. Items are flagged exactPage so
      // the renderer doesn't re-paginate them.
      const { pages } = createContextAwareCaptions(visibleCaptions, {
        stripPunctuation,
        singleLine: bodyMode === "single-line",
        maxCharsPerLine,
        linesPerPage,
      });

      for (let pi = 0; pi < pages.length; pi++) {
        const page = pages[pi];
        const nextPage = pages[pi + 1];
        // Clamp page end to the media item's end
        const rawPageEndMs = nextPage
          ? nextPage.startMs
          : page.startMs + page.durationMs;
        const pageEndMs = Math.min(rawPageEndMs, mediaEndMs);

        // Extract the original Caption[] tokens that fall within this page's
        // time range. Apply the same punctuation strip the pagination used, so
        // the item text matches the preview (pagination stripped page.tokens,
        // but the item is built from these raw captions).
        const pageCaptions = visibleCaptions
          .filter((c) => c.startMs >= page.startMs && c.startMs < pageEndMs)
          .map((c) =>
            stripPunctuation
              ? { ...c, text: stripDisplayPunctuation(c.text) }
              : c,
          );

        if (pageCaptions.length === 0) {
          continue;
        }

        perPageResults.push({
          item,
          pageCaptions,
          pageStartMs: page.startMs,
          pageEndMs,
        });
      }
    }

    track("captions_added", { template: template ?? "default" });

    setState({
      commitToUndoStack: true,
      update: (rawState) => {
        // Rebuild = replace: strip any existing caption items (and their
        // companion overlay solids) so we regenerate in place instead of
        // stacking a new track. Manual text edits live on asset.captions and
        // survive this; only per-page item tweaks are intentionally reset.
        const existingCaptionIds = Object.values(rawState.undoableState.items)
          .filter((it) => it.type === "captions")
          .flatMap((it) => {
            const solidId = (it as CaptionsItem).overlaySolidId;
            return solidId ? [it.id, solidId] : [it.id];
          });
        const state =
          existingCaptionIds.length > 0
            ? deleteItems(rawState, existingCaptionIds)
            : rawState;

        const captionItemsById: Record<string, CaptionsItem> = {};
        const captionItemIds: string[] = [];
        let currentAssets = state.undoableState.assets;

        for (
          let pageIndex = 0;
          pageIndex < perPageResults.length;
          pageIndex++
        ) {
          const { item, pageCaptions, pageStartMs, pageEndMs } =
            perPageResults[pageIndex];
          const mediaStartInSeconds = getAssetStartInSeconds(item) ?? 0;
          // The boundary word may start slightly before the clip's in-point.
          // Clamp its placement + duration to the clip start so the item doesn't
          // render early or overrun the next page. captionStartInSeconds below
          // stays at the word's real start, so the renderer still shows the word.
          const clampedPageStartMs = Math.max(
            pageStartMs,
            mediaStartInSeconds * 1000,
          );
          const pageOffsetSec = clampedPageStartMs / 1000 - mediaStartInSeconds;
          const pageFrom = item.from + Math.round(pageOffsetSec * fps);
          const mediaEndFrame = item.from + item.durationInFrames;
          // Chain contiguous pages of the same media item so page N ends EXACTLY
          // where page N+1 begins. Rounding each page's start frame and duration
          // independently otherwise leaves a ±1-frame gap/overlap between
          // neighbours, and a 1-frame overlap makes the magnetic timeline bump a
          // page onto a second overlay track on the next edit. nextFrom is
          // derived exactly as the next iteration computes its own pageFrom
          // (same clamp to the clip in-point), so the two meet frame-for-frame.
          const nextResult = perPageResults[pageIndex + 1];
          const nextIsContiguous =
            nextResult != null &&
            nextResult.item === item &&
            nextResult.pageStartMs === pageEndMs;
          let pageDurationFrames: number;
          if (nextIsContiguous) {
            const nextClampedStartMs = Math.max(
              nextResult.pageStartMs,
              mediaStartInSeconds * 1000,
            );
            const nextFrom =
              item.from +
              Math.round(
                (nextClampedStartMs / 1000 - mediaStartInSeconds) * fps,
              );
            pageDurationFrames = Math.min(
              nextFrom - pageFrom,
              mediaEndFrame - pageFrom,
            );
          } else {
            pageDurationFrames = Math.min(
              Math.round(((pageEndMs - clampedPageStartMs) / 1000) * fps),
              mediaEndFrame - pageFrom,
            );
          }

          if (pageDurationFrames <= 0) {
            continue;
          }

          const pageAssetId = generateRandomId();
          const { state: stateWithAsset } = addCaptionAsset({
            state: {
              ...state,
              undoableState: {
                ...state.undoableState,
                assets: currentAssets,
              },
            },
            captions: pageCaptions,
            filename: `captions-${pageAssetId}.srt`,
          });
          currentAssets = stateWithAsset.undoableState.assets;

          // Find the asset we just added (it has the filename we used)
          const captionAsset = Object.values(currentAssets).find(
            (a) =>
              a.type === "caption" &&
              a.filename === `captions-${pageAssetId}.srt`,
          );
          if (!captionAsset) {
            continue;
          }

          const pageMode = getModeForPage(pageIndex);
          const { w: width, h: height } = getSizeForMode(
            pageMode,
            pageCaptions,
          );

          const captionItemId = generateRandomId();
          const captionItem: CaptionsItem = {
            type: "captions" as const,
            assetId: captionAsset.id,
            durationInFrames: pageDurationFrames,
            from: pageFrom,
            height: height,
            id: captionItemId,
            isDraggingInTimeline: false,
            left: isFullFrameEmphasis(template, pageMode)
              ? 0
              : Math.round((compositionWidth - width) * (positionX / 100)),
            top:
              isOverlayMode || isFullFrameEmphasis(template, pageMode)
                ? 0
                : isStyledTemplate && pageMode === "body"
                  ? // Body pages have content-dependent heights (getBodyHeight),
                    // so anchor them on a fixed center line derived from a 2-line
                    // reference box. This keeps pages of different lengths
                    // vertically aligned instead of drifting as height grows.
                    Math.round(
                      (compositionHeight - minBodyHeight) *
                        (1 - positionY / 100) +
                        minBodyHeight / 2 -
                        height / 2,
                    )
                  : Math.round(
                      (compositionHeight - height) * (1 - positionY / 100),
                    ),
            width: width,
            scaleBaseWidth: width,
            scaleBaseHeight: height,
            opacity: 1,
            fontFamily: optFontFamily ?? "TikTok Sans",
            fontStyle: {
              variant: "normal",
              weight: optFontWeight ?? "600",
            },
            rotation: 0,
            lineHeight: optLineHeight ?? defaultLineHeight,
            letterSpacing: optLetterSpacing ?? defaultLetterSpacing,
            fontSize: optFontSize ?? defaultFontSize,
            align: "center" as const,
            color: optColor ?? "white",
            backgroundColor: optBackgroundColor ?? "#000000",
            backgroundOpacity: optBackgroundOpacity ?? 0,
            highlightColor: optHighlightColor ?? DEFAULT_HIGHLIGHT_COLOR,
            highlightBackgroundColor:
              optHighlightBgColor ??
              optHighlightColor ??
              DEFAULT_HIGHLIGHT_COLOR,
            highlightBackgroundEnabled: optHighlightBgEnabled ?? false,
            direction: "ltr" as const,
            pageDurationInMilliseconds: 2000,
            captionStartInSeconds: pageStartMs / 1000,
            strokeWidth: optStrokeWidth ?? 4,
            strokeColor: optStrokeColor ?? "black",
            // Shadow: granular values (Custom builder) win when provided; else
            // fall back to the None/Soft/Hard preset (signature/legacy path).
            ...(optShadowOpacity != null
              ? {
                  shadowColor: optShadowColor ?? "#000000",
                  shadowOpacity: optShadowOpacity,
                  shadowBlur: optShadowBlur ?? 0,
                  shadowOffsetX: optShadowOffsetX ?? 0,
                  shadowOffsetY: optShadowOffsetY ?? 0,
                }
              : {
                  shadowColor: "#000000",
                  ...(opts?.shadowMode === "hard"
                    ? {
                        shadowOpacity: 0.85,
                        shadowBlur: 0,
                        shadowOffsetX: 4,
                        shadowOffsetY: 4,
                      }
                    : opts?.shadowMode === "soft"
                      ? {
                          shadowOpacity: 0.6,
                          shadowBlur: 12,
                          shadowOffsetX: 2,
                          shadowOffsetY: 2,
                        }
                      : {
                          shadowOpacity: 0,
                          shadowBlur: 0,
                          shadowOffsetX: 0,
                          shadowOffsetY: 0,
                        }),
                }),
            // Per-target advanced (Custom): only write when explicitly set so
            // captions without these overrides stay clean/inherit.
            ...(optEmphasisStrokeWidth != null
              ? { emphasisStrokeWidth: optEmphasisStrokeWidth }
              : {}),
            ...(optEmphasisStrokeColor != null
              ? { emphasisStrokeColor: optEmphasisStrokeColor }
              : {}),
            ...(optEmphasisShadowMode != null
              ? { emphasisShadowMode: optEmphasisShadowMode }
              : {}),
            ...(optHighlightCornerRadius != null
              ? { highlightCornerRadius: optHighlightCornerRadius }
              : {}),
            ...(optHighlightPadding != null
              ? { highlightPadding: optHighlightPadding }
              : {}),
            ...(optBackgroundCornerRadius != null
              ? { backgroundCornerRadius: optBackgroundCornerRadius }
              : {}),
            ...(optBackgroundPadding != null
              ? { backgroundPadding: optBackgroundPadding }
              : {}),
            maxLines: defaultMaxLines,
            fadeInDurationInSeconds: 0,
            fadeOutDurationInSeconds: 0,
            // Only the basic (default) template remains: pass bodyMode + the
            // chosen entrance animation (without animationType, Builder captions
            // fall back to the default animation instead of the selected one).
            ...(bodyMode ? { bodyMode, captionMode: "body" as const } : {}),
            ...(animationType ? { animationType } : {}),
            textTransform: textCase,
            stripPunctuation,
            exactPage: true,
            maxCharsPerLine,
            linesPerPage,
            ...(captionScale !== 100 ? { captionScale } : {}),
          };

          captionItemsById[captionItemId] = captionItem;
          captionItemIds.push(captionItemId);
        }

        const captionTrack: TrackType = {
          id: generateRandomId(),
          items: captionItemIds,
          hidden: false,
          muted: false,
        };

        const newTracks =
          captionItemIds.length > 0
            ? [captionTrack, ...state.undoableState.tracks]
            : state.undoableState.tracks;

        return {
          ...state,
          undoableState: {
            ...state.undoableState,
            tracks: newTracks,
            assets: currentAssets,
            items: {
              ...state.undoableState.items,
              ...captionItemsById,
            },
          },
        };
      },
    });

    setState({
      commitToUndoStack: false,
      update: (state) => ({
        ...state,
        captioningTasks: state.captioningTasks.map((task) =>
          task.id === taskId && task.type === "captioning"
            ? {
                ...task,
                status: {
                  type: "done" as const,
                  captions: [],
                  doneAt: Date.now(),
                  captionItemId: "",
                },
              }
            : task,
        ),
      }),
    });
  }, [
    allMediaItems,
    setState,
    compositionWidth,
    compositionHeight,
    fps,
    assets,
    ensureTranscriptions,
    template,
    captionMode,
    bodyMode,
    emphasisEnabled,
    emphasisFrequency,
    animationType,
    positionX,
    positionY,
    captionScale,
    textCase,
    stripPunctuation,
    maxCharsPerLine,
    linesPerPage,
    optFontFamily,
    optFontWeight,
    optFontSize,
    optColor,
    optHighlightColor,
    optHighlightBgEnabled,
    optHighlightBgColor,
    optStrokeWidth,
    optStrokeColor,
    optShadowColor,
    optShadowOpacity,
    optShadowBlur,
    optShadowOffsetX,
    optShadowOffsetY,
    optLetterSpacing,
    optLineHeight,
    optEmphasisStrokeWidth,
    optEmphasisStrokeColor,
    optEmphasisShadowMode,
    optHighlightCornerRadius,
    optHighlightPadding,
    optBackgroundColor,
    optBackgroundOpacity,
    optBackgroundCornerRadius,
    optBackgroundPadding,
    opts?.shadowMode,
    track,
  ]);

  // Apply the composer's current style to the EXISTING caption items IN PLACE —
  // no delete-and-rebuild — so every Pages-editor edit survives a style change.
  // Text tokens live on each page's asset and timing lives on from/duration, so
  // we only overwrite style + geometry and preserve id/assetId/from/
  // durationInFrames/captionStartInSeconds/opacity/rotation — except a switch
  // into/out of Single Line, which re-cuts pages. This mirrors the
  // DEFAULT-template branch of the generate literal above — keep them in sync.
  // (stripPunctuation is baked into the tokens at generate, so it can't be
  // re-applied here; a punctuation toggle still needs a full regenerate.)
  const restyleExistingCaptions = useCallback(() => {
    // Default-template geometry is token-independent: width from composition, a
    // fixed 2-line reference height, position from X/Y. Matches getSizeForMode's
    // non-styled branch + the generate literal's default top/left.
    const dLineHeight = 1.2;
    const dFontSize = 80;
    const dMaxLines = 2;
    const width = Math.min(compositionWidth, 900) - 40;
    const height = dFontSize * dLineHeight * Math.max(dMaxLines, linesPerPage);
    const left = Math.round((compositionWidth - width) * (positionX / 100));
    const top = Math.round(
      (compositionHeight - height) * (1 - positionY / 100),
    );

    setState({
      commitToUndoStack: true,
      update: (state) => {
        const captionIds = Object.values(state.undoableState.items)
          .filter((it) => it.type === "captions")
          .map((it) => it.id);
        if (captionIds.length === 0) return state;

        // Switching into or out of Single Line, or changing max characters,
        // changes what one page is, so those pages are re-cut (from their own
        // tokens, keeping text edits).
        const toSingleLine = bodyMode === "single-line";
        const recutIds = captionIds.filter((id) => {
          const it = state.undoableState.items[id] as CaptionsItem;
          return (
            (it.bodyMode === "single-line") !== toSingleLine ||
            it.maxCharsPerLine !== maxCharsPerLine ||
            (it.linesPerPage ?? DEFAULT_LINES_PER_PAGE) !== linesPerPage
          );
        });

        const restyled = changeItems(state, captionIds, (i) => {
          if (i.type !== "captions") return i;
          return {
            ...i,
            // Geometry — recomputed so a positionX/Y change moves the caption.
            width,
            height,
            left,
            top,
            scaleBaseWidth: width,
            scaleBaseHeight: height,
            // Style — overwrite from the composer.
            fontFamily: optFontFamily ?? "TikTok Sans",
            fontStyle: {
              variant: "normal" as const,
              weight: optFontWeight ?? "600",
            },
            lineHeight: optLineHeight ?? dLineHeight,
            letterSpacing: optLetterSpacing ?? 0,
            fontSize: optFontSize ?? dFontSize,
            align: "center" as const,
            color: optColor ?? "white",
            backgroundColor: optBackgroundColor ?? "#000000",
            backgroundOpacity: optBackgroundOpacity ?? 0,
            highlightColor: optHighlightColor ?? DEFAULT_HIGHLIGHT_COLOR,
            highlightBackgroundColor:
              optHighlightBgColor ??
              optHighlightColor ??
              DEFAULT_HIGHLIGHT_COLOR,
            highlightBackgroundEnabled: optHighlightBgEnabled ?? false,
            direction: "ltr" as const,
            strokeWidth: optStrokeWidth ?? 4,
            strokeColor: optStrokeColor ?? "black",
            ...(optShadowOpacity != null
              ? {
                  shadowColor: optShadowColor ?? "#000000",
                  shadowOpacity: optShadowOpacity,
                  shadowBlur: optShadowBlur ?? 0,
                  shadowOffsetX: optShadowOffsetX ?? 0,
                  shadowOffsetY: optShadowOffsetY ?? 0,
                }
              : {
                  shadowColor: "#000000",
                  ...(opts?.shadowMode === "hard"
                    ? {
                        shadowOpacity: 0.85,
                        shadowBlur: 0,
                        shadowOffsetX: 4,
                        shadowOffsetY: 4,
                      }
                    : opts?.shadowMode === "soft"
                      ? {
                          shadowOpacity: 0.6,
                          shadowBlur: 12,
                          shadowOffsetX: 2,
                          shadowOffsetY: 2,
                        }
                      : {
                          shadowOpacity: 0,
                          shadowBlur: 0,
                          shadowOffsetX: 0,
                          shadowOffsetY: 0,
                        }),
                }),
            maxLines: dMaxLines,
            fadeInDurationInSeconds: 0,
            fadeOutDurationInSeconds: 0,
            textTransform: textCase,
            // These fields are conditionally present on the item. Because we
            // spread onto the EXISTING item, EXPLICITLY clear (undefined) the
            // ones now off so a prior Update's value can't linger.
            bodyMode: bodyMode ?? undefined,
            maxCharsPerLine,
            linesPerPage,
            captionMode: bodyMode ? ("body" as const) : undefined,
            animationType: animationType ?? undefined,
            captionScale: captionScale !== 100 ? captionScale : undefined,
            emphasisStrokeWidth: optEmphasisStrokeWidth ?? undefined,
            emphasisStrokeColor: optEmphasisStrokeColor ?? undefined,
            emphasisShadowMode: optEmphasisShadowMode ?? undefined,
            highlightCornerRadius: optHighlightCornerRadius ?? undefined,
            highlightPadding: optHighlightPadding ?? undefined,
            backgroundCornerRadius: optBackgroundCornerRadius ?? undefined,
            backgroundPadding: optBackgroundPadding ?? undefined,
          };
        });
        return recutIds.length > 0
          ? recutCaptionPages(
              restyled,
              recutIds,
              { singleLine: toSingleLine, maxCharsPerLine, linesPerPage },
              fps,
            )
          : restyled;
      },
    });
  }, [
    setState,
    fps,
    compositionWidth,
    compositionHeight,
    positionX,
    positionY,
    bodyMode,
    maxCharsPerLine,
    linesPerPage,
    animationType,
    captionScale,
    textCase,
    optFontFamily,
    optFontWeight,
    optFontSize,
    optColor,
    optHighlightColor,
    optHighlightBgEnabled,
    optHighlightBgColor,
    optStrokeWidth,
    optStrokeColor,
    optShadowColor,
    optShadowOpacity,
    optShadowBlur,
    optShadowOffsetX,
    optShadowOffsetY,
    optLetterSpacing,
    optLineHeight,
    optEmphasisStrokeWidth,
    optEmphasisStrokeColor,
    optEmphasisShadowMode,
    optHighlightCornerRadius,
    optHighlightPadding,
    optBackgroundColor,
    optBackgroundOpacity,
    optBackgroundCornerRadius,
    optBackgroundPadding,
    opts?.shadowMode,
  ]);

  const hasAnyCaptioningInProgress = useMemo(() => {
    return captionState.some((task) => task.status.type === "captioning");
  }, [captionState]);

  return {
    allMediaItems,
    captionAllItems,
    restyleExistingCaptions,
    hasAnyCaptioningInProgress,
  };
}

/**
 * Returns the count of voiceover items that are still being processed
 * server-side (waveform/transcription not yet ready). Items with no
 * tracked status are assumed to be already processed (e.g. older
 * voiceovers from before this feature, or those whose server data was
 * already hydrated).
 */
const useProcessingVoiceoverCount = (): number => {
  const voCtx = useVoiceoverContext();
  const { tracks } = useTracks();

  return useMemo(() => {
    if (!voCtx) return 0;
    let count = 0;
    for (const track of tracks) {
      if (!isVoiceoverTrack(track)) continue;
      for (const itemId of track.items) {
        if (voCtx.processingStatus.get(itemId) === "processing") {
          count++;
        }
      }
    }
    return count;
    // voCtx identity is bumped whenever statuses change via processingVersion.
  }, [voCtx, tracks]);
};

/** Standalone button for use in the captions panel header */
export const CaptionFullVideoButton: React.FC<{
  template?: CaptionTemplate;
  captionMode?: CaptionMode;
  bodyMode?: BodyMode;
  colorPaletteId?: string;
  customPaletteColors?: string[];
  emphasisEnabled?: boolean;
  emphasisFrequency?: number;
  animationType?: AnimationType;
  positionX?: number;
  positionY?: number;
  scale?: number;
  textCase?: "none" | "uppercase" | "capitalize" | "lowercase";
  fontFamily?: string;
  fontWeight?: string;
  fontSize?: number;
  color?: string;
  highlightColor?: string;
  highlightBackgroundEnabled?: boolean;
  highlightBackgroundColor?: string;
  strokeWidth?: number;
  strokeColor?: string;
  shadowMode?: "none" | "soft" | "hard";
}> = ({
  template,
  captionMode,
  bodyMode,
  colorPaletteId,
  customPaletteColors,
  emphasisEnabled,
  emphasisFrequency,
  animationType,
  positionX,
  positionY,
  scale,
  textCase,
  fontFamily,
  fontSize,
  color,
  highlightColor,
  highlightBackgroundEnabled,
  highlightBackgroundColor,
  strokeWidth,
  strokeColor,
  shadowMode,
}) => {
  const { allMediaItems, captionAllItems, hasAnyCaptioningInProgress } =
    useCaptionAllItems({
      template,
      captionMode,
      bodyMode,
      colorPaletteId,
      customPaletteColors,
      emphasisEnabled,
      emphasisFrequency,
      animationType,
      positionX,
      positionY,
      scale,
      textCase,
      fontFamily,
      fontSize,
      color,
      highlightColor,
      highlightBackgroundEnabled,
      highlightBackgroundColor,
      strokeWidth,
      strokeColor,
      shadowMode,
    });
  const processingVoiceoverCount = useProcessingVoiceoverCount();

  if (allMediaItems.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={captionAllItems}
        disabled={hasAnyCaptioningInProgress}
        className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
      >
        {hasAnyCaptioningInProgress ? "Captioning..." : "Caption all clips"}
      </button>
      {processingVoiceoverCount > 0 && (
        <div className="text-xs text-amber-600">
          {processingVoiceoverCount === 1
            ? "1 voiceover is still processing — captions won't include it yet."
            : `${processingVoiceoverCount} voiceovers are still processing — captions won't include them yet.`}
        </div>
      )}
    </div>
  );
};

/** Legacy section component used in inspector contexts */
export const CaptionFullVideoSection: React.FC = () => {
  const { allMediaItems, captionAllItems, hasAnyCaptioningInProgress } =
    useCaptionAllItems();
  const processingVoiceoverCount = useProcessingVoiceoverCount();

  if (allMediaItems.length === 0) {
    return (
      <InspectorSection>
        <InspectorLabel>Caption Full Video</InspectorLabel>
        <div className="h-2"></div>
        <div className="mb-2 text-xs text-ink-2">
          No video or audio items found
        </div>
      </InspectorSection>
    );
  }

  return (
    <InspectorSection>
      <InspectorLabel>Caption Full Video</InspectorLabel>
      <div className="h-2"></div>
      <div className="mb-2 text-xs text-ink-2">
        Generate captions for all {allMediaItems.length} media{" "}
        {allMediaItems.length === 1 ? "item" : "items"} on the timeline
      </div>

      <TextButton
        onClick={captionAllItems}
        disabled={hasAnyCaptioningInProgress}
      >
        {hasAnyCaptioningInProgress
          ? "Generating captions..."
          : "Caption all items"}
      </TextButton>
      {processingVoiceoverCount > 0 && (
        <div className="mt-2 text-xs text-amber-600">
          {processingVoiceoverCount === 1
            ? "1 voiceover is still processing — captions won't include it yet."
            : `${processingVoiceoverCount} voiceovers are still processing — captions won't include them yet.`}
        </div>
      )}
    </InspectorSection>
  );
};
