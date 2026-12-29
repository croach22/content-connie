import { BaseItem, CanHaveRotation } from "../shared";
import type {
  AnimationType,
  EasingCurve,
} from "../captions/templates/shared/caption-animations";

export type TextAlign = "left" | "center" | "right";
export type TextDirection = "ltr" | "rtl";

export type FontStyle = {
  variant: string;
  weight: string;
};

/** A name card's extras: the bar beside it, the second line's size and colour, letters that scramble then lock. */
export type TextCard = {
  bar: string;
  barPx?: number;
  subColor: string;
  subPx: number;
  scramble: boolean;
};

export type TextItem = BaseItem &
  CanHaveRotation & {
    type: "text";
    /** 'auto' = placed around the face and re-placed after a reframe; 'manual' = a user moved it. */
    placement?: "auto" | "manual";
    text: string;
    /** Set: drawn as a name card (NameCard) instead of plain text. */
    card?: TextCard;
    color: string;
    backgroundColor: string;
    backgroundOpacity: number;
    shadowColor: string;
    shadowOpacity: number;
    shadowBlur: number;
    shadowOffsetX: number;
    shadowOffsetY: number;
    align: TextAlign;
    fontFamily: string;
    fontStyle: FontStyle;
    fontSize: number;
    lineHeight: number;
    letterSpacing: number;
    resizeOnEdit: boolean;
    direction: TextDirection;
    strokeWidth: number;
    strokeColor: string;
    fadeInDurationInSeconds: number;
    fadeOutDurationInSeconds: number;
    animationType?: AnimationType;
    animationDuration?: number;
    animationEasing?: EasingCurve;
    textTransform?: "uppercase" | "none";
    widthFitting?: boolean;
    // Fill-container styling (optional; default 0 = no rounding / no padding).
    // When a background fill is present, the single shadow renders on the box.
    borderRadius?: number;
    padding?: number;
    // Autofit constraints (optional). These travel on the item so re-fit on
    // text edit / edge-resize needs no frame context. `maxWidth` is the wrap
    // box in px; `minFontSize` is the shrink floor in px.
    maxWidth?: number;
    maxLines?: number;
    minFontSize?: number;
    // Autofit ceiling: the size to grow back toward when text shortens. Set at
    // preset drop so re-fit on edit can both shrink AND recover the original
    // size. Falls back to the current `fontSize` when unset (legacy items).
    baseFontSize?: number;
  };
