import { InspectorField } from "../components/inspector-field";
import React, { memo } from "react";
import { IconButton } from "../../icon-button";
import { AlignBottom } from "../../icons/align-bottom";
import { AlignCenterHorizontal } from "../../icons/align-center-horizontal";
import { AlignCenterVertical } from "../../icons/align-center-vertical";
import { AlignLeft } from "../../icons/align-left";
import { AlignRight } from "../../icons/align-right";
import { AlignTop } from "../../icons/align-top";
import { EditorStarterItem } from "../../items/item-type";
import { BaseItem } from "../../items/shared";
import { editFramingAtFrame } from "../../items/video/framing-at";
import { useMultiItemChange } from "../../utils/use-multi-item-change";
import { useCurrentStateAsRef, useFps } from "../../utils/use-context";

const AlignmentControlsUnmemoized: React.FC<{
  itemId?: string;
  itemIds?: string[];
  timelineFrame?: number;
}> = ({ itemId, itemIds, timelineFrame }) => {
  const changeAll = useMultiItemChange(itemId, itemIds);
  const stateRef = useCurrentStateAsRef();
  const { fps } = useFps();
  const changeItems = React.useCallback(
    (updater: (item: EditorStarterItem) => EditorStarterItem) =>
      changeAll((item) =>
        editFramingAtFrame({
          item,
          timelineFrame,
          fps,
          compositionWidth: stateRef.current!.undoableState.compositionWidth,
          compositionHeight: stateRef.current!.undoableState.compositionHeight,
          updater,
        }),
      ),
    [changeAll, timelineFrame, fps, stateRef],
  );

  const onLeft = React.useCallback(() => {
    changeItems((i) => {
      const updatedItem: BaseItem = {
        ...(i as BaseItem),
        left: 0,
      };
      return updatedItem as EditorStarterItem;
    });
  }, [changeItems]);

  const onTop = React.useCallback(() => {
    changeItems((i) => {
      const updatedItem: BaseItem = {
        ...(i as BaseItem),
        top: 0,
      };
      return updatedItem as EditorStarterItem;
    });
  }, [changeItems]);

  const onHorizontalCenter = React.useCallback(() => {
    changeItems((i) => {
      const updatedItem: BaseItem = {
        ...(i as BaseItem),
        left: Math.round(
          (stateRef.current!.undoableState.compositionWidth - i.width) / 2,
        ),
      };
      return updatedItem as EditorStarterItem;
    });
  }, [changeItems, stateRef]);

  const onRight = React.useCallback(() => {
    changeItems((i) => {
      const updatedItem: BaseItem = {
        ...(i as BaseItem),
        left: stateRef.current!.undoableState.compositionWidth - i.width,
      };
      return updatedItem as EditorStarterItem;
    });
  }, [changeItems, stateRef]);

  const onBottom = React.useCallback(() => {
    changeItems((i) => {
      const updatedItem: BaseItem = {
        ...(i as BaseItem),
        top: stateRef.current!.undoableState.compositionHeight - i.height,
      };
      return updatedItem as EditorStarterItem;
    });
  }, [changeItems, stateRef]);

  const onVerticalCenter = React.useCallback(() => {
    changeItems((i) => {
      const updatedItem: BaseItem = {
        ...(i as BaseItem),
        top: Math.round(
          (stateRef.current!.undoableState.compositionHeight - i.height) / 2,
        ),
      };
      return updatedItem as EditorStarterItem;
    });
  }, [changeItems, stateRef]);

  return (
    <InspectorField label="Align">
      <div className="flex flex-row gap-1.5">
        <div className="editor-starter-field flex h-[26px] flex-1 flex-row hover:border-transparent">
          <IconButton
            className="flex flex-1 items-center justify-center p-0 text-ink-2 hover:text-ink"
            onClick={onLeft}
            aria-label="Align Left"
          >
            <AlignLeft height={14} width={14}></AlignLeft>
          </IconButton>
          <IconButton
            className="flex flex-1 items-center justify-center p-0 text-ink-2 hover:text-ink"
            onClick={onHorizontalCenter}
            aria-label="Align Center"
          >
            <AlignCenterHorizontal
              height={20}
              width={20}
            ></AlignCenterHorizontal>
          </IconButton>
          <IconButton
            className="flex flex-1 items-center justify-center p-0 text-ink-2 hover:text-ink"
            onClick={onRight}
            aria-label="Align Right"
          >
            <AlignRight height={14} width={14}></AlignRight>
          </IconButton>
        </div>
        <div className="editor-starter-field flex h-[26px] flex-1 flex-row hover:border-transparent">
          <IconButton
            className="flex flex-1 items-center justify-center p-0 text-ink-2 hover:text-ink"
            onClick={onTop}
            aria-label="Align Top"
          >
            <AlignTop height={14} width={14}></AlignTop>
          </IconButton>
          <IconButton
            className="flex flex-1 items-center justify-center p-0 text-ink-2 hover:text-ink"
            onClick={onVerticalCenter}
            aria-label="Align Center Vertically"
          >
            <AlignCenterVertical height={14} width={14}></AlignCenterVertical>
          </IconButton>
          <IconButton
            className="flex flex-1 items-center justify-center p-0 text-ink-2 hover:text-ink"
            onClick={onBottom}
            aria-label="Align Bottom"
          >
            <AlignBottom height={14} width={14}></AlignBottom>
          </IconButton>
        </div>
      </div>
    </InspectorField>
  );
};

export const AlignmentControls = memo(AlignmentControlsUnmemoized);
