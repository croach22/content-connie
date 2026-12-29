import React, { useCallback, useState } from "react";
import { clsx } from "../../utils/clsx";

const STORAGE_PREFIX = "connie:inspector-tab:";

export interface InspectorTab {
  id: string;
  label: string;
  /**
   * Something on this tab is set away from its default. Without it a muted clip
   * is invisible from the Video tab — exactly the kind of thing that ships by
   * accident.
   */
  dot?: boolean;
}

/**
 * Tabs split an item by what it is MADE of (a video's picture vs its sound);
 * groups inside a tab split by what you DO to it.
 *
 * The active tab is remembered per `scope` (the item type), not per item: in
 * the middle of an audio pass, clicking the next clip should keep you on Audio.
 * One tab means no bar — an empty strip on an audio item is noise.
 */
export const InspectorTabs: React.FC<{
  scope: string;
  tabs: InspectorTab[];
  children: (activeTab: string) => React.ReactNode;
}> = ({ scope, tabs, children }) => {
  const [stored, setStored] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return window.localStorage.getItem(STORAGE_PREFIX + scope);
    } catch {
      return null;
    }
  });

  const select = useCallback(
    (id: string) => {
      setStored(id);
      try {
        window.localStorage.setItem(STORAGE_PREFIX + scope, id);
      } catch {
        // Storage unavailable: the choice still holds for this session.
      }
    },
    [scope],
  );

  // A remembered tab can disappear (a clip with no audio track), so fall back
  // to the first rather than rendering nothing.
  const active = tabs.some((t) => t.id === stored) ? stored! : tabs[0].id;

  if (tabs.length <= 1) return <>{children(active)}</>;

  return (
    <>
      <div
        role="tablist"
        className="sticky top-0 z-10 flex h-10 items-stretch gap-4 border-b border-black/[0.06] bg-editor-starter-panel pl-3 pr-9"
      >
        {tabs.map((tab) => {
          const selected = tab.id === active;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => select(tab.id)}
              className={clsx(
                "relative flex items-center gap-1 text-[13px] font-medium transition-colors",
                selected
                  ? "text-ink"
                  : "text-ink-3 hover:text-ink-2",
              )}
            >
              {tab.label}
              {tab.dot && !selected && (
                <span
                  aria-label="has changes"
                  className="size-1.5 rounded-full bg-editor-starter-accent"
                />
              )}
              {selected && (
                <span className="absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-ink" />
              )}
            </button>
          );
        })}
      </div>
      {children(active)}
    </>
  );
};
