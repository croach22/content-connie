// The five stages a clip moves through, and the chip that names one. The stage keys are shared with
// the server's home aggregate, so renaming one here needs the same change there.
import React from "react";

export type Stage = "editing" | "in_review" | "changes_requested" | "approved" | "delivered";
export const STAGES: Stage[] = ["editing", "in_review", "changes_requested", "approved", "delivered"];
export const STAGE_LABEL: Record<Stage, string> = { editing: "Editing", in_review: "In review", changes_requested: "Changes requested", approved: "Approved", delivered: "Delivered" };
export const STAGE_TONE: Record<Stage, { text: string; dot: string; box: string }> = {
  editing: { text: "text-ink-2", dot: "bg-neutral-500", box: "border-app-hairline-strong" },
  in_review: { text: "text-app-accent", dot: "bg-app-accent", box: "border-app-accent/30 bg-app-accent/10" },
  changes_requested: { text: "text-amber-300", dot: "bg-amber-400", box: "border-amber-400/30 bg-amber-400/10" },
  approved: { text: "text-emerald-300", dot: "bg-emerald-400", box: "border-emerald-400/30 bg-emerald-400/10" },
  delivered: { text: "text-ink", dot: "bg-neutral-100", box: "border-app-hairline-strong bg-black/[0.06]" },
};

export const StatusChip: React.FC<{ stage: Stage; label?: string; className?: string }> = ({ stage, label, className = "" }) => {
  const tone = STAGE_TONE[stage];
  return (
    <span className={`inline-flex h-5 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-app border px-1.5 text-[11px] font-medium ${tone.box} ${tone.text} ${className}`}>
      <span className={`size-1.5 rounded-full ${tone.dot}`} />
      {label ?? STAGE_LABEL[stage]}
    </span>
  );
};
