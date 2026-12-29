import type { BodyMode } from "./templates/shared/caption-types";
import type { AnimationType } from "./templates/shared/caption-animations";

/**
 * The single source of truth for the "basic" caption look — the style +
 * layout fields that flow from the composer, through the preview config and
 * the canvas overlay, to the render. Everything that describes HOW a basic
 * caption looks lives here; genuinely preview-only concerns (template id,
 * scrub progress, composition size, bounds outline) stay on the config/overlay
 * types that compose this in.
 *
 * Names + encodings are render/item-aligned (the persistence + render layer is
 * the canonical dialect): opacities are 0–1, the highlight box is a boolean +
 * colors. The composer's UI-ergonomic shape (baseColor/emphasisColor, 0–100
 * opacities, the 3-state highlightModality) is bridged to this in exactly one
 * place — see composerToStyle in the captions panel.
 *
 * IMPORTANT: preview and render must not drift. Consumers spread this type
 * rather than enumerating fields, so a field added here reaches every consumer
 * automatically instead of being silently dropped from the preview.
 */
export type CaptionBasicStyle = {
  // Layout / behavior
  bodyMode?: BodyMode;
  animationType?: AnimationType;
  /** Horizontal position 0–100, default 50 (centered) */
  positionX?: number;
  /** Vertical position 0–100, default 50 (centered) */
  positionY?: number;
  /** Scale multiplier 50–200, default 100 (percent) */
  scale?: number;
  /** Forced letter casing: none / uppercase / capitalize (Title Case) */
  textCase?: "none" | "uppercase" | "capitalize" | "lowercase";
  /** Strip trailing periods & commas from displayed words (clean short-form) */
  stripPunctuation?: boolean;
  /** Max characters per line (8–40); pages hold 1 line (Single Line) or 2. Omit = 20 */
  maxCharsPerLine?: number;
  /** Lines per page (1–4) for multi-line formats. Omit = 2 */
  linesPerPage?: number;

  // Font
  fontFamily?: string;
  /** Font weight (e.g. "600") */
  fontWeight?: string;

  // Colors
  /** Inactive word color */
  color?: string;
  /** Active word color */
  highlightColor?: string;
  /** Whether the active word uses a background box */
  highlightBackgroundEnabled?: boolean;
  /** Highlight background box color */
  highlightBackgroundColor?: string;

  // Spacing
  /** Extra letter spacing (px) */
  letterSpacing?: number;
  /** Line-height multiplier */
  lineHeight?: number;

  // Stroke (base + per-emphasis override)
  /** Text stroke width (px); 0 = off */
  strokeWidth?: number;
  /** Text stroke color */
  strokeColor?: string;
  /** Emphasis (active) word's own stroke width. Omit = inherit base stroke. */
  emphasisStrokeWidth?: number;
  /** Emphasis (active) word's own stroke color. Omit = inherit strokeColor. */
  emphasisStrokeColor?: string;
  /** Emphasis (active) word's own shadow preset. Omit = inherit base shadow. */
  emphasisShadowMode?: "none" | "soft" | "hard";

  // Highlight box geometry
  /** Highlight-box corner radius (px). Omit = built-in default. */
  highlightCornerRadius?: number;
  /** Highlight-box padding (px). Omit = built-in default. */
  highlightPadding?: number;

  // Shadow (granular, 0–1 opacity) + legacy preset
  shadowColor?: string;
  /** Granular shadow opacity (0–1) */
  shadowOpacity?: number;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  /** Shadow preset (styled/legacy path): none, soft, or hard */
  shadowMode?: "none" | "soft" | "hard";

  // Container background (box behind the whole text block)
  containerBackgroundColor?: string;
  /** Container background opacity (0–1) */
  containerBackgroundOpacity?: number;
  backgroundCornerRadius?: number;
  backgroundPadding?: number;
};
