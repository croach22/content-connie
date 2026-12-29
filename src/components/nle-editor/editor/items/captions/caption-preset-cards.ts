// Preset browse-cards, shared by the Captions panel and the Brand
// Guide Presets tab. Lives next to the manifest so a newly-added preset shows
// up in both surfaces at once — the two galleries can style themselves
// differently, but they can never disagree about which presets exist or how
// one previews.
import type { PreviewConfig } from "@/components/nle-editor/editor/canvas/caption-preview-card";

import {
  composerToStyle,
  presetToState,
  DEFAULT_STATE,
  type ComposerState,
} from "./caption-composer-style";
import {
  CAPTION_PRESETS,
  PRESET_CATEGORY,
  type CaptionPreset,
  type CaptionCategory,
} from "./caption-preset-manifest";

// Composer state → preview config. Shared by the phone preview, the browse
// cards and the canvas, so all three render a style the same way.
export function buildPreviewConfig(
  s: ComposerState,
  opts?: { showContainerBounds?: boolean },
): PreviewConfig {
  return {
    ...composerToStyle(s),
    template: "default",
    captionMode: "body",
    overlayEnabled: false,
    showContainerBounds: opts?.showContainerBounds,
  };
}

// Grid order for the "All" view: group by vibe so browsing reads top-to-bottom
// Minimal → Handwritten. The filter chips share the same order.
export const VIBE_ORDER: Record<string, number> = {
  minimal: 0,
  bold: 1,
  fun: 2,
  elegant: 3,
  retro: 4,
  handwritten: 5,
};

export type CaptionPresetCard = {
  preset: CaptionPreset;
  category: CaptionCategory;
  /** The preset in its OWN default layout, centred — what the card shows. */
  cardCfg: PreviewConfig;
  /** Same look at its real position — drives the hover-scrub animation. */
  scrubCfg: PreviewConfig;
};

export const CAPTION_PRESET_CARDS: CaptionPresetCard[] = CAPTION_PRESETS.map(
  (p) => {
    const state = { ...DEFAULT_STATE, ...presetToState(p) };
    return {
      preset: p,
      category: PRESET_CATEGORY[p.id] ?? "minimal",
      cardCfg: buildPreviewConfig({ ...state, positionY: 50 }),
      scrubCfg: buildPreviewConfig(state),
    };
  },
).sort(
  (a, b) => (VIBE_ORDER[a.category] ?? 99) - (VIBE_ORDER[b.category] ?? 99),
);
