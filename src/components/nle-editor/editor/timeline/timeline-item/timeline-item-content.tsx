import { MIN_VOLUME_DB } from "../../utils/decibels";
import { getLinkedItemIds } from "../../utils/selection-utils";
import { useAllItems } from "../../utils/use-context";
import { memo } from "react";
import { Loader2 } from "lucide-react";
import { EditorStarterAsset } from "../../assets/assets";
import { RequireCachedAsset } from "../../caching/require-cached-asset";
import {
  FEATURE_AUDIO_WAVEFORM_FOR_VIDEO_ITEM,
  FEATURE_FILMSTRIP,
  FEATURE_TIMELINE_VOLUME_CONTROL,
  FEATURE_VISUAL_FADE_CONTROL,
  FEATURE_WAVEFORM,
} from "../../flags";
import { AudioItem } from "../../items/audio/audio-item-type";
import { EditorStarterItem } from "../../items/item-type";
import { VideoItem } from "../../items/video/video-item-type";
import { TRACK_PADDING } from "../../state/items";
import { getCanFadeVisual } from "../../utils/fade";
import { useVoiceoverContext } from "../../voiceover/voiceover-provider";
import { FadeCurve } from "./timeline-item-fade-control/fade-curve";
import {
  FILMSTRIP_HEIGHT_IF_THERE_IS_AUDIO,
  TimelineItemFilmStrip,
} from "./timeline-item-film-strip";
import { TIMELINE_ITEM_BORDER_WIDTH } from "./timeline-item-layout";
import { TimelineItemPreview } from "./timeline-item-preview";
import { TimelineItemVolumeControl } from "./timeline-item-volume-control/timeline-item-volume-control";
import { TimelineItemWaveform } from "./timeline-item-waveform";

const VoiceoverProcessingBadge: React.FC<{ itemId: string }> = ({ itemId }) => {
  const voCtx = useVoiceoverContext();
  if (!voCtx) return null;
  if (voCtx.processingStatus.get(itemId) !== "processing") return null;

  return (
    <div className="pointer-events-none absolute right-1 top-1 z-10 flex items-center gap-1 rounded-sm bg-black/60 px-1.5 py-0.5 text-[9px] font-medium text-amber-300">
      <Loader2 className="h-2.5 w-2.5 animate-spin" />
      <span>Processing</span>
    </div>
  );
};

const shouldShowAudioWaveform = ({
  item,
  asset,
}: {
  item: EditorStarterItem;
  asset: EditorStarterAsset | null;
}) => {
  if (!FEATURE_WAVEFORM) {
    return false;
  }

  if (item.type === "audio") {
    return true;
  }

  if (item.type === "video") {
    if (!asset || asset.type !== "video") {
      throw new Error("Expected video asset in shouldShowAudioWaveform");
    }

    return FEATURE_AUDIO_WAVEFORM_FOR_VIDEO_ITEM && asset.hasAudioTrack;
  }

  // Add all item types that don't have audio waveform here
  if (
    item.type === "captions" ||
    item.type === "gif" ||
    item.type === "text" ||
    item.type === "solid" ||
    item.type === "image"
  ) {
    return false;
  }

  throw new Error("Invalid item type: " + (item satisfies never));
};

