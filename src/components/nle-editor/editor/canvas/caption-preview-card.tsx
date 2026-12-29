"use client";

import React, { useCallback, useMemo, useState } from "react";
import { Thumbnail } from "@remotion/player";
import { AbsoluteFill } from "remotion";

import { CaptionPreviewOverlay } from "@/components/nle-editor/editor/canvas/caption-preview-overlay";
import type { CaptionBasicStyle } from "@/components/nle-editor/editor/items/captions/caption-basic-style";
import type { CaptionTemplate } from "@/components/nle-editor/editor/items/captions/captions-item-type";
import type { CaptionMode } from "@/components/nle-editor/editor/items/captions/templates/shared/caption-types";

export const THUMB_WIDTH = 1080;
export const THUMB_HEIGHT = 1920;

// The preview payload = the shared basic style (spread onto the overlay) + the
// couple of preview-only fields. Shared by the captions Builder and the Brand
// Guide so a saved caption style previews exactly as it renders.
export type PreviewConfig = CaptionBasicStyle & {
  template: CaptionTemplate;
  captionMode: CaptionMode;
  overlayEnabled?: boolean;
  showContainerBounds?: boolean;
};

// Thumbnail composition (renders the real template components).
const ThumbnailComposition: React.FC<
  PreviewConfig & { scrubProgress?: number }
> = (props) => (
  <AbsoluteFill style={{ backgroundColor: "#0a0a0a" }}>
    {/* Spread the whole config — field names are shared (CaptionBasicStyle),
        so a newly-added style field can't be forgotten at this call site. */}
    <CaptionPreviewOverlay
      {...props}
      compositionWidth={THUMB_WIDTH}
      compositionHeight={THUMB_HEIGHT}
    />
  </AbsoluteFill>
);

export const PreviewCard: React.FC<{
  config: PreviewConfig;
  selected: boolean;
  disabled?: boolean;
  onSelect?: () => void;
  /** Fires as the mouse scrubs across the card (0–1). Drives the live preview. */
  onScrub?: (progress: number) => void;
  onLeave?: () => void;
  title?: string;
  subtitle?: string;
  aspect?: string;
  hideLabel?: boolean;
}> = ({
  config,
  selected,
  disabled,
  onSelect,
  onScrub,
  onLeave,
  title,
  subtitle,
  aspect,
  hideLabel,
}) => {
  const [scrub, setScrub] = useState<number | null>(null);
  // Feed the scrub position into the card's own thumbnail so it animates too.
  const inputProps = useMemo(
    () => ({ ...config, scrubProgress: scrub ?? undefined }),
    [config, scrub],
  );

  const handleMove = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      if (disabled) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const p = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      setScrub(p);
      onScrub?.(p);
    },
    [disabled, onScrub],
  );

  const handleLeave = useCallback(() => {
    setScrub(null);
    onLeave?.();
  }, [onLeave]);

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onSelect}
      onMouseEnter={handleMove}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      className={`group flex w-full flex-col overflow-hidden rounded-[var(--editor-control-radius,4px)] border text-left transition-colors ${
        disabled
          ? "cursor-not-allowed border-black/5 opacity-40"
          : selected
            ? "border-blue-500 cursor-pointer"
            : "border-black/10 hover:border-black/30 cursor-pointer"
      }`}
    >
      <div
        className="relative w-full overflow-hidden bg-[#0a0d18]"
        style={{ aspectRatio: aspect ?? "16 / 9" }}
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
            component={ThumbnailComposition}
            compositionWidth={THUMB_WIDTH}
            compositionHeight={THUMB_HEIGHT}
            durationInFrames={10}
            fps={30}
            frameToDisplay={6}
            inputProps={inputProps}
            style={{ width: "100%", height: "100%" }}
          />
        </div>
        {/* Scrub playhead */}
        {scrub != null && !disabled && (
          <div
            className="pointer-events-none absolute bottom-0 top-0 w-px bg-white/70"
            style={{ left: `${scrub * 100}%` }}
          />
        )}
      </div>
      {!hideLabel && (
        <div className="flex items-baseline gap-1.5 px-2.5 py-1.5">
          <span className="text-[11px] font-semibold text-ink">{title}</span>
          {subtitle && (
            <span className="text-[9px] text-white/40">{subtitle}</span>
          )}
        </div>
      )}
    </button>
  );
};
