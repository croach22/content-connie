import { InspectorField, InspectorFields } from "../components/inspector-field";
import React, { memo, useCallback } from "react";
import { MAX_FADE_DURATION_SECONDS } from "../../constants";
import { EditorStarterItem } from "../../items/item-type";
import { InspectorSlider } from "../components/inspector-slider";
import { changeItem } from "../../state/actions/change-item";
import { useFps, useWriteContext } from "../../utils/use-context";

const FadeControlsUnmemoized: React.FC<{
  fadeInDuration: number;
  fadeOutDuration: number;
  itemId: string;
  durationInFrames: number;
}> = ({ fadeInDuration, fadeOutDuration, itemId, durationInFrames }) => {
  const { fps } = useFps();
  const { setState } = useWriteContext();

  const setFadeInDuration = useCallback(
    (newFadeInDuration: number, commitToUndoStack: boolean) => {
      setState({
        update: (state) => {
          return changeItem(state, itemId, (i) => {
            const prev = i as EditorStarterItem & {
              fadeInDurationInSeconds: number;
            };
            if (prev.fadeInDurationInSeconds === newFadeInDuration) {
              return prev;
            }
            return {
              ...prev,
              fadeInDurationInSeconds: newFadeInDuration,
            };
          });
        },
        commitToUndoStack,
      });
    },
    [setState, itemId],
  );

  const setFadeOutDuration = useCallback(
    (newFadeOutDuration: number, commitToUndoStack: boolean) => {
      setState({
        update: (state) => {
          return changeItem(state, itemId, (i) => {
            const prev = i as EditorStarterItem & {
              fadeOutDurationInSeconds: number;
            };
            if (prev.fadeOutDurationInSeconds === newFadeOutDuration) {
              return prev;
            }
            return {
              ...prev,
              fadeOutDurationInSeconds: newFadeOutDuration,
            };
          });
        },
        commitToUndoStack,
      });
    },
    [setState, itemId],
  );

  const handleFadeInChange = useCallback(
    (value: number, commitToUndoStack: boolean) => {
      setFadeInDuration(value, commitToUndoStack);
    },
    [setFadeInDuration],
  );

  const handleFadeOutChange = useCallback(
    (value: number, commitToUndoStack: boolean) => {
      setFadeOutDuration(value, commitToUndoStack);
    },
    [setFadeOutDuration],
  );

  // Calculate max fade duration based on item duration and fade constraints
  const clipDurationInSeconds = durationInFrames / fps;

  // Keep a minimal gap of one frame to prevent visual overlap
  const minGap = 1 / fps;
  const maxFadeInDuration = Math.max(
    0,
    Math.min(
      MAX_FADE_DURATION_SECONDS,
      clipDurationInSeconds - fadeOutDuration - minGap,
    ),
  );

  const maxFadeOutDuration = Math.max(
    0,
    Math.min(
      MAX_FADE_DURATION_SECONDS,
      clipDurationInSeconds - fadeInDuration - minGap,
    ),
  );

  return (
    <InspectorFields>
      <InspectorField label="Fade In">
        <InspectorSlider
          value={fadeInDuration}
          onValueChange={handleFadeInChange}
          min={0}
          max={maxFadeInDuration}
          step={0.1}
          title={`Fade In: ${fadeInDuration.toFixed(1)}s`}
          display={`${fadeInDuration.toFixed(1)}s`}
        />
      </InspectorField>
      <InspectorField label="Fade Out">
        <InspectorSlider
          value={fadeOutDuration}
          onValueChange={handleFadeOutChange}
          min={0}
          max={maxFadeOutDuration}
          step={0.1}
          title={`Fade Out: ${fadeOutDuration.toFixed(1)}s`}
          display={`${fadeOutDuration.toFixed(1)}s`}
        />
      </InspectorField>
    </InspectorFields>
  );
};

export const FadeControls = memo(FadeControlsUnmemoized);
