// The inspector's density, in one place. Modelled on Elevate: an 11px scale,
// compact fields, and label-left rows so a property costs one line, not two.
// Class strings rather than CSS variables so they stay greppable next to the
// markup that uses them.

/** Row label — the left column of an InspectorField. */
export const INSPECTOR_LABEL = "text-[11px] leading-4 text-ink-2";

/** Numbers and short readouts on the right of a row. */
export const INSPECTOR_VALUE =
  "text-[11px] leading-4 tabular-nums text-ink";

/** Height shared by every field-like control so rows line up. */
export const INSPECTOR_FIELD_HEIGHT = "h-[26px]";

/** Width of the label column. Fits "Playback rate" at 11px. */
export const INSPECTOR_LABEL_WIDTH = "76px";
