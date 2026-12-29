import { createContext } from "react";
import type { CaptionTemplate } from "./items/captions/captions-item-type";
import type { CaptionMode } from "./items/captions/templates/shared/caption-types";
import type { CaptionBasicStyle } from "./items/captions/caption-basic-style";

// The canvas preview payload = the shared basic style (spread straight onto the
// overlay) plus a few preview-only concerns. Composing CaptionBasicStyle means
// a new style field can't silently go missing from the preview.
export type CaptionPreviewConfig =
  | (CaptionBasicStyle & {
      template: CaptionTemplate;
      captionMode?: CaptionMode;
      overlayEnabled?: boolean;
      colorPaletteId?: string;
      /** 0–1 scrub progress for hover animation preview */
      scrubProgress?: number;
      /** Show container bounds outline (while dragging position sliders) */
      showContainerBounds?: boolean;
      /** Styled template: custom palette color overrides */
      customPaletteColors?: string[];
    })
  | null;

export type CaptionPreviewContextValue = {
  config: CaptionPreviewConfig;
  setConfig: (config: CaptionPreviewConfig) => void;
};

export const CaptionPreviewContext = createContext<CaptionPreviewContextValue>({
  config: null,
  setConfig: () => {},
});
