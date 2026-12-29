import React, { useContext, useMemo, useRef } from "react";
import type { PlayerRef } from "@remotion/player";
import { X } from "lucide-react";
import { scrollbarStyle } from "../constants";
import { StateInitializedContext } from "../context-provider";
import { EditorStarterItem } from "../items/item-type";
import { useItem, useSelectedItems } from "../utils/use-context";
import { CompositionInspector } from "./composition-inspector";
import { InspectorContent } from "./inspector-content";
import { useInspectorScrollRestoration } from "./scroll-restoration";

export const INSPECTOR_WIDTH = 350;

const TYPE_LABELS: Record<EditorStarterItem["type"], string> = {
  video: "Video",
  audio: "Audio",
  image: "Image",
  gif: "GIF",
  text: "Text",
  captions: "Captions",
  solid: "Solid",
};

const ItemTitle: React.FC<{ itemId: string; count: number }> = ({
  itemId,
  count,
}) => {
  const item = useItem(itemId);
  // Named by type, not file: the filename is rarely what you're looking for.
  const name =
    count > 1 ? `${count} selected` : item.type === "text" ? item.text : null;
  return (
    <>
      <span className="shrink-0 text-ink">
        {TYPE_LABELS[item.type]}
      </span>
      {name ? <span className="truncate text-ink-3">{name}</span> : null}
    </>
  );
};

export const Inspector: React.FC<{
  onClose?: () => void;
  /** A number for a fixed column; "100%" to fill a host pane. */
  width?: number | string;
  playerRef?: React.RefObject<PlayerRef | null>;
}> = ({ onClose, width, playerRef }) => {
  const { selectedItems } = useSelectedItems();
  const initialized = useContext(StateInitializedContext);

  const ref = useRef<HTMLDivElement>(null);

  useInspectorScrollRestoration(ref, selectedItems);

  const style: React.CSSProperties = useMemo(() => scrollbarStyle, []);

  return (
    <div
      className="flex h-full flex-col overflow-hidden bg-editor-starter-panel text-ink"
      style={{ width: width ?? INSPECTOR_WIDTH }}
    >
      {/* Names the thing being edited, so a click on the timeline is
          confirmed here without reading the controls. */}
      <div className="flex h-8 shrink-0 items-center gap-1.5 border-b border-editor-starter-border px-3 text-[12px] font-medium">
        {selectedItems.length >= 1 ? (
          <ItemTitle itemId={selectedItems[0]} count={selectedItems.length} />
        ) : (
          <span className="text-ink">Project</span>
        )}
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            className="ml-auto flex size-5 shrink-0 items-center justify-center rounded text-ink-3 transition-colors hover:bg-black/5 hover:text-ink"
            aria-label="Close inspector"
          >
            <X className="size-3.5" />
          </button>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto" style={style} ref={ref}>
        {selectedItems.length >= 1 ? (
          <InspectorContent itemId={selectedItems[0]} playerRef={playerRef} />
        ) : initialized ? (
          <CompositionInspector />
        ) : null}
      </div>
    </div>
  );
};
