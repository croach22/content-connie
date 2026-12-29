import { InspectorField } from "../components/inspector-field";
import React, { memo, useCallback } from "react";
import { InspectorSlider } from "../components/inspector-slider";
import { changeItem } from "../../state/actions/change-item";
import { useAssetFromAssetId, useWriteContext } from "../../utils/use-context";

const MIN_PLAYBACK_RATE = 0.25;
const MAX_PLAYBACK_RATE = 5;

const PlaybackRateControlsUnmemoized: React.FC<{
  playbackRate: number;
  itemId: string;
  assetId: string;
}> = ({ playbackRate, itemId, assetId }) => {
  const { setState } = useWriteContext();
  const asset = useAssetFromAssetId(assetId);

  const setPlaybackRate = useCallback(
    (newPlaybackRate: number, commitToUndoStack: boolean) => {
      setState({
        update: (state) => {
          return changeItem(state, itemId, (i) => {
            if (i.type === "video" && asset.type === "video") {
              const maxDuration = Math.floor(
                ((asset.durationInSeconds - i.videoStartFromInSeconds) /
                  i.playbackRate) *
                  state.undoableState.fps,
              );

              if (i.playbackRate === newPlaybackRate) {
                return i;
              }

              return {
                ...i,
                playbackRate: newPlaybackRate,
                durationInFrames: Math.min(i.durationInFrames, maxDuration),
              };
            }
            if (i.type === "audio" && asset.type === "audio") {
              const maxDuration = Math.floor(
                ((asset.durationInSeconds - i.audioStartFromInSeconds) /
                  i.playbackRate) *
                  state.undoableState.fps,
              );

              if (i.playbackRate === newPlaybackRate) {
                return i;
              }

              return {
                ...i,
                playbackRate: newPlaybackRate,
                durationInFrames: Math.min(i.durationInFrames, maxDuration),
              };
            }

            if (i.type === "gif" && asset.type === "gif") {
              const maxDuration = Math.floor(
                ((asset.durationInSeconds - i.gifStartFromInSeconds) /
                  i.playbackRate) *
                  state.undoableState.fps,
              );

              if (i.playbackRate === newPlaybackRate) {
                return i;
              }

              return {
                ...i,
                playbackRate: newPlaybackRate,
                durationInFrames: Math.min(i.durationInFrames, maxDuration),
              };
            }

            throw new Error(
              `Playback rate control not implemented for this item type: ${i.type}`,
            );
          });
        },
        commitToUndoStack,
      });
    },
    [setState, itemId, asset],
  );

  const handleSliderChange = useCallback(
    (value: number, commitToUndoStack: boolean) => {
      const newPlaybackRate = value / 100;
      setPlaybackRate(newPlaybackRate, commitToUndoStack);
    },
    [setPlaybackRate],
  );

  const playbackRatePercent = Math.round(playbackRate * 100);

  return (
    <InspectorField label="Playback Rate">
      <InspectorSlider
        value={playbackRatePercent}
        onValueChange={handleSliderChange}
        min={MIN_PLAYBACK_RATE * 100}
        max={MAX_PLAYBACK_RATE * 100}
        step={5}
        title={`Playback Rate: ${playbackRate.toFixed(2)}x`}
        display={`${playbackRate.toFixed(2)}×`}
      />
    </InspectorField>
  );
};

export const PlaybackRateControls = memo(PlaybackRateControlsUnmemoized);
