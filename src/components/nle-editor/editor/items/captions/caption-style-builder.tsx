"use client";

// The caption Builder — the framework-of-controls that authors a ComposerState.
// Shared so BOTH the Captions panel and the
// Brand Guide "design playground" render the exact same UI (see the ARCHITECTURE
// note in caption-composer-style.ts: never reimplement these controls). The
// component is editor-agnostic: it takes a ComposerState + a setter and owns its
// own font-weight fetching / preloading, so it works with or without a video.

import React, { useCallback, useEffect, useState } from "react";

import {
  loadFontFromTextItem,
  loadFontInfoFromApi,
} from "@/components/nle-editor/editor/utils/text/load-font-from-text-item";
import {
  SectionLabel,
  ColorSwatchRow,
  ColorDropdown,
  SliderRow,
  BuilderGroup,
  FontPicker,
} from "@/components/nle-editor/editor/style-builder-controls";
import type { AnimationType } from "@/components/nle-editor/editor/items/captions/templates/shared/caption-animations";
import {
  sameColor,
  type ComposerState,
  type FormatValue,
  type TextCase,
} from "@/components/nle-editor/editor/items/captions/caption-composer-style";

export type SetComposer = <K extends keyof ComposerState>(
  key: K,
  value: ComposerState[K],
) => void;

// ============================================================================
// Static option/swatch data
// ============================================================================

const FORMATS: {
  value: FormatValue;
  label: string;
  sub: string;
  disabled?: boolean;
}[] = [
  { value: "single-line", label: "Single Line", sub: "1–4 words" },
  { value: "word", label: "Word by Word", sub: "one word" },
  { value: "line-word", label: "Line by Word", sub: "active word" },
  { value: "line", label: "Line by Line", sub: "multi-line" },
  { value: "page", label: "Full Page", sub: "all at once" },
];

// Curated fonts that lead the font menu, by vibe. `family` is the real font
// family; `label` is drawn in that family. Search covers the long tail.
const CUSTOM_FONT_CHIPS: { family: string; label: string }[] = [
  // clean sans → condensed/heavy bold → serifs → rounded/sticker →
  // hand/script/retro → mono
  { family: "Inter", label: "Inter" },
  { family: "Montserrat", label: "Montserrat" },
  { family: "Poppins", label: "Poppins" },
  { family: "Anton", label: "ANTON" },
  { family: "Bebas Neue", label: "BEBAS" },
  { family: "Oswald", label: "OSWALD" },
  { family: "Archivo Black", label: "Archivo" },
  { family: "DM Serif Display", label: "DM Serif" },
  { family: "Playfair Display", label: "Playfair" },
  { family: "Fraunces", label: "Fraunces" },
  { family: "Instrument Serif", label: "Instrument" },
  { family: "Baloo Two", label: "Baloo" },
  { family: "Fredoka", label: "Fredoka" },
  { family: "Lilita One", label: "Lilita" },
  { family: "Titan One", label: "Titan" },
  { family: "Luckiest Guy", label: "Luckiest" },
  { family: "Permanent Marker", label: "MARKER" },
  { family: "Caveat", label: "Caveat" },
  { family: "Pacifico", label: "Pacifico" },
  { family: "Bungee", label: "Bungee" },
  { family: "Space Mono", label: "Mono" },
];

// Base word color swatches — legibility-first (6). White/black/cream are the
// locks; yellow is the one saturated base people run full-caption; mint/blush are
// the soft aesthetic tints (the "flex" slots).
const BASE_WORD_SWATCHES = [
  "#FFFFFF",
  "#111111",
  "#F5E0C8",
  "#FFE24D",
  "#6FE0B0",
  "#F6C9D6",
];

// Emphasis word color swatches — full warm→cool spread with neutrals at the ends
// (11). Covers every preset emphasis and fills the gaps (amber, red, purple).
const EMPHASIS_WORD_SWATCHES = [
  "#FFFFFF",
  "#FFE24D",
  "#F5A623",
  "#FF6F5E",
  "#FF4747",
  "#FF4D97",
  "#9B6BFF",
  "#5B9DFF",
  "#3FA695",
  "#6FE0B0",
  "#111111",
];

