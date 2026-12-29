import React, { useContext } from "react";
import {
  ASPECT_RATIO_PRESETS,
  type AspectRatioKey,
  detectAspectRatio,
} from "../constants";
import { PreviewSizeContext } from "../preview-size";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../select";
import { repositionItems } from "../utils/reposition-items-for-dimensions";
import { useDimensions, useWriteContext } from "../utils/use-context";

const RATIO_ICON_STYLES: Record<AspectRatioKey, React.CSSProperties> = {
  "9:16": { width: 9, height: 14 },
  "1:1": { width: 14, height: 14 },
  "16:9": { width: 14, height: 9 },
};

const RatioIcon: React.FC<{ ratioKey: AspectRatioKey }> = ({ ratioKey }) => {
  const style = RATIO_ICON_STYLES[ratioKey];
  return (
    <span
      className="inline-block rounded-[2px] border border-current"
      style={style}
    />
  );
};

export const AspectRatioSelector: React.FC = () => {
  const { compositionWidth, compositionHeight } = useDimensions();
  const { setState } = useWriteContext();
  const { setSize } = useContext(PreviewSizeContext);

  const currentRatio = detectAspectRatio(compositionWidth, compositionHeight);
  const currentValue = currentRatio ?? "custom";

  const handleChange = React.useCallback(
    (value: string) => {
      const ratioKey = value as AspectRatioKey;
      const preset = ASPECT_RATIO_PRESETS[ratioKey];
      if (!preset) return;

      setState({
        update: (state) => {
          const oldW = state.undoableState.compositionWidth;
          const oldH = state.undoableState.compositionHeight;

          if (oldW === preset.width && oldH === preset.height) {
            return state;
          }

          return {
            ...state,
            undoableState: {
              ...state.undoableState,
              compositionWidth: preset.width,
              compositionHeight: preset.height,
              items: repositionItems(
                state.undoableState.items,
                oldW,
                oldH,
                preset.width,
                preset.height,
                state.undoableState.assets,
              ),
            },
          };
        },
        commitToUndoStack: true,
      });

      // Reset canvas zoom to auto-fit so the new aspect ratio fills the space
      setSize(() => ({
        size: "auto",
        translation: { x: 0, y: 0 },
      }));
    },
    [setState, setSize],
  );

  return (
    <Select value={currentValue} onValueChange={handleChange}>
      <SelectTrigger size="sm" className="h-8 w-auto min-w-[72px] gap-1.5 px-2">
        <SelectValue>
          <span className="flex items-center gap-1.5 text-xs text-ink-2">
            {currentRatio ? (
              <>
                <RatioIcon ratioKey={currentRatio} />
                {ASPECT_RATIO_PRESETS[currentRatio].label}
              </>
            ) : (
              "Custom"
            )}
          </span>
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {(Object.keys(ASPECT_RATIO_PRESETS) as AspectRatioKey[]).map((key) => (
          <SelectItem key={key} value={key}>
            <span className="flex items-center gap-2 text-xs text-ink-2">
              <RatioIcon ratioKey={key} />
              {ASPECT_RATIO_PRESETS[key].label}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
};
