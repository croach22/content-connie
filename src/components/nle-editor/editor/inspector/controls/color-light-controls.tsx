import React, { memo, useCallback, useState } from "react";
import { EditorStarterItem } from "../../items/item-type";
import { Grade } from "../../items/video/video-item-type";
import { useMultiItemChange } from "../../utils/use-multi-item-change";
import { InspectorField } from "../components/inspector-field";
import { InspectorSlider } from "../components/inspector-slider";

// Color & light sliders for video clips. A move sets that one value on every selected clip, so selecting all
// clips from one take grades them together; the other grade values of each clip are left as they were.

type Key = keyof Grade;
const ROWS: {
  key: Key;
  label: string;
  min: number;
  max: number;
  step: number;
  neutral: number;
  track?: string;
}[] = [
  {
    key: "exposure",
    label: "Exposure",
    min: -2,
    max: 5,
    step: 0.05,
    neutral: 0,
  },
  {
    key: "brightness",
    label: "Brightness",
    min: 0.3,
    max: 3,
    step: 0.01,
    neutral: 1,
  },
  {
    key: "contrast",
    label: "Contrast",
    min: 0.5,
    max: 2,
    step: 0.01,
    neutral: 1,
  },
  {
    key: "blacks",
    label: "Blacks",
    min: -0.15,
    max: 0.15,
    step: 0.005,
    neutral: 0,
  },
  {
    key: "midtones",
    label: "Midtones",
    min: 0.5,
    max: 2,
    step: 0.01,
    neutral: 1,
  },
  {
    key: "saturation",
    label: "Saturation",
    min: 0,
    max: 2,
    step: 0.01,
    neutral: 1,
  },
  {
    key: "temperature",
    label: "Temperature",
    min: -1,
    max: 1,
    step: 0.01,
    neutral: 0,
    track: "linear-gradient(to right, #4a8cff, #d9d9d9, #ffb340)",
  },
  {
    key: "tint",
    label: "Tint",
    min: -1,
    max: 1,
    step: 0.01,
    neutral: 0,
    track: "linear-gradient(to right, #4cd964, #d9d9d9, #e052e0)",
  },
];

// The four an A-roll piece shows first; the rest sit under "More colour".
const BASIC: Key[] = ["brightness", "contrast", "saturation", "temperature"];

const ColorLightControlsUnmemoized: React.FC<{
  grade: Grade | undefined;
  itemId: string;
  itemIds: string[];
  basic?: boolean;
  /** Every A-roll piece, for "Apply color to all N pieces". */
  pieceIds?: string[];
}> = ({ grade, itemId, itemIds, basic, pieceIds }) => {
  const [more, setMore] = useState(false);
  const toAll = useMultiItemChange(itemId, pieceIds ?? itemIds);
  const changeItems = useMultiItemChange(itemId, itemIds);

  const setValue = useCallback(
    (key: Key, value: number, commit = true) => {
      changeItems((i) => {
        if (i.type !== "video") return i;
        const prev = (i as EditorStarterItem & { grade?: Grade }).grade ?? {};
        if (prev[key] === value) return i;
        return { ...i, grade: { ...prev, [key]: value } } as EditorStarterItem;
      }, commit);
    },
    [changeItems],
  );

  const reset = useCallback(() => {
    changeItems((i) => {
      if (i.type !== "video") return i;
      const { grade: _drop, ...rest } = i as EditorStarterItem & {
        grade?: Grade;
      };
      return rest as EditorStarterItem;
    });
  }, [changeItems]);

  const isLog = grade?.input === "slog3";
  const setLog = useCallback(
    (on: boolean) => {
      changeItems((i) => {
        if (i.type !== "video") return i;
        const prev = (i as EditorStarterItem & { grade?: Grade }).grade ?? {};
        return {
          ...i,
          grade: { ...prev, input: on ? "slog3" : undefined },
        } as EditorStarterItem;
      });
    },
    [changeItems],
  );

  return (
    <>
      <InspectorField label="Source">
        <label className="flex items-center gap-2 text-[11px] text-ink-2">
          <input
            type="checkbox"
            checked={isLog}
            onChange={(e) => setLog(e.target.checked)}
          />
          S-Log3 → Rec.709
        </label>
      </InspectorField>
      {ROWS.filter(
        (r) =>
          (r.key !== "exposure" || isLog) &&
          (!basic || more || BASIC.includes(r.key)),
      ).map((r) => {
        const value = (grade?.[r.key] as number | undefined) ?? r.neutral;
        return (
          <InspectorField key={r.key} label={r.label}>
            <div
              className="w-full"
              onDoubleClick={() => setValue(r.key, r.neutral)}
              title="Double-click to reset"
            >
              <InspectorSlider
                value={value}
                onValueChange={(v, commit) =>
                  setValue(r.key, Math.round(v * 1000) / 1000, commit)
                }
                min={r.min}
                max={r.max}
                step={r.step}
                track={r.track}
                title={`${r.label}: ${value.toFixed(2)}`}
                display={value.toFixed(2)}
              />
            </div>
          </InspectorField>
        );
      })}
      {basic && (
        <button
          type="button"
          onClick={() => setMore((m) => !m)}
          className="pt-1 text-left text-[11px] text-ink-2 hover:text-ink"
        >
          {more ? "Fewer colour controls" : "More colour"}
        </button>
      )}
      {basic && pieceIds && pieceIds.length > 1 && (
        <button
          type="button"
          onClick={() =>
            toAll((i) =>
              i.type !== "video"
                ? i
                : ({
                    ...i,
                    grade: grade ? { ...grade } : undefined,
                  } as EditorStarterItem),
            )
          }
          className="le-btn mt-1 h-8 w-full text-[12px]"
        >
          Apply color to all {pieceIds.length} pieces
        </button>
      )}
      <div className="flex justify-between pt-1 text-[11px] text-ink-3">
        <span>
          {itemIds.length > 1 ? `Applies to ${itemIds.length} clips` : ""}
        </span>
        <button
          type="button"
          onClick={reset}
          className="text-ink-2 hover:text-ink"
        >
          Reset
        </button>
      </div>
    </>
  );
};

export const ColorLightControls = memo(ColorLightControlsUnmemoized);