// Curated base/emphasis pairings for the Custom builder. Each is pre-vetted for
// contrast so the emphasis word always reads against the base. A palette is just a
// preset that sets both existing colors at once — no new schema, no third color.
// `hint` previews context because the base is dark (Inverse only).
type CaptionColorPreset = {
  name: string;
  base: string;
  emphasis: string;
  hint?: string;
};
const CAPTION_COLOR_PRESETS: CaptionColorPreset[] = [
  { name: "Classic", base: "#FFFFFF", emphasis: "#FFE24D" },
  { name: "Editorial", base: "#F5E0C8", emphasis: "#3FA695" },
  { name: "Punch", base: "#FFFFFF", emphasis: "#FF4D97" },
  { name: "Mint", base: "#FFFFFF", emphasis: "#6FE0B0" },
  { name: "Sky", base: "#FFFFFF", emphasis: "#5B9DFF" },
  { name: "Coral", base: "#FFFFFF", emphasis: "#FF6F5E" },
  {
    name: "Inverse",
    base: "#111111",
    emphasis: "#E0A400",
    hint: "best on light footage",
  },
];

// Stroke (outline) colors — black/white cover almost all outlines; a couple of
// tints for colored outlines. Custom picker slot handles anything else.
export const STROKE_COLOR_SWATCHES = [
  "#000000",
  "#FFFFFF",
  "#FF4D97",
  "#5B9DFF",
];

const ANIMATION_OPTIONS: { value: AnimationType; label: string }[] = [
  { value: "none", label: "None" },
  { value: "fade", label: "Fade" },
  { value: "rise", label: "Rise" },
  { value: "drop", label: "Drop" },
  { value: "scale-pop", label: "Pop" },
  { value: "bounce", label: "Bounce" },
  { value: "typewriter", label: "Typewriter" },
  { value: "blur-reveal", label: "Blur" },
  { value: "slide-left", label: "Slide L" },
  { value: "slide-right", label: "Slide R" },
  { value: "split-reveal", label: "Reveal" },
  { value: "stamp", label: "Stamp" },
];

// Friendly names for numeric font weights.
const WEIGHT_LABELS: Record<string, string> = {
  "100": "Thin",
  "200": "Extra Light",
  "300": "Light",
  "400": "Regular",
  "500": "Medium",
  "600": "SemiBold",
  "700": "Bold",
  "800": "Extra Bold",
  "900": "Black",
};

// Closest available weight to a target — used when switching to a font that
// doesn't have the current weight (so we never request a missing weight).
function nearestWeight(target: string, available: string[]): string {
  if (available.length === 0) return target;
  const t = Number(target);
  return available.reduce((best, w) =>
    Math.abs(Number(w) - t) < Math.abs(Number(best) - t) ? w : best,
  );
}

// ============================================================================
// Small building blocks
// ============================================================================

// Custom builder color section: curated preset PAIRS (one click seeds both) plus
// a labeled dropdown per color — Base and Emphasis — each opening its own menu
// with starter swatches + native picker. Editing either color deselects the
// preset (it becomes "Custom"). Same two underlying colors, no schema change.
const CustomColorSection: React.FC<{
  baseColor: string;
  emphasisColor: string;
  onBaseChange: (c: string) => void;
  onEmphasisChange: (c: string) => void;
  onSelectPreset: (base: string, emphasis: string) => void;
  headerRight?: React.ReactNode;
}> = ({
  baseColor,
  emphasisColor,
  onBaseChange,
  onEmphasisChange,
  onSelectPreset,
  headerRight,
}) => {
  const matched = CAPTION_COLOR_PRESETS.find(
    (p) => sameColor(p.base, baseColor) && sameColor(p.emphasis, emphasisColor),
  );

  return (
    <div>
      {/* Colors on the left, Case (via headerRight) on the right. */}
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0 flex-1">
          <SectionLabel>Colors</SectionLabel>
          <div className="flex flex-wrap items-center gap-2">
            {CAPTION_COLOR_PRESETS.map((p) => {
              const selected = matched?.name === p.name;
              return (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => onSelectPreset(p.base, p.emphasis)}
                  title={p.hint ? `${p.name} — ${p.hint}` : p.name}
                  className={`flex items-center gap-0.5 rounded-[var(--editor-control-radius)] border p-1 transition-colors cursor-pointer ${
                    selected
                      ? "border-blue-500"
                      : "border-black/10 hover:border-black/30"
                  }`}
                >
                  <span
                    className="h-4 w-4 rounded-sm border border-black/20"
                    style={{ backgroundColor: p.base }}
                  />
                  <span
                    className="h-4 w-4 rounded-sm border border-black/20"
                    style={{ backgroundColor: p.emphasis }}
                  />
                </button>
              );
            })}
            {/* Divider, then a one-click dropdown per color. */}
            <div className="mx-0.5 h-6 w-px bg-black/10" />
            <ColorDropdown
              label="Base"
              value={baseColor}
              onChange={onBaseChange}
              swatches={BASE_WORD_SWATCHES}
            />
            <ColorDropdown
              label="Emphasis"
              value={emphasisColor}
              onChange={onEmphasisChange}
              swatches={EMPHASIS_WORD_SWATCHES}
            />
          </div>
        </div>
        {headerRight && <div className="shrink-0">{headerRight}</div>}
      </div>
    </div>
  );
};

