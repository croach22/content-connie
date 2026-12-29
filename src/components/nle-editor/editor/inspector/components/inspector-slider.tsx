import React from "react";
import { SliderCore, sliderPercent } from "../../slider-core";
import { clsx } from "../../utils/clsx";
import { INSPECTOR_FIELD_HEIGHT, INSPECTOR_VALUE } from "./inspector-tokens";

/**
 * The inspector's slider: a slim track with the value read out beside it.
 *
 * A skin over SliderCore — the undo-commit behaviour is shared, the look is
 * not. The readout is built in because every inspector slider had one, each
 * hand-rolled with its own width and font size.
 */
export const InspectorSlider: React.FC<{
  value: number;
  onValueChange: (value: number, commitToUndoStack: boolean) => void;
  min?: number;
  max?: number;
  step?: number;
  title: string;
  /** Text shown to the right, e.g. "64%" or "1.2s". Omit for no readout. */
  display?: React.ReactNode;
  /**
   * A fixed gradient in place of the fill — for controls whose RANGE carries
   * meaning (blue-to-yellow temperature, green-to-magenta tint), so the track
   * says what the slider does. No fill on top: on a hue ramp the thumb position
   * is already the reading, and a fill only muddies the colour.
   */
  track?: string;
  className?: string;
}> = ({
  value,
  onValueChange,
  min = 0,
  max = 100,
  step = 1,
  title,
  display,
  track,
  className,
}) => {
  const percentage = sliderPercent(value, min, max);

  return (
    <div
      className={clsx(
        "flex w-full touch-none select-none items-center gap-2",
        INSPECTOR_FIELD_HEIGHT,
        className,
      )}
    >
      <SliderCore
        value={value}
        onValueChange={onValueChange}
        min={min}
        max={max}
        step={step}
        title={title}
        className="inspector-slider min-w-0 flex-1"
        style={{
          background:
            track ??
            `linear-gradient(to right, rgba(255,255,255,0.55) ${percentage}%, rgba(255,255,255,0.14) ${percentage}%)`,
        }}
      />
      {display != null && (
        <span className={clsx(INSPECTOR_VALUE, "w-[42px] shrink-0 text-right")}>
          {display}
        </span>
      )}
    </div>
  );
};
