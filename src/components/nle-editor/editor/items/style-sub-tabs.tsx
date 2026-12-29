"use client";

// Presets vs. what you've saved — the same split everywhere a style gets
// picked: the editor's captions and text panels, and the Brand Guide's Captions
// and Text elements sections.
//
// Scope, deliberately split three ways:
//   - This component is presentation. Order and labels are hardcoded because
//     there is one right answer; making them props is how the four surfaces
//     drifted apart in the first place.
//   - useStyleSource owns the default-and-fallback rule, so "Saved leads unless
//     you have none" is written once instead of three subtly different ways.
//   - The host decides whether to offer the toggle at all, and what each side
//     renders. Those genuinely differ: the text panel hides the toggle with
//     nothing saved, the captions panel shows an empty state that tells you how
//     to save one.
import React, { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

export type StyleTab = "presets" | "saved";

/**
 * Saved leads — a saved style is one click to a look you already trust — and it
 * is the default. An org with nothing saved would land on an empty grid, so the
 * first load that comes back empty falls back to Presets.
 *
 * @param savedCount styles the org has saved, or null while still loading.
 */
export function useStyleSource(savedCount: number | null): {
  value: StyleTab;
  setValue: (v: StyleTab) => void;
} {
  const [value, setValueRaw] = useState<StyleTab>("saved");
  // Latches on the first manual pick. Without it the fallback below re-fires on
  // every savedCount change and yanks the tab out from under the user.
  const pickedRef = useRef(false);

  useEffect(() => {
    if (pickedRef.current) return;
    // null = still loading. Only fall back once we actually know it's empty.
    if (savedCount === 0) setValueRaw("presets");
  }, [savedCount]);

  return {
    value,
    setValue: (v) => {
      pickedRef.current = true;
      setValueRaw(v);
    },
  };
}

export const StyleSubTabs: React.FC<{
  value: StyleTab;
  onChange: (v: StyleTab) => void;
  /** Shown as "Saved (n)". Omit where the count isn't worth the space. */
  savedCount?: number;
  /** Right-aligned slot — e.g. the Brand Guide's "New style" button. */
  action?: React.ReactNode;
  className?: string;
}> = ({ value, onChange, savedCount, action, className }) => (
  <div className={cn("flex items-center gap-3", className)}>
    <div className="inline-flex rounded-[var(--editor-control-radius)] bg-editor-control p-0.5">
      {(["saved", "presets"] as const).map((v) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          className={cn(
            "h-7 rounded-[3px] px-2.5 text-[12px] font-medium transition-colors",
            value === v
              ? "bg-black/10 text-ink"
              : "text-ink-2 hover:text-ink",
          )}
        >
          {v === "presets"
            ? "Presets"
            : savedCount === undefined
              ? "Saved"
              : `Saved (${savedCount})`}
        </button>
      ))}
    </div>
    {action && <div className="ml-auto">{action}</div>}
  </div>
);