// Effect subcard — bordered container whose header shows the effect's state
// (on/off/value) at a glance. Used for the side-by-side Stroke / Shadow / Glow.
const EffectCard: React.FC<{
  title: string;
  state?: string;
  children: React.ReactNode;
}> = ({ title, state, children }) => (
  <div className="h-full rounded-[var(--editor-control-radius)] border border-editor-starter-border p-3">
    <div className="mb-2.5 flex items-baseline justify-between gap-2">
      <span className="text-[12px] font-semibold text-ink-2">{title}</span>
      {state && (
        <span className="text-[10px] uppercase tracking-wide text-ink-3">
          {state}
        </span>
      )}
    </div>
    {children}
  </div>
);

// Font-weight dropdown — only rendered when the font has >1 weight. Options are
// the font's actual available weights (pulled from its FontInfo).
const WeightDropdown: React.FC<{
  value: string;
  weights: string[];
  onChange: (w: string) => void;
}> = ({ value, weights, onChange }) => (
  <div>
    <SectionLabel>Weight</SectionLabel>
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-7 cursor-pointer rounded-[var(--editor-control-radius)] border border-editor-starter-border bg-editor-control px-2 text-[12px] text-ink outline-none hover:border-black/25"
    >
      {weights.map((w) => (
        <option key={w} value={w}>
          {WEIGHT_LABELS[w] ?? w} ({w})
        </option>
      ))}
    </select>
  </div>
);

