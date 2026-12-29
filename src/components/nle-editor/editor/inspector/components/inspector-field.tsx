import React from "react";
import { clsx } from "../../utils/clsx";
import { INSPECTOR_LABEL, INSPECTOR_LABEL_WIDTH } from "./inspector-tokens";

/**
 * One property, one line: label on the left, control filling the rest.
 *
 * Replaces the stacked `InspectorSubLabel` + control pattern, which spent a
 * whole line on every label. `align="start"` is for controls taller than one
 * row (a pair of inputs that wraps, a multi-line picker) so the label sits on
 * the first line rather than floating in the middle.
 */
export const InspectorField: React.FC<{
  label: React.ReactNode;
  children: React.ReactNode;
  align?: "center" | "start";
  className?: string;
}> = ({ label, children, align = "center", className }) => {
  return (
    <div
      className={clsx(
        "grid gap-x-2",
        align === "center" ? "items-center" : "items-start",
        className,
      )}
      style={{ gridTemplateColumns: `${INSPECTOR_LABEL_WIDTH} minmax(0, 1fr)` }}
    >
      <div
        className={clsx(
          INSPECTOR_LABEL,
          "truncate",
          align === "start" && "pt-[5px]",
        )}
      >
        {label}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
};

/** Vertical rhythm between rows inside a group. */
export const InspectorFields: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  return <div className="flex flex-col gap-1.5">{children}</div>;
};
