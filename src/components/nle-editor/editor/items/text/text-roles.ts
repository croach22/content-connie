// Text-card roles — the "box" a preset inherits. Everything is frame-relative
// (% of frame height / width) so a preset applies correctly across 9:16, 1:1,
// 4:5, 16:9 and any resolution. Numbers are starting defaults from the preset
// spec; tune against real footage.

export type TextRole =
  | "header"
  | "bigImpact"
  | "kicker"
  | "sub"
  | "lowerThird"
  | "cta";

export type RoleConfig = {
  /** Base font size as a fraction of frame height (0–1). */
  baseSizeH: number;
  /** Shrink floor as a fraction of frame height (0–1). */
  floorH: number;
  /** Wrap width as a fraction of frame width (0–1). */
  maxWidthW: number;
  /** Target maximum line count before shrinking. */
  maxLines: number;
  /** Horizontal anchor. */
  anchor: "center" | "left";
  /** Default vertical center as a fraction of frame height (0–1). */
  yCenter: number;
};

export const TEXT_ROLES: Record<TextRole, RoleConfig> = {
  header: {
    baseSizeH: 0.065,
    floorH: 0.04,
    maxWidthW: 0.8,
    maxLines: 3,
    anchor: "center",
    yCenter: 0.42,
  },
  bigImpact: {
    baseSizeH: 0.09,
    floorH: 0.055,
    maxWidthW: 0.8,
    maxLines: 3,
    anchor: "center",
    yCenter: 0.42,
  },
  kicker: {
    baseSizeH: 0.026,
    floorH: 0.022,
    maxWidthW: 0.7,
    maxLines: 1,
    anchor: "center",
    yCenter: 0.36,
  },
  sub: {
    baseSizeH: 0.032,
    floorH: 0.026,
    maxWidthW: 0.7,
    maxLines: 2,
    anchor: "center",
    yCenter: 0.5,
  },
  lowerThird: {
    baseSizeH: 0.034,
    floorH: 0.026,
    maxWidthW: 0.6,
    maxLines: 2,
    anchor: "left",
    yCenter: 0.84,
  },
  cta: {
    baseSizeH: 0.045,
    floorH: 0.032,
    maxWidthW: 0.7,
    maxLines: 2,
    anchor: "center",
    yCenter: 0.86,
  },
};

export const DEFAULT_TEXT_ROLE: TextRole = "header";
