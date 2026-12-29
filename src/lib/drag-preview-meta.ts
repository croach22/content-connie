type DragPreviewMeta = {
  durationSec?: number;
  /**
   * Optional media kind hint set when the drag starts. Used by the drop
   * handler to type-route the dragover preview, since browsers don't expose
   * `dataTransfer.getData()` until the actual drop event.
   */
  mediaKind?: "video" | "image" | "audio" | "unknown";
  /** Filename hint, useful as a fallback for media kind inference. */
  filename?: string;
};

let currentMeta: DragPreviewMeta | null = null;

export const setDragPreviewMeta = (meta: DragPreviewMeta) => {
  currentMeta = meta;
};

export const getDragPreviewMeta = (): DragPreviewMeta | null => currentMeta;

export const clearDragPreviewMeta = () => {
  currentMeta = null;
};
