import { EditorStarterItem } from "../items/item-type";
import { CanHaveCrop } from "../items/shared";

// Map of item types that can be cropped
const canCropMap = {
  video: true,
  image: true,
  gif: true,
  text: false,
  solid: false,
  captions: false,
  audio: false,
} satisfies Record<EditorStarterItem["type"], boolean>;

export type CroppableItem = {
  [K in keyof typeof canCropMap]: (typeof canCropMap)[K] extends true
    ? Extract<EditorStarterItem, { type: K }>
    : never;
}[keyof typeof canCropMap];

export const getCanCrop = (item: EditorStarterItem): item is CroppableItem => {
  return canCropMap[item.type];
};

// Coalesce missing/NaN/Infinity crop values to 0. Items authored before the crop
// fields existed (legacy state) carry undefined; a bad drag can
// leave NaN. `?? 0` misses NaN, so guard on Number.isFinite to keep math finite.
export const sanitizeCropValue = (value: number | undefined | null): number =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

export const getCropFromItem = (
  item: EditorStarterItem,
): CanHaveCrop | null => {
  if (!getCanCrop(item)) {
    return null;
  }

  const cropLeft = sanitizeCropValue(item.cropLeft);
  const cropTop = sanitizeCropValue(item.cropTop);
  const cropRight = sanitizeCropValue(item.cropRight);
  const cropBottom = sanitizeCropValue(item.cropBottom);

  return {
    cropLeft,
    cropTop,
    // Total crop per direction must leave at least 1px of the original item visible
    cropRight: Math.min(cropRight, 1 - cropLeft - 1 / item.width),
    cropBottom: Math.min(cropBottom, 1 - cropTop - 1 / item.height),
  };
};
