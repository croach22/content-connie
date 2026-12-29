import { TRACK_PADDING } from "../../state/items";
import { TIMELINE_ITEM_BORDER_WIDTH } from "./timeline-item-layout";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { FEATURE_AUDIO_FADE_CONTROL } from "../../flags";
import {
  ITEM_COLORS,
  VOICEOVER_COLOR,
  VOICEOVER_WAVEFORM_COLOR,
} from "../../constants";
import { AudioItem } from "../../items/audio/audio-item-type";
import { EditorStarterItem } from "../../items/item-type";
import { VideoItem } from "../../items/video/video-item-type";
import { clsx } from "../../utils/clsx";
import { MAX_VOLUME_DB, MIN_VOLUME_DB } from "../../utils/decibels";
import { keyframeDb } from "../../utils/volume-fn";
import { usePreferredLocalUrl } from "../../utils/find-asset-by-id";
import { getAudioData } from "../../utils/get-audio-data";
import { useIsVoiceoverItem } from "../../voiceover/voiceover-track-utils";
import { getVisibleFrames } from "../../utils/get-visible-frames";
import QuickLRU from "../../utils/quick-lru";
import {
  useAssetFromItem,
  useAssets,
  useFps,
  useTimelineContext,
  useTracks,
} from "../../utils/use-context";
import {
  AudioDataWithPeaks,
  generateDownsampledPeakData,
  generatePeakDataFromPrecomputed,
  selectPeakLevel,
} from "../../utils/waveform-peak-data";
import { FadeCurve } from "./timeline-item-fade-control/fade-curve";
import { FILMSTRIP_HEIGHT_IF_THERE_IS_AUDIO } from "./timeline-item-film-strip";

const CLIPPING_COLOR = "#FF7F50";

export const WAVEFORM_HEIGHT = 20;

export const getWaveformHeight = ({
  item,
  trackHeight,
}: {
  item: EditorStarterItem;
  trackHeight: number;
}) => {
  // The clip box is the track minus its padding and border; a full-track
  // canvas overflowed it and the tallest bars were cut off at the top.
  if (item.type === "audio") {
    return trackHeight - TRACK_PADDING - TIMELINE_ITEM_BORDER_WIDTH * 2;
  }

  // Type safety check, add item types that don't have a waveform here
  // A video row dragged taller gives the extra to its waveform band.
  if (item.type === "video") {
    return Math.max(WAVEFORM_HEIGHT, trackHeight - FILMSTRIP_HEIGHT_IF_THERE_IS_AUDIO - 2);
  }

  if (
    item.type === "captions" ||
    item.type === "gif" ||
    item.type === "text" ||
    item.type === "solid" ||
    item.type === "image"
  ) {
    return WAVEFORM_HEIGHT;
  }

  throw new Error("Invalid item type: " + (item satisfies never));
};

const BAR_WIDTH = 1;
const BAR_GAP = 1;
const BAR_TOTAL = BAR_WIDTH + BAR_GAP;

type VolumeKeyframes = { frame: number; db: number }[] | undefined;

// Bar height is linear amplitude, as in Premiere: speech reads as words with
// pauses and street noise near the floor. A dB scale pegged all speech at the top.
const levelFromDb = (db: number) => Math.min(1, Math.pow(10, db / 20));

/**
 * Single-sided bars rising from the bottom, each the loudest peak in its slice, with
 * the item's gain and volume keyframes applied, so ducks show in the shape.
 */
function drawPeaks(
  canvas: HTMLCanvasElement,
  peaks: Float32Array,
  color: string,
  decibelAdjustment: number,
  width: number,
  volumeKeyframes: VolumeKeyframes,
  durationInFrames: number,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (decibelAdjustment <= MIN_VOLUME_DB || peaks.length === 0) return;

  const height = canvas.height;
  const numBars = Math.ceil(width / BAR_TOTAL);
  const regularPath = new Path2D();
  const clippingPath = new Path2D();

  for (let barIndex = 0; barIndex < numBars; barIndex++) {
    const from = Math.floor((barIndex / numBars) * peaks.length);
    const to = Math.max(from + 1, Math.floor(((barIndex + 1) / numBars) * peaks.length));
    let peak = 0;
    for (let i = from; i < to && i < peaks.length; i++) {
      if (peaks[i] > peak) peak = peaks[i];
    }
    if (peak <= 0) continue;

    const frame = (barIndex / numBars) * durationInFrames;
    const db = 20 * Math.log10(peak) + decibelAdjustment + keyframeDb(volumeKeyframes, frame);
    const level = levelFromDb(db);
    const barHeight = Math.round(level * (height - 1));
    if (barHeight <= 0) continue;

    const x = barIndex * BAR_TOTAL;
    regularPath.rect(x, height - barHeight, BAR_WIDTH, barHeight);
    if (db > 0) clippingPath.rect(x, height - barHeight, BAR_WIDTH, 2);
  }

  ctx.fillStyle = color;
  ctx.fill(regularPath);
  ctx.fillStyle = CLIPPING_COLOR;
  ctx.fill(clippingPath);
}

