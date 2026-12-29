import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useCurrentFrame, useVideoConfig } from "remotion";
import { retryAssetUpload } from "../assets/retry-upload";
import {
  ItemSelectedForCropContext,
  TextItemEditingContext,
  TextItemHoverPreviewContext,
} from "../context-provider";
import {
  FEATURE_CROPPING,
  FEATURE_DOUBLE_CLICK_TO_CROP,
  FEATURE_SHIFT_AXIS_LOCK,
} from "../flags";
import { EditorStarterItem } from "../items/item-type";
import { overrideItemWithHoverPreview } from "../items/override-item-with-hover-preview";
import {
  chapterAtTimelineFrame,
  keyframeIndexAtFrame,
  patchFraming,
  readFraming,
  type FramingView,
} from "../items/video/framing-at";
import type { VideoItem } from "../items/video/video-item-type";
import { changeItem } from "../state/actions/change-item";
import { selectItemForCrop } from "../state/actions/item-cropping";
import { setSelectedItems } from "../state/actions/set-selected-items";
import { markTextAsEditing } from "../state/actions/text-item-editing";
import { ItemContextMenuTrigger } from "../timeline/timeline-item/timeline-item-context-menu-trigger";
import {
  canAssetRetryUpload,
  isAssetError,
  isAssetUploading,
} from "../utils/asset-status-helpers";
import { useCanvasTransformationScale } from "../utils/canvas-transformation-context";
import { getCanCrop, sanitizeCropValue } from "../utils/get-crop-from-item";
import { getRectAfterCrop } from "../utils/get-dimensions-after-crop";
import { isLeftClick } from "../utils/is-left-click";
import {
  useAssetIfApplicable,
  useAssetStatus,
  useCurrentStateAsRef,
  useSelectedItems,
  useWriteContext,
} from "../utils/use-context";
import { CropHandle } from "./crop-handle";
import { ResizeHandle } from "./resize-handle";
import { SelectionDimensions } from "./selection-dimensions";
import { SelectionError } from "./selection-upload-error";
import { SelectionUploadProgress } from "./selection-upload-progress";

const AXIS_LOCK_THRESHOLD = 10; // Minimum movement to determine axis

// A reframed video is drawn from the framing keyframe under the playhead, not its
// own box (framing-at.ts), so the canvas must outline and move that instead.
const isReframed = (item: EditorStarterItem): item is VideoItem =>
  item.type === "video" && (item.framingKeyframes?.length ?? 0) > 0;

type Rect = { left: number; top: number; width: number; height: number };

