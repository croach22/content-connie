import React, { useRef } from "react";
import type { PlayerRef } from "@remotion/player";
import {
  FEATURE_AUDIO_FADE_CONTROL,
  FEATURE_PLAYBACKRATE_CONTROL,
  FEATURE_SOURCE_CONTROL,
  FEATURE_VOLUME_CONTROL,
} from "../flags";
import { chapterAtTimelineFrame, readFraming } from "../items/video/framing-at";
import { VideoItem } from "../items/video/video-item-type";
import { getMainTrackIndex } from "../utils/magnetic-timeline";
import {
  useAllItems,
  useAssetFromItem,
  useFps,
  useTracks,
} from "../utils/use-context";
import { useTimelinePosition } from "../utils/use-timeline-position";
import { InspectorFields } from "./components/inspector-field";
import { InspectorGroup } from "./components/inspector-group";
import { InspectorTabs } from "./components/inspector-tabs";
import { AudioFadeControls } from "./controls/audio-fade-controls";
import { ColorLightControls } from "./controls/color-light-controls";
import { PlaybackRateControls } from "./controls/playback-rate-controls";
import { SourceControls } from "./controls/source-info/source-info";
import { VolumeControls } from "./controls/volume-controls";
import { VisualItemSections } from "./visual-item-sections";

const VideoInspectorUnmemoized: React.FC<{
  item: VideoItem;
  selectedItemIds?: string[];
  playerRef?: React.RefObject<PlayerRef | null>;
}> = ({ item, selectedItemIds, playerRef }) => {
  const asset = useAssetFromItem(item);
  // A main-track clip is an A-roll piece: it gets the plain view (position, scale, four colours).
  const { tracks } = useTracks();
  const { items } = useAllItems();
  const pieces = (tracks[getMainTrackIndex(tracks)]?.items ?? [])
    .filter((id) => items[id]?.type === "video")
    .sort((a, b) => (items[a]?.from ?? 0) - (items[b]?.from ?? 0));
  const piece = pieces.indexOf(item.id);
  const itemIds = selectedItemIds?.length ? selectedItemIds : [item.id];
  const { fps } = useFps();
  const noPlayer = useRef<PlayerRef | null>(null);
  const timelineFrame = useTimelinePosition({
    playerRef: playerRef ?? noPlayer,
  });
  // A reframed clip shows a different box per chapter; the layout controls read
  // and edit the one under the playhead, not the item's own (unrendered) box.
  const box = readFraming(
    item,
    chapterAtTimelineFrame(item, timelineFrame, fps),
  );

  if (asset.type !== "video") {
    throw new Error("Video inspector not supported for video assets");
  }

  const hasAudio = asset.hasAudioTrack && FEATURE_VOLUME_CONTROL;
  const audioChanged =
    item.decibelAdjustment !== 0 ||
    item.audioFadeInDurationInSeconds > 0 ||
    item.audioFadeOutDurationInSeconds > 0;

  return (
    <div>
      {piece >= 0 && (
        <div className="px-3 pt-2 text-[11px] text-ink-3">
          A-roll · piece {piece + 1} of {pieces.length}
        </div>
      )}
      {FEATURE_SOURCE_CONTROL && <SourceControls item={item} />}

      <InspectorTabs
        scope="video"
        tabs={[
          { id: "video", label: "Video" },
          ...(hasAudio
            ? [{ id: "audio", label: "Audio", dot: audioChanged }]
            : []),
        ]}
      >
        {(tab) =>
          tab === "audio" ? (
            <InspectorGroup id="video.audio" title="Volume & fades">
              <InspectorFields>
                <VolumeControls
                  decibelAdjustment={item.decibelAdjustment}
                  itemIds={itemIds}
                />
                {FEATURE_AUDIO_FADE_CONTROL && (
                  <AudioFadeControls
                    fadeInDuration={item.audioFadeInDurationInSeconds}
                    fadeOutDuration={item.audioFadeOutDurationInSeconds}
                    itemId={item.id}
                    durationInFrames={item.durationInFrames}
                  />
                )}
              </InspectorFields>
            </InspectorGroup>
          ) : (
            <>
              <VisualItemSections
                item={item}
                itemIds={itemIds}
                box={box}
                timelineFrame={timelineFrame}
                basic={piece >= 0}
                graphic={piece < 0}
                layoutNote={
                  box.splitView ? (
                    <p className="text-[11px] text-ink-2">
                      This part of the clip is a split layout. Adjust it in the
                      Reframe tab.
                    </p>
                  ) : undefined
                }
              />
              <InspectorGroup
                id="video.color"
                title={piece >= 0 ? "Color" : "Color & light"}
              >
                <InspectorFields>
                  <ColorLightControls
                    grade={item.grade}
                    itemId={item.id}
                    itemIds={itemIds}
                    basic={piece >= 0}
                    pieceIds={piece >= 0 ? pieces : undefined}
                  />
                </InspectorFields>
              </InspectorGroup>
              {FEATURE_PLAYBACKRATE_CONTROL && piece < 0 && (
                <InspectorGroup
                  id="video.speed"
                  title="Speed"
                  defaultOpen={false}
                >
                  <PlaybackRateControls
                    playbackRate={item.playbackRate}
                    itemId={item.id}
                    assetId={item.assetId}
                  />
                </InspectorGroup>
              )}
            </>
          )
        }
      </InspectorTabs>
    </div>
  );
};

export const VideoInspector = React.memo(VideoInspectorUnmemoized);
