import React, { useCallback, useState } from "react";
import { ChevronRight } from "lucide-react";
import { clsx } from "../../utils/clsx";

const STORAGE_PREFIX = "connie:inspector-group:";

/**
 * Open/closed survives reselecting and reloading. Without it, collapsing a
 * group you never use is undone the next time you click a clip — which is
 * exactly when you'd want it to stay out of the way.
 */
const usePersistedOpen = (id: string, defaultOpen: boolean) => {
  const [open, setOpen] = useState<boolean>(() => {
    if (typeof window === "undefined") return defaultOpen;
    try {
      const stored = window.localStorage.getItem(STORAGE_PREFIX + id);
      return stored == null ? defaultOpen : stored === "1";
    } catch {
      return defaultOpen;
    }
  });

  const toggle = useCallback(() => {
    setOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_PREFIX + id, next ? "1" : "0");
      } catch {
        // Private mode or storage full: the toggle still works for this session.
      }
      return next;
    });
  }, [id]);

  return [open, toggle] as const;
};

/**
 * A collapsible section. `id` must be stable and unique across inspectors
 * ("video.audio"), since it keys the remembered state.
 */
export const InspectorGroup: React.FC<{
  id: string;
  title: string;
  defaultOpen?: boolean;
  /** Controls in the header row, e.g. a reset button. Clicks don't toggle. */
  actions?: React.ReactNode;
  children: React.ReactNode;
}> = ({ id, title, defaultOpen = true, actions, children }) => {
  const [open, toggle] = usePersistedOpen(id, defaultOpen);

  return (
    <section className="border-b border-black/[0.06]">
      <div className="flex h-8 items-center gap-1 px-3">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          className="flex flex-1 items-center gap-1 text-left text-[11px] font-semibold text-ink hover:text-ink"
        >
          <ChevronRight
            className={clsx(
              "size-3 text-ink-3 transition-transform duration-150",
              open && "rotate-90",
            )}
          />
          {title}
        </button>
        {actions}
      </div>
      {open && <div className="px-3 pb-3">{children}</div>}
    </section>
  );
};

/**
 * Rarely-touched properties, folded away inside a group. Closed by default —
 * the point is that fades and playback rate stop costing a screen of scroll
 * for the 95% of edits that never touch them.
 */
export const InspectorAdvanced: React.FC<{
  id: string;
  label?: string;
  children: React.ReactNode;
}> = ({ id, label = "Advanced", children }) => {
  const [open, toggle] = usePersistedOpen(`${id}.advanced`, false);

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex items-center gap-1 text-[11px] text-ink-3 hover:text-ink-2"
      >
        <ChevronRight
          className={clsx(
            "size-3 transition-transform duration-150",
            open && "rotate-90",
          )}
        />
        {label}
      </button>
      {open && <div className="mt-2">{children}</div>}
    </div>
  );
};
