import { EditorStarterItem } from "../items/item-type";
import type { EditorState } from "../state/types";
import { expandToLinked } from "./linking";

type ItemMap = Record<string, EditorStarterItem>;

// A video item and an audio item that start on the same frame and run the same
// length count as one take even without a linkId, so they select and move together.
export const getLinkedItemIds = (itemId: string, items: ItemMap): string[] => {
  const item = items[itemId];
  if (!item || (item.type !== "video" && item.type !== "audio")) return [];
  const partnerType = item.type === "video" ? "audio" : "video";
  return Object.values(items)
    .filter(
      (other) =>
        other.type === partnerType &&
        other.from === item.from &&
        other.durationInFrames === item.durationInFrames,
    )
    .map((other) => other.id);
};

export const withLinkedItems = (ids: string[], items: ItemMap): string[] => {
  const result = new Set(ids);
  for (const id of ids) {
    for (const linked of getLinkedItemIds(id, items)) result.add(linked);
  }
  return [...result];
};

// Picture wins: when an edit moves a video item and leaves its lined-up sound
// elsewhere (V1's magnetic snap-back, ripple), the sound is put back under it.
// Only when the picture moved, so a sound nudged alone on purpose stays put.
export const keepLinkedSoundWithPicture = (
  prev: EditorState,
  next: EditorState,
): EditorState => {
  const prevItems = prev.undoableState.items;
  const nextItems = next.undoableState.items;
  if (prevItems === nextItems) return next;

  // Sounds are indexed by range once: this runs on every state update,
  // including each step of a trim drag.
  let soundsByRange: Map<string, string[]> | null = null;
  const rangeKey = (item: EditorStarterItem) =>
    `${item.from}:${item.durationInFrames}`;

  let fixed: ItemMap | null = null;
  for (const video of Object.values(prevItems)) {
    if (video.type !== "video") continue;
    const nextVideo = nextItems[video.id];
    if (!nextVideo || nextVideo.from === video.from) continue;
    if (!soundsByRange) {
      soundsByRange = new Map();
      for (const item of Object.values(prevItems)) {
        if (item.type !== "audio") continue;
        const key = rangeKey(item);
        soundsByRange.set(key, [...(soundsByRange.get(key) ?? []), item.id]);
      }
    }
    for (const audioId of soundsByRange.get(rangeKey(video)) ?? []) {
      const nextAudio = (fixed ?? nextItems)[audioId];
      if (!nextAudio || nextAudio.from === nextVideo.from) continue;
      fixed = fixed ?? { ...nextItems };
      fixed[audioId] = { ...nextAudio, from: nextVideo.from };
    }
  }
  if (!fixed) return next;

  const items = fixed;
  const tracks = next.undoableState.tracks.map((track) => ({
    ...track,
    items: [...track.items].sort(
      (a, b) => (items[a]?.from ?? 0) - (items[b]?.from ?? 0),
    ),
  }));
  return { ...next, undoableState: { ...next.undoableState, items, tracks } };
};

/**
 * What a click on a clip selects: the clip, its linked partners and the sound
 * or picture lined up with it. Off while linked selection is off or Option is
 * held, so one half of a pair can be nudged alone.
 */
export const getSelectionGroup = (
  state: EditorState,
  itemId: string,
  isolate = false,
): string[] => {
  if (isolate || !state.isLinkedSelectionEnabled) return [itemId];
  const { items } = state.undoableState;
  return withLinkedItems(expandToLinked(items, [itemId]), items);
};

/**
 * `group` is what the click selects (see getSelectionGroup). `isolate` takes
 * the one clip even out of a group that is already selected.
 */
export const calculateSelectionAndDragState = ({
  clickedItem,
  currentSelectedItemIds,
  isMultiSelectMode,
  group = [clickedItem.id],
  isolate = false,
}: {
  clickedItem: EditorStarterItem;
  currentSelectedItemIds: string[];
  isMultiSelectMode: boolean;
  group?: string[];
  isolate?: boolean;
}): { allowDrag: boolean; newSelectedItems: string[] } => {
  const isItemAlreadySelected = currentSelectedItemIds.includes(clickedItem.id);

  if (isItemAlreadySelected && isMultiSelectMode) {
    return {
      allowDrag: false,
      newSelectedItems: currentSelectedItemIds.filter(
        (id) => !group.includes(id),
      ),
    };
  }

  if (isMultiSelectMode) {
    return {
      allowDrag: false,
      newSelectedItems: [
        ...currentSelectedItemIds,
        ...group.filter((id) => !currentSelectedItemIds.includes(id)),
      ],
    };
  }

  if (isItemAlreadySelected && !isolate) {
    return { allowDrag: true, newSelectedItems: currentSelectedItemIds };
  }

  return { allowDrag: true, newSelectedItems: group };
};

export const isMultiSelect = (e: React.MouseEvent<HTMLDivElement>) => {
  return e.metaKey || e.shiftKey;
};

/** A plain click on one clip of a larger selection narrows it to that clip's group, clicked clip first. */
export const adjustSelectionAfterClick = ({
  clickedItem,
  currentSelectedItemIds,
  isMultiSelectMode,
  group = [clickedItem.id],
}: {
  clickedItem: EditorStarterItem;
  currentSelectedItemIds: string[];
  isMultiSelectMode: boolean;
  group?: string[];
}): string[] => {
  if (
    !isMultiSelectMode &&
    currentSelectedItemIds.length > group.length &&
    currentSelectedItemIds.includes(clickedItem.id)
  ) {
    return group;
  }
  return currentSelectedItemIds;
};

export const MOVE_THRESHOLD_PX = 4;

export const hasExceededMoveThreshold = (
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  threshold: number = MOVE_THRESHOLD_PX,
): boolean => {
  return (
    Math.abs(currentX - startX) >= threshold ||
    Math.abs(currentY - startY) >= threshold
  );
};
