import type { EditorStarterAsset } from "../assets/assets";
import type { EditorStarterItem } from "../items/item-type";

/**
 * Scale-to-fit layout: fits originalWidth x originalHeight inside
 * compositionWidth x compositionHeight while maintaining aspect ratio, centered.
 *
 * Exported because it is also what "show the whole frame" means for a single
 * reframed chapter — same geometry, chosen deliberately rather than as a
 * consequence of the composition changing shape.
 */
export function computeScaleToFitLayout(
  originalWidth: number,
  originalHeight: number,
  compositionWidth: number,
  compositionHeight: number,
): { width: number; height: number; left: number; top: number } {
  const scaleW = compositionWidth / originalWidth;
  const scaleH = compositionHeight / originalHeight;

  // Snap to the spanning axis so we never get off-by-one gaps
  if (scaleW < scaleH) {
    const width = compositionWidth;
    const height = Math.round(originalHeight * scaleW);
    const top = Math.round((compositionHeight - height) / 2);
    return { width, height, left: 0, top };
  }

  const height = compositionHeight;
  const width = Math.round(originalWidth * scaleH);
  const left = Math.round((compositionWidth - width) / 2);
  return { width, height, left, top: 0 };
}

function getNativeDimensions(
  item: EditorStarterItem,
  assets: Record<string, EditorStarterAsset>,
): { width: number; height: number } | null {
  if (!("assetId" in item)) return null;
  const asset = assets[item.assetId];
  if (!asset) return null;
  if ("width" in asset && "height" in asset) {
    return { width: asset.width, height: asset.height };
  }
  return null;
}

function shouldReposition(
  item: EditorStarterItem,
): item is Exclude<EditorStarterItem, { type: "audio" }> {
  return item.type !== "audio" && item.type !== "captions";
}

/**
 * Repositions all visual items when the composition dimensions change.
 *
 * Items with a known native asset size are always scale-to-fit into the new
 * dimensions (using the asset's original width/height).  Items without an
 * asset (e.g. text, solids) are proportionally repositioned and scaled.
 *
 * Captions and audio items are skipped.
 */
export function repositionItems(
  items: Record<string, EditorStarterItem>,
  oldWidth: number,
  oldHeight: number,
  newWidth: number,
  newHeight: number,
  assets: Record<string, EditorStarterAsset>,
): Record<string, EditorStarterItem> {
  if (oldWidth === newWidth && oldHeight === newHeight) {
    return items;
  }

  const updated: Record<string, EditorStarterItem> = {};

  for (const [id, item] of Object.entries(items)) {
    if (!shouldReposition(item)) {
      updated[id] = item;
      continue;
    }

    const native = getNativeDimensions(item, assets);

    if (native) {
      const layout = computeScaleToFitLayout(
        native.width,
        native.height,
        newWidth,
        newHeight,
      );
      // Framing keyframes are geometry on the OLD canvas, and the renderer
      // prefers them over the item box — so repositioning the item alone would
      // leave every chapter showing its stale crop on the new canvas, which is
      // worse than the letterbox this is meant to produce. Reset each chapter to
      // the same fit layout the item gets.
      //
      // The keyframes themselves are kept rather than dropped: their source
      // times, and which boundaries were real camera cuts, are still true after
      // an aspect change. Only the framing is invalidated, and re-running
      // reframe recomputes it. `preFitBox` is stashed geometry for the old
      // canvas, so it goes.
      const framingKeyframes =
        "framingKeyframes" in item && item.framingKeyframes
          ? item.framingKeyframes.map((keyframe) => {
              const next = { ...keyframe, ...layout };
              delete next.preFitBox;
              return next;
            })
          : undefined;
      // Idle angles' crops are stale the same way; with none, a switch
      // borrows the live framing until reframe runs again.
      updated[id] = {
        ...item,
        ...layout,
        ...(framingKeyframes ? { framingKeyframes } : {}),
        ...("cameraFraming" in item ? { cameraFraming: undefined } : {}),
      };
    } else {
      // No native dimensions (text, solid, etc.) — proportional repositioning
      const scaleFactor = Math.min(newWidth / oldWidth, newHeight / oldHeight);

      const newItemWidth = Math.round(item.width * scaleFactor);
      const newItemHeight = Math.round(item.height * scaleFactor);

      // Preserve normalized center position
      const centerU = (item.left + item.width / 2) / oldWidth;
      const centerV = (item.top + item.height / 2) / oldHeight;

      const newLeft = Math.round(centerU * newWidth - newItemWidth / 2);
      const newTop = Math.round(centerV * newHeight - newItemHeight / 2);

      updated[id] = {
        ...item,
        width: newItemWidth,
        height: newItemHeight,
        left: newLeft,
        top: newTop,
      };
    }
  }

  return updated;
}
