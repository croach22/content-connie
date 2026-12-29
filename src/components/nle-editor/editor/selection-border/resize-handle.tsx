import React, { memo, useCallback, useMemo } from "react";
import { getAssetFromItem } from "../assets/utils";
import { FEATURE_SHIFT_KEY_TO_OVERRIDE_ASPECT_RATIO_LOCK } from "../flags";
import { EditorStarterItem } from "../items/item-type";
import type { CaptionsItem } from "../items/captions/captions-item-type";
import { changeItem } from "../state/actions/change-item";
import {
  getKeepAspectRatio,
  getOriginalAspectRatio,
} from "../utils/aspect-ratio";
import { useCanvasTransformationScale } from "../utils/canvas-transformation-context";
import { getRectAfterCrop } from "../utils/get-dimensions-after-crop";
import { isLeftClick } from "../utils/is-left-click";
import { useItem, useWriteContext } from "../utils/use-context";

const REAL_SIZE = 8;

type ResizeType =
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right"
  | "top"
  | "right"
  | "bottom"
  | "left";

// Keep the visible (post-crop) rect anchored while resizing a cropped item:
// after the item's box changes, shift left/top so the dragged edge's opposite
// side stays put. No-op for uncropped items (crop rect == full rect).
const alignWithCropInMind = ({
  type,
  oldItem,
  newItem,
}: {
  type: ResizeType;
  oldItem: EditorStarterItem;
  newItem: EditorStarterItem;
}): EditorStarterItem => {
  const oldAfterCrop = getRectAfterCrop(oldItem);
  const newAfterCrop = getRectAfterCrop(newItem);

  let leftOffset = 0;
  let topOffset = 0;

  if (type === "right" || type === "top-right" || type === "bottom-right") {
    leftOffset = oldAfterCrop.left - newAfterCrop.left;
  }

  if (type === "left" || type === "top-left" || type === "bottom-left") {
    leftOffset = -(
      newAfterCrop.left +
      newAfterCrop.width -
      (oldAfterCrop.left + oldAfterCrop.width)
    );
  }

  if (type === "bottom" || type === "bottom-left" || type === "bottom-right") {
    topOffset = oldAfterCrop.top - newAfterCrop.top;
  }

  if (type === "top" || type === "top-left" || type === "top-right") {
    topOffset = -(
      newAfterCrop.top +
      newAfterCrop.height -
      (oldAfterCrop.top + oldAfterCrop.height)
    );
  }

  if (leftOffset !== 0 || topOffset !== 0) {
    return {
      ...newItem,
      left: newItem.left + leftOffset,
      top: newItem.top + topOffset,
    };
  }

  return newItem;
};

