import type { FontStyle } from "./text-item-type";

// Single source of truth for text presets. The Text panel renders
// from this, and `scripts/gen-templates.ts` serializes it into
// `src/generated/templates.json` so the agent can pick presets by id.
// Add a preset here → it shows up in the panel AND the agent catalog.

export type TextPresetCategory =
  | "clean"
  | "editorial"
  | "bold"
  | "fun"
  | "soft"
  | "trendy"
  | "utility";

// Structural job of a preset (distinct from the sizing `TextRole` in
// text-roles.ts, which drives the create-text autofit). This one is metadata
// for the panel Type filter and the agent catalog.
export type TextPresetRole =
  | "title"
  | "body"
  | "note"
  | "callout"
  | "lower-third"
  | "cta";

export type TextLinePreset = {
  placeholder: string;
  fontSize: number;
  fontFamily: string;
  fontStyle: FontStyle;
  color: string;
  align: "left" | "center" | "right";
  letterSpacing: number;
  lineHeight: number;
  strokeWidth: number;
  strokeColor: string;
  backgroundColor: string;
  backgroundOpacity: number;
  shadowColor: string;
  shadowOpacity: number;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  offsetY: number; // 0-1, relative vertical position within composition
  textTransform?: "uppercase";
  widthFitting?: boolean;
  borderRadius?: number; // fill-box corner radius (px, composition scale)
  padding?: number; // fill-box padding (px, composition scale)
  rotation?: number; // degrees, for hand-placed / tilted elements
  // Responsive sizing. "fit" (the default) auto-shrinks the line via `fitText`
  // so long text stays within `maxLines` instead of blowing up — `fontSize` is
  // the ceiling (short text) and it shrinks toward `minFontSize`. "fixed" holds
  // `fontSize` exactly and only wraps (for hero numbers, kickers, tags that are
  // bounded by design). Unset falls back to the preset role's defaults below.
  sizing?: "fit" | "fixed";
  maxLines?: number; // fit only; overrides the role default
  minFontSize?: number; // fit only; shrink floor in px (composition scale)
};

// Per-role responsive defaults for `fit` lines that don't specify their own.
// `maxLines` is the wrap ceiling before shrinking; `minFontRatio` sets the
// shrink floor as a fraction of the line's ceiling `fontSize`.
export const ROLE_FIT_DEFAULTS: Record<
  TextPresetRole,
  { maxLines: number; minFontRatio: number }
> = {
  title: { maxLines: 2, minFontRatio: 0.5 },
  body: { maxLines: 5, minFontRatio: 0.6 },
  note: { maxLines: 4, minFontRatio: 0.6 },
  callout: { maxLines: 3, minFontRatio: 0.55 },
  "lower-third": { maxLines: 2, minFontRatio: 0.6 },
  cta: { maxLines: 2, minFontRatio: 0.6 },
};

// Resolve a line's fit constraints against its preset role. Returns null for
// `fixed` lines (they never shrink). `fontSize` on the line is the ceiling.
export const resolveLineFit = (
  line: TextLinePreset,
  role: TextPresetRole,
): { maxLines: number; minFontSize: number } | null => {
  // `fixed` never shrinks; `widthFitting` lines own their own sizing (they
  // scale to fill the width), so the shrink-to-lines fit would fight them.
  if (line.sizing === "fixed" || line.widthFitting) return null;
  const d = ROLE_FIT_DEFAULTS[role];
  return {
    maxLines: line.maxLines ?? d.maxLines,
    minFontSize: line.minFontSize ?? Math.round(line.fontSize * d.minFontRatio),
  };
};

export type TextPreset = {
  /** Stable, kebab-case. Never changes — this is what the agent references. */
  id: string;
  name: string;
  category: TextPresetCategory;
  /** Structural job — powers the Type filter. */
  role: TextPresetRole;
  /** Agent-facing: when to use this preset. */
  description: string;
  lines: TextLinePreset[];
};

// Soft shadow default — pops on any footage.
const defaultLine: Omit<
  TextLinePreset,
  "placeholder" | "fontSize" | "fontFamily" | "fontStyle" | "offsetY"
> = {
  color: "#ffffff",
  align: "center",
  letterSpacing: 0,
  lineHeight: 1.2,
  strokeWidth: 0,
  strokeColor: "#000000",
  backgroundColor: "#000000",
  backgroundOpacity: 0,
  shadowColor: "#000000",
  shadowOpacity: 0.6,
  shadowBlur: 12,
  shadowOffsetX: 2,
  shadowOffsetY: 2,
};

