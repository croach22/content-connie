import type { EditorStarterItem } from "../item-type";
import { Framing, PreFitBox, SplitView, VideoItem } from "./video-item-type";

/**
 * The item-relative frame a keyframe takes effect on.
 *
 * Mapped through SOURCE FRAME NUMBERS, not elapsed seconds: A-roll in/out points
 * come from word timings, so an item's source start is usually mid-frame, and
 * seconds-based arithmetic then lands a frame before the picture actually
 * changes — one frame of the old shot under the new crop at every cut.
 */
export const keyframeStartFrame = ({
  item,
  sourceTime,
  fps,
}: {
  item: Pick<VideoItem, "videoStartFromInSeconds" | "playbackRate">;
  sourceTime: number;
  fps: number;
}): number => {
  const firstSourceFrame = Math.floor(item.videoStartFromInSeconds * fps);
  const cutSourceFrame = Math.round(sourceTime * fps);
  return Math.ceil(
    (cutSourceFrame - firstSourceFrame) / (item.playbackRate || 1),
  );
};

/**
 * Time into the SOURCE video that this item is showing on `frame`, where
 * `frame` is relative to the item's own start (what `useCurrentFrame` returns
 * inside the item's Sequence).
 */
export const sourceTimeAt = ({
  item,
  frame,
  fps,
}: {
  item: Pick<VideoItem, "videoStartFromInSeconds" | "playbackRate">;
  frame: number;
  fps: number;
}): number =>
  item.videoStartFromInSeconds + (frame / fps) * (item.playbackRate || 1);

export const keyframeIndexAtFrame = ({
  item,
  frame,
  fps,
}: {
  item: Pick<
    VideoItem,
    "videoStartFromInSeconds" | "playbackRate" | "framingKeyframes"
  >;
  frame: number;
  fps: number;
}): number | null => {
  const keyframes = item.framingKeyframes;
  if (!keyframes || keyframes.length === 0) return null;
  let found: number | null = null;
  let foundFrame = -Infinity;
  let first = 0;
  let firstFrame = Infinity;
  for (let i = 0; i < keyframes.length; i++) {
    // Ordered by sourceTime, but don't assume it: take the latest that qualifies.
    const startFrame = keyframeStartFrame({
      item,
      sourceTime: keyframes[i].sourceTime,
      fps,
    });
    if (startFrame <= frame && startFrame >= foundFrame) {
      found = i;
      foundFrame = startFrame;
    }
    if (startFrame < firstFrame) {
      first = i;
      firstFrame = startFrame;
    }
  }
  // The first keyframe holds from frame 0, as the Reframe tab draws it: one at
  // the item's own mid-frame source start rounds to frame 1, which would leave
  // frame 0 on the raw box and inspector edits there writing the box only.
  return found ?? first;
};

/**
 * The keyframe in force on `frame`: the last one whose start frame has arrived.
 * Step interpolation — no tweening — so this is a lookup, not a blend.
 *
 * Returns undefined only when the item has no keyframes; before the first
 * keyframe, the first one is in force.
 */
export const framingAtFrame = ({
  item,
  frame,
  fps,
}: {
  item: Pick<
    VideoItem,
    "videoStartFromInSeconds" | "playbackRate" | "framingKeyframes"
  >;
  frame: number;
  fps: number;
}): Framing | undefined => {
  const index = keyframeIndexAtFrame({ item, frame, fps });
  return index == null ? undefined : item.framingKeyframes?.[index];
};

export const frameItem = <T extends VideoItem>({
  item,
  frame,
  fps,
}: {
  item: T;
  frame: number;
  fps: number;
}): T => {
  const kf = framingAtFrame({ item, frame, fps });
  if (!kf) return item;
  return {
    ...item,
    left: kf.left,
    top: kf.top,
    width: kf.width,
    height: kf.height,
    preFitBox: kf.preFitBox,
    backgroundBlur: kf.backgroundBlur,
    splitView: kf.splitView,
  };
};

/** The framing fields a chapter is actually showing. */
export type FramingView = {
  left: number;
  top: number;
  width: number;
  height: number;
  preFitBox?: PreFitBox;
  backgroundBlur?: boolean;
  splitView?: SplitView;
};

/**
 * Read the framing in force for a chapter — from its keyframe when it has one,
 * from the item otherwise. Every read of framing goes through here so no caller
 * has to know which of the two it is looking at.
 */
export const readFraming = (
  item: VideoItem,
  keyframeIndex: number | null,
): FramingView => {
  const keyframe =
    keyframeIndex != null ? item.framingKeyframes?.[keyframeIndex] : undefined;
  const from = keyframe ?? item;
  return {
    left: from.left,
    top: from.top,
    width: from.width,
    height: from.height,
    preFitBox: from.preFitBox,
    backgroundBlur: from.backgroundBlur,
    splitView: from.splitView,
  };
};

