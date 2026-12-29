import React, { useCallback, useEffect, useRef } from "react";
import {
  forceSpecificCursor,
  stopForcingSpecificCursor,
} from "../../force-specific-cursor";

function roundToStep(value: number, step: number): number {
  const rounded = Math.round(value / step) * step;
  // Fix floating point precision issues:
  const decimals = step.toString().split(".")[1]?.length || 0;
  return Number(rounded.toFixed(decimals));
}

export type NumberControlUpdateHandler = (update: {
  num: number;
  commitToUndoStack: boolean;
}) => void;

export type NumberControlAxisUpdate = {
  num: number;
  axis: "height" | "width";
  commitToUndoStack?: boolean;
};

export const NumberControl: React.FC<{
  value: number;
  setValue: NumberControlUpdateHandler;
  label: React.ReactNode;
  min: number | null;
  max: number | null;
  step: number | null;
  accessibilityLabel: string;
}> = ({ setValue, value, label, min, max, step, accessibilityLabel }) => {
  const ref = useRef<HTMLInputElement>(null);

  const [focused, setFocused] = React.useState(false);
  const [initialValue, setInitialValue] = React.useState(0);
  const [initialX, setInitialX] = React.useState(0);
  const [dragging, setDragging] = React.useState(false);
  // What the user has typed, while they're typing it. The field is otherwise
  // driven by `value`, which can't represent a half-written number: clearing it
  // reads as `Number("") === 0`, so the old code committed 0 and re-rendered
  // "0" — you could never empty the field to type a new value, or lead with a
  // "-" to type a negative one. A draft holds those intermediate states and
  // only commits once the text parses; blur discards it.
  const [draft, setDraft] = React.useState<string | null>(null);

  const onFocus = React.useCallback(() => {
    setFocused(true);
    ref.current?.select();
  }, []);

  const onBlur = React.useCallback(() => {
    setFocused(false);
    // Snap back to the committed value — an unparseable draft ("", "-") never
    // reaches state, so the field would otherwise sit there looking edited.
    setDraft(null);
  }, []);

  const onChange = React.useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const raw = e.target.value;
      setDraft(raw);

      // Empty / partial input ("", "-", "-.") is a valid thing to be typing,
      // just not a value to commit yet. Number("") is 0 and Number(" ") is 0,
      // so test the trimmed string explicitly rather than leaning on isNaN.
      const trimmed = raw.trim();
      if (trimmed === "") {
        return;
      }

      const newValue = Number(trimmed);
      if (Number.isFinite(newValue)) {
        setValue({ num: newValue, commitToUndoStack: true });
      }
    },
    [setValue],
  );

  const onKeyDown = React.useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        ref.current?.blur();
      }
    },
    [],
  );

  const onLabelMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();

      setInitialValue(value);
      setInitialX(e.clientX);
      // A label drag is the authority on the value from here — drop any draft
      // so the field tracks the drag instead of the abandoned typing.
      setDraft(null);
      forceSpecificCursor("ew-resize");
      setDragging(true);
    },
    [value],
  );

  const calculatePosition = useCallback(
    (e: MouseEvent) => {
      const deltaX = e.clientX - initialX;
      const sensitivity = 0.1;
      const actualStep = step ?? 1;
      const rounded =
        initialValue + Math.round(deltaX * sensitivity) * actualStep;
      const roundedToStep = roundToStep(rounded, actualStep);
      const newValue = Math.min(
        Math.max(min ?? -Infinity, roundedToStep),
        max ?? Infinity,
      );
      return newValue;
    },
    [initialValue, initialX, max, min, step],
  );

  const handlePointerMove = useCallback(
    (e: MouseEvent) => {
      const newValue = calculatePosition(e);
      setValue({ num: newValue, commitToUndoStack: false });
    },
    [calculatePosition, setValue],
  );

  const handlePointerUp = useCallback(
    (e: MouseEvent) => {
      const newValue = calculatePosition(e);
      setValue({ num: newValue, commitToUndoStack: true });
      stopForcingSpecificCursor();
      setDragging(false);
    },
    [calculatePosition, setValue],
  );

  useEffect(() => {
    if (!dragging) {
      return;
    }

    document.addEventListener("pointermove", handlePointerMove);
    document.addEventListener("pointerup", handlePointerUp);

    return () => {
      document.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerup", handlePointerUp);
    };
  }, [dragging, handlePointerMove, handlePointerUp]);

  return (
    <>
      <div
        data-focused={focused}
        className="editor-starter-field flex h-[26px] min-w-0 flex-1 flex-row items-center"
      >
        <div
          className="flex cursor-ew-resize items-center pl-1.5 pr-1 text-[11px] text-ink-3 transition-colors select-none hover:text-ink"
          onMouseDown={onLabelMouseDown}
        >
          {label}
        </div>
        <input
          onKeyDown={onKeyDown}
          ref={ref}
          onFocus={onFocus}
          onBlur={onBlur}
          type="number"
          min={min ?? undefined}
          max={max ?? undefined}
          className="w-full min-w-0 flex-1 cursor-default [appearance:textfield] bg-transparent py-1 pr-1.5 text-[11px] tabular-nums text-ink outline-hidden [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          // Display only: reframed and keyframed boxes carry float maths, and
          // the stored value must stay exact until the user edits it.
          value={draft ?? (step ? roundToStep(value, step) : value)}
          onChange={onChange}
          aria-label={accessibilityLabel}
        />
      </div>
    </>
  );
};
