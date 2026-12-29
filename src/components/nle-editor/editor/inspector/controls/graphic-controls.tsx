import React, { useCallback } from "react";
import { EditorStarterItem } from "../../items/item-type";
import { isLinked, unlinkItems } from "../../utils/linking";
import { useMultiItemChange } from "../../utils/use-multi-item-change";
import {
  useAllItems,
  useAssets,
  useDimensions,
  useFps,
  useWriteContext,
} from "../../utils/use-context";
import { InspectorField } from "../components/inspector-field";

// Graphics place by preset: the centre goes to the top, middle or bottom of the frame, X stays.
// Timing reads where the graphic starts and how long it holds; a linked sound says so, with Unlink.

const PLACES = [
  { id: "top", label: "Top", y: 0.22 },
  { id: "middle", label: "Middle", y: 0.5 },
  { id: "bottom", label: "Bottom", y: 0.78 },
] as const;

type Boxed = EditorStarterItem & { top: number; height: number };

export const PlaceControls: React.FC<{
  item: Boxed;
  itemIds: string[];
}> = ({ item, itemIds }) => {
  const { compositionHeight } = useDimensions();
  const change = useMultiItemChange(item.id, itemIds);
  const at = (item.top + item.height / 2) / compositionHeight;
  const on = PLACES.find((p) => Math.abs(p.y - at) < 0.03)?.id;
  const place = useCallback(
    (y: number) =>
      change((i) =>
        "top" in i && "height" in i
          ? ({
              ...i,
              top: Math.round(compositionHeight * y - (i.height as number) / 2),
            } as EditorStarterItem)
          : i,
      ),
    [change, compositionHeight],
  );
  return (
    <InspectorField label="Place">
      <div className="flex w-full rounded-[8px] bg-app-well p-0.5">
        {PLACES.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={on === p.id}
            onClick={() => place(p.y)}
            className={`h-7 flex-1 rounded-[6px] text-[12px] ${on === p.id ? "bg-white font-medium text-ink shadow-sm" : "text-ink-2 hover:text-ink"}`}
          >
            {p.label}
          </button>
        ))}
      </div>
    </InspectorField>
  );
};

const seconds = (frames: number, fps: number) => {
  const s = frames / fps;
  return `${Math.floor(s / 60)
    .toString()
    .padStart(2, "0")}:${(s % 60).toFixed(1).padStart(4, "0")}`;
};

export const TimingAndLink: React.FC<{
  item: EditorStarterItem;
  lengthLabel?: string;
}> = ({ item, lengthLabel = "Holds" }) => {
  const { fps } = useFps();
  const { items } = useAllItems();
  const { assets } = useAssets();
  const { setState } = useWriteContext();
  const partners = isLinked(items, item.id)
    ? Object.values(items).filter(
        (i) => i.id !== item.id && i.linkId === item.linkId,
      )
    : [];
  const nameOf = (i: EditorStarterItem) =>
    (
      ("assetId" in i && i.assetId && assets[i.assetId as string]?.filename) ||
      i.type
    ).replace(/\.[^.]+$/, "");
  return (
    <>
      <InspectorField label="Starts">
        <span className="text-[12px] tabular-nums text-ink">
          {seconds(item.from, fps)}
        </span>
      </InspectorField>
      <InspectorField label={lengthLabel}>
        <span className="text-[12px] tabular-nums text-ink">
          {(item.durationInFrames / fps).toFixed(2)} s
        </span>
      </InspectorField>
      {partners.length > 0 && (
        <p className="pt-1 text-[11px] text-ink-2">
          Plays with {partners.map(nameOf).join(", ")}; moves and deletes with
          it.{" "}
          <button
            type="button"
            className="text-app-accent hover:underline"
            onClick={() =>
              setState({
                update: (s) => unlinkItems(s, [item.id]),
                commitToUndoStack: true,
              })
            }
          >
            Unlink
          </button>
        </p>
      )}
    </>
  );
};
