import { Link2 } from "lucide-react";
import React, { useMemo, useRef } from "react";
import { EditorStarterItem } from "../../items/item-type";
import { isLinked } from "../../utils/linking";
import { useAllItems } from "../../utils/use-context";
import { useItemDrag } from "../utils/drag/use-timeline-item-drag";
import {
  TIMELINE_ITEM_BORDER_COLOR,
  TIMELINE_ITEM_BORDER_RADIUS,
  TIMELINE_ITEM_BORDER_WIDTH,
  TIMELINE_ITEM_SELECTED_SHADOW,
  TIMELINE_ITEM_SEPARATOR_SHADOW,
} from "./timeline-item-chrome";

// Re-exported so the many existing importers of these two keep working.
export { TIMELINE_ITEM_BORDER_WIDTH, TIMELINE_ITEM_BORDER_RADIUS };

export function TimelineItemContainer({
  children,
  isSelected,
  item,
}: {
  children: React.ReactNode;
  isSelected: boolean;
  item: EditorStarterItem;
}) {
  const timelineItemRef = useRef<HTMLDivElement>(null);

  const { onPointerDown, onClick } = useItemDrag({
    draggedItem: item,
  });
  const { items } = useAllItems();
  const hasLinkedPartner = isLinked(items, item.id);

  const style = useMemo((): React.CSSProperties => {
    return {
      borderWidth: TIMELINE_ITEM_BORDER_WIDTH,
      borderRadius: TIMELINE_ITEM_BORDER_RADIUS,
      // See timeline-item-chrome.ts — light hairline in, dark separator out.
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
      ref={timelineItemRef}
      onPointerDown={onPointerDown}
      onClick={onClick}
      className="absolute box-border h-full w-full cursor-pointer overflow-hidden rounded-[5px] border select-none"
      style={style}
    >
      {children}
      {hasLinkedPartner ? (
        <Link2
          aria-label="Linked clip"
          className="pointer-events-none absolute bottom-0.5 left-1 size-3 text-ink drop-shadow-[0_0_2px_black]"
        />
      ) : null}
    </div>
  );
}