// Keyframe gain drawn on the volume line's own scale (MIN..MAX dB over the row), so
// the dots sit where dragging the line would put that level.
const KeyframeOverlay = ({
  keyframes,
  decibelAdjustment,
  durationInFrames,
  width,
  height,
  leftOffset,
}: {
  keyframes: { frame: number; db: number }[];
  decibelAdjustment: number;
  durationInFrames: number;
  width: number;
  height: number;
  leftOffset: number;
}) => {
  const yFor = (db: number) => {
    const total = Math.max(MIN_VOLUME_DB, Math.min(MAX_VOLUME_DB, decibelAdjustment + db));
    return (1 - (total - MIN_VOLUME_DB) / (MAX_VOLUME_DB - MIN_VOLUME_DB)) * height;
  };
  const points = [...keyframes].sort((a, b) => a.frame - b.frame);
  const xFor = (frame: number) => (frame / durationInFrames) * width;
  const first = points[0];
  const last = points[points.length - 1];
  const line = [
    `0,${yFor(first.db)}`,
    ...points.map((p) => `${xFor(p.frame)},${yFor(p.db)}`),
    `${width},${yFor(last.db)}`,
  ].join(" ");
  return (
    <svg
      className="pointer-events-none absolute top-0 left-0 overflow-visible"
      width={width}
      height={height}
      style={{ marginLeft: leftOffset }}
    >
      <polyline points={line} fill="none" stroke="#ffd34d" strokeWidth={1.5} />
      {points.map((p, i) => (
        <circle
          key={i}
          cx={xFor(p.frame)}
          cy={yFor(p.db)}
          r={3.5}
          fill="#ffd34d"
          stroke="#1b1b1b"
          strokeWidth={1}
        >
          <title>{`${(decibelAdjustment + p.db).toFixed(1)} dB`}</title>
        </circle>
      ))}
    </svg>
  );
};

// Maximum canvas width to draw - prevents massive canvases that lock up the browser
// CSS scaleX will stretch from this width to the target width
const MAX_CANVAS_WIDTH = 4000;

