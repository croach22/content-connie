import React, { memo } from "react";
import { getAssetFromItem } from "../../assets/utils";
import { Link } from "../../icons/link";
import { EditorStarterItem } from "../../items/item-type";
import { changeItem } from "../../state/actions/change-item";
import { changeItems } from "../../state/actions/change-items";
import { updateItemHeight } from "../../state/actions/update-item-dimensions";
import { getOriginalAspectRatio } from "../../utils/aspect-ratio";
import { clsx } from "../../utils/clsx";
import { useWriteContext } from "../../utils/use-context";
import { InspectorIconButton } from "../components/inspector-icon-button";

const KeepAspectRatioControlsUnmemoized = ({
  keepAspectRatio,
  itemIds,
}: {
  keepAspectRatio: boolean;
  itemIds: string[];
}) => {
  const { setState } = useWriteContext();

  const onKeepAspectRatioChange = React.useCallback(() => {
    const newKeepAspectRatio = !keepAspectRatio;

    setState({
      update: (state) => {
        const updater = (item: EditorStarterItem): EditorStarterItem => {
          if (!("keepAspectRatio" in item)) {
            return item;
          }

          if (!newKeepAspectRatio) {
            return {
              ...item,
              keepAspectRatio: false,
            };
          }

          // Enabling aspect ratio - adjust dimensions to match original aspect ratio
          const asset = getAssetFromItem({
            item,
            assets: state.undoableState.assets,
          });
          const aspectRatio = getOriginalAspectRatio({ item, asset });
          const newHeight = Math.round(item.width / aspectRatio);

          return updateItemHeight({
            item: {
              ...item,
              keepAspectRatio: true,
            },
            height: newHeight,
            stopTextEditing: true,
          });
        };

        return itemIds.length === 1
          ? changeItem(state, itemIds[0], updater)
          : changeItems(state, itemIds, updater);
      },
      commitToUndoStack: true,
    });
  }, [setState, itemIds, keepAspectRatio]);

  return (
    <div
      className={clsx(
        "editor-starter-field flex h-[26px] w-[26px] shrink-0 items-center justify-center hover:border-transparent",
        keepAspectRatio && "bg-editor-starter-accent/10",
      )}
    >
      <InspectorIconButton
        className={clsx(
          "flex h-full w-full items-center justify-center p-0 text-ink-2 hover:text-ink",
          keepAspectRatio && "text-editor-starter-accent",
        )}
        aria-label="Keep Aspect Ratio"
        onClick={onKeepAspectRatioChange}
      >
        <Link height={13} width={13}></Link>
      </InspectorIconButton>
    </div>
  );
};

export const KeepAspectRatioControls = memo(KeepAspectRatioControlsUnmemoized);
