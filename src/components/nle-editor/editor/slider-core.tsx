import React, { useRef } from "react";

// Slider behaviour with no opinion about how it looks.
//
// Every slider in the editor needs the same two-phase commit: live updates
// while dragging stay off the undo stack, and one entry lands on release. That
// logic is the part that must never fork, so it lives here once. Each surface
// (editor, inspector) supplies its own skin — track, thumb and colours — and
// can restyle freely without dragging the others along.

export interface SliderCoreProps {
  value: number;
  onValueChange: (value: number, commitToUndoStack: boolean) => void;
  min?: number;
  max?: number;
  step?: number;
  title: string;
  className?: string;
  style?: React.CSSProperties;
}

/** Fill position of `value` across the range, 0–100, for gradient tracks. */
export const sliderPercent = (value: number, min: number, max: number) =>
  max === min ? 0 : ((value - min) / (max - min)) * 100;

export const SliderCore: React.FC<SliderCoreProps> = ({
  value,
  onValueChange,
  min = 0,
  max = 100,
  step = 1,
  title,
  className,
  style,
}) => {
  const ref = useRef<HTMLInputElement>(null);

  const handleChange = React.useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      onValueChange(Number(e.target.value), false);
    },
    [onValueChange],
  );

  // Release can happen anywhere on the page, not just over the input.
  const handlePointerDown = React.useCallback(() => {
    window.addEventListener(
      "pointerup",
      () => {
        onValueChange(Number(ref.current?.value), true);
      },
      { once: true },
    );
  }, [onValueChange]);

  return (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      ref={ref}
      onChange={handleChange}
      onPointerDown={handlePointerDown}
      title={title}
      aria-label={title}
      className={className}
      style={style}
    />
  );
};
