import { InspectorField } from "../components/inspector-field";
import React, { memo } from "react";
import {
  setPositionLeft,
  setPositionTop,
} from "../../state/actions/set-position";
import { editFramingAtFrame } from "../../items/video/framing-at";
import { useDimensions, useFps } from "../../utils/use-context";
import { useMultiItemChange } from "../../utils/use-multi-item-change";
import { NumberControl, NumberControlUpdateHandler } from "./number-controls";

const PositionControlUnmemoized: React.FC<{
  left: number;
  top: number;
  itemId?: string;
  itemIds?: string[];
  timelineFrame?: number;
}> = ({ left, top, itemId, itemIds, timelineFrame }) => {
  const changeItems = useMultiItemChange(itemId, itemIds);
  const { fps } = useFps();
  const { compositionWidth, compositionHeight } = useDimensions();

  const onLeft: NumberControlUpdateHandler = React.useCallback(
    ({ num }) => {
      changeItems((item) =>
        editFramingAtFrame({
          item,
          timelineFrame,
          fps,
          compositionWidth,
          compositionHeight,
          updater: (i) => setPositionLeft({ item: i, left: num }),
        }),
      );
    },
    [changeItems, timelineFrame, fps, compositionWidth, compositionHeight],
  );

  const onTop: NumberControlUpdateHandler = React.useCallback(
    ({ num }) => {
      changeItems((item) =>
        editFramingAtFrame({
          item,
          timelineFrame,
          fps,
          compositionWidth,
          compositionHeight,
          updater: (i) => setPositionTop({ item: i, top: num }),
        }),
      );
    },
    [changeItems, timelineFrame, fps, compositionWidth, compositionHeight],
  );

  return (
    <InspectorField label="Position">
      <div className="flex gap-1.5">
        <NumberControl
          label="X"
          setValue={onLeft}
          value={left}
          min={null}
          max={null}
          step={1}
          accessibilityLabel="X"
        />
        <NumberControl
          label="Y"
          setValue={onTop}
          value={top}
          min={null}
          max={null}
          step={1}
          accessibilityLabel="Y"
        />
      </div>
    </InspectorField>
  );
};

export const PositionControl = memo(PositionControlUnmemoized);
