import { useMemo } from "react";
import {
  TIMELINE_ITEM_BORDER_COLOR,
  TIMELINE_ITEM_BORDER_RADIUS,
  TIMELINE_ITEM_BORDER_WIDTH,
  TIMELINE_ITEM_SELECTED_SHADOW,
  TIMELINE_ITEM_SEPARATOR_SHADOW,
} from "./timeline-item-chrome";

export function TimelineItemPreviewContainer({
  children,
  style,
  isSelected,
}: {
  children: React.ReactNode;
  style: React.CSSProperties;
  isSelected: boolean;
}) {
  // Must track timeline-item-layout.tsx exactly — this is the same clip under
  // the cursor mid-drag, so any disagreement shows up as the edge changing
  // when you pick a clip up.
  const chrome = useMemo((): React.CSSProperties => {
    return {
      borderWidth: TIMELINE_ITEM_BORDER_WIDTH,
      borderRadius: TIMELINE_ITEM_BORDER_RADIUS,
      borderColor: isSelected
        ? "var(--color-editor-starter-accent)"
        : TIMELINE_ITEM_BORDER_COLOR,
      boxShadow: isSelected
        ? TIMELINE_ITEM_SELECTED_SHADOW
        : TIMELINE_ITEM_SEPARATOR_SHADOW,
    };
  }, [isSelected]);

  return (
    <div
      className="pointer-events-none absolute box-border border select-none"
      style={{ ...style, ...chrome, overflow: "hidden" }}
    >
      {children}
    </div>
  );
}
