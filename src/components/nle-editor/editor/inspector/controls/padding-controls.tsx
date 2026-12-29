import React, { memo } from "react";
import { changeItem } from "../../state/actions/change-item";
import { editAndRelayoutText } from "../../state/actions/edit-and-relayout-text";
import { useWriteContext } from "../../utils/use-context";
import { InspectorField } from "../components/inspector-field";
import { NumberControl, NumberControlUpdateHandler } from "./number-controls";

const PaddingControlUnmemoized: React.FC<{
  padding: number;
  itemId: string;
}> = ({ padding, itemId }) => {
  const { setState } = useWriteContext();

  const onPadding: NumberControlUpdateHandler = React.useCallback(
    ({ num, commitToUndoStack }) => {
      return setState({
        update: (state) => {
          return changeItem(state, itemId, (i) => {
            if (i.type !== "text" || (i.padding ?? 0) === num) {
              return i;
            }
            // Relayout so the box re-wraps at the new content width and grows
            // to fit the text + padding (equal padding on every side) rather
            // than letting the border-box padding squeeze the text.
            return editAndRelayoutText(i, () => ({ ...i, padding: num }));
          });
        },
        commitToUndoStack,
      });
    },
    [setState, itemId],
  );

  return (
    <InspectorField label="Padding">
      <NumberControl
        label={null}
        setValue={onPadding}
        value={padding}
        min={0}
        max={null}
        step={1}
        accessibilityLabel="Padding"
      />
    </InspectorField>
  );
};

export const PaddingControl = memo(PaddingControlUnmemoized);
