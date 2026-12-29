"use client";

// Browse-and-pick grid for caption presets. Deliberately presentational: it
// renders cards and EMITS events, it never performs an action. The editor
// panel's "Generate captions" / apply-to-timeline and the Brand Guide's
// save-as-brand-style both live in their hosts, as siblings of this component —
// so either surface can grow buttons the other doesn't want without touching
// the gallery.
import React, { useEffect, useMemo, useState } from "react";

import { PreviewCard } from "@/components/nle-editor/editor/canvas/caption-preview-card";
import { loadFontFromTextItem } from "@/components/nle-editor/editor/utils/text/load-font-from-text-item";

import {
  CAPTION_PRESET_CARDS,
  type CaptionPresetCard,
} from "./caption-preset-cards";
import {
  CAPTION_PRESETS,
  CATEGORY_FILTERS,
  type CaptionPreset,
  type CaptionCategory,
} from "./caption-preset-manifest";

export type CaptionPresetGalleryProps = {
  /** Defaults to the full manifest; pass a subset to scope the grid. */
  cards?: CaptionPresetCard[];
  /** Ringed card. Hosts track "applied" vs "seeded" differently, so it's a prop. */
  selectedPresetId?: string | null;
  onSelect?: (preset: CaptionPreset, card: CaptionPresetCard) => void;
  /**
   * Hover-scrub. The editor pushes this into the player overlay; the Brand
   * Guide previews locally. The gallery itself stays ignorant of both.
   */
  onScrub?: (card: CaptionPresetCard, progress: number) => void;
  onLeave?: () => void;
  disabled?: boolean;
  /** Card aspect. The editor's sidebar wants a wide strip; wider surfaces want taller. */
  aspect?: string;
  columns?: number;
  /** Fit as many columns of at least this width (px) as the host allows; overrides `columns`. */
  minCardWidth?: number;
  hideLabel?: boolean;
  showFilters?: boolean;
  className?: string;
};

const toggleInSet = <T,>(set: Set<T>, value: T): Set<T> => {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
};

export const CaptionPresetGallery: React.FC<CaptionPresetGalleryProps> = ({
  cards = CAPTION_PRESET_CARDS,
  selectedPresetId,
  onSelect,
  onScrub,
  onLeave,
  disabled,
  aspect = "16 / 3",
  columns = 4,
  minCardWidth,
  hideLabel = true,
  showFilters = true,
  className,
}) => {
  // Filter state is presentation, not host state — the gallery owns it.
  const [activeCategories, setActiveCategories] = useState<
    Set<CaptionCategory>
  >(new Set());

  // Preload each preset's font AT ITS WEIGHT so cards render at the real weight
  // instead of a browser faux-bold. Lives here so every host of the grid gets it.
  useEffect(() => {
    CAPTION_PRESETS.forEach((p) =>
      loadFontFromTextItem({
        fontFamily: p.fontFamily,
        fontVariant: "normal",
        fontWeight: String(p.weight),
        fontInfosDuringRendering: null,
      }),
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
        <div className="mb-2 flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {CATEGORY_FILTERS.map((f) => {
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
                  // Capture after the guard so the closure keeps the narrowed type.
                  const id = f.id;
                  setActiveCategories((s) => toggleInSet(s, id));
                }}
                className={`h-6 shrink-0 rounded-[var(--editor-control-radius)] px-2 text-[11px] font-medium transition-colors ${
                  isActive
                    ? "bg-black/15 text-ink"
                    : "text-ink-2 hover:bg-black/[0.06] hover:text-ink"
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      )}

      {visible.length === 0 ? (
        <p className="py-10 text-center text-[11px] text-ink-3">
          No presets in that category.
        </p>
      ) : (
        <div
          className="grid gap-2"
          style={{
            gridTemplateColumns: minCardWidth
              ? `repeat(auto-fill, minmax(${minCardWidth}px, 1fr))`
              : `repeat(${columns}, minmax(0, 1fr))`,
          }}
        >
          {visible.map((card) => (
            <PreviewCard
              key={card.preset.id}
              config={card.cardCfg}
              selected={selectedPresetId === card.preset.id}
              disabled={disabled}
              aspect={aspect}
              hideLabel={hideLabel}
              title={card.preset.name}
              subtitle={card.preset.category}
              onSelect={() => onSelect?.(card.preset, card)}
              onScrub={(prog) => onScrub?.(card, prog)}
              onLeave={onLeave}
            />
          ))}
        </div>
      )}
    </div>
  );
};