// What's in frame: the chapter's box clipped to the canvas; a split fills it.
const inFrameRect = (
  view: FramingView,
  compWidth: number,
  compHeight: number,
): Rect => {
  if (view.splitView)
    return { left: 0, top: 0, width: compWidth, height: compHeight };
  const left = Math.max(view.left, 0);
  const top = Math.max(view.top, 0);
  const right = Math.min(view.left + view.width, compWidth);
  const bottom = Math.min(view.top + view.height, compHeight);
  return {
    left,
    top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
};

// Panning a chapter that fills the frame keeps it filling the frame: no black edges.
const panFraming = (
  view: FramingView,
  dx: number,
  dy: number,
  compWidth: number,
  compHeight: number,
): { left: number; top: number } => {
  let left = Math.round(view.left + dx);
  let top = Math.round(view.top + dy);
  const fillsWidth = view.left <= 0 && view.left + view.width >= compWidth;
  const fillsHeight = view.top <= 0 && view.top + view.height >= compHeight;
  if (fillsWidth) left = Math.min(0, Math.max(compWidth - view.width, left));
  if (fillsHeight) top = Math.min(0, Math.max(compHeight - view.height, top));
  return { left, top };
};

const SelectionOutlineUnmemoized: React.FC<{
  item: EditorStarterItem;
}> = ({ item: itemWithoutHoverPreview }) => {
  const scale = useCanvasTransformationScale();
  const textItemHoverPreview = useContext(TextItemHoverPreviewContext);
  const item = useMemo(
    () =>
      overrideItemWithHoverPreview({
        item: itemWithoutHoverPreview,
        hoverPreview: textItemHoverPreview,
      }),
    [itemWithoutHoverPreview, textItemHoverPreview],
  );

  // Inside the item's Sequence, so this is the frame within the item.
  const frame = useCurrentFrame();
  const { fps, width: compWidth, height: compHeight } = useVideoConfig();
  const reframed = isReframed(item);
  const framedView = reframed
    ? readFraming(item, keyframeIndexAtFrame({ item, frame, fps }))
    : null;
  const rectAfterCrop = framedView
    ? inFrameRect(framedView, compWidth, compHeight)
    : getRectAfterCrop(item);
  const splitLocked = framedView?.splitView != null;

  // A split can't be dragged here; a hint follows the pointer to say where to adjust it.
  const [splitHint, setSplitHint] = useState<{
    x: number;
    y: number;
    fading: boolean;
  } | null>(null);
  const hintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (hintTimer.current) clearTimeout(hintTimer.current);
    },
    [],
  );

  const { selectedItems } = useSelectedItems();
  const { setState } = useWriteContext();
  const { assetStatus } = useAssetStatus();
  const stateAsRef = useCurrentStateAsRef();
  const textItemEditing = useContext(TextItemEditingContext);
  const itemSelectedForCrop = useContext(ItemSelectedForCropContext);

  const [hovered, setHovered] = React.useState(false);

  const onMouseEnter = useCallback(() => {
    setHovered(true);
  }, []);

  const onMouseLeave = useCallback(() => {
    setHovered(false);
  }, []);

  const selected = selectedItems.includes(item.id);

  const itemIsBeingTextEdited =
    item.type === "text" && item.id === textItemEditing;
  const itemIsBeingCropped = item.id === itemSelectedForCrop;

  const border = itemIsBeingCropped ? 1 : 2;
  const scaledBorder = Math.ceil(border / scale);

  const style: React.CSSProperties = useMemo(() => {
    const hasRotation = "rotation" in item;
    const color = itemIsBeingCropped
      ? "gray"
      : "var(--color-editor-starter-accent)";
    return {
      width: rectAfterCrop.width,
      height: rectAfterCrop.height,
      left: rectAfterCrop.left,
      top: rectAfterCrop.top,
      position: "absolute",
      outline:
        (hovered && !textItemEditing) || selected
          ? `${scaledBorder}px solid ${color}`
          : undefined,
      userSelect: "none",
      touchAction: "none",
      transform: hasRotation ? `rotate(${item.rotation}deg)` : undefined,
      cursor: splitLocked ? "not-allowed" : undefined,
      pointerEvents:
        item.type === "text" && item.id === textItemEditing ? "none" : "auto",
    };
  }, [
    hovered,
    item,
    rectAfterCrop.height,
    rectAfterCrop.left,
    rectAfterCrop.top,
    rectAfterCrop.width,
    scaledBorder,
    selected,
    textItemEditing,
    itemIsBeingCropped,
    splitLocked,
  ]);

  const startDragging = useCallback(
    (e: PointerEvent | React.MouseEvent, selectedItemIds: string[]) => {
      const initialX = e.clientX;
      const initialY = e.clientY;

      let offsetX = 0;
      let offsetY = 0;

      const currentState = stateAsRef.current;
      if (!currentState) {
        return;
      }

      const items = currentState.undoableState.items;
      // Reframed videos pan the chapter under the playhead instead of their own box.
      const timelineFrame = item.from + frame;
      const chapters = selectedItemIds.map((id) => {
        const it = items[id];
        if (!isReframed(it)) return null;
        const index = chapterAtTimelineFrame(it, timelineFrame, fps);
        return { index, view: readFraming(it, index) };
      });

      const originalLeft = selectedItemIds.map((id) => items[id].left);
      const originalTop = selectedItemIds.map((id) => items[id].top);
      const originalWidth = selectedItemIds.map((id) => items[id].width);
      const originalHeight = selectedItemIds.map((id) => items[id].height);
      const originalCropLeft = selectedItemIds.map((id) =>
        getCanCrop(items[id]) ? sanitizeCropValue(items[id].cropLeft) : null,
      );
      const originalCropTop = selectedItemIds.map((id) =>
        getCanCrop(items[id]) ? sanitizeCropValue(items[id].cropTop) : null,
      );
      const originalCropRight = selectedItemIds.map((id) =>
        getCanCrop(items[id]) ? sanitizeCropValue(items[id].cropRight) : null,
      );
      const originalCropBottom = selectedItemIds.map((id) =>
        getCanCrop(items[id]) ? sanitizeCropValue(items[id].cropBottom) : null,
      );

      const draggingSplit = chapters.some((c) => c?.view.splitView != null);
      let didMove = false;
      const multiSelect = e.metaKey || e.shiftKey;
      let shiftPressed = e.shiftKey;

      const reposition = () => {
        let axisLocked: "horizontal" | "vertical" | null = null;

        if (FEATURE_SHIFT_AXIS_LOCK && shiftPressed) {
          const totalMovementX = Math.abs(offsetX);
          const totalMovementY = Math.abs(offsetY);

          if (
            totalMovementX > AXIS_LOCK_THRESHOLD ||
            totalMovementY > AXIS_LOCK_THRESHOLD
          ) {
            axisLocked =
              totalMovementX > totalMovementY ? "horizontal" : "vertical";
          }
        }

        for (let idx = 0; idx < selectedItemIds.length; idx++) {
          const itemId = selectedItemIds[idx];
          const chapter = chapters[idx];
          if (chapter) {
            // Splits are adjusted in the Reframe tab, as in the inspector.
            if (chapter.view.splitView) continue;
            const dx = axisLocked === "vertical" ? 0 : offsetX;
            const dy = axisLocked === "horizontal" ? 0 : offsetY;
            setState({
              update: (state) =>
                changeItem(state, itemId, (i) =>
                  patchFraming(
                    i as VideoItem,
                    chapter.index,
                    panFraming(chapter.view, dx, dy, compWidth, compHeight),
                  ),
                ),
              commitToUndoStack: false,
            });
            continue;
          }
          setState({
            update: (state) => {
              return changeItem(state, itemId, (i) => {
                const updatedItem: EditorStarterItem = {
                  ...(i as EditorStarterItem),
                  left:
                    axisLocked === "vertical"
                      ? originalLeft[idx]
                      : Math.round(originalLeft[idx] + offsetX),
                  top:
                    axisLocked === "horizontal"
                      ? originalTop[idx]
                      : Math.round(originalTop[idx] + offsetY),
                };

                const shiftedX = updatedItem.left - originalLeft[idx];
                const shiftedY = updatedItem.top - originalTop[idx];

                if (itemIsBeingCropped) {
                  if (!getCanCrop(updatedItem)) {
                    throw new Error("Item cannot be cropped");
                  }

                  updatedItem.cropLeft =
                    originalCropLeft[idx]! - shiftedX / originalWidth[idx];
                  updatedItem.cropTop =
                    originalCropTop[idx]! - shiftedY / originalHeight[idx];
                  updatedItem.cropRight =
                    originalCropRight[idx]! + shiftedX / originalWidth[idx];
                  updatedItem.cropBottom =
                    originalCropBottom[idx]! + shiftedY / originalHeight[idx];
                }

                return updatedItem as EditorStarterItem;
              });
            },
            commitToUndoStack: false,
          });
        }
      };

      const onPointerMove = (pointerMoveEvent: PointerEvent) => {
        offsetX = (pointerMoveEvent.clientX - initialX) / scale;
        offsetY = (pointerMoveEvent.clientY - initialY) / scale;

        shiftPressed = pointerMoveEvent.shiftKey;
        didMove = true;
        reposition();
        if (
          draggingSplit &&
          Math.hypot(
            pointerMoveEvent.clientX - initialX,
            pointerMoveEvent.clientY - initialY,
          ) > 4
        ) {
          if (hintTimer.current) clearTimeout(hintTimer.current);
          setSplitHint({
            x: pointerMoveEvent.clientX,
            y: pointerMoveEvent.clientY,
            fading: false,
          });
        }
      };

      const onPointerUp = () => {
        setState({
          update: (state) => {
            return setSelectedItems(
              state,
              !didMove && !multiSelect ? [item.id] : state.selectedItems,
            );
          },
          commitToUndoStack: true,
        });

        if (draggingSplit) {
          setSplitHint((h) => (h ? { ...h, fading: true } : h));
          hintTimer.current = setTimeout(() => setSplitHint(null), 900);
        }
        cleanup();
      };

      const onKeyDown = (evt: KeyboardEvent) => {
        if (evt.key === "Shift") {
          shiftPressed = true;
          reposition();
        }
      };

      const onKeyUp = (evt: KeyboardEvent) => {
        if (evt.key === "Shift") {
          shiftPressed = false;
          reposition();
        }
      };

      const cleanup = () => {
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("pointerup", onPointerUp);
      };

      window.addEventListener("pointermove", onPointerMove, { passive: true });
      window.addEventListener("keydown", onKeyDown, { passive: true });
      window.addEventListener("keyup", onKeyUp, { passive: true });
      window.addEventListener("pointerup", onPointerUp, {
        once: true,
      });
    },
    [
      item,
      scale,
      setState,
      stateAsRef,
      itemIsBeingCropped,
      frame,
      fps,
      compWidth,
      compHeight,
    ],
  );

  const onPointerDown = useCallback(
    (e: React.MouseEvent) => {
      if (!isLeftClick(e)) {
        return;
      }
      e.stopPropagation();

      // Don't allow dragging when text is being edited
      if (item.type === "text" && item.id === textItemEditing) {
        return;
      }

      const multiSelect = e.metaKey || e.shiftKey;
      const updatedSelectedItems = (
        prev: string[],
      ): { allowDrag: boolean; newSelectedItems: string[] } => {
        const isSelected = prev.includes(item.id);
        // If pressing shift and cmd, and was already selected, unselect them item
        if (isSelected && multiSelect) {
          return {
            allowDrag: false,
            newSelectedItems: prev.filter((id) => id !== item.id),
          };
        }

        // already selected, allow drag
        if (isSelected) {
          return { allowDrag: true, newSelectedItems: prev };
        }

        if (multiSelect) {
          return { allowDrag: true, newSelectedItems: [...prev, item.id] };
        }

        return { allowDrag: true, newSelectedItems: [item.id] };
      };

      setState({
        update: (state) => {
          const newSelectedItems = updatedSelectedItems(
            state.selectedItems,
          ).newSelectedItems;

          return setSelectedItems(state, newSelectedItems);
        },
        commitToUndoStack: true,
      });

      const { newSelectedItems, allowDrag } =
        updatedSelectedItems(selectedItems);

      // Only allow dragging, if the item was not unselected
      if (allowDrag) {
        startDragging(e, newSelectedItems);
      }
    },
    [item, selectedItems, setState, startDragging, textItemEditing],
  );

  const onDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      if (item.type === "text" && selected) {
        setState({
          update: (state) => {
            return markTextAsEditing({ state, itemId: item.id });
          },
          commitToUndoStack: true,
        });
        e.stopPropagation();
      }

      if (
        FEATURE_CROPPING &&
        FEATURE_DOUBLE_CLICK_TO_CROP &&
        getCanCrop(item) &&
        selected
      ) {
        setState({
          update: (state) => {
            return selectItemForCrop({ state, itemId: item.id });
          },
          commitToUndoStack: true,
        });
      }
    },
    [item, selected, setState],
  );

  const asset = useAssetIfApplicable(item);
  const currentAssetStatus = asset ? assetStatus[asset.id] : null;

  const uploadProgress = isAssetUploading(currentAssetStatus)
    ? currentAssetStatus.progress
    : null;

  const uploadError = useMemo(() => {
    if (isAssetError(currentAssetStatus)) {
      return currentAssetStatus.error;
    }
    return null;
  }, [currentAssetStatus]);

  const canRetry = canAssetRetryUpload(currentAssetStatus);

  const handleRetry = useCallback(() => {
    if (asset) {
      retryAssetUpload({ asset, setState });
    }
  }, [asset, setState]);

  return (
    <ItemContextMenuTrigger item={item}>
      <div
        onPointerDown={onPointerDown}
        onPointerEnter={onMouseEnter}
        onPointerLeave={onMouseLeave}
        onDoubleClick={onDoubleClick}
        style={style}
        data-id={item.id}
      >
        {uploadProgress ? (
          <SelectionUploadProgress uploadProgress={uploadProgress} />
        ) : null}
        {splitHint && typeof document !== "undefined"
          ? createPortal(
              <div
                style={{
                  position: "fixed",
                  left: splitHint.x + 14,
                  top: splitHint.y + 14,
                  zIndex: 1000,
                  pointerEvents: "none",
                  padding: "6px 10px",
                  borderRadius: 6,
                  background: "rgba(17,17,17,0.92)",
                  color: "white",
                  fontSize: 12,
                  lineHeight: "16px",
                  whiteSpace: "nowrap",
                  boxShadow: "0 4px 12px rgba(0,0,0,0.35)",
                  opacity: splitHint.fading ? 0 : 1,
                  transition: "opacity 600ms ease-out",
                }}
              >
                Split layout — adjust it in the Reframe tab
              </div>,
              document.body,
            )
          : null}
        {uploadError ? (
          <SelectionError
            uploadError={uploadError}
            onRetry={canRetry ? handleRetry : undefined}
            canRetry={Boolean(canRetry)}
          />
        ) : null}
        {selected &&
        !itemIsBeingTextEdited &&
        !itemIsBeingCropped &&
        // Resizing a crop from the frame's edges is ambiguous: scale lives in the inspector and Reframe tab.
        !reframed &&
        selectedItems.length === 1 ? (
          <>
            <ResizeHandle itemId={item.id} type="top-left" />
            <ResizeHandle itemId={item.id} type="top-right" />
            <ResizeHandle itemId={item.id} type="bottom-left" />
            <ResizeHandle itemId={item.id} type="bottom-right" />
            <ResizeHandle itemId={item.id} type="top" />
            <ResizeHandle itemId={item.id} type="right" />
            <ResizeHandle itemId={item.id} type="bottom" />
            <ResizeHandle itemId={item.id} type="left" />
            <SelectionDimensions itemId={item.id} />
          </>
        ) : null}
        {itemIsBeingCropped ? (
          <>
            <CropHandle itemId={item.id} type="top-left" />
            <CropHandle itemId={item.id} type="top-right" />
            <CropHandle itemId={item.id} type="bottom-left" />
            <CropHandle itemId={item.id} type="bottom-right" />
            <CropHandle itemId={item.id} type="top" />
            <CropHandle itemId={item.id} type="right" />
            <CropHandle itemId={item.id} type="bottom" />
            <CropHandle itemId={item.id} type="left" />
            <SelectionDimensions itemId={item.id} />
          </>
        ) : null}
      </div>
    </ItemContextMenuTrigger>
  );
};

export const SelectionOutline = React.memo(SelectionOutlineUnmemoized);
