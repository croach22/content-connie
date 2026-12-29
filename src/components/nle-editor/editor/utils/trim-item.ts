import { getAssetStartInSeconds } from "../assets/utils";
import { getItemPlaybackRate } from "../items/get-item-playback-rate";
import { EditorStarterItem } from "../items/item-type";
import { updateAssetStartDurationOfItem } from "../state/actions/update-start-duration";
import { getCanFadeAudio, getCanFadeVisual } from "./fade";

// A fade cannot outlast its clip. The fade on the cut edge is kept (shortened to
// fit) so the short de-click fades the importer puts on every cut survive a trim.
const fitFades = (item: EditorStarterItem, fps: number): EditorStarterItem => {
  const seconds = item.durationInFrames / fps;
  const fit = (value: number | undefined) => Math.min(value ?? 0, seconds);
  let next = item;

  if (getCanFadeVisual(next)) {
    next = {
      ...next,
      fadeInDurationInSeconds: fit(next.fadeInDurationInSeconds),
      fadeOutDurationInSeconds: fit(next.fadeOutDurationInSeconds),
    };
  }

  if (getCanFadeAudio(next)) {
    next = {
      ...next,
      audioFadeInDurationInSeconds: fit(next.audioFadeInDurationInSeconds),
      audioFadeOutDurationInSeconds: fit(next.audioFadeOutDurationInSeconds),
    };
  }

  return next;
};

/** The clip with everything before `frame` cut off, its media start moved to match. null when nothing is left. */
export const trimItemStart = ({
  item,
  frame,
  fps,
}: {
  item: EditorStarterItem;
  frame: number;
  fps: number;
}): EditorStarterItem | null => {
  const end = item.from + item.durationInFrames;

  if (frame <= item.from) {
    return item;
  }

  if (frame >= end) {
    return null;
  }

  const removedFrames = frame - item.from;
  let next: EditorStarterItem = {
    ...item,
    from: frame,
    durationInFrames: end - frame,
  };

  const assetStart = getAssetStartInSeconds(item);
  if (assetStart !== null) {
    next = updateAssetStartDurationOfItem({
      item: next,
      startDurationInSeconds:
        (assetStart ?? 0) + (removedFrames * getItemPlaybackRate(item)) / fps,
    });
  }

  return fitFades(next, fps);
};

/** The clip with everything from `frame` on cut off. null when nothing is left. */
export const trimItemEnd = ({
  item,
  frame,
  fps,
}: {
  item: EditorStarterItem;
  frame: number;
  fps: number;
}): EditorStarterItem | null => {
  const end = item.from + item.durationInFrames;

  if (frame >= end) {
    return item;
  }

  if (frame <= item.from) {
    return null;
  }

  return fitFades({ ...item, durationInFrames: frame - item.from }, fps);
};
