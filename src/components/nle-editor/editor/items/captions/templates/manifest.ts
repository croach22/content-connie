import type { AnimationType, EasingCurve } from "./shared/caption-animations";
import type { BodyMode, CaptionMode } from "./shared/caption-types";

// Single source of truth for caption templates. Render code, picker UI and the
// file parser read from this manifest. The `gen:templates` script serializes it
// to `src/generated/templates.json` for the agent.
//
// Styled templates (editorial/headline/poster/split/collage/claire-explains)
// were removed — only the unstyled "default" (basic) caption remains, so there
// are no palettes and the manifest is a single entry.

export type CaptionAnimationDefaults = {
  type: AnimationType;
  duration: number;
  easing: EasingCurve;
  stagger: number;
};

export type CaptionPaletteEntry = {
  id: string;
  templateId: string;
  name: string;
  colors: string[];
};

export type CaptionTemplateEntry = {
  id: string;
  name: string;
  description: string;
  supportedCaptionModes: CaptionMode[];
  supportedBodyModes: BodyMode[];
  supportsOverlay: boolean;
  supportsClaireOverlay: boolean;
  isFullFrameEmphasis: boolean;
  defaultOverlayEnabled: boolean;
  fonts: string[];
  overlayBgIndex: number | null;
  defaultPaletteId: string | null;
  availablePaletteIds: string[];
  defaultAnimation: CaptionAnimationDefaults;
};

const SHARED_DEFAULT_ANIMATION: CaptionAnimationDefaults = {
  type: "fade",
  duration: 250,
  easing: "ease-out",
  stagger: 80,
};

const TEMPLATE_IDS = ["default"] as const;
export type CaptionTemplate = (typeof TEMPLATE_IDS)[number];

const allBodyModes = (): BodyMode[] => [
  "word",
  "line",
  "line-word",
  "single-line",
  "page",
];
const bodyOnlyCaptionModes = (): CaptionMode[] => ["body"];

// No styled templates remain → no palettes. Basic captions take their colors
// straight from the composer.
export const PALETTE_MANIFEST: CaptionPaletteEntry[] = [];

export const TEMPLATE_MANIFEST: readonly CaptionTemplateEntry[] = [
  {
    id: "default",
    name: "Default",
    description:
      "Unstyled captions — colors, fonts, spacing, and animation come straight from the composer. Falls back to gold (#FFD700) for highlights when colorPaletteId is absent. Has no palette manifest; pass color/highlightColor explicitly if you don't want defaults.",
    supportedCaptionModes: bodyOnlyCaptionModes(),
    supportedBodyModes: allBodyModes(),
    supportsOverlay: false,
    supportsClaireOverlay: false,
    isFullFrameEmphasis: false,
    defaultOverlayEnabled: false,
    fonts: [],
    overlayBgIndex: null,
    defaultPaletteId: null,
    availablePaletteIds: [],
    defaultAnimation: SHARED_DEFAULT_ANIMATION,
  },
];

const TEMPLATE_BY_ID: Record<string, CaptionTemplateEntry> = Object.fromEntries(
  TEMPLATE_MANIFEST.map((t) => [t.id, t]),
);

// Runtime assertion: every CaptionTemplate id in TEMPLATE_IDS has a manifest
// entry. Catches drift between the literal-union source of truth and the
// data definitions on first import.
for (const id of TEMPLATE_IDS) {
  if (!(id in TEMPLATE_BY_ID)) {
    throw new Error(
      `TEMPLATE_MANIFEST is missing entry for template id "${id}"`,
    );
  }
}

const PALETTE_BY_ID: Record<string, CaptionPaletteEntry> = Object.fromEntries(
  PALETTE_MANIFEST.map((p) => [p.id, p]),
);

export function getTemplateEntry(
  id: CaptionTemplate | string | undefined,
): CaptionTemplateEntry | null {
  if (!id) return null;
  return TEMPLATE_BY_ID[id] ?? null;
}

export function getPaletteEntry(id: string): CaptionPaletteEntry | null {
  return PALETTE_BY_ID[id] ?? null;
}

export function listTemplates(): readonly CaptionTemplateEntry[] {
  return TEMPLATE_MANIFEST;
}

export function listPalettesForTemplate(
  templateId: CaptionTemplate | string,
): CaptionPaletteEntry[] {
  const entry = TEMPLATE_BY_ID[templateId];
  if (!entry) return [];
  return entry.availablePaletteIds
    .map((pid) => PALETTE_BY_ID[pid])
    .filter((p): p is CaptionPaletteEntry => p != null);
}
