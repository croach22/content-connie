"use client";

import React from "react";
import { Thumbnail } from "@remotion/player";
import { AbsoluteFill } from "remotion";

import { TextPresetPreviewOverlay } from "@/components/nle-editor/editor/canvas/text-preset-preview-overlay";
import type { TextPresetPreviewLine } from "@/components/nle-editor/editor/text-preset-preview-context";

const THUMB_WIDTH = 1080;
const THUMB_HEIGHT = 1920;

const TextThumbnailComposition: React.FC<{
  lines: TextPresetPreviewLine[];
}> = ({ lines }) => (
  <AbsoluteFill style={{ backgroundColor: "#0a0a0a" }}>
    <TextPresetPreviewOverlay
      lines={lines}
      compositionWidth={THUMB_WIDTH}
      compositionHeight={THUMB_HEIGHT}
    />
  </AbsoluteFill>
);

// A self-contained thumbnail of a saved text style — mirrors the caption
// PreviewCard chrome. Text overlays are static, so no hover-scrub. Multi-part
// styles pass several lines; the overlay stacks them by their offsetY.
export const TextStylePreviewCard: React.FC<{
  lines: TextPresetPreviewLine[];
}> = ({ lines }) => (
  <div className="w-full overflow-hidden rounded-[var(--editor-control-radius,4px)] border border-black/10">
    <div
      className="relative w-full overflow-hidden bg-[#0a0d18]"
      style={{ aspectRatio: "16 / 9" }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          aspectRatio: "9 / 16",
          top: "50%",
          transform: "translateY(-50%)",
          margin: "0 auto",
        }}
      >
        <Thumbnail
          component={TextThumbnailComposition}
          compositionWidth={THUMB_WIDTH}
          compositionHeight={THUMB_HEIGHT}
          durationInFrames={1}
          fps={30}
          frameToDisplay={0}
          inputProps={{ lines }}
          style={{ width: "100%", height: "100%" }}
        />
      </div>
    </div>
  </div>
);
