// The version mark on a clip: "V3" for a shared version, amber for a draft the client can't see.
// `stack` is how many versions sit under it.
import { Layers } from "lucide-react";
import React from "react";

export const VersionBadge: React.FC<{ label: string; draft?: boolean; stack?: number; className?: string }> = ({ label, draft, stack, className = "" }) => (
  <span
    className={`inline-flex h-[18px] shrink-0 items-center gap-1 rounded-[3px] px-1.5 text-[10.5px] font-bold leading-none ${draft ? "bg-amber-400 text-black" : "bg-black/70 text-white"} ${className}`}
    title={stack && stack > 1 ? `${stack} versions` : undefined}
  >
    {label}
    {stack && stack > 1 ? (
      <span className="inline-flex items-center gap-0.5 font-medium opacity-70">
        <Layers className="size-2.5" />
        {stack}
      </span>
    ) : null}
  </span>
);
