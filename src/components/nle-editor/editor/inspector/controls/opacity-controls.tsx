import { InspectorField } from "../components/inspector-field";
import React, { memo, useCallback } from "react";
import { EditorStarterItem } from "../../items/item-type";
import { InspectorSlider } from "../components/inspector-slider";
import { useMultiItemChange } from "../../utils/use-multi-item-change";

const OpacityControlsUnmemoized: React.FC<{
  opacity: number;
  itemId?: string;
  itemIds?: string[];
}> = ({ opacity, itemId, itemIds }) => {
  const changeItems = useMultiItemChange(itemId, itemIds);

  const setOpacity = useCallback(
    (newOpacity: number, commit = true) => {
      changeItems((i) => {
        const prev = i as EditorStarterItem;
        if (prev.opacity === newOpacity) {
          return prev;
        }
        return {
          ...prev,
          opacity: newOpacity,
        };
      }, commit);
    },
    [changeItems],
  );

  const handleSliderChange = useCallback(
    (value: number, commit = true) => {
      const newOpacity = value / 100;
      setOpacity(newOpacity, commit);
    },
    [setOpacity],
  );

  const opacityPercent = Math.round(opacity * 100);

  return (
    <InspectorField label="Opacity">
      <div className="flex items-center gap-2">
        <InspectorSlider
          value={opacityPercent}
          onValueChange={handleSliderChange}
          min={0}
          max={100}
          step={1}
          className="flex-1"
          title={`Opacity: ${opacityPercent}%`}
        />
        <div className="editor-starter-field flex h-[26px] w-[48px] shrink-0 items-center px-1.5">
          <input
            type="number"
            min={0}
            max={100}
            value={opacityPercent}
            onChange={(e) => {
              const val = Math.max(0, Math.min(100, Number(e.target.value)));
              handleSliderChange(val);
            }}
            onBlur={(e) => {
              const val = Math.max(0, Math.min(100, Number(e.target.value)));
              setOpacity(val / 100);
            }}
            aria-label="Opacity percent"
            className="w-full bg-transparent text-right text-[11px] tabular-nums text-ink outline-none appearance-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          />
          <span className="ml-0.5 text-[11px] text-ink-3">%</span>
        </div>
      </div>
    </InspectorField>
  );
};

export const OpacityControls = memo(OpacityControlsUnmemoized);