export const TEXT_PRESETS: TextPreset[] = [
  {
    id: "title",
    name: "Title",
    category: "clean",
    role: "title",
    description:
      "A large centered title (bold sans). Clean, minimal, legible. Use as the main statement on straightforward or corporate content.",
    lines: [
      {
        ...defaultLine,
        placeholder: "Big Idea",
        fontSize: 80,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "700" },
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "title-subtitle",
    name: "Title + Subtitle",
    category: "clean",
    role: "title",
    description:
      "A bold title with a smaller subtitle beneath. Clean, minimal, structured. Use to state a headline plus a one-line qualifier.",
    lines: [
      {
        ...defaultLine,
        placeholder: "The System",
        fontSize: 80,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "700" },
        offsetY: 0.16,
      },
      {
        ...defaultLine,
        placeholder: "a 4-step framework",
        fontSize: 44,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "500" },
        color: "#cccccc",
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "body",
    name: "Body",
    category: "clean",
    role: "body",
    description:
      "A short line of body text. Clean, minimal, understated. Use for a supporting sentence, not a headline.",
    lines: [
      {
        ...defaultLine,
        placeholder: "A short line of body text",
        fontSize: 60,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "500" },
        offsetY: 0.5,
      },
    ],
  },
  {
    id: "outline-title",
    name: "Outline Title",
    category: "clean",
    role: "title",
    description:
      "A hollow outlined title (no fill). Clean, minimal, modern. Use for a title that stays legible over busy footage without a solid box.",
    lines: [
      {
        ...defaultLine,
        placeholder: "Big Idea",
        fontSize: 80,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "800" },
        strokeWidth: 4,
        strokeColor: "#000000",
        shadowOpacity: 0,
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "white-box",
    name: "White Box",
    category: "clean",
    role: "title",
    description:
      "A white box with dark text. Clean, minimal, high-contrast. Use for a readable title over any background.",
    lines: [
      {
        ...defaultLine,
        placeholder: "now booking",
        fontSize: 81,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "700" },
        color: "#111111",
        backgroundColor: "#ffffff",
        backgroundOpacity: 1,
        borderRadius: 14,
        padding: 34,
        shadowOpacity: 0.3,
        shadowBlur: 24,
        shadowOffsetX: 0,
        shadowOffsetY: 8,
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "black-box",
    name: "Black Box",
    category: "clean",
    role: "title",
    description:
      "A black box with white text. Clean, minimal, high-contrast. Use for a readable title over light or busy footage.",
    lines: [
      {
        ...defaultLine,
        placeholder: "big idea",
        fontSize: 81,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "700" },
        color: "#ffffff",
        backgroundColor: "#000000",
        backgroundOpacity: 1,
        borderRadius: 14,
        padding: 34,
        shadowOpacity: 0.35,
        shadowBlur: 24,
        shadowOffsetX: 0,
        shadowOffsetY: 8,
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "name-role",
    name: "Name + Role",
    category: "utility",
    role: "lower-third",
    description:
      "A lower-third name tag — a name with a role beneath it. Direct, functional, platform-native. Use to introduce a speaker or credit someone.",
    lines: [
      {
        ...defaultLine,
        placeholder: "Your Name",
        fontSize: 43,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "700" },
        align: "left",
        offsetY: 0.84,
      },
      {
        ...defaultLine,
        placeholder: "FOUNDER, COMPANY",
        fontSize: 24,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "600" },
        color: "#5481E8",
        align: "left",
        letterSpacing: 4,
        textTransform: "uppercase",
        offsetY: 0.84,
      },
    ],
  },
  {
    id: "serif-headline",
    name: "Serif Headline",
    category: "editorial",
    role: "title",
    description:
      "A large elegant serif headline (Playfair). Editorial, premium, unhurried. Use for a single stated idea on brand or storytelling content.",
    lines: [
      {
        ...defaultLine,
        placeholder: "the art of the edit",
        fontSize: 80,
        fontFamily: "Playfair Display",
        fontStyle: { variant: "normal", weight: "900" },
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "fashion-serif",
    name: "Fashion Serif",
    category: "editorial",
    role: "title",
    description:
      "Letter-spaced serif caps (DM Serif). Editorial, premium, refined. Use for a fashion or lifestyle title / section label.",
    lines: [
      {
        ...defaultLine,
        placeholder: "Autumn Edit",
        fontSize: 73,
        fontFamily: "DM Serif Display",
        fontStyle: { variant: "normal", weight: "400" },
        letterSpacing: 12,
        textTransform: "uppercase",
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "kicker-serif",
    name: "Kicker + Serif",
    category: "editorial",
    role: "title",
    description:
      "A small tracked kicker over a soft serif headline (Fraunces). Editorial, premium, unhurried. Use for a magazine-style header with a label above it.",
    lines: [
      {
        ...defaultLine,
        placeholder: "ISSUE 04",
        sizing: "fixed",
        fontSize: 35,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "600" },
        color: "#c9a96a",
        letterSpacing: 8,
        textTransform: "uppercase",
        offsetY: 0.16,
      },
      {
        ...defaultLine,
        placeholder: "Slow Mornings",
        fontSize: 102,
        fontFamily: "Fraunces",
        fontStyle: { variant: "normal", weight: "600" },
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "hot-take",
    name: "Hot Take",
    category: "editorial",
    role: "title",
    description:
      "A handwritten kicker + serif headline + handwritten aside. Editorial, refined, a little cheeky. Use to frame a take or contrarian point.",
    lines: [
      {
        ...defaultLine,
        placeholder: "hot take",
        sizing: "fixed",
        fontSize: 84,
        fontFamily: "Caveat",
        fontStyle: { variant: "normal", weight: "700" },
        color: "#EAE2C9",
        align: "left",
        rotation: -4,
        shadowOpacity: 0.3,
        shadowBlur: 8,
        offsetY: 0.16,
      },
      {
        ...defaultLine,
        placeholder: "millennials are leaving money everywhere",
        fontSize: 74,
        fontFamily: "Fraunces",
        fontStyle: { variant: "normal", weight: "600" },
        lineHeight: 1.06,
        offsetY: 0.16,
      },
      {
        ...defaultLine,
        placeholder: "(+ Gen Z knows it)",
        sizing: "fixed",
        fontSize: 60,
        fontFamily: "Caveat",
        fontStyle: { variant: "normal", weight: "700" },
        color: "#EAE2C9",
        rotation: -1,
        shadowOpacity: 0.3,
        shadowBlur: 8,
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "editorial-quote",
    name: "Editorial Quote",
    category: "editorial",
    role: "callout",
    description:
      "An italic serif pull-quote with a small uppercase attribution. Editorial, premium, refined. Use for a pulled quote or emphasized line.",
    lines: [
      {
        ...defaultLine,
        placeholder: "make it, then make it good",
        fontSize: 76,
        fontFamily: "Playfair Display",
        fontStyle: { variant: "italic", weight: "400" },
        offsetY: 0.44,
      },
      {
        ...defaultLine,
        placeholder: "ON SHIPPING",
        sizing: "fixed",
        fontSize: 28,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "600" },
        color: "#c9a96a",
        letterSpacing: 4,
        textTransform: "uppercase",
        offsetY: 0.44,
      },
    ],
  },
  {
    id: "impact-stack",
    name: "Impact Stack",
    category: "bold",
    role: "title",
    description:
      "A hard-hitting all-caps line in a heavy condensed face (Anton). Bold, hype, loud. Use for a punchy hook.",
    lines: [
      {
        ...defaultLine,
        placeholder: "STOP SCROLLING",
        fontSize: 133,
        fontFamily: "Anton",
        fontStyle: { variant: "normal", weight: "400" },
        lineHeight: 0.9,
        textTransform: "uppercase",
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "outline-punch",
    name: "Outline Punch",
    category: "bold",
    role: "title",
    description:
      "Hollow stroked all-caps (Bebas). Bold, hype, high-energy. Use for a punchy title that pops over footage.",
    lines: [
      {
        ...defaultLine,
        placeholder: "LEVEL UP",
        fontSize: 155,
        fontFamily: "Bebas Neue",
        fontStyle: { variant: "normal", weight: "400" },
        color: "transparent",
        strokeWidth: 6,
        strokeColor: "#ffffff",
        shadowOpacity: 0,
        letterSpacing: 4,
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "big-number",
    name: "Big Number",
    category: "bold",
    role: "title",
    description:
      "A build-up numbered point — a giant numeral with a short label. Bold, hype, informational. Use when enumerating a list point or ranking.",
    lines: [
      {
        ...defaultLine,
        placeholder: "01",
        sizing: "fixed",
        fontSize: 192,
        fontFamily: "Anton",
        fontStyle: { variant: "normal", weight: "400" },
        color: "#FDE047",
        lineHeight: 0.8,
        offsetY: 0.16,
      },
      {
        ...defaultLine,
        placeholder: "Pick your niche",
        fontSize: 53,
        fontFamily: "Oswald",
        fontStyle: { variant: "normal", weight: "600" },
        textTransform: "uppercase",
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "rounded-bubble",
    name: "Rounded Bubble",
    category: "fun",
    role: "callout",
    description:
      "Chunky rounded text in a purple pill with a hard drop shadow. Playful, sticker-y, high-energy. An emphasis pill, not a title — use on reactions and hype beats; too loud for serious content.",
    lines: [
      {
        ...defaultLine,
        placeholder: "let's gooo",
        fontSize: 100,
        fontFamily: "Nunito",
        fontStyle: { variant: "normal", weight: "800" },
        color: "#ffffff",
        backgroundColor: "#7C5CFC",
        backgroundOpacity: 1,
        borderRadius: 999,
        padding: 31,
        shadowColor: "#4c34c9",
        shadowOpacity: 1,
        shadowBlur: 0,
        shadowOffsetX: 0,
        shadowOffsetY: 16,
        offsetY: 0.5,
      },
    ],
  },
  {
    id: "sticker-pop",
    name: "Sticker Pop",
    category: "fun",
    role: "title",
    description:
      "A chunky stroked sticker word. Playful, sticker-y, fun. Use for reaction-sticker moments.",
    lines: [
      {
        ...defaultLine,
        placeholder: "YUM!",
        fontSize: 118,
        fontFamily: "Lilita One",
        fontStyle: { variant: "normal", weight: "400" },
        color: "#FFC63D",
        strokeWidth: 7,
        strokeColor: "#ffffff",
        shadowOpacity: 0.4,
        shadowBlur: 8,
        shadowOffsetX: 0,
        shadowOffsetY: 6,
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "marker-scribble",
    name: "Marker Scribble",
    category: "fun",
    role: "note",
    description:
      "A slanted handwritten marker line (Permanent Marker). Playful, energetic, casual. Use for behind-the-scenes or offhand asides.",
    lines: [
      {
        ...defaultLine,
        placeholder: "behind the scenes",
        fontSize: 99,
        fontFamily: "Permanent Marker",
        fontStyle: { variant: "normal", weight: "400" },
        offsetY: 0.42,
      },
    ],
  },
  {
    id: "retro-slab",
    name: "Retro Slab",
    category: "fun",
    role: "title",
    description:
      "A blocky retro display word (Bungee). Fun, retro, throwback. Use for a title card with vintage energy.",
    lines: [
      {
        ...defaultLine,
        placeholder: "SEASON 2",
        fontSize: 96,
        fontFamily: "Bungee",
        fontStyle: { variant: "normal", weight: "400" },
        color: "#FFD23F",
        letterSpacing: 2,
        shadowColor: "#E8503A",
        shadowOpacity: 1,
        shadowBlur: 0,
        shadowOffsetX: 4,
        shadowOffsetY: 4,
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "subscribe-cta",
    name: "Subscribe CTA",
    category: "utility",
    role: "cta",
    description:
      "The subscribe button — a red pill CTA at the bottom of frame. Direct, platform-native, urgent. Drop when the creator asks viewers to subscribe.",
    lines: [
      {
        ...defaultLine,
        placeholder: "SUBSCRIBE",
        fontSize: 68,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "700" },
        color: "#ffffff",
        backgroundColor: "#EF4444",
        backgroundOpacity: 1,
        borderRadius: 11,
        padding: 26,
        letterSpacing: 4,
        textTransform: "uppercase",
        shadowOpacity: 0.3,
        shadowBlur: 16,
        shadowOffsetX: 0,
        shadowOffsetY: 6,
        offsetY: 0.86,
      },
    ],
  },
  {
    id: "follow-handle",
    name: "Follow Handle",
    category: "utility",
    role: "cta",
    description:
      "A handle tag — a pill with an @username. Direct, functional, native. Use to show the creator's handle.",
    lines: [
      {
        ...defaultLine,
        placeholder: "@yourhandle",
        fontSize: 76,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "700" },
        color: "#ffffff",
        backgroundColor: "#000000",
        backgroundOpacity: 0.55,
        borderRadius: 999,
        padding: 44,
        shadowOpacity: 0,
        offsetY: 0.86,
      },
    ],
  },
  {
    id: "watch-till-end",
    name: "Watch-Till-End",
    category: "utility",
    role: "cta",
    description:
      "A 'watch till the end' prompt with an arrow. Direct, functional, urgent. Use to boost retention early in a video.",
    lines: [
      {
        ...defaultLine,
        placeholder: "WATCH TILL THE END →",
        fontSize: 76,
        fontFamily: "Bebas Neue",
        fontStyle: { variant: "normal", weight: "400" },
        letterSpacing: 3,
        offsetY: 0.86,
      },
    ],
  },
  {
    id: "script-signature",
    name: "Script Signature",
    category: "soft",
    role: "title",
    description:
      "A flowing script signature (Dancing Script) in soft lavender. Warm, soft, feminine. Use for aesthetic, lifestyle, or self-care moments.",
    lines: [
      {
        ...defaultLine,
        placeholder: "self care sunday",
        fontSize: 105,
        fontFamily: "Dancing Script",
        fontStyle: { variant: "normal", weight: "700" },
        color: "#C8A2E0",
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "coquette-serif",
    name: "Coquette Serif",
    category: "soft",
    role: "title",
    description:
      "A soft-rose italic serif line. Warm, soft, feminine. Use for a pretty, understated statement.",
    lines: [
      {
        ...defaultLine,
        placeholder: "soft launch",
        fontSize: 90,
        fontFamily: "Playfair Display",
        fontStyle: { variant: "italic", weight: "400" },
        color: "#F9838E",
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "bubbly-blush",
    name: "Bubbly Blush",
    category: "soft",
    role: "callout",
    description:
      "Deep-pink bubbly text on a blush pill. Warm, playful, feminine. An emphasis pill, not a title — use for a cute label on beauty or lifestyle content.",
    lines: [
      {
        ...defaultLine,
        placeholder: "obsessed",
        fontSize: 87,
        fontFamily: "Nunito",
        fontStyle: { variant: "normal", weight: "800" },
        color: "#D6336C",
        backgroundColor: "#FCE1EC",
        backgroundOpacity: 1,
        borderRadius: 999,
        padding: 36,
        shadowColor: "#F5A9C4",
        shadowOpacity: 1,
        shadowBlur: 0,
        shadowOffsetX: 0,
        shadowOffsetY: 14,
        offsetY: 0.5,
      },
    ],
  },
  {
    id: "stat-callout",
    name: "Stat Callout",
    category: "bold",
    role: "callout",
    description:
      "A stat / percentage callout — a giant number with a small caption. Bold, hype, loud. Use to flex a result or metric.",
    lines: [
      {
        ...defaultLine,
        placeholder: "$10K",
        sizing: "fixed",
        fontSize: 170,
        fontFamily: "Anton",
        fontStyle: { variant: "normal", weight: "400" },
        color: "#FFD400",
        textTransform: "uppercase",
        align: "center",
        offsetY: 0.4,
      },
      {
        ...defaultLine,
        placeholder: "in 30 days",
        fontSize: 46,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "600" },
        color: "#FFFFFF",
        align: "center",
        offsetY: 0.5,
      },
    ],
  },
  {
    id: "metric-jump",
    name: "Metric Jump",
    category: "bold",
    role: "callout",
    description:
      "A single bold percentage in an accent color. Bold, loud, urgent. Use to call out a growth or improvement number.",
    lines: [
      {
        ...defaultLine,
        placeholder: "+312%",
        fontSize: 150,
        fontFamily: "Anton",
        fontStyle: { variant: "normal", weight: "400" },
        color: "#34D399",
        align: "center",
        offsetY: 0.42,
      },
    ],
  },
  {
    id: "price-tag",
    name: "Price Tag",
    category: "bold",
    role: "callout",
    description:
      "A price tag — a price on a red pill. Bold, loud, urgent. Use to display a product price or offer.",
    lines: [
      {
        ...defaultLine,
        placeholder: "$49",
        fontSize: 80,
        fontFamily: "Oswald",
        fontStyle: { variant: "normal", weight: "700" },
        color: "#FFFFFF",
        backgroundColor: "#EF4444",
        backgroundOpacity: 1,
        borderRadius: 999,
        padding: 26,
        align: "center",
        offsetY: 0.42,
      },
    ],
  },
  {
    id: "product-callout",
    name: "Product Callout",
    category: "utility",
    role: "cta",
    description:
      "A directional callout box ('link in bio'). Direct, functional, native. Use to point viewers to a link or next step.",
    lines: [
      {
        ...defaultLine,
        placeholder: "link in bio ↓",
        fontSize: 64,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "700" },
        color: "#FFFFFF",
        backgroundColor: "#000000",
        backgroundOpacity: 0.9,
        borderRadius: 14,
        padding: 20,
        align: "center",
        offsetY: 0.8,
      },
    ],
  },
  {
    id: "location-lowerthird",
    name: "Location Lower-Third",
    category: "utility",
    role: "lower-third",
    description:
      "A location + time lower-third. Direct, functional, native. Use to set place/time context on travel or vlog content.",
    lines: [
      {
        ...defaultLine,
        placeholder: "Tokyo, Japan",
        fontSize: 48,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "800" },
        color: "#FFFFFF",
        align: "left",
        offsetY: 0.83,
      },
      {
        ...defaultLine,
        placeholder: "6:32 AM",
        fontSize: 32,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "500" },
        color: "#FFD400",
        align: "left",
        offsetY: 0.875,
      },
    ],
  },
  {
    id: "testimonial-quote",
    name: "Testimonial Quote",
    category: "editorial",
    role: "callout",
    description:
      "A testimonial — an italic serif quote with an attribution. Editorial, premium, refined. Use for reviews and social proof.",
    lines: [
      {
        ...defaultLine,
        placeholder: '"changed how I work"',
        fontSize: 78,
        fontFamily: "DM Serif Display",
        fontStyle: { variant: "italic", weight: "400" },
        color: "#FFFFFF",
        align: "center",
        offsetY: 0.44,
      },
      {
        ...defaultLine,
        placeholder: "— Sarah K.",
        fontSize: 36,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "600" },
        color: "#C9A96A",
        align: "center",
        offsetY: 0.55,
      },
    ],
  },
  {
    id: "badge-new",
    name: "New Badge",
    category: "bold",
    role: "callout",
    description:
      "A 'NEW' badge — a small bright pill. Bold, hype, attention-grabbing. Use to flag a launch or fresh drop.",
    lines: [
      {
        ...defaultLine,
        placeholder: "NEW",
        fontSize: 46,
        fontFamily: "Anton",
        fontStyle: { variant: "normal", weight: "400" },
        color: "#111111",
        backgroundColor: "#FFD400",
        backgroundOpacity: 1,
        borderRadius: 999,
        padding: 16,
        textTransform: "uppercase",
        align: "center",
        offsetY: 0.3,
      },
    ],
  },
  {
    id: "step-label",
    name: "Step Label",
    category: "utility",
    role: "callout",
    description:
      "A step label — a 'STEP 01' kicker over a short instruction. Direct, functional, informational. Use when walking through how-to steps.",
    lines: [
      {
        ...defaultLine,
        placeholder: "STEP 01",
        sizing: "fixed",
        fontSize: 44,
        fontFamily: "Bebas Neue",
        fontStyle: { variant: "normal", weight: "400" },
        color: "#FFD400",
        letterSpacing: 4,
        align: "center",
        offsetY: 0.4,
      },
      {
        ...defaultLine,
        placeholder: "Pick your niche",
        fontSize: 68,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "800" },
        color: "#FFFFFF",
        align: "center",
        offsetY: 0.48,
      },
    ],
  },
  {
    id: "tiktok-bar",
    name: "TikTok Bar",
    category: "trendy",
    role: "body",
    description:
      "White text on a solid black bar near the bottom — the native TikTok subtitle look. Trendy, native, direct. Use for on-trend subtitles and 'wait for it' beats.",
    lines: [
      {
        ...defaultLine,
        placeholder: "wait for it",
        fontSize: 60,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "700" },
        color: "#FFFFFF",
        backgroundColor: "#000000",
        backgroundOpacity: 1,
        borderRadius: 8,
        padding: 16,
        align: "center",
        offsetY: 0.8,
      },
    ],
  },
  {
    id: "imessage-bubble",
    name: "iMessage Bubble",
    category: "trendy",
    role: "callout",
    description:
      "A blue chat bubble. Trendy, native, meme-y. Use for texting or reaction moments.",
    lines: [
      {
        ...defaultLine,
        placeholder: "wait what 😭",
        fontSize: 52,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "600" },
        color: "#FFFFFF",
        backgroundColor: "#3B82F6",
        backgroundOpacity: 1,
        borderRadius: 999,
        padding: 26,
        align: "center",
        offsetY: 0.5,
      },
    ],
  },
  {
    id: "highlighter",
    name: "Highlighter",
    category: "trendy",
    role: "title",
    description:
      "Dark text on a highlighter-marker swipe. Trendy, native, casual. Use to emphasize a phrase like a marked-up note.",
    lines: [
      {
        ...defaultLine,
        placeholder: "the secret sauce",
        fontSize: 72,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "800" },
        color: "#111111",
        backgroundColor: "#FDE047",
        backgroundOpacity: 1,
        borderRadius: 6,
        padding: 14,
        align: "center",
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "meme-top",
    name: "Meme Top",
    category: "trendy",
    role: "title",
    description:
      "Bold stroked all-caps near the top — the Impact-style meme caption. Trendy, meme-y, loud. Use for meme setups and punchlines.",
    lines: [
      {
        ...defaultLine,
        placeholder: "WHEN YOU FINALLY GET IT",
        fontSize: 88,
        fontFamily: "Anton",
        fontStyle: { variant: "normal", weight: "400" },
        color: "#FFFFFF",
        strokeColor: "#000000",
        strokeWidth: 8,
        shadowOpacity: 0,
        textTransform: "uppercase",
        align: "center",
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "kinetic-word",
    name: "Kinetic Word",
    category: "bold",
    role: "title",
    description:
      "One oversized word filling the frame (Bebas). Bold, hype, loud. Use for a kinetic single-word beat synced to audio.",
    lines: [
      {
        ...defaultLine,
        placeholder: "MONEY",
        fontSize: 200,
        fontFamily: "Bebas Neue",
        fontStyle: { variant: "normal", weight: "400" },
        color: "#FFFFFF",
        align: "center",
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "minimal-lower",
    name: "Minimal Lower",
    category: "clean",
    role: "note",
    description:
      "A tiny wide-tracked lowercase label near the bottom. Clean, minimal, understated. Use as a subtle chapter or section marker.",
    lines: [
      {
        ...defaultLine,
        placeholder: "chapter one",
        fontSize: 40,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "500" },
        color: "#FFFFFF",
        letterSpacing: 6,
        align: "center",
        offsetY: 0.84,
      },
    ],
  },
  {
    id: "hashtag-tag",
    name: "Hashtag Tag",
    category: "trendy",
    role: "body",
    description:
      "A bold accent hashtag. Trendy, native, energetic. Use for a series or format tag like #GRWM.",
    lines: [
      {
        ...defaultLine,
        placeholder: "#GRWM",
        fontSize: 64,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "800" },
        color: "#F472B6",
        align: "center",
        offsetY: 0.5,
      },
    ],
  },
  {
    id: "giant-outline-num",
    name: "Giant Outline Number",
    category: "bold",
    role: "title",
    description:
      "A giant hollow outlined numeral. Bold, loud, modern. Use for a chapter or ranking number with impact.",
    lines: [
      {
        ...defaultLine,
        placeholder: "01",
        fontSize: 200,
        fontFamily: "Anton",
        fontStyle: { variant: "normal", weight: "400" },
        color: "transparent",
        strokeColor: "#FFFFFF",
        strokeWidth: 4,
        shadowOpacity: 0,
        align: "center",
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "hype-stack",
    name: "Hype Stack",
    category: "bold",
    role: "title",
    description:
      "Two short all-caps words stacked huge (Anton). Bold, hype, urgent. Use on energy beats and reveals.",
    lines: [
      {
        ...defaultLine,
        placeholder: "LET'S\nGO",
        fontSize: 140,
        fontFamily: "Anton",
        fontStyle: { variant: "normal", weight: "400" },
        color: "#FFFFFF",
        textTransform: "uppercase",
        lineHeight: 0.95,
        align: "center",
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "slab-headline",
    name: "Slab Headline",
    category: "bold",
    role: "title",
    description:
      "A chunky rounded-slab headline (Lilita One). Bold, high-energy, friendly-loud. Use for a punchy but approachable title.",
    lines: [
      {
        ...defaultLine,
        placeholder: "BIG NEWS",
        fontSize: 80,
        fontFamily: "Lilita One",
        fontStyle: { variant: "normal", weight: "400" },
        color: "#FFFFFF",
        align: "center",
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "bubble-word",
    name: "Bubble Word",
    category: "fun",
    role: "title",
    description:
      "A puffy bubble-letter word (Rubik Bubbles). Playful, fun, cute. Use for a cute one-word pop.",
    lines: [
      {
        ...defaultLine,
        placeholder: "yay!",
        fontSize: 130,
        fontFamily: "Rubik Bubbles",
        fontStyle: { variant: "normal", weight: "400" },
        color: "#F472B6",
        align: "center",
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "sticker-omg",
    name: "Sticker OMG",
    category: "fun",
    role: "title",
    description:
      "A chunky white-stroked sticker word. Playful, sticker-y, loud. Use for a reaction sticker like 'OMG'.",
    lines: [
      {
        ...defaultLine,
        placeholder: "OMG",
        fontSize: 130,
        fontFamily: "Luckiest Guy",
        fontStyle: { variant: "normal", weight: "400" },
        color: "#FFD400",
        strokeColor: "#FFFFFF",
        strokeWidth: 8,
        align: "center",
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "handwritten-note",
    name: "Handwritten Note",
    category: "fun",
    role: "note",
    description:
      "A casual slanted handwritten line (Kalam). Playful, warm, casual. Use for a personal note or aside.",
    lines: [
      {
        ...defaultLine,
        placeholder: "little reminder",
        fontSize: 74,
        fontFamily: "Kalam",
        fontStyle: { variant: "normal", weight: "400" },
        color: "#FFFFFF",
        rotation: -3,
        align: "center",
        offsetY: 0.5,
      },
    ],
  },
  {
    id: "chunky-title",
    name: "Chunky Title",
    category: "fun",
    role: "title",
    description:
      "A soft chunky display title (Titan One). Playful, fun, approachable. Use for a bold but friendly title.",
    lines: [
      {
        ...defaultLine,
        placeholder: "so good",
        fontSize: 104,
        fontFamily: "Titan One",
        fontStyle: { variant: "normal", weight: "400" },
        color: "#FFFFFF",
        align: "center",
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "pastel-pill",
    name: "Pastel Pill",
    category: "soft",
    role: "body",
    description:
      "A soft pastel pill. Warm, soft, feminine. Use for a gentle label or tag.",
    lines: [
      {
        ...defaultLine,
        placeholder: "sweet",
        fontSize: 68,
        fontFamily: "Comfortaa",
        fontStyle: { variant: "normal", weight: "700" },
        color: "#7C5CFC",
        backgroundColor: "#F3E8FF",
        backgroundOpacity: 1,
        borderRadius: 999,
        padding: 24,
        align: "center",
        offsetY: 0.5,
      },
    ],
  },
  {
    id: "pacifico-script",
    name: "Pacifico Script",
    category: "soft",
    role: "title",
    description:
      "A flowing script line (Pacifico) in a warm cream tone. Warm, soft, intimate. Use for aesthetic and lifestyle moments.",
    lines: [
      {
        ...defaultLine,
        placeholder: "golden hour",
        fontSize: 92,
        fontFamily: "Pacifico",
        fontStyle: { variant: "normal", weight: "400" },
        color: "#F5E9D0",
        align: "center",
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "satisfy-soft",
    name: "Satisfy Soft",
    category: "soft",
    role: "title",
    description:
      "A delicate script line (Satisfy) in soft rose. Warm, soft, intimate. Use for self-care and wellness vibes.",
    lines: [
      {
        ...defaultLine,
        placeholder: "self care",
        fontSize: 96,
        fontFamily: "Satisfy",
        fontStyle: { variant: "normal", weight: "400" },
        color: "#F1A7C9",
        align: "center",
        offsetY: 0.16,
      },
    ],
  },
  {
    id: "comment-below",
    name: "Comment Below",
    category: "utility",
    role: "cta",
    description:
      "A comment prompt box ('comment YES'). Direct, functional, native. Use to drive comments and engagement.",
    lines: [
      {
        ...defaultLine,
        placeholder: 'comment "YES" 👇',
        fontSize: 66,
        fontFamily: "Inter",
        fontStyle: { variant: "normal", weight: "700" },
        color: "#111111",
        backgroundColor: "#FFFFFF",
        backgroundOpacity: 1,
        borderRadius: 12,
        padding: 18,
        align: "center",
        offsetY: 0.84,
      },
    ],
  },
  {
    id: "save-this",
    name: "Save This",
    category: "utility",
    role: "cta",
    description:
      "A 'save this' pill. Direct, functional, native. Use to nudge viewers to save the video.",
    lines: [
      {
        ...defaultLine,
        placeholder: "🔖 save this",
        fontSize: 66,
        fontFamily: "Nunito",
        fontStyle: { variant: "normal", weight: "800" },
        color: "#FFFFFF",
        backgroundColor: "#7C5CFC",
        backgroundOpacity: 1,
        borderRadius: 999,
        padding: 20,
        align: "center",
        offsetY: 0.84,
      },
    ],
  },
];

// Unique fonts a preset uses — for font preloading and the agent catalog.
export const presetFonts = (preset: TextPreset): string[] =>
  Array.from(new Set(preset.lines.map((l) => l.fontFamily)));