export const TimelineItemContent = memo(
  ({
    item,
    height,
    width,
    roundedDifference,
    trackMuted,
    fps,
    asset,
    timelineWidth,
  }: {
    item: EditorStarterItem;
    height: number;
    width: number;
    roundedDifference: number;
    trackMuted: boolean;
    fps: number;
    asset: EditorStarterAsset | null;
    timelineWidth: number;
  }) => {
    // A video whose sound is muted or lives on a linked audio clip gets no
    // waveform band: the film strip takes the full height of the clip.
    const { items } = useAllItems();
    const soundIsElsewhere =
      item.type === "video" &&
      (item.decibelAdjustment <= MIN_VOLUME_DB ||
        getLinkedItemIds(item.id, items).length > 0);
    const filmstripHeight =
      asset?.type === "video" && (!asset.hasAudioTrack || soundIsElsewhere)
        ? height
        : FILMSTRIP_HEIGHT_IF_THERE_IS_AUDIO;

    // The preview is the film strip's fallback, not a layer under it: the strip
    // is shorter than the clip when there's audio, so a preview drawn as well
    // shows through above the waveform. Same condition the strip needs to draw.
    const filmStripCoversItem =
      item.type === "video" &&
      FEATURE_FILMSTRIP &&
      asset?.type === "video" &&
      Boolean(asset.trickplayUrl);

    return (
      <div className="absolute h-full w-full">
        {item.type === "audio" && <VoiceoverProcessingBadge itemId={item.id} />}
        {filmStripCoversItem ? null : asset && asset.type !== "caption" ? (
          <RequireCachedAsset asset={asset}>
            <TimelineItemPreview item={item} />
          </RequireCachedAsset>
        ) : (
          <TimelineItemPreview item={item} />
        )}
        {item.type === "video" && FEATURE_FILMSTRIP && asset && (
          <TimelineItemFilmStrip
            item={item}
            startFrom={item.videoStartFromInSeconds * fps}
            durationInFrames={item.durationInFrames}
            fps={fps}
            roundedDifference={roundedDifference}
            height={filmstripHeight}
            playbackRate={item.playbackRate}
          />
        )}

        {getCanFadeVisual(item) && FEATURE_VISUAL_FADE_CONTROL && (
          <FadeCurve
            item={item}
            height={
              item.type === "video"
                ? filmstripHeight
                : height - TRACK_PADDING - TIMELINE_ITEM_BORDER_WIDTH * 2
            }
            width={width}
            fadeType="visual"
          />
        )}
        {asset && !soundIsElsewhere && shouldShowAudioWaveform({ item, asset }) ? (
          <RequireCachedAsset asset={asset}>
            <TimelineItemWaveform
              trackHeight={height}
              item={item as AudioItem | VideoItem}
              timelineWidth={timelineWidth}
              roundedDifference={roundedDifference}
              trackMuted={trackMuted}
            >
              {FEATURE_TIMELINE_VOLUME_CONTROL ? (
                <TimelineItemVolumeControl
                  item={item as AudioItem | VideoItem}
                />
              ) : null}
            </TimelineItemWaveform>
          </RequireCachedAsset>
        ) : null}
      </div>
    );
  },
  // Custom comparison to prevent expensive re-renders when only timeline position changes
  (prevProps, nextProps) => {
    if (prevProps.height !== nextProps.height) {
      return false;
    }

    // Ignore sub-pixel width changes (< 1px) - they're just rounding artifacts from position shifts
    const widthDiff = Math.abs(prevProps.width - nextProps.width);
    if (widthDiff >= 1.5) {
      return false;
    }
    if (prevProps.trackMuted !== nextProps.trackMuted) {
      return false;
    }
    if (prevProps.fps !== nextProps.fps) {
      return false;
    }
    if (prevProps.asset !== nextProps.asset) {
      return false;
    }
    if (prevProps.timelineWidth !== nextProps.timelineWidth) {
      return false;
    }

    const prev = prevProps.item;
    const next = nextProps.item;
    const prevKeys = Object.keys(prev) as Array<keyof typeof prev>;
    const nextKeys = Object.keys(next) as Array<keyof typeof next>;

    if (prevKeys.length !== nextKeys.length) {
      return false;
    }

    for (const key of prevKeys) {
      // Skip properties we know don't affect content rendering
      if (
        key === "from" ||
        key === "top" ||
        key === "left" ||
        key === "isDraggingInTimeline"
      ) {
        continue;
      }

      if (prev[key] !== next[key]) {
        return false;
      }
    }

    return true;
  },
);

TimelineItemContent.displayName = "TimelineItemContent";