const ResizeHandleUnmemoized: React.FC<{
  type: ResizeType;
  itemId: string;
}> = ({ type, itemId }) => {
  const scale = useCanvasTransformationScale();
  const size = Math.round(REAL_SIZE / scale);
  const item = useItem(itemId);
  const { width, height, left, top } = item;

  const rectAfterCrop = useMemo(() => getRectAfterCrop(item), [item]);

  const { setState } = useWriteContext();
  const sizeStyle: React.CSSProperties = useMemo(() => {
    // Edge handles should span the full edge minus corner space
    if (type === "top" || type === "bottom") {
      return {
        height: size,
        width: rectAfterCrop.width - size, // Full width minus corner handle space
      };
    }
    if (type === "left" || type === "right") {
      return {
        height: rectAfterCrop.height - size, // Full height minus corner handle space
        width: size,
      };
    }
    // Corner handles keep original size
    return {
      height: size,
      width: size,
    };
  }, [size, type, rectAfterCrop.width, rectAfterCrop.height]);

  const margin = -size / 2 - 1 / scale;

  const styleWithoutBorder: React.CSSProperties = useMemo(() => {
    if (type === "top-left") {
      return {
        ...sizeStyle,
        marginLeft: margin,
        marginTop: margin,
        cursor: "nwse-resize",
      };
    }
    if (type === "top-right") {
      return {
        ...sizeStyle,
        marginTop: margin,
        marginRight: margin,
        right: 0,
        cursor: "nesw-resize",
      };
    }
    if (type === "bottom-left") {
      return {
        ...sizeStyle,
        marginBottom: margin,
        marginLeft: margin,
        bottom: 0,
        cursor: "nesw-resize",
      };
    }
    if (type === "bottom-right") {
      return {
        ...sizeStyle,
        marginBottom: margin,
        marginRight: margin,
        right: 0,
        bottom: 0,
        cursor: "nwse-resize",
      };
    }
    if (type === "top") {
      return {
        ...sizeStyle,
        marginTop: margin,
        left: size / 2, // Start after left corner handle
        cursor: "ns-resize",
      };
    }
    if (type === "bottom") {
      return {
        ...sizeStyle,
        marginBottom: margin,
        left: size / 2, // Start after left corner handle
        bottom: 0,
        cursor: "ns-resize",
      };
    }
    if (type === "left") {
      return {
        ...sizeStyle,
        marginLeft: margin,
        top: size / 2, // Start after top corner handle
        cursor: "ew-resize",
      };
    }
    if (type === "right") {
      return {
        ...sizeStyle,
        marginRight: margin,
        top: size / 2, // Start after top corner handle
        right: 0,
        cursor: "ew-resize",
      };
    }

    throw new Error("Unknown type: " + JSON.stringify(type));
  }, [margin, sizeStyle, type, size]);

  const style: React.CSSProperties = useMemo(() => {
    // Edge handles should be invisible
    const isEdgeHandle =
      type === "top" ||
      type === "bottom" ||
      type === "left" ||
      type === "right";

    return {
      ...styleWithoutBorder,
      // Only show border for corner handles
      border: isEdgeHandle
        ? "none"
        : `${1 / scale}px solid var(--color-editor-starter-accent)`,
    };
  }, [scale, styleWithoutBorder, type]);

  const onPointerDown = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      if (!isLeftClick(e)) {
        return;
      }

      const initialX = e.clientX;
      const initialY = e.clientY;

      // Capture initial aspect ratio at drag start so it doesn't drift
      // (for captions, getOriginalAspectRatio uses live item dims as fallback)
      const initialAspectRatio = width / height;

      const onPointerMove = (pointerMoveEvent: PointerEvent) => {
        const offsetX = (pointerMoveEvent.clientX - initialX) / scale;
        const naturalOffsetY = (pointerMoveEvent.clientY - initialY) / scale;

        setState({
          update: (state) => {
            return changeItem(state, itemId, (i) => {
              const keepAspectRatio = getKeepAspectRatio(i);
              const isEdge =
                type === "top" ||
                type === "bottom" ||
                type === "left" ||
                type === "right";

              // Text items and caption body mode: edge handles reflow width,
              // corner handles scale proportionally
              const isCaptionBody =
                i.type === "captions" &&
                (i as CaptionsItem).captionMode === "body";
              const isTextItem = i.type === "text";
              const isReflowType = isCaptionBody || isTextItem;
              const isReflowEdge = isEdge && isReflowType;

              const lockAspectRatio = isReflowEdge
                ? false
                : isReflowType && !isEdge
                  ? true // corner drag on text/caption-body always locks aspect ratio
                  : (FEATURE_SHIFT_KEY_TO_OVERRIDE_ASPECT_RATIO_LOCK &&
                      pointerMoveEvent.shiftKey) !== keepAspectRatio;

              // Use initial aspect ratio for captions (no asset to get it from),
              // fall back to asset-based ratio for other types
              let aspectRatio: number;
              if (i.type === "captions") {
                aspectRatio = initialAspectRatio;
              } else {
                const asset = getAssetFromItem({
                  item: i,
                  assets: state.undoableState.assets,
                });
                aspectRatio = getOriginalAspectRatio({ item: i, asset });
              }

              // Handle edge resizing differently from corner resizing
              let newWidth: number;
              let newHeight: number;
              let newLeft: number;
              let newTop: number;

              if (type === "top" || type === "bottom") {
                // Vertical edge resizing
                const heightOffset =
                  type === "top" ? -naturalOffsetY : naturalOffsetY;
                newHeight = Math.round(height + heightOffset);

                if (lockAspectRatio) {
                  newWidth = Math.round(newHeight * aspectRatio);
                  newLeft = Math.round(left - (newWidth - width) / 2);
                } else {
                  newWidth = width;
                  newLeft = left;
                }

                newTop =
                  type === "top" ? Math.round(top - (newHeight - height)) : top;
              } else if (type === "left" || type === "right") {
                // Horizontal edge resizing
                const widthOffset = type === "left" ? -offsetX : offsetX;
                newWidth = Math.round(width + widthOffset);

                if (lockAspectRatio) {
                  newHeight = Math.round(newWidth / aspectRatio);
                  newTop = Math.round(top - (newHeight - height) / 2);
                } else if (isReflowType) {
                  // Reflow mode (text items + caption body): auto-adjust
                  // height to fit reflowed text. Text area stays roughly
                  // constant, so height scales inversely with width change.
                  const clampedNewWidth = Math.max(1, newWidth);
                  newHeight = Math.round((width * height) / clampedNewWidth);
                  // Center vertically around the midpoint
                  newTop = Math.round(top + (height - newHeight) / 2);
                } else {
                  newHeight = height;
                  newTop = top;
                }

                newLeft =
                  type === "left"
                    ? Math.round(left - (newWidth - width))
                    : left;
              } else {
                // Corner resizing
                const unadjustedOffsetY = lockAspectRatio
                  ? offsetX / aspectRatio
                  : naturalOffsetY;
                const offsetY =
                  lockAspectRatio &&
                  (type === "bottom-left" || type === "top-right")
                    ? -unadjustedOffsetY
                    : unadjustedOffsetY;

                newWidth = Math.round(
                  width +
                    (type === "bottom-left" || type === "top-left"
                      ? -offsetX
                      : offsetX),
                );
                newHeight = Math.round(
                  height +
                    (type === "top-left" || type === "top-right"
                      ? -offsetY
                      : offsetY),
                );
                newLeft = Math.round(
                  left +
                    (type === "bottom-left" || type === "top-left"
                      ? offsetX
                      : 0),
                );
                newTop = Math.round(
                  top +
                    (type === "top-left" || type === "top-right" ? offsetY : 0),
                );
              }
              const updatedItem: EditorStarterItem = {
                ...i,
                width: Math.max(1, newWidth),
                height: Math.max(1, newHeight),
                left: Math.min(i.left + i.width - 1, newLeft),
                top: Math.min(i.top + i.height - 1, newTop),
                ...(i.type === "text" ? { resizeOnEdit: false } : {}),
                // Reflow types (text + caption body):
                // Edge drag: update scaleBaseWidth so font doesn't scale
                // (only the wrapping width changes, text reflows)
                // Corner drag: freeze scaleBaseWidth at pre-drag width
                // so font scales proportionally with the container
                ...(isReflowType && isEdge
                  ? {
                      // Preserve the current scale factor: if font was scaled
                      // down via corner drag, edge drag should keep that scale
                      scaleBaseWidth: Math.max(
                        1,
                        Math.round(
                          (newWidth * (i.scaleBaseWidth ?? i.width)) / i.width,
                        ),
                      ),
                    }
                  : isReflowType && !isEdge
                    ? {
                        scaleBaseWidth: i.scaleBaseWidth ?? i.width,
                      }
                    : {}),
              };
              const afterCrop = alignWithCropInMind({
                type,
                oldItem: i,
                newItem: updatedItem,
              });
              return afterCrop as EditorStarterItem;
            });
          },
          commitToUndoStack: false,
        });
      };

      const onPointerUp = () => {
        window.removeEventListener("pointermove", onPointerMove);
      };

      window.addEventListener("pointermove", onPointerMove, { passive: true });

      window.addEventListener("pointerup", onPointerUp, {
        once: true,
      });
    },
    [height, itemId, left, scale, setState, top, type, width],
  );

  const isEdgeHandle =
    type === "top" || type === "bottom" || type === "left" || type === "right";

  return (
    <div
      onPointerDown={onPointerDown}
      style={style}
      className={`absolute ${isEdgeHandle ? "" : "bg-white"}`}
    ></div>
  );
};

export const ResizeHandle = memo(ResizeHandleUnmemoized);
