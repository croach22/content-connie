import {
  BaseItem,
  CanHaveBorderRadius,
  CanHaveCrop,
  CanHaveRotation,
} from "../shared";

/**
 * Geometry an item had before it was fit to the canvas, so "show the whole
 * frame" is a toggle rather than a one-way door.
 *
 * Reframe expresses a crop AS the item's geometry, so fitting overwrites the
 * framing — there is nowhere else it survives. Presence of this field is also
 * what marks a chapter as currently fitted BY THE USER, as opposed to one
 * reframe left uncropped because it had no face to track.
 */
export type PreFitBox = {
  left: number;
  top: number;
  width: number;
  height: number;
};

/**
 * Stacked split view: one source, two crops, each filling half the canvas.
 * Set means split is on; absent means the normal single-frame path.
 *
 * Windows are FRACTIONS of the source (0-1), not pixels, so the renderer
 * never needs the source's true dimensions — which `asset.width` does not
 * reliably carry, since it holds the canvas-fitted size. Each window's
 * aspect matches its pane's, which is what keeps the crop undistorted.
 */
export type SplitPane = {
  x: number;
  y: number;
  w: number;
  h: number;
  /**
   * Multicam only: the camera this pane shows, when it isn't the item's own
   * `assetId`. Must be one of `item.multicam.cameras`; the renderer shifts the
   * pane's source time by the two cameras' offsets. Absent = the item's source.
   */
  assetId?: string;
};

/** A line across the seam of a split, with an optional small label on it (a show's tag). */
export type SplitDivider = {
  color: string;
  /** Line thickness in canvas px. */
  px: number;
  tag?: { text: string; color: string; background: string };
};

export type SplitView = {
  top: SplitPane;
  bottom: SplitPane;
  /** Absent = the two panes meet with no line, as before. */
  divider?: SplitDivider;
  /**
   * Which tier placed these windows. Kept because the three produce
   * indistinguishable output — two panes, no complaint — while differing
   * completely in how much they knew. Without it, framing that came from a
   * guess is impossible to tell from framing that came from perception.
   */
  seededFrom?: "faces" | "windows" | "halves";
};

/** A face as fractions of the SOURCE frame, so a later crop edit can't leave it stale. */
export type FramingFace = {
  bbox: { x: number; y: number; w: number; h: number };
  eye?: { x: number; y: number };
};

/**
 * What reframe decided for this span, kept so captions and title cards can be
 * placed around the face. Data only: the renderer ignores it.
 */
export type FramingLayout = {
  kind: "iso" | "split" | "fill" | "fit";
  shot: "none" | "single" | "multi";
  reason?: string;
  trackId?: number;
  face?: FramingFace;
  splitFaces?: { top: FramingFace; bottom: FramingFace };
};

/**
 * One framing of a video item, taking effect at `sourceTime` and holding until
 * the next keyframe. Step interpolation only — the crop snaps, it does not tween.
 *
 * This is a reframe chapter's framing fields WITHOUT the chapter being its own
 * item. Reframe used to emit one item per chapter; it now emits one item per
 * real clip carrying one of these per chapter.
 *
 * Keyed by seconds into the SOURCE video — the same key `Chapter.startTime` and
 * `facesAt()` already use — NOT by item-relative frames. That is what makes
 * trims, splits and post-reframe `modify_clip` free: none of them re-base
 * anything, because each resulting piece just resolves the keyframes that fall
 * inside its own source range.
 *
 * Layout rides on the keyframe, not the item: a camera switch mid-take is
 * exactly where single ↔ split ↔ fit changes.
 */
export type Framing = {
  /** Seconds into the source video at which this framing takes effect. */
  sourceTime: number;
  left: number;
  top: number;
  width: number;
  height: number;
  preFitBox?: PreFitBox;
  backgroundBlur?: boolean;
  splitView?: SplitView;
  /**
   * This boundary is a real camera cut, not a speaker turn. The panel uses it
   * to refuse to drag a chapter boundary across a cut.
   */
  forcedByCut?: boolean;
  /** Reframe's layout facts for this span; absent on hand-made or older keyframes. */
  layout?: FramingLayout;
};

/** Look on the picture; absent fields are neutral. Rendered by grade-filter.tsx, so preview and render match. */
export type Grade = {
  /** Source colour: "slog3" converts Sony S-Log3/S-Gamut3 to Rec.709 before everything else. */
  input?: "slog3";
  /** Stops of exposure in linear light, before the S-Log3 tone map. */
  exposure?: number;
  contrast?: number;
  saturation?: number;
  /** Exposure as a gain, 1 = unchanged. */
  brightness?: number;
  /** Black point, -0.15 crushes to +0.15 lifts. */
  blacks?: number;
  /** Midtone gamma, >1 brightens the mids. */
  midtones?: number;
  /** -1 cool to +1 warm. */
  temperature?: number;
  /** -1 green to +1 magenta. */
  tint?: number;
};

export type VideoItem = BaseItem &
  CanHaveBorderRadius &
  CanHaveCrop &
  CanHaveRotation & {
    type: "video";
    videoStartFromInSeconds: number;
    decibelAdjustment: number;
    playbackRate: number;
    audioFadeInDurationInSeconds: number;
    audioFadeOutDurationInSeconds: number;
    fadeInDurationInSeconds: number;
    fadeOutDurationInSeconds: number;
    assetId: string;
    keepAspectRatio: boolean;
    /**
     * Framing over time. Absent means static geometry — the item's own
     * left/top/width/height apply for its whole duration, which is how every
     * clip that has never been reframed, and every project reframed before this
     * release, renders.
     *
     * When present, the renderer spreads the keyframe in force over the item
     * before laying it out, so the fields below act as the fallback for any
     * moment before the first keyframe.
     */
    framingKeyframes?: Framing[];
    preFitBox?: PreFitBox;
    /**
     * When true, a scaled-up, blurred copy of this clip is painted behind it,
     * filling the whole composition. Fills the letterbox/pillarbox bars left by
     * the contain-fit that `makeVideoItem` already applies.
     *
     * Composes with `preFitBox` rather than competing with it: that field says
     * the frame is being shown whole, this one says what fills the bars that
     * leaves. Meaningful only while the item is fitted — a filled crop has no
     * bars to paint.
     *
     * Optional: items saved before this field existed load as `undefined`,
     * which reads as off.
     */
    backgroundBlur?: boolean;
    splitView?: SplitView;
    /**
     * The synced cameras this clip can switch between. Carried on the clip so
     * the sync survives cutting, rippling and splitting — timeline position
     * says nothing about the real-world moment once a take has been cut down.
     *
     * Optional: absent means an ordinary clip.
     */
    multicam?: MulticamLink;
    /**
     * Framing for the multicam angles that aren't live, keyed by asset id, each
     * in that camera's own source time. A switch swaps these with
     * framingKeyframes, so every angle keeps its own crop.
     */
    cameraFraming?: Record<string, Framing[]>;
    grade?: Grade;
  };

export type MulticamCamera = {
  assetId: string;
  label: string;
  filename: string;
  /**
   * Seconds added to this camera's source time to reach the shared session
   * clock. Two cameras show the same moment when
   * `sourceA + offsetA === sourceB + offsetB`.
   */
  offsetSeconds: number;
};

export type MulticamLink = {
  cameras: MulticamCamera[];
  /** The recorder whose sound plays regardless of angle, if there is one. */
  audio: { assetId: string; filename: string } | null;
};
