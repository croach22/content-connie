import { memo, useCallback, useEffect, useState } from "react";
import { CaptionsItem } from "../items/captions/captions-item-type";
import { SolidItem } from "../items/solid/solid-item-type";
import { TextItem } from "../items/text/text-item-type";
import { editAndRelayoutText } from "../state/actions/edit-and-relayout-text";
import { useMultiItemChange } from "../utils/use-multi-item-change";
import { InspectorField } from "./components/inspector-field";

const normalizeHex = (raw: string): string | null => {
  const v = raw.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(v)) {
    return `#${v
      .split("")
      .map((c) => c + c)
      .join("")
      .toLowerCase()}`;
  }
  if (/^[0-9a-f]{6}$/i.test(v)) return `#${v.toLowerCase()}`;
  return null;
};

/** Typed hex; commits on Enter or blur, and reverts if it isn't a valid color. */
const HexInput: React.FC<{
  value: string;
  onCommit: (hex: string) => void;
  accessibilityLabel: string;
}> = ({ value, onCommit, accessibilityLabel }) => {
  const display = value.replace(/^#/, "").toUpperCase();
  const [draft, setDraft] = useState(display);
  useEffect(() => {
    setDraft(display);
  }, [display]);

  const commit = () => {
    const hex = normalizeHex(draft);
    if (hex) onCommit(hex);
    else setDraft(display);
  };

  return (
    <div className="flex min-w-0 flex-1 items-center text-[11px] tabular-nums">
      <span className="text-ink-3">#</span>
      <input
        type="text"
        value={draft}
        maxLength={7}
        spellCheck={false}
        onChange={(evt) => setDraft(evt.target.value)}
        onBlur={commit}
        onKeyDown={(evt) => {
          if (evt.key === "Enter") evt.currentTarget.blur();
          if (evt.key === "Escape") {
            setDraft(display);
            evt.currentTarget.blur();
          }
        }}
        aria-label={accessibilityLabel}
        className="min-w-0 flex-1 bg-transparent uppercase text-ink outline-none"
      />
    </div>
  );
};

const ColorInspectorUnmemoized: React.FC<{
  color: string;
  itemId?: string;
  itemIds?: string[];
  colorType:
    | "color"
    | "highlightColor"
    | "highlightBackgroundColor"
    | "strokeColor"
    | "backgroundColor"
    | "shadowColor";
  accessibilityLabel: string;
  /** Row label; defaults to one derived from `colorType`. */
  label?: string;
}> = ({ color, itemId, itemIds, colorType, accessibilityLabel, label }) => {
  const changeItems = useMultiItemChange(itemId, itemIds);

  // Live-preview the swatch locally; only commit to editor state on release
  // (blur). The color input fires onChange continuously while dragging, and
  // committing every intermediate value re-renders the canvas + timeline card,
  // which is very laggy. Keeping the drag local and committing once on release
  // keeps it smooth.
  const [localColor, setLocalColor] = useState(color);
  useEffect(() => {
    setLocalColor(color);
  }, [color]);

  const commitColor = useCallback(
    (value: string) => {
      changeItems((i) => {
        if (colorType === "highlightColor") {
          if (i.type !== "captions") {
            throw new Error("Item is not a captions");
          }
          return {
            ...(i as CaptionsItem),
            highlightColor: value,
          };
        }

        if (colorType === "highlightBackgroundColor") {
          if (i.type !== "captions") {
            throw new Error("Item is not a captions");
          }
          return {
            ...(i as CaptionsItem),
            highlightBackgroundColor: value,
          };
        }

        if (colorType === "strokeColor") {
          if (i.type !== "text" && i.type !== "captions") {
            throw new Error("Item is not a text or caption");
          }
          return {
            ...(i as TextItem | CaptionsItem),
            strokeColor: value,
          };
        }

        if (colorType === "backgroundColor") {
          if (i.type !== "text" && i.type !== "captions") {
            throw new Error("Item is not a text or caption");
          }
          const prev = i as TextItem | CaptionsItem;
          const enabling = !(prev.backgroundOpacity > 0);
          const base = {
            ...prev,
            backgroundColor: value,
            // Choosing a background color on a transparent item should make it
            // visible — default opacity to 100% only when it was previously off.
            backgroundOpacity:
              prev.backgroundOpacity > 0 ? prev.backgroundOpacity : 1,
          };
          // When a background first appears on a text item, apply sensible
          // defaults (rounded corners + padding) and relayout so the fill
          // stretches around the text with equal padding.
          if (enabling && i.type === "text") {
            const t = i as TextItem;
            // Defaults scale with font size so the fill looks proportional at
            // any size (~0.3× padding, ~0.2× radius), not a fixed px amount.
            return editAndRelayoutText(t, () => ({
              ...(base as TextItem),
              borderRadius:
                (t.borderRadius ?? 0) === 0
                  ? Math.round(t.fontSize * 0.2)
                  : t.borderRadius,
              padding:
                (t.padding ?? 0) === 0
                  ? Math.round(t.fontSize * 0.3)
                  : t.padding,
            }));
          }
          return base;
        }

        if (colorType === "shadowColor") {
          if (i.type !== "text" && i.type !== "captions") {
            throw new Error("Item is not a text or caption");
          }
          return {
            ...(i as TextItem | CaptionsItem),
            shadowColor: value,
          };
        }

        if (i.type === "text" || i.type === "solid" || i.type === "captions") {
          return {
            ...(i as TextItem | SolidItem | CaptionsItem),
            color: value,
          };
        }
        throw new Error("Invalid item type: " + JSON.stringify(i));
      });
    },
    [changeItems, colorType],
  );

  return (
    <InspectorField
      label={
        label ??
        (colorType === "highlightColor"
          ? "Highlight"
          : colorType === "highlightBackgroundColor"
            ? "Highlight bg"
            : colorType === "strokeColor"
              ? "Stroke"
              : "Color")
      }
    >
      <div className="editor-starter-field flex h-[26px] items-center gap-2 px-1.5">
        {/* The native picker sits invisibly over the swatch, so clicking the
            swatch opens it; the hex field beside it is for typed values. */}
        <label
          className="relative size-4 shrink-0 cursor-pointer rounded-[3px] border border-black/20"
          style={{ backgroundColor: localColor }}
        >
          <input
            type="color"
            value={localColor}
            onChange={(evt) => setLocalColor(evt.target.value)}
            onBlur={(evt) => {
              if (evt.target.value !== color) {
                commitColor(evt.target.value);
              }
            }}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
            aria-label={accessibilityLabel}
          />
        </label>
        <HexInput
          value={localColor}
          onCommit={(hex) => {
            setLocalColor(hex);
            if (hex !== color) commitColor(hex);
          }}
          accessibilityLabel={`${accessibilityLabel} hex`}
        />
      </div>
    </InspectorField>
  );
};

export const ColorInspector = memo(ColorInspectorUnmemoized);
