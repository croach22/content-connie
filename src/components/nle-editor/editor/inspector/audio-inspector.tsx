import React from "react";
import {
  FEATURE_AUDIO_FADE_CONTROL,
  FEATURE_PLAYBACKRATE_CONTROL,
  FEATURE_SOURCE_CONTROL,
  FEATURE_VOLUME_CONTROL,
} from "../flags";
import { AudioItem } from "../items/audio/audio-item-type";
import { InspectorFields } from "./components/inspector-field";
import { InspectorGroup } from "./components/inspector-group";
import { AudioFadeControls } from "./controls/audio-fade-controls";
import { TimingAndLink } from "./controls/graphic-controls";
import { SoundWaveform, SwapSound } from "./controls/sound-controls";
import { PlaybackRateControls } from "./controls/playback-rate-controls";
import { SourceControls } from "./controls/source-info/source-info";
import { VolumeControls } from "./controls/volume-controls";

const AudioInspectorUnmemoized: React.FC<{
  item: AudioItem;
  selectedItemIds?: string[];
}> = ({ item, selectedItemIds }) => {
  const itemIds = selectedItemIds?.length ? selectedItemIds : [item.id];

  return (
    <div>
      {FEATURE_SOURCE_CONTROL && <SourceControls item={item} />}
      <SoundWaveform item={item} />
      <InspectorGroup id="audio.timing" title="Timing">
        <InspectorFields>
          <TimingAndLink item={item} lengthLabel="Length" />
        </InspectorFields>
      </InspectorGroup>
      <InspectorGroup id="audio.volume" title="Volume">
        <InspectorFields>
          {FEATURE_VOLUME_CONTROL && (
            <VolumeControls
              decibelAdjustment={item.decibelAdjustment}
              itemIds={itemIds}
            />
          )}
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
      <SwapSound item={item} />
      {FEATURE_PLAYBACKRATE_CONTROL && (
        <InspectorGroup id="audio.speed" title="Speed" defaultOpen={false}>
          <PlaybackRateControls
            playbackRate={item.playbackRate}
            itemId={item.id}
            assetId={item.assetId}
          />
        </InspectorGroup>
      )}
    </div>
  );
};

export const AudioInspector = React.memo(AudioInspectorUnmemoized);
