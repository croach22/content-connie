import { BaseItem, CanHaveRotation } from "../shared";
import { FontStyle, TextAlign, TextDirection } from "../text/text-item-type";
import type { BodyMode, CaptionMode } from "./templates/shared/caption-types";
import type {
  AnimationType,
  EasingCurve,
} from "./templates/shared/caption-animations";
import type { CaptionTemplate as ManifestCaptionTemplate } from "./templates/manifest";
import type { FlowCaption } from "./templates/flow/flow-page";

export type CaptionTemplate = ManifestCaptionTemplate;

export type CaptionsItem = BaseItem &
  CanHaveRotation & {
    type: "captions";
    /** 'auto' = placed around the face and re-placed after a reframe; 'manual' = a user moved it. */
    placement?: "auto" | "manual";
    assetId: string;
    template?: CaptionTemplate;
    captionMode?: CaptionMode;
    bodyMode?: BodyMode;
    overlayEnabled?: boolean;
    overlaySolidId?: string;
    fontFamily: string;
    fontStyle: FontStyle;
    lineHeight: number;
    letterSpacing: number;
    fontSize: number;
    align: TextAlign;
    color: string;
    backgroundColor: string;
    backgroundOpacity: number;
    highlightColor: string;
    highlightBackgroundColor: string;
    highlightBackgroundEnabled: boolean;
    strokeWidth: number;
    strokeColor: string;
    shadowColor: string;
    shadowOpacity: number;
    shadowBlur: number;
    shadowOffsetX: number;
    shadowOffsetY: number;
    direction: TextDirection;
    pageDurationInMilliseconds: number;
    captionStartInSeconds: number;
    maxLines: number;
    fadeInDurationInSeconds: number;
    fadeOutDurationInSeconds: number;
    animationType?: AnimationType;
    animationDuration?: number;
    animationEasing?: EasingCurve;
    animationStagger?: number;
    textTransform?: "uppercase" | "none" | "capitalize" | "lowercase";
    captionScale?: number;
    // Body font size in px the page renders at (before captionScale). Set on new
    // BasicBody pages; absent = the legacy frame-derived size × captionScale.
    fontPx?: number;
    // Wrap width in px at scaleBaseWidth, replacing the font-scaled default wrap (trend
    // pages). Absent = legacy wrap.
    wrapWidthPx?: number;
    // Render the tokens as one page instead of re-paginating (trend caption pages).
    keepPages?: boolean;
    // Whether punctuation was stripped from the displayed words at generation.
    // Persisted so the composer's Punctuation toggle can reflect the caption on
    // hydrate (the strip itself is baked into the token text).
    stripPunctuation?: boolean;
    // The item's tokens are exactly one on-screen page: the renderer shows them
    // as-is instead of re-paginating. Unset on pages saved before it existed,
    // which keep the render-time pagination.
    exactPage?: boolean;
    // Pages were cut to lines of at most this many characters (1 line in
    // Single Line, 2 otherwise); the renderer wraps exactPage items to match.
    // Unset = word-based pagination.
    maxCharsPerLine?: number;
    // Lines per page when pages were cut by maxCharsPerLine (Single Line is
    // always 1). Unset = 2.
    linesPerPage?: number;
    // Manual line breaks on an exactPage page: word positions where a new line
    // starts ([] = one line). Unset = automatic lines.
    lineBreaks?: number[];
    // --- Per-target advanced (Custom/Basic template). All optional; when unset
    // the emphasis word inherits the base stroke/shadow above, and the box uses
    // its built-in defaults — so existing captions are unaffected. ---
    /** Emphasis word's own stroke width (px). Undefined = inherit strokeWidth. */
    emphasisStrokeWidth?: number;
    /** Emphasis word's own stroke color. Undefined = inherit strokeColor. */
    emphasisStrokeColor?: string;
    /** Emphasis word's own shadow preset. Undefined = inherit the base shadow. */
    emphasisShadowMode?: "none" | "soft" | "hard";
    /** Highlight-box corner radius (px) for "box the word" mode. */
    highlightCornerRadius?: number;
    /** Highlight-box padding (px) for "box the word" mode. */
    highlightPadding?: number;
    // Container background: a filled box behind the WHOLE caption text block
    // (uses backgroundColor + backgroundOpacity above). These control its shape.
    /** Container-background corner radius (px). */
    backgroundCornerRadius?: number;
    /** Container-background padding (px) around the text block. */
    backgroundPadding?: number;
    /** Words already said keep highlightColor (not only the current one); the rest show in color. */
    highlightSpoken?: boolean;
    /** Set: the page is drawn by the flow captions (word by word, accent words, a big punchline block), not BasicBody. */
    flow?: FlowCaption;
  };
