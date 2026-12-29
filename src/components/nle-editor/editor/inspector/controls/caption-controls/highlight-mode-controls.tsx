import React, { memo, useCallback } from "react";
import { useMultiItemChange } from "../../../utils/use-multi-item-change";
import { InspectorField } from "../../components/inspector-field";

const HighlightModeControlsUnmemoized: React.FC<{
  highlightBackgroundEnabled: boolean;
  itemId?: string;
  itemIds?: string[];
}> = ({ highlightBackgroundEnabled, itemId, itemIds }) => {
  const changeItems = useMultiItemChange(itemId, itemIds);

  const setHighlightBackgroundEnabled = useCallback(
    (enabled: boolean) => {
      changeItems((i) => {
        if (i.type !== "captions") {
          throw new Error(
            "Highlight mode can only be changed for captions items",
          );
        }

        if ((i.highlightBackgroundEnabled ?? false) === enabled) {
          return i;
        }

        return {
          ...i,
          highlightBackgroundEnabled: enabled,
        };
      });
    },
    [changeItems],
  );

  return (
    <InspectorField label="Style">
      <div className="editor-starter-field inline-flex hover:border-transparent">
        <button
          onClick={() => setHighlightBackgroundEnabled(false)}
          data-active={!highlightBackgroundEnabled}
          className="editor-starter-focus-ring flex h-6 w-[70px] items-center justify-center rounded-[2px] text-xs text-ink-2 data-[active=true]:bg-black/20 data-[active=true]:outline data-[active=true]:outline-neutral-700"
          title="Highlight word by text color"
          aria-label="Highlight with text color"
        >
          Text
        </button>
        <button
          onClick={() => setHighlightBackgroundEnabled(true)}
          data-active={highlightBackgroundEnabled}
          className="editor-starter-focus-ring flex h-6 w-[100px] items-center justify-center rounded-[2px] text-xs text-ink-2 data-[active=true]:bg-black/20 data-[active=true]:outline data-[active=true]:outline-neutral-700"
          title="Highlight word with background"
          aria-label="Highlight with background"
        >
          Background
        </button>
      </div>
    </InspectorField>
  );
};

export const HighlightModeControls = memo(HighlightModeControlsUnmemoized);
