import { InspectorField } from "../components/inspector-field";
import React, { memo } from "react";

import { FEATURE_ROTATE_90_DEGREES_BUTTON } from "../../flags";
import { RotateIcon } from "../../icons/rotate";
import { RotateRight } from "../../icons/rotate-right";
import { EditorStarterItem } from "../../items/item-type";
import { CanHaveRotation } from "../../items/shared";
import { useMultiItemChange } from "../../utils/use-multi-item-change";
import { InspectorIconButton } from "../components/inspector-icon-button";
import { NumberControl, NumberControlUpdateHandler } from "./number-controls";

const RotationControlUnmemoized: React.FC<{
  rotation: number;
  itemIds: string[];
}> = ({ rotation, itemIds }) => {
  const changeItems = useMultiItemChange(undefined, itemIds);

  const onRotation: NumberControlUpdateHandler = React.useCallback(
    ({ num }) => {
      changeItems((i) => {
        const updatedItem: CanHaveRotation = {
          ...(i as CanHaveRotation),
          rotation: num,
        };
        return updatedItem as EditorStarterItem;
      });
    },
    [changeItems],
  );

  const onRotateRight = React.useCallback(() => {
    changeItems((i) => {
      if (!("rotation" in i)) {
        return i;
      }

      const updatedItem: CanHaveRotation = {
        ...(i as CanHaveRotation),
        rotation: (i.rotation + 90) % 360,
      };
      return updatedItem as EditorStarterItem;
    });
  }, [changeItems]);

  return (
    <InspectorField label="Rotation">
      <div className="flex gap-1.5">
        <NumberControl
          label={<RotateIcon className="size-3" />}
          setValue={onRotation}
          value={rotation}
          min={null}
          max={null}
          step={1}
          accessibilityLabel="Rotation"
        />
        {FEATURE_ROTATE_90_DEGREES_BUTTON && (
          <InspectorIconButton
            className="editor-starter-field flex h-[26px] w-[26px] shrink-0 items-center justify-center p-0 text-ink-2 hover:text-ink"
            onClick={onRotateRight}
            aria-label="Rotate Right"
            title="Rotate 90°"
          >
            <RotateRight height={12} width={12}></RotateRight>
          </InspectorIconButton>
        )}
      </div>
    </InspectorField>
  );
};

export const RotationControl = memo(RotationControlUnmemoized);