const WaveformCanvas = ({
  peaks,
  color,
  width,
  height,
  leftOffset,
  volume,
  volumeKeyframes,
  durationInFrames,
}: {
  peaks: Float32Array;
  color: string;
  width: number;
  height: number;
  leftOffset: number;
  volume: number;
  volumeKeyframes: VolumeKeyframes;
  durationInFrames: number;
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Cap the canvas width to prevent huge canvases
  const canvasWidth = Math.min(width, MAX_CANVAS_WIDTH);
  // Calculate scale factor to stretch from canvas size to target size
  const scaleX = width / canvasWidth;

  useEffect(() => {
    const { current: canvasElement } = canvasRef;
    if (!canvasElement) return;

    canvasElement.width = canvasWidth;
    canvasElement.height = height;
    drawPeaks(canvasElement, peaks, color, volume, canvasWidth, volumeKeyframes, durationInFrames);
  }, [peaks, color, height, volume, canvasWidth, volumeKeyframes, durationInFrames]);

  const style = useMemo(
    (): React.CSSProperties => ({
      marginLeft: leftOffset,
      transform: scaleX !== 1 ? `scaleX(${scaleX})` : undefined,
      transformOrigin: "left",
    }),
    [leftOffset, scaleX],
  );

  return (
    <canvas className="pointer-events-none" ref={canvasRef} style={style} />
  );
};

// 1px bars with 1px gaps in the accent on its pale ground (ITEM_COLORS.audio). Video bands use the same pair.
const AUDIO_WAVEFORM_BAR_COLOR = "#7579ea";
const VIDEO_BAND_DIVIDER_COLOR = "#c9cbf5";

function TimelineWaveformBackground({
  children,
  waveformHeight,
  trackMuted,
  isAudio,
  isVoiceover,
}: {
  children?: React.ReactNode;
  waveformHeight: number;
  trackMuted: boolean;
  isAudio?: boolean;
  isVoiceover?: boolean;
}) {
  const style = useMemo(
    () => ({
      height: waveformHeight,
      backgroundColor: isVoiceover ? VOICEOVER_COLOR : ITEM_COLORS.audio,
      // Video items: a thin lighter line divides the filmstrip from the band.
      ...(!isAudio && { borderTop: `1px solid ${VIDEO_BAND_DIVIDER_COLOR}` }),
    }),
    [waveformHeight, isAudio, isVoiceover],
  );

  return (
    <div
      className={clsx(
        "group/timeline-item absolute bottom-0 flex w-full items-center overflow-hidden",
      )}
      style={style}
    >
      <div
        className={clsx("relative h-full w-full", trackMuted && "opacity-30")}
      >
        {children}
      </div>
    </div>
  );
}

const audioPeaksCache = new QuickLRU<string, AudioDataWithPeaks>({
  maxSize: 50,
});

export const TimelineItemWaveform = ({
  item,
  children,
  trackHeight,
  timelineWidth,
  roundedDifference,
  trackMuted,
}: {
  item: AudioItem | VideoItem;
  children: React.ReactNode;
  trackHeight: number;
  timelineWidth: number;
  roundedDifference: number;
  trackMuted: boolean;
}) => {
  const [audioData, setAudioData] = useState<AudioDataWithPeaks | null>(null);
  const [waveformFailed, setWaveformFailed] = useState(false);

  const { fps } = useFps();
  const { durationInFrames } = useTimelineContext();
  const visibleFrames = getVisibleFrames({
    fps: fps,
    totalDurationInFrames: durationInFrames,
  });
  const pixelsPerFrame = timelineWidth / visibleFrames;

  const ownAsset = useAssetFromItem(item);
  const { assets } = useAssets();

  // A multicam take plays the recorder's audio, not the camera's, so draw the
  // recorder's waveform (sliced to the master-clock range) — consistent across
  // every angle and present even when a camera has no waveform of its own.
  const masterId =
    item.type === "video" ? item.multicam?.audio?.assetId : undefined;
  const masterAsset = masterId ? assets[masterId] : undefined;
  const cameraOffsetSeconds =
    masterAsset && item.type === "video"
      ? (item.multicam?.cameras.find((c) => c.assetId === item.assetId)
          ?.offsetSeconds ?? 0)
      : 0;
  const asset = masterAsset ?? ownAsset;

  const url = usePreferredLocalUrl(asset);
  const [initialUrl] = useState(url);

  // Get waveformIndex if available for video or audio assets
  const waveformIndex =
    (asset.type === "video" || asset.type === "audio") && asset.waveformIndex
      ? asset.waveformIndex
      : null;

  useEffect(() => {
    if (!initialUrl) {
      return;
    }

    // Create a cache key that includes waveformIndex if available
    const cacheKey = waveformIndex
      ? `waveform:${waveformIndex.assetId}`
      : initialUrl;

    // getAudioData has its own cache, however we're storing the peak data in a separate cache
    const cached = audioPeaksCache.get(cacheKey);

    if (cached) {
      setAudioData(cached);
      return;
    }

    getAudioData(
      initialUrl,
      waveformIndex,
      asset.type === "video" || asset.type === "audio"
        ? asset.durationInSeconds
        : undefined,
    )
      .then((newAudioData) => {
        // Generate peaks from the waveform data
        // V1: May have minor drift due to chunk padding (acceptable)
        // V2: Clean single-file format with no padding
        const peakData = newAudioData.isPrecomputedPeaks
          ? generatePeakDataFromPrecomputed(newAudioData.channelWaveforms[0])
          : generateDownsampledPeakData(newAudioData.channelWaveforms[0]);

        const audioDataWithPeaks: AudioDataWithPeaks = {
          ...newAudioData,
          peakData: peakData,
        };

        audioPeaksCache.set(cacheKey, audioDataWithPeaks);
        setAudioData(audioDataWithPeaks);
      })
      .catch((e) => {
        // eslint-disable-next-line no-console
        console.error(e);
        setWaveformFailed(true);
      });
  }, [initialUrl, waveformIndex, item.id, asset]);

  if (asset.type !== "audio" && asset.type !== "video") {
    throw new Error("Asset is not an audio or video");
  }

  const waveformDurationSeconds =
    audioData?.durationInSeconds ?? asset.durationInSeconds;

  const volume = item.decibelAdjustment;

  const waveformHeight = getWaveformHeight({
    item,
    trackHeight,
  });

  const itemWidthPx = item.durationInFrames * pixelsPerFrame;

  const height = getWaveformHeight({
    item,
    trackHeight,
  });

  const startOffsetSeconds =
    (item.type === "audio"
      ? item.audioStartFromInSeconds
      : item.videoStartFromInSeconds) + cameraOffsetSeconds;

  const clipDurationSeconds = item.durationInFrames / fps;

  // Extract only the peaks that correspond to the visible clip portion
  const clippedPeaks = useMemo(() => {
    if (!audioData) return null;

    const peakLevel = selectPeakLevel(audioData.peakData, itemWidthPx);
    const allPeaks = peakLevel.peaks;

    const startRatio = startOffsetSeconds / waveformDurationSeconds;
    const endRatio =
      (startOffsetSeconds + clipDurationSeconds) / waveformDurationSeconds;

    const startIndex = Math.floor(startRatio * allPeaks.length);
    const endIndex = Math.ceil(endRatio * allPeaks.length);

    return allPeaks.slice(startIndex, endIndex);
  }, [
    audioData,
    itemWidthPx,
    startOffsetSeconds,
    clipDurationSeconds,
    waveformDurationSeconds,
  ]);

  const isAudio = item.type === "audio";
  const { tracks } = useTracks();
  const isVoiceover = useIsVoiceoverItem(tracks, item.id, asset?.filename);
  // Narrow clips get no label: a truncated "av" is noise over the waveform.
  const filename =
    isAudio && !isVoiceover && itemWidthPx >= 90
      ? asset.filename?.trim() || "Audio"
      : null;

  if (!clippedPeaks) {
    return (
      <TimelineWaveformBackground
        waveformHeight={waveformHeight}
        trackMuted={trackMuted}
        isAudio={isAudio}
        isVoiceover={isVoiceover}
      >
        {/* Pulses while the waveform is built or fetched; a failed one stays still. */}
        {!waveformFailed && (
          <div className="pointer-events-none absolute inset-0 animate-pulse bg-black/[0.07]" />
        )}
        {filename && (
          <div className="pointer-events-none absolute top-0 right-0 px-2 pt-1">
            <span className="truncate max-w-[120px] block text-right text-[11px] font-medium text-ink drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
              {filename}
            </span>
          </div>
        )}
      </TimelineWaveformBackground>
    );
  }

  const waveformColor = isVoiceover
    ? VOICEOVER_WAVEFORM_COLOR
    : AUDIO_WAVEFORM_BAR_COLOR;

  return (
    <TimelineWaveformBackground
      waveformHeight={waveformHeight}
      trackMuted={trackMuted}
      isAudio={isAudio}
      isVoiceover={isVoiceover}
    >
      {FEATURE_AUDIO_FADE_CONTROL && (
        <>
          <FadeCurve
            item={item}
            height={waveformHeight}
            width={itemWidthPx}
            fadeType="audio"
          />
        </>
      )}
      <WaveformCanvas
        peaks={clippedPeaks}
        color={waveformColor}
        width={itemWidthPx}
        height={height}
        leftOffset={-roundedDifference}
        volume={volume}
        volumeKeyframes={item.type === "audio" ? item.volumeKeyframes : undefined}
        durationInFrames={item.durationInFrames}
      />
      {item.type === "audio" && item.volumeKeyframes?.length ? (
        <KeyframeOverlay
          keyframes={item.volumeKeyframes}
          decibelAdjustment={volume}
          durationInFrames={item.durationInFrames}
          width={itemWidthPx}
          height={height}
          leftOffset={-roundedDifference}
        />
      ) : null}
      {filename && (
        <div className="pointer-events-none absolute top-0 right-0 px-2 pt-1">
          <span className="truncate max-w-[120px] block text-right text-[11px] font-medium text-ink drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
            {filename}
          </span>
        </div>
      )}
      {children}
    </TimelineWaveformBackground>
  );
};