/**
 * Apply a framing patch to one chapter: its keyframe on reframed items, the item
 * itself otherwise. The Reframe tab and the inspector both write through here so
 * the two can't drift.
 */
export const patchFraming = (
  item: VideoItem,
  keyframeIndex: number | null,
  patch: Partial<Framing>,
): VideoItem => {
  const keyframes = item.framingKeyframes;
  if (keyframeIndex == null || !keyframes || !keyframes[keyframeIndex]) {
    return { ...item, ...patch };
  }
  const next = keyframes.map((keyframe, i) =>
    i === keyframeIndex ? { ...keyframe, ...patch } : keyframe,
  );
  const framed: VideoItem = { ...item, framingKeyframes: next };
  // Keep the item box mirroring keyframe 0, the same way the backend emit does:
  // it is what a renderer that doesn't understand keyframes falls back to.
  if (keyframeIndex === 0) {
    framed.left = next[0].left;
    framed.top = next[0].top;
    framed.width = next[0].width;
    framed.height = next[0].height;
  }
  return framed;
};

type Box = { left: number; top: number; width: number; height: number };

// Scaling pivots on the part of the box that's on screen, so a fill chapter
// zooms about what the viewer sees rather than about the off-canvas source.
const visibleCentre = (box: Box, compWidth: number, compHeight: number) => {
  const l = Math.max(box.left, 0);
  const r = Math.min(box.left + box.width, compWidth);
  const t = Math.max(box.top, 0);
  const b = Math.min(box.top + box.height, compHeight);
  if (r <= l || b <= t) {
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  }
  return { x: (l + r) / 2, y: (t + b) / 2 };
};

/** The chapter a video item is showing at a timeline frame, clamped into the item. */
export const chapterAtTimelineFrame = (
  item: VideoItem,
  timelineFrame: number,
  fps: number,
): number | null =>
  keyframeIndexAtFrame({
    item,
    frame: Math.min(
      Math.max(timelineFrame - item.from, 0),
      Math.max(item.durationInFrames - 1, 0),
    ),
    fps,
  });

/**
 * Run an inspector geometry edit against what a reframed video shows at the
 * playhead, then apply it to every chapter as a relative change: a move shifts
 * each by the same delta, a resize scales each about its own visible centre.
 * Split chapters are left to the Reframe tab. Anything else is `updater(item)`.
 */
export const editFramingAtFrame = <T extends EditorStarterItem>({
  item,
  timelineFrame,
  fps,
  compositionWidth,
  compositionHeight,
  updater,
}: {
  item: T;
  /** Undefined outside the video inspector: edit the item as-is. */
  timelineFrame: number | undefined;
  fps: number;
  compositionWidth: number;
  compositionHeight: number;
  updater: (item: T) => T;
}): T => {
  if (
    timelineFrame === undefined ||
    item.type !== "video" ||
    !item.framingKeyframes?.length
  ) {
    return updater(item);
  }
  const video = item as VideoItem;
  const index = chapterAtTimelineFrame(video, timelineFrame, fps);
  if (index == null) return updater(item);
  const current = readFraming(video, index);
  if (current.splitView) return item;

  const probe = updater({
    ...item,
    left: current.left,
    top: current.top,
    width: current.width,
    height: current.height,
  });
  // Non-geometry fields the updater set (scaleBase*, say) are kept as-is.
  let next: VideoItem = {
    ...(probe as VideoItem),
    left: video.left,
    top: video.top,
    width: video.width,
    height: video.height,
  };
  const ratio =
    probe.width !== current.width
      ? probe.width / current.width
      : probe.height !== current.height
        ? probe.height / current.height
        : 1;
  const dx = probe.left - current.left;
  const dy = probe.top - current.top;
  if (ratio === 1 && dx === 0 && dy === 0) return next as unknown as T;

  video.framingKeyframes!.forEach((kf, i) => {
    if (kf.splitView) return;
    let box: Box;
    if (ratio === 1) {
      box = {
        left: kf.left + dx,
        top: kf.top + dy,
        width: kf.width,
        height: kf.height,
      };
    } else {
      const c = visibleCentre(kf, compositionWidth, compositionHeight);
      box = {
        left: c.x + (kf.left - c.x) * ratio,
        top: c.y + (kf.top - c.y) * ratio,
        width: kf.width * ratio,
        height: kf.height * ratio,
      };
    }
    next = patchFraming(next, i, {
      left: Math.round(box.left),
      top: Math.round(box.top),
      width: Math.max(1, Math.round(box.width)),
      height: Math.max(1, Math.round(box.height)),
    });
  });
  return next as unknown as T;
};
