export type BaseItem = {
  id: string;
  durationInFrames: number;
  from: number;
  top: number;
  left: number;
  width: number;
  height: number;
  scaleBaseWidth?: number;
  scaleBaseHeight?: number;
  opacity: number;
  isDraggingInTimeline: boolean;
  /** Clips sharing a linkId select, move, trim, split and delete together (a picture and its mic audio). */
  linkId?: string;
  /** Linkage: true keeps the item at its own time when the main-track clip under it is moved, trimmed or deleted. */
  unlinked?: boolean;
};

export type CanHaveBorderRadius = BaseItem & {
  borderRadius: number;
};

export type CanHaveRotation = BaseItem & {
  rotation: number;
};

export type CanHaveCrop = {
  cropLeft: number;
  cropTop: number;
  cropRight: number;
  cropBottom: number;
};
