import { EditorStarterItem } from "../../items/item-type";
import { isAudioTrack } from "../../tracks/track-kinds";
import { removeItemFromTracks } from "../../utils/add-item-to-track-index";
import {
  findSpaceForItem,
  FindSpaceStartPosition,
  Space,
} from "../../utils/find-space-for-item";
import { generateRandomId } from "../../utils/generate-random-id";
import { removeEmptyTracks } from "../../utils/remove-empty-tracks";
import { EditorState, TrackType } from "../types";

const makeNewOverlayTrack = (itemId: string): TrackType => ({
  id: generateRandomId(),
  items: [itemId],
  hidden: false,
  muted: false,
  kind: "overlay",
});

const findOverlayInsertIndex = (tracks: TrackType[]): number => {
  const aRollIdx = tracks.findIndex((t) => t.kind === "a-roll");
  return aRollIdx;
};

export const addItemInSpace = ({
  tracks,
  item,
  space,
}: {
  tracks: TrackType[];
  item: EditorStarterItem;
  space: Space;
}): TrackType[] => {
  const withItemRemoved = removeItemFromTracks(tracks, item.id);

  if (!withItemRemoved[space.trackIndex]) {
    const newTrack = makeNewOverlayTrack(item.id);
    const aRollIdx = findOverlayInsertIndex(withItemRemoved);

    if (space.trackIndex === -1) {
      return removeEmptyTracks([newTrack, ...withItemRemoved]);
    }

    if (aRollIdx !== -1) {
      return removeEmptyTracks([
        ...withItemRemoved.slice(0, aRollIdx),
        newTrack,
        ...withItemRemoved.slice(aRollIdx),
      ]);
    }

    return removeEmptyTracks([...withItemRemoved, newTrack]);
  }

  if (space.forceCreateNewTrack) {
    const target = withItemRemoved[space.trackIndex];
    if (target && isAudioTrack(target)) {
      const aRollIdx = findOverlayInsertIndex(withItemRemoved);
      const insertIdx = aRollIdx === -1 ? space.trackIndex : aRollIdx;
      const newTrack = makeNewOverlayTrack(item.id);
      return removeEmptyTracks([
        ...withItemRemoved.slice(0, insertIdx),
        newTrack,
        ...withItemRemoved.slice(insertIdx),
      ]);
    }

    const previousTracks = withItemRemoved.slice(0, space.trackIndex);
    const newTrack = makeNewOverlayTrack(item.id);
    return removeEmptyTracks([
      ...previousTracks,
      newTrack,
      ...withItemRemoved.slice(space.trackIndex),
    ]);
  }

  const newTracks = withItemRemoved.map((track, idx) => {
    if (idx === space.trackIndex) {
      return { ...track, items: [...track.items, item.id] };
    }

    return track;
  });

  return removeEmptyTracks(newTracks);
};

export const addItem = ({
  state,
  item,
  select,
  position: position,
}: {
  state: EditorState;
  item: EditorStarterItem;
  select: boolean;
  position: FindSpaceStartPosition;
}): EditorState => {
  // For text items, always create a new track to avoid overlapping
  const space = findSpaceForItem({
    durationInFrames: item.durationInFrames,
    startAt: item.from,
    tracks: state.undoableState.tracks,
    startPosition: position,
    stopOnFirstFound: false,
    items: state.undoableState.items,
  });

  const newTracks = addItemInSpace({
    tracks: state.undoableState.tracks,
    item,
    space,
  });

  return {
    ...state,
    undoableState: {
      ...state.undoableState,
      tracks: newTracks,
      items: {
        ...state.undoableState.items,
        [item.id]: item,
      },
    },
    selectedItems: select ? [item.id] : state.selectedItems,
  };
};
