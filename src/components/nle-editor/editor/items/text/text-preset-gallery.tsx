"use client";

// Browse-and-pick grid for text presets. Same contract as
// CaptionPresetGallery: renders cards, emits events, performs no actions —
// so each host owns what "pick" means (seed the builder, apply to a timeline
// item, whatever comes later) without the gallery growing variant flags.
import React, { useEffect, useMemo, useState } from "react";

import { TextStylePreviewCard } from "@/components/nle-editor/editor/canvas/text-style-preview-card";
import { loadFontFromTextItem } from "@/components/nle-editor/editor/utils/text/load-font-from-text-item";

import {
  TEXT_CATEGORY_FILTERS,
  TEXT_PRESET_CARDS,
  type TextPresetCard,
} from "./text-preset-cards";
import {
  TEXT_PRESETS,
  type TextPreset,
  type TextPresetCategory,
} from "./text-preset-manifest";

export type TextPresetGalleryProps = {
  cards?: TextPresetCard[];
  selectedPresetId?: string | null;
  onSelect?: (preset: TextPreset, card: TextPresetCard) => void;
  /** Hover in/out. Hosts with a big preview pane use this to drive it; null on leave. */
  onHover?: (card: TextPresetCard | null) => void;
  disabled?: boolean;
  columns?: number;
  showFilters?: boolean;
  className?: string;
};

const toggleInSet = <T,>(set: Set<T>, value: T): Set<T> => {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
};

export const TextPresetGallery: React.FC<TextPresetGalleryProps> = ({
  cards = TEXT_PRESET_CARDS,
  selectedPresetId,
  onSelect,
  onHover,
  disabled,
  columns = 3,
  showFilters = true,
  className,
}) => {
  const [activeCategories, setActiveCategories] = useState<
    Set<TextPresetCategory>
  >(new Set());

  // Preload every line's font so cards render in the real typeface rather than
  // a fallback that misrepresents the preset.
  useEffect(() => {
    TEXT_PRESETS.forEach((p) =>
      p.lines.forEach((l) =>
        loadFontFromTextItem({
          fontFamily: l.fontFamily,
          fontVariant: "normal",
          fontWeight: String(l.fontStyle.weight),
          fontInfosDuringRendering: null,
        }),
      ),
    );
  }, []);

  const visible = useMemo(
    () =>
      cards.filter(
        ({ category }) =>
          activeCategories.size === 0 || activeCategories.has(category),
      ),
    [cards, activeCategories],
  );

  return (
    <div className={className}>
      {showFilters && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {TEXT_CATEGORY_FILTERS.map((f) => {
            const isActive =
              f.id === "all"
                ? activeCategories.size === 0
                : activeCategories.has(f.id);
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  if (f.id === "all") {
                    setActiveCategories(new Set());
                    return;
                  }
                  const id = f.id;
                  setActiveCategories((s) => toggleInSet(s, id));
                }}
                className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  isActive
                    ? "bg-app-primary text-white"
                    : "bg-black/[0.06] text-ink-3 hover:bg-black/[0.12] hover:text-ink-2"
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      )}

      {visible.length === 0 ? (
        <p className="py-10 text-center text-[13px] text-ink-3">
          No presets in that category.
        </p>
      ) : (
        <div
          className="grid gap-3"
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        >
          {visible.map((card) => (
            <button
              key={card.preset.id}
              type="button"
              disabled={disabled}
              onClick={() => onSelect?.(card.preset, card)}
              onMouseEnter={() => onHover?.(card)}
              onMouseLeave={() => onHover?.(null)}
              className={`group flex flex-col gap-1.5 text-left transition-opacity ${
                disabled ? "cursor-not-allowed opacity-40" : "cursor-pointer"
              } ${selectedPresetId === card.preset.id ? "opacity-100" : ""}`}
            >
              <div
                className={
                  selectedPresetId === card.preset.id
                    ? "rounded-xl ring-2 ring-blue-500"
                    : "rounded-xl ring-0"
                }
              >
                <TextStylePreviewCard lines={card.previewLines} />
              </div>
              <div className="flex items-baseline gap-1.5 px-0.5">
                <span className="text-[11px] font-semibold text-ink">
                  {card.preset.name}
                </span>
                <span className="text-[9px] text-ink-3">
                  {card.preset.role}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
