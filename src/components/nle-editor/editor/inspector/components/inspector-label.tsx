import React from "react";

const InspectorLabelForwardRef: React.ForwardRefRenderFunction<
  HTMLDivElement,
  React.HTMLProps<HTMLDivElement>
> = (props, ref) => {
  return (
    <div
      ref={ref}
      className="mb-2 text-[11px] font-semibold text-ink"
      {...props}
    ></div>
  );
};

export const InspectorLabel = React.forwardRef(InspectorLabelForwardRef);

const InspectorSubLabelForwardRef: React.ForwardRefRenderFunction<
  HTMLDivElement,
  React.HTMLProps<HTMLDivElement>
> = (props, ref) => {
  return (
    <div
      ref={ref}
      className="mt-2 mb-1 text-[11px] text-ink-2"
      {...props}
    ></div>
  );
};

export const InspectorSubLabel = React.forwardRef(InspectorSubLabelForwardRef);
