import React, { memo, useCallback } from "react";
import { LeftToRightIcon } from "../../icons/left-to-right";
import { RightToLeftIcon } from "../../icons/right-to-left";
import { TextDirection } from "../../items/text/text-item-type";
import { useMultiItemChange } from "../../utils/use-multi-item-change";
import { InspectorField } from "../components/inspector-field";

const TextDirectionControlsUnmemoized: React.FC<{
  direction: TextDirection;
  itemId?: string;
  itemIds?: string[];
}> = ({ direction, itemId, itemIds }) => {
  const changeItems = useMultiItemChange(itemId, itemIds);

  const setDirection = useCallback(
    (newDirection: TextDirection) => {
      changeItems((i) => {
        if (i.type !== "text" && i.type !== "captions") {
          throw new Error("Text direction can only be changed for text items");
        }

        return {
          ...i,
          direction: newDirection,
        };
      });
    },
    [changeItems],
  );

  return (
    <InspectorField label="Direction">
      <div className="editor-starter-field inline-flex hover:border-transparent">
        <button
          onClick={() => setDirection("ltr")}
          data-active={direction === "ltr"}
          className="editor-starter-focus-ring flex h-6 w-10 items-center justify-center rounded-[2px] text-ink-2 data-[active=true]:bg-black/20 data-[active=true]:outline data-[active=true]:outline-neutral-700"
          title="Left to Right"
          aria-label="Left to Right"
        >
          <LeftToRightIcon />
        </button>
        <button
          onClick={() => setDirection("rtl")}
          data-active={direction === "rtl"}
          className="editor-starter-focus-ring flex h-6 w-10 items-center justify-center rounded-[2px] text-ink-2 data-[active=true]:bg-black/20 data-[active=true]:outline data-[active=true]:outline-neutral-700"
          title="Right to Left"
          aria-label="Right to Left"
        >
          <RightToLeftIcon />
        </button>
      </div>
    </InspectorField>
  );
};

export const TextDirectionControls = memo(TextDirectionControlsUnmemoized);