// Case — title over buttons (like every other section). Buttons preview the
// case itself: AA = UPPERCASE, Aa = as typed (keeps the transcript's own
// sentence-initial capitals), aa = lowercase. Sits as the right column next to
// the Colors picker.
const CaseToggle: React.FC<{
  value: TextCase;
  onChange: (c: TextCase) => void;
}> = ({ value, onChange }) => (
  <div>
    <SectionLabel>Case</SectionLabel>
    <div className="inline-flex rounded-[var(--editor-control-radius)] bg-editor-control p-0.5">
      {(
        [
          { label: "AA", value: "uppercase", title: "UPPERCASE" },
          { label: "Aa", value: "none", title: "As typed" },
          { label: "aa", value: "lowercase", title: "lowercase" },
        ] as const
      ).map((opt) => (
        <button
          key={opt.label}
          type="button"
          title={opt.title}
          onClick={() => onChange(opt.value)}
          className={`h-6 rounded-[3px] px-2 text-[11px] font-medium transition-colors cursor-pointer ${
            value === opt.value
              ? "bg-black/15 text-ink"
              : "text-ink-2 hover:text-ink"
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  </div>
);

// Punctuation On/Off — strips trailing periods & commas from the displayed
// words (the clean short-form look). Sits next to Case as a text treatment.
// Locked to Off for word-by-word captions (punctuation on a lone word reads
// wrong), matching the enforced strip in composerToStyle.
const PunctuationToggle: React.FC<{
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}> = ({ value, onChange, disabled }) => (
  <div>
    <SectionLabel
      hint={disabled ? "off for word-by-word" : "strips . , ? ! ; :"}
    >
      Punctuation
    </SectionLabel>
    <div
      className={`inline-flex rounded-[var(--editor-control-radius)] bg-editor-control p-0.5 ${
        disabled ? "opacity-40" : ""
      }`}
    >
      {(
        [
          { label: "On", value: false, title: "Keep punctuation" },
          { label: "Off", value: true, title: "Strip periods & commas" },
        ] as const
      ).map((opt) => (
        <button
          key={opt.label}
          type="button"
          title={opt.title}
          disabled={disabled}
          onClick={() => onChange(opt.value)}
          className={`h-6 rounded-[3px] px-2 text-[11px] font-medium transition-colors ${
            disabled ? "cursor-not-allowed" : "cursor-pointer"
          } ${
            value === opt.value
              ? "bg-black/15 text-ink"
              : "text-ink-2 hover:text-ink"
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  </div>
);

// Animation presets — the Motion group, shared by both tabs. Buttons hug their
// labels (flex-wrap) instead of a rigid grid, so they don't waste width.
const AnimationGrid: React.FC<{
  value: AnimationType;
  onChange: (v: AnimationType) => void;
}> = ({ value, onChange }) => (
  <div>
    <div className="flex flex-wrap gap-1.5">
      {ANIMATION_OPTIONS.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className={`h-6 rounded-[var(--editor-control-radius)] px-2 text-[11px] font-medium transition-colors cursor-pointer ${
            value === opt.value
              ? "bg-black/15 text-ink"
              : "bg-editor-control text-ink-2 hover:bg-black/10 hover:text-ink"
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  </div>
);

// Effects — Stroke / Shadow as side-by-side subcards. Uses the panel width to
// keep vertical short; each card header shows its state. Equal-sized cards
// (items-stretch) so they read as a balanced pair.
const EffectsSection: React.FC<{
  s: ComposerState;
  set: SetComposer;
  setIsDragging: (v: boolean) => void;
}> = ({ s, set, setIsDragging }) => {
  const drag = {
    onDragStart: () => setIsDragging(true),
    onDragEnd: () => setIsDragging(false),
  };
  return (
    <div>
      {/* Cards wrap when the panel narrows (e.g. inspector open) so the sliders
          never get squeezed out. Each card: color picker on top, sliders below. */}
      <div className="flex flex-wrap items-stretch gap-3">
        {/* Stroke */}
        <div className="min-w-[200px] flex-1">
          <EffectCard
            title="Stroke"
            state={s.strokeWidth > 0 ? `${s.strokeWidth}px` : "off"}
          >
            <div className="space-y-2.5">
              <ColorSwatchRow
                value={s.strokeColor}
                onChange={(c) => set("strokeColor", c)}
                swatches={STROKE_COLOR_SWATCHES}
              />
              <SliderRow
                label="Width"
                display={`${s.strokeWidth}px`}
                min={0}
                max={20}
                step={1}
                value={s.strokeWidth}
                onChange={(v) => set("strokeWidth", v)}
                {...drag}
              />
            </div>
          </EffectCard>
        </div>

        {/* Shadow */}
        <div className="min-w-[200px] flex-1">
          <EffectCard
            title="Shadow"
            state={s.shadowOpacity > 0 ? `${s.shadowOpacity}%` : "off"}
          >
            <div className="space-y-2.5">
              <ColorSwatchRow
                value={s.shadowColor}
                onChange={(c) => set("shadowColor", c)}
                swatches={STROKE_COLOR_SWATCHES}
              />
              {/* auto-fit responsive grid: 2×2 when the card is wide enough,
                  collapsing to 1×4 when the panel narrows (inspector open /
                  small screen) — based on the card's actual width, so each
                  slider stays ≥180px and draggable. */}
              <div
                className="grid gap-x-4 gap-y-2"
                style={{
                  gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                }}
              >
                <SliderRow
                  label="Opacity"
                  display={`${s.shadowOpacity}%`}
                  min={0}
                  max={100}
                  step={1}
                  value={s.shadowOpacity}
                  onChange={(v) => set("shadowOpacity", v)}
                  {...drag}
                />
                <SliderRow
                  label="Blur"
                  display={`${s.shadowBlur}px`}
                  min={0}
                  max={30}
                  step={1}
                  value={s.shadowBlur}
                  onChange={(v) => set("shadowBlur", v)}
                  {...drag}
                />
                <SliderRow
                  label="Offset X"
                  display={`${s.shadowOffsetX}px`}
                  min={-20}
                  max={20}
                  step={1}
                  value={s.shadowOffsetX}
                  onChange={(v) => set("shadowOffsetX", v)}
                  {...drag}
                />
                <SliderRow
                  label="Offset Y"
                  display={`${s.shadowOffsetY}px`}
                  min={-20}
                  max={20}
                  step={1}
                  value={s.shadowOffsetY}
                  onChange={(v) => set("shadowOffsetY", v)}
                  {...drag}
                />
              </div>
            </div>
          </EffectCard>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// CaptionStyleBuilder — the whole authoring surface
// ============================================================================

interface CaptionStyleBuilderProps {
  state: ComposerState;
  set: SetComposer;
  // Fired while a size/position slider is being dragged, so a host preview can
  // show container bounds. Optional — hosts without a live preview omit it.
  onDraggingChange?: (dragging: boolean) => void;
  // The font row under the pointer in the font menu (null on leave), so a host
  // with a live preview can show it before it's picked.
  onFontHover?: (fontFamily: string | null) => void;
}

// The caption Builder controls, in order: Layout → Type (font/case) → sliders →
// Colors/Emphasis/Container → Effects → Animation. Self-contained: it fetches
// the current font's available weights (snapping off unavailable ones) and
// preloads the chip + current typefaces so previews render true.
export const CaptionStyleBuilder: React.FC<CaptionStyleBuilderProps> = ({
  state: s,
  set,
  onDraggingChange,
  onFontHover,
}) => {
  const setDragging = useCallback(
    (v: boolean) => onDraggingChange?.(v),
    [onDraggingChange],
  );

  // Weights the current font actually ships (from its FontInfo). Drives the
  // Weight dropdown (shown only when >1) and lets us snap off unavailable weights.
  const [availableWeights, setAvailableWeights] = useState<string[]>([]);

  // Preload the quick-row font faces so each chip renders in its own typeface
  // (fonts not used by any signature template wouldn't otherwise be loaded).
  useEffect(() => {
    CUSTOM_FONT_CHIPS.forEach((chip) =>
      loadFontFromTextItem({
        fontFamily: chip.family,
        fontVariant: "normal",
        fontWeight: "400",
        fontInfosDuringRendering: null,
      }),
    );
  }, []);

  // On font change: fetch the font's available weights and snap fontWeight to the
  // nearest one if the current weight doesn't exist for this font (no faux-bold).
  useEffect(() => {
    let cancelled = false;
    loadFontInfoFromApi(s.fontFamily)
      .then((info) => {
        if (cancelled) return;
        const weights = Object.keys(info.fonts?.normal ?? {}).sort(
          (a, b) => Number(a) - Number(b),
        );
        setAvailableWeights(weights);
        if (weights.length > 0 && !weights.includes(s.fontWeight)) {
          set("fontWeight", nearestWeight(s.fontWeight, weights));
        }
      })
      .catch(() => setAvailableWeights([]));
    return () => {
      cancelled = true;
    };
    // Re-run only on font change; snapping updates fontWeight without re-fetching.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.fontFamily]);

  // Keep the current font+weight loaded for the live preview.
  useEffect(() => {
    loadFontFromTextItem({
      fontFamily: s.fontFamily,
      fontVariant: "normal",
      fontWeight: s.fontWeight,
      fontInfosDuringRendering: null,
    });
  }, [s.fontFamily, s.fontWeight]);

  // Grouped by what you're deciding, each group collapsible; rarely-touched
  // effects and motion start closed. One slider per row, label left.
  return (
    <div>
      <BuilderGroup id="caption.layout" title="Layout">
        {/* Wraps to 3 across at 320px rather than squeezing five labels. */}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(84px,1fr))] gap-0.5 rounded-[var(--editor-control-radius)] bg-editor-control p-0.5">
          {FORMATS.map((f) => (
            <button
              key={f.value}
              type="button"
              disabled={f.disabled}
              onClick={f.disabled ? undefined : () => set("format", f.value)}
              className={`h-7 rounded-[3px] px-1 text-[11px] font-medium leading-tight transition-colors ${
                f.disabled
                  ? "cursor-not-allowed text-ink-3"
                  : s.format === f.value
                    ? "bg-black/10 text-ink cursor-pointer"
                    : "text-ink-2 hover:text-ink cursor-pointer"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        {/* Max characters per line, and how many lines a page holds (Single
            Line is always one). Below 8 nearly every word gets its own line.
            Applying re-cuts pages. */}
        <SliderRow
          label="Max chars"
          display={`${s.maxCharsPerLine}`}
          min={8}
          max={40}
          value={s.maxCharsPerLine}
          onChange={(v) => set("maxCharsPerLine", v)}
          onDragStart={() => setDragging(true)}
          onDragEnd={() => setDragging(false)}
        />
        {s.format !== "single-line" && s.format !== "word" && (
          <SliderRow
            label="Lines"
            display={`${s.linesPerPage}`}
            min={1}
            max={4}
            value={s.linesPerPage}
            onChange={(v) => set("linesPerPage", v)}
            onDragStart={() => setDragging(true)}
            onDragEnd={() => setDragging(false)}
          />
        )}
      </BuilderGroup>

      <BuilderGroup id="caption.text" title="Text">
        {/* One dropdown, not a wall of chips: the curated fonts lead the
            menu in their own faces, and hovering one previews it. */}
        <FontPicker
          variant="select"
          fullWidth
          value={s.fontFamily}
          onChange={(f) => set("fontFamily", f)}
          suggested={CUSTOM_FONT_CHIPS}
          onHover={onFontHover}
        />
        {/* Weight · Case · Punctuation — short controls sharing a row.
            Weight only appears when the font ships more than one. */}
        <div className="flex flex-wrap items-start gap-x-5 gap-y-3">
          {availableWeights.length > 1 && (
            <WeightDropdown
              value={s.fontWeight}
              weights={availableWeights}
              onChange={(w) => set("fontWeight", w)}
            />
          )}
          <CaseToggle value={s.textCase} onChange={(c) => set("textCase", c)} />
          <PunctuationToggle
            value={s.format === "word" ? true : s.stripPunctuation}
            onChange={(v) => set("stripPunctuation", v)}
            disabled={s.format === "word"}
          />
        </div>
        <div className="space-y-1.5">
          <SliderRow
            label="Size"
            display={`${s.scale}%`}
            min={50}
            max={200}
            value={s.scale}
            onChange={(v) => set("scale", v)}
            onDragStart={() => setDragging(true)}
            onDragEnd={() => setDragging(false)}
          />
          <SliderRow
            label="Line height"
            display={s.lineSpacing.toFixed(2)}
            min={0.6}
            max={2}
            step={0.05}
            value={s.lineSpacing}
            onChange={(v) => set("lineSpacing", v)}
          />
          <SliderRow
            label="Letter"
            display={`${s.letterSpacing}px`}
            min={-12}
            max={20}
            step={0.5}
            value={s.letterSpacing}
            onChange={(v) => set("letterSpacing", v)}
          />
        </div>
      </BuilderGroup>

      <BuilderGroup id="caption.position" title="Position">
        <SliderRow
          label="Height"
          display={`${s.positionY}%`}
          min={0}
          max={100}
          value={s.positionY}
          onChange={(v) => set("positionY", v)}
          onDragStart={() => setDragging(true)}
          onDragEnd={() => setDragging(false)}
        />
      </BuilderGroup>

      <BuilderGroup id="caption.color" title="Color & highlight">
        <CustomColorSection
          baseColor={s.baseColor}
          emphasisColor={s.emphasisColor}
          onBaseChange={(c) => set("baseColor", c)}
          onEmphasisChange={(c) => set("emphasisColor", c)}
          onSelectPreset={(base, emphasis) => {
            set("baseColor", base);
            set("emphasisColor", emphasis);
          }}
        />
        {/* Emphasis mode + container-background toggle share one row. Container
            background is independent of the word emphasis and works for every
            layout (single word included). */}
        <div>
          <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
            <div>
              <SectionLabel>Emphasis mode</SectionLabel>
              <div className="inline-flex rounded-[var(--editor-control-radius)] bg-editor-control p-0.5">
                {(
                  [
                    { key: "none", label: "None" },
                    { key: "fill", label: "Fill" },
                    { key: "background", label: "Background" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => set("highlightModality", opt.key)}
                    className={`h-6 rounded-[3px] px-2 text-[11px] font-medium transition-colors cursor-pointer ${
                      s.highlightModality === opt.key
                        ? "bg-black/15 text-ink"
                        : "text-ink-2 hover:text-ink"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <SectionLabel>Container bg</SectionLabel>
              <div className="inline-flex rounded-[var(--editor-control-radius)] bg-editor-control p-0.5">
                {(
                  [
                    { on: true, label: "On" },
                    { on: false, label: "Off" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => {
                      // Turning on from off with an invisible/zero box → seed
                      // sensible defaults so it actually shows.
                      if (
                        opt.on &&
                        !s.containerBgEnabled &&
                        s.containerBgOpacity === 0
                      ) {
                        set("containerBgOpacity", 80);
                        set("containerBgRadius", 20);
                        set("containerBgPadding", 20);
                      }
                      set("containerBgEnabled", opt.on);
                    }}
                    className={`h-6 rounded-[3px] px-2 text-[11px] font-medium transition-colors cursor-pointer ${
                      s.containerBgEnabled === opt.on
                        ? "bg-black/15 text-ink"
                        : "text-ink-2 hover:text-ink"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {/* Background emphasis = a box behind the active word. Its size (corner
              radius + padding) is controllable right here. */}
          {s.highlightModality === "background" && (
            <div className="mt-3 max-w-[320px] space-y-2">
              <SliderRow
                label="Box radius"
                display={`${s.highlightCornerRadius}px`}
                min={0}
                max={40}
                step={1}
                value={s.highlightCornerRadius}
                onChange={(v) => set("highlightCornerRadius", v)}
                onDragStart={() => setDragging(true)}
                onDragEnd={() => setDragging(false)}
              />
              <SliderRow
                label="Box padding"
                display={`${s.highlightPadding}px`}
                min={0}
                max={40}
                step={1}
                value={s.highlightPadding}
                onChange={(v) => set("highlightPadding", v)}
                onDragStart={() => setDragging(true)}
                onDragEnd={() => setDragging(false)}
              />
            </div>
          )}
          {s.containerBgEnabled && (
            <div className="mt-3 flex gap-5">
              {/* Left: box shape — corner radius + padding (half-width). */}
              <div className="flex-1 space-y-2">
                <SliderRow
                  label="Radius"
                  display={`${s.containerBgRadius}px`}
                  min={0}
                  max={40}
                  step={1}
                  value={s.containerBgRadius}
                  onChange={(v) => set("containerBgRadius", v)}
                  onDragStart={() => setDragging(true)}
                  onDragEnd={() => setDragging(false)}
                />
                <SliderRow
                  label="Padding"
                  display={`${s.containerBgPadding}px`}
                  min={0}
                  max={40}
                  step={1}
                  value={s.containerBgPadding}
                  onChange={(v) => set("containerBgPadding", v)}
                  onDragStart={() => setDragging(true)}
                  onDragEnd={() => setDragging(false)}
                />
              </div>
              {/* Right: fill — opacity + color (color stays on the right). */}
              <div className="flex-1 space-y-2">
                <SliderRow
                  label="Opacity"
                  display={`${s.containerBgOpacity}%`}
                  min={0}
                  max={100}
                  step={1}
                  value={s.containerBgOpacity}
                  onChange={(v) => set("containerBgOpacity", v)}
                  onDragStart={() => setDragging(true)}
                  onDragEnd={() => setDragging(false)}
                />
                <ColorSwatchRow
                  value={s.containerBgColor}
                  onChange={(c) => set("containerBgColor", c)}
                  swatches={STROKE_COLOR_SWATCHES}
                />
              </div>
            </div>
          )}
        </div>
      </BuilderGroup>

      <BuilderGroup id="caption.effects" title="Effects" defaultOpen={false}>
        <EffectsSection s={s} set={set} setIsDragging={setDragging} />
      </BuilderGroup>

      <BuilderGroup
        id="caption.animation"
        title="Animation"
        defaultOpen={false}
      >
        <AnimationGrid
          value={s.animationType}
          onChange={(v) => set("animationType", v)}
        />
      </BuilderGroup>
    </div>
  );
};
