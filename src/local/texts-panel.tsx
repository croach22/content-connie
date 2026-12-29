// Text tab: text presets filtered by vibe and role,
// plus saved text styles (local brand guide). A click adds the overlay at the playhead; "Save
// style" stores the selected text items as one style.
import React, {
  useState,
  useCallback,
  useContext,
  useEffect,
  useMemo,
} from "react";
import { PlayerRef } from "@remotion/player";
import {
  useAllItems,
  useDimensions,
  useSelectedItems,
  useWriteContext,
} from "@/components/nle-editor/editor/utils/use-context";
import type { TextItem } from "@/components/nle-editor/editor/items/text/text-item-type";
import {
  StyleSubTabs,
  useStyleSource,
} from "@/components/nle-editor/editor/items/style-sub-tabs";
import {
  brandTextStyleLines,
  sortBrandStyles,
  type BrandTextStyle,
} from "@/types/brand-guide";
import brandGuideService from "./brand-guide";
import { SaveToBrandGuideDialog, type SaveBrandStyleValues } from "./style-dialogs";
import { TextStylePreviewCard } from "@/components/nle-editor/editor/canvas/text-style-preview-card";
import {
  TextPresetPreviewContext,
  type TextPresetPreviewConfig,
  type TextPresetPreviewLine,
} from "@/components/nle-editor/editor/text-preset-preview-context";
import { addItem } from "@/components/nle-editor/editor/state/actions/add-item";
import { loadFontFromTextItem } from "@/components/nle-editor/editor/utils/text/load-font-from-text-item";
import {
  buildPresetItems,
  fitPresetLine,
} from "@/components/nle-editor/editor/items/text/build-preset-items";
import {
  TEXT_PRESETS,
  type TextPreset,
  type TextPresetCategory,
  type TextPresetRole,
  type TextLinePreset,
} from "@/components/nle-editor/editor/items/text/text-preset-manifest";

// Every font the presets use, preloaded so the cards render in real weights.

function getAllFonts(): Array<{
  fontFamily: string;
  variant: string;
  weight: string;
}> {
  const seen = new Set<string>();
  const fonts: Array<{ fontFamily: string; variant: string; weight: string }> =
    [];
  for (const preset of TEXT_PRESETS) {
    for (const line of preset.lines) {
      const key = `${line.fontFamily}|${line.fontStyle.variant}|${line.fontStyle.weight}`;
      if (!seen.has(key)) {
        seen.add(key);
        fonts.push({
          fontFamily: line.fontFamily,
          variant: line.fontStyle.variant,
          weight: line.fontStyle.weight,
        });
      }
    }
  }
  return fonts;
}

const ALL_FONTS = getAllFonts();

function useFontPreloader() {
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all(
      ALL_FONTS.map((f) =>
        loadFontFromTextItem({
          fontFamily: f.fontFamily,
          fontVariant: f.variant,
          fontWeight: f.weight,
          fontInfosDuringRendering: null,
        }),
      ),
    ).then(() => {
      if (!cancelled) setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return loaded;
}

const PresetCard: React.FC<{
  preset: TextPreset;
  displayLines?: TextLinePreset[];
  onClick: () => void;
  fontsLoaded: boolean;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}> = ({
  preset,
  displayLines,
  onClick,
  fontsLoaded,
  onMouseEnter,
  onMouseLeave,
}) => {
  const lines = displayLines ?? preset.lines;
  return (
    <button
      className="group flex min-h-[52px] w-full items-center rounded-[var(--editor-control-radius)] border border-editor-starter-border bg-editor-control px-2.5 py-2 text-left transition-colors hover:border-black/20 hover:bg-black/[0.06]"
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <div className="flex w-full flex-col justify-center gap-0.5">
        {lines.map((line, i) => {
          // One scale for every preset so a title reads bigger than body text, as on canvas.
          const PREVIEW_SCALE = 26 / 140;
          const previewSize = Math.max(
            7,
            Math.min(30, Math.round(line.fontSize * PREVIEW_SCALE)),
          );
          const scale = previewSize / line.fontSize;
          const shadowOx = Math.round(line.shadowOffsetX * scale);
          const shadowOy = Math.round(line.shadowOffsetY * scale);
          const shadowBl = Math.round(line.shadowBlur * scale);
          const hasShadow = line.shadowOpacity > 0;
          const hasStroke = line.strokeWidth > 0;

          const baseStyle: React.CSSProperties = {
            fontFamily: fontsLoaded
              ? `'${line.fontFamily}', sans-serif`
              : "sans-serif",
            fontWeight: line.fontStyle.weight,
            fontStyle:
              line.fontStyle.variant === "italic" ? "italic" : "normal",
            color: line.color,
            textAlign: line.align,
            transform: line.rotation
              ? `rotate(${line.rotation}deg)`
              : undefined,
            textShadow: hasShadow
              ? `${shadowOx}px ${shadowOy}px ${shadowBl}px rgba(0,0,0,${line.shadowOpacity})`
              : undefined,
            WebkitTextStroke: hasStroke
              ? `${Math.max(0.5, line.strokeWidth * scale)}px ${line.strokeColor}`
              : undefined,
            paintOrder: hasStroke ? "stroke" : undefined,
            textTransform: line.textTransform ?? undefined,
            // Fill box (pill, bubble): the shadow moves to the box, as in the real render.
            ...(line.backgroundOpacity > 0
              ? {
                  display: "inline-block",
                  backgroundColor: line.backgroundColor,
                  borderRadius: line.borderRadius
                    ? Math.round(line.borderRadius * scale)
                    : undefined,
                  padding: line.padding
                    ? `${Math.round(line.padding * scale * 0.5)}px ${Math.round(
                        line.padding * scale,
                      )}px`
                    : undefined,
                  textShadow: undefined,
                  boxShadow: hasShadow
                    ? `${shadowOx}px ${shadowOy}px ${shadowBl}px rgba(0,0,0,${line.shadowOpacity})`
                    : undefined,
                }
              : {}),
          };

          // Width-fitting lines: each sub-line fills the card width
          if (line.widthFitting) {
            const subLines = line.placeholder
              .split("\n")
              .filter((l) => l.trim());
            return (
              <div key={i} style={{ width: "100%" }}>
                {subLines.map((subLine, j) => {
                  // Estimate: shorter text = bigger font, scale inversely with char count
                  const charFactor = Math.max(4, subLine.length);
                  const fitSize = Math.min(28, Math.round(180 / charFactor));
                  return (
                    <div
                      key={j}
                      style={{
                        ...baseStyle,
                        fontSize: fitSize,
                        lineHeight: 0.9,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                      }}
                    >
                      {subLine}
                    </div>
                  );
                })}
              </div>
            );
          }

          return (
            <div
              key={i}
              className="truncate transition-colors"
              style={{
                ...baseStyle,
                fontSize: previewSize,
                letterSpacing:
                  line.letterSpacing > 0
                    ? `${Math.min(line.letterSpacing * scale, 3)}px`
                    : undefined,
                lineHeight: 1.2,
              }}
            >
              {line.placeholder}
            </div>
          );
        })}
      </div>
    </button>
  );
};

// A preset → the on-canvas hover preview, with the same fit as the drop so the ghost matches.
function presetToPreviewConfig(
  preset: TextPreset,
  compositionWidth: number,
): TextPresetPreviewConfig {
  const maxBoxWidth = Math.round(compositionWidth * 0.8);
  return {
    lines: preset.lines.map((line) => ({
      text: line.placeholder,
      fontSize: fitPresetLine(line, preset.role, maxBoxWidth).fontSize,
      fontFamily: line.fontFamily,
      fontStyle: line.fontStyle,
      color: line.color,
      align: line.align,
      letterSpacing: line.letterSpacing,
      lineHeight: line.lineHeight,
      strokeWidth: line.strokeWidth,
      strokeColor: line.strokeColor,
      backgroundColor: line.backgroundColor,
      backgroundOpacity: line.backgroundOpacity,
      shadowColor: line.shadowColor,
      shadowOpacity: line.shadowOpacity,
      shadowBlur: line.shadowBlur,
      shadowOffsetX: line.shadowOffsetX,
      shadowOffsetY: line.shadowOffsetY,
      offsetY: line.offsetY,
      textTransform: line.textTransform,
      widthFitting: line.widthFitting,
      borderRadius: line.borderRadius,
      padding: line.padding,
      rotation: line.rotation,
    })),
    animationType: "none",
  };
}

// Row 1 — vibe (category). Order matters (display left → right).
const CATEGORY_FILTERS: { id: "all" | TextPresetCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "clean", label: "Clean" },
  { id: "editorial", label: "Editorial" },
  { id: "bold", label: "Bold" },
  { id: "fun", label: "Fun" },
  { id: "soft", label: "Soft" },
  { id: "trendy", label: "Trendy" },
  { id: "utility", label: "Utility" },
];

// Row 2 — type (structural role). Combines with Row 1 as AND.
const ROLE_FILTERS: { id: "all" | TextPresetRole; label: string }[] = [
  { id: "all", label: "All" },
  { id: "title", label: "Title" },
  { id: "body", label: "Body" },
  { id: "note", label: "Note" },
  { id: "callout", label: "Callout" },
  { id: "lower-third", label: "Lower-third" },
  { id: "cta", label: "CTA" },
];

// Toggle a value in/out of a filter set (returns a new set).
function toggleInSet<T>(set: Set<T>, value: T): Set<T> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

// A selected text item → a TextLinePreset. Text goes in `placeholder`; offsetY is the item's
// top as a 0–1 fraction of composition height.
function textItemToBrandLine(
  item: TextItem,
  compositionHeight: number,
): TextLinePreset {
  return {
    placeholder: item.text,
    fontSize: item.fontSize,
    fontFamily: item.fontFamily,
    fontStyle: item.fontStyle,
    color: item.color,
    align: item.align,
    letterSpacing: item.letterSpacing,
    lineHeight: item.lineHeight,
    strokeWidth: item.strokeWidth,
    strokeColor: item.strokeColor,
    backgroundColor: item.backgroundColor,
    backgroundOpacity: item.backgroundOpacity,
    shadowColor: item.shadowColor,
    shadowOpacity: item.shadowOpacity,
    shadowBlur: item.shadowBlur,
    shadowOffsetX: item.shadowOffsetX,
    shadowOffsetY: item.shadowOffsetY,
    offsetY: compositionHeight > 0 ? item.top / compositionHeight : 0,
    textTransform: item.textTransform === "uppercase" ? "uppercase" : undefined,
    widthFitting: item.widthFitting,
    borderRadius: item.borderRadius,
    padding: item.padding,
    rotation: item.rotation,
    maxLines: item.maxLines,
    minFontSize: item.minFontSize,
  };
}

// Center a group of lines vertically in the preview card, keeping their relative offsets.
function centerLinesVertically<T extends { offsetY: number }>(lines: T[]): T[] {
  if (lines.length === 0) return lines;
  const ys = lines.map((l) => l.offsetY);
  const shift = 0.5 - (Math.min(...ys) + Math.max(...ys)) / 2;
  return lines.map((l) => ({ ...l, offsetY: l.offsetY + shift }));
}

// A saved text style as an add-on-click card; the name shows on hover and in the tooltip.
const SavedTextStyleCard: React.FC<{
  style: BrandTextStyle;
  onAdd: () => void;
}> = ({ style, onAdd }) => {
  const lines = useMemo<TextPresetPreviewLine[]>(() => {
    const previewLines = brandTextStyleLines(style.style).map(
      (l): TextPresetPreviewLine => ({
        ...l,
        text: l.placeholder || "Your text",
      }),
    );
    return centerLinesVertically(previewLines);
  }, [style]);

  return (
    <button
      type="button"
      onClick={onAdd}
      title={
        style.whenToUse ? `${style.name} — ${style.whenToUse}` : style.name
      }
      className="group relative min-w-0 text-left"
    >
      <div className="overflow-hidden rounded-[var(--editor-control-radius)] transition-[filter] group-hover:brightness-125">
        {lines.length > 0 ? (
          <TextStylePreviewCard lines={lines} />
        ) : (
          <div
            className="w-full bg-[#0a0d18]"
            style={{ aspectRatio: "16 / 9" }}
          />
        )}
      </div>
      {style.isDefault && (
        <span className="pointer-events-none absolute right-1 top-1 rounded-[3px] bg-editor-starter-accent px-1 py-px text-[9px] font-medium text-ink">
          Default
        </span>
      )}
      <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate rounded-b-[var(--editor-control-radius)] bg-gradient-to-t from-black/80 to-transparent px-1.5 pb-1 pt-3 text-[10px] text-neutral-100 opacity-0 transition-opacity group-hover:opacity-100">
        {style.name}
      </span>
    </button>
  );
};

export function TextsPanel({
  playerRef,
}: {
  playerRef: React.RefObject<PlayerRef | null>;
}) {
  const fontsLoaded = useFontPreloader();
  const timelineWriteContext = useWriteContext();
  const { compositionWidth, compositionHeight } = useDimensions();
  const { setConfig: setPresetPreview } = useContext(TextPresetPreviewContext);
  const { items } = useAllItems();
  const { selectedItems } = useSelectedItems();
  const [isAdding, setIsAdding] = useState(false);
  const [brandSaveOpen, setBrandSaveOpen] = useState(false);

  // Saved text styles, fetched on mount (to know whether to offer Saved) and after a save.
  const [savedTextStyles, setSavedTextStyles] = useState<
    BrandTextStyle[] | null
  >(null);
  const { value: savedView, setValue: setSavedView } = useStyleSource(
    savedTextStyles?.length ?? null,
  );
  const loadSavedTextStyles = useCallback(async () => {
    try {
      const guide = await brandGuideService.getBrandGuide();
      setSavedTextStyles(guide.textStyles);
    } catch {
      setSavedTextStyles([]);
    }
  }, []);
  useEffect(() => {
    void loadSavedTextStyles();
  }, [loadSavedTextStyles]);

  // Save captures every selected text item as one style's lines, top to bottom.
  const selectedTextItems = selectedItems
    .map((id) => items[id])
    .filter((it): it is TextItem => it?.type === "text");

  const handleSaveBrandStyle = useCallback(
    async (values: SaveBrandStyleValues) => {
      if (selectedTextItems.length === 0) {
        throw new Error("Select a text item first.");
      }
      const lines = selectedTextItems
        .map((item) => textItemToBrandLine(item, compositionHeight))
        .sort((a, b) => a.offsetY - b.offsetY);
      await brandGuideService.upsertTextStyle({
        name: values.name,
        whenToUse: values.whenToUse,
        isDefault: values.isDefault,
        style: { lines },
      });
      void loadSavedTextStyles();
    },
    [selectedTextItems, compositionHeight, loadSavedTextStyles],
  );
  // Multi-select filters; empty means All. OR within a row, AND across rows.
  const [activeCategories, setActiveCategories] = useState<
    Set<TextPresetCategory>
  >(new Set());
  const [activeRoles, setActiveRoles] = useState<Set<TextPresetRole>>(
    new Set(),
  );

  const visiblePresets = TEXT_PRESETS.filter(
    (p) =>
      (activeCategories.size === 0 || activeCategories.has(p.category)) &&
      (activeRoles.size === 0 || activeRoles.has(p.role)),
  );

  // Clear any lingering hover preview when the panel unmounts.
  useEffect(() => () => setPresetPreview(null), [setPresetPreview]);

  const addPreset = useCallback(
    async (preset: TextPreset) => {
      if (isAdding) return;
      setIsAdding(true);
      // The real item is going on the timeline now — drop the hover ghost.
      setPresetPreview(null);
      try {
        const currentFrame = playerRef.current?.getCurrentFrame() ?? 0;
        for (const line of preset.lines) {
          await loadFontFromTextItem({
            fontFamily: line.fontFamily,
            fontVariant: line.fontStyle.variant,
            fontWeight: line.fontStyle.weight,
            fontInfosDuringRendering: null,
          });
        }
        const { items, itemIds } = buildPresetItems(preset.lines, preset.role, {
          compositionWidth,
          compositionHeight,
          currentFrame,
          durationInFrames: 100,
          // No enter animation by default — text is fully visible on frame 0.
          animationType: "none",
        });
        timelineWriteContext.setState({
          update: (state) => {
            let newState = state;
            for (const item of items) {
              newState = addItem({
                state: newState,
                item,
                select: false,
                position: { type: "front" },
              });
            }
            // Select without entering text-edit mode, or the first spacebar (play) types
            // into the box.
            newState = { ...newState, selectedItems: itemIds };
            return newState;
          },
          commitToUndoStack: true,
        });
      } finally {
        setIsAdding(false);
      }
    },
    [
      isAdding,
      playerRef,
      compositionWidth,
      compositionHeight,
      timelineWriteContext,
      setPresetPreview,
    ],
  );

  // Add a saved text style: the preset path, fed the saved lines and role.
  const addSavedStyle = useCallback(
    async (saved: BrandTextStyle) => {
      if (isAdding) return;
      setIsAdding(true);
      setPresetPreview(null);
      try {
        const lines = brandTextStyleLines(saved.style);
        const currentFrame = playerRef.current?.getCurrentFrame() ?? 0;
        for (const line of lines) {
          await loadFontFromTextItem({
            fontFamily: line.fontFamily,
            fontVariant: line.fontStyle.variant,
            fontWeight: line.fontStyle.weight,
            fontInfosDuringRendering: null,
          });
        }
        const { items: newItems, itemIds } = buildPresetItems(
          lines,
          saved.role ?? "body",
          {
            compositionWidth,
            compositionHeight,
            currentFrame,
            durationInFrames: 100,
            animationType: "none",
          },
        );
        timelineWriteContext.setState({
          update: (state) => {
            let newState = state;
            for (const item of newItems) {
              newState = addItem({
                state: newState,
                item,
                select: false,
                position: { type: "front" },
              });
            }
            newState = { ...newState, selectedItems: itemIds };
            return newState;
          },
          commitToUndoStack: true,
        });
      } finally {
        setIsAdding(false);
      }
    },
    [
      isAdding,
      playerRef,
      compositionWidth,
      compositionHeight,
      timelineWriteContext,
      setPresetPreview,
    ],
  );

  // Filter chips; each row scrolls sideways rather than wrapping.
  const chipClass = (isActive: boolean) =>
    `h-6 shrink-0 rounded-[var(--editor-control-radius)] px-2 text-[11px] font-medium transition-colors ${
      isActive
        ? "bg-black/15 text-ink"
        : "text-ink-2 hover:bg-black/[0.06] hover:text-ink"
    }`;
  const hasSaved = !!savedTextStyles && savedTextStyles.length > 0;
  const canSaveStyle = selectedTextItems.length > 0;

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-app-bg">
      {(hasSaved || canSaveStyle) && (
        <div className="flex shrink-0 items-center gap-2 border-b border-app-hairline px-3 py-2">
          {/* Only offered when saved styles exist, so it never shows an empty view. */}
          {hasSaved ? (
            <StyleSubTabs value={savedView} onChange={setSavedView} />
          ) : null}
          {canSaveStyle ? (
            <button
              type="button"
              onClick={() => setBrandSaveOpen(true)}
              className="le-btn-ghost ml-auto"
            >
              {selectedTextItems.length > 1
                ? `Save style (${selectedTextItems.length})`
                : "Save style"}
            </button>
          ) : null}
        </div>
      )}

      <SaveToBrandGuideDialog
        open={brandSaveOpen}
        onOpenChange={setBrandSaveOpen}
        kind="text"
        onSave={handleSaveBrandStyle}
      />

      {savedView === "saved" && hasSaved ? (
        <div
          className="grid min-h-0 flex-1 content-start gap-2 overflow-y-auto p-3"
          style={{
            gridTemplateColumns: "repeat(auto-fill, minmax(136px, 1fr))",
          }}
        >
          {sortBrandStyles(savedTextStyles ?? []).map((s) => (
            <SavedTextStyleCard
              key={s.id}
              style={s}
              onAdd={() => addSavedStyle(s)}
            />
          ))}
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="sticky top-0 z-10 space-y-1 border-b border-app-hairline bg-app-bg px-3 py-2">
            <div className="flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {CATEGORY_FILTERS.map((f) => {
                const isActive =
                  f.id === "all"
                    ? activeCategories.size === 0
                    : activeCategories.has(f.id);
                return (
                  <button
                    key={f.id}
                    onClick={() => {
                      if (f.id === "all") {
                        setActiveCategories(new Set());
                        return;
                      }
                      const id = f.id;
                      setActiveCategories((s) => toggleInSet(s, id));
                    }}
                    className={chipClass(isActive)}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>

            <div className="flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {ROLE_FILTERS.map((f) => {
                const isActive =
                  f.id === "all"
                    ? activeRoles.size === 0
                    : activeRoles.has(f.id);
                return (
                  <button
                    key={f.id}
                    onClick={() => {
                      if (f.id === "all") {
                        setActiveRoles(new Set());
                        return;
                      }
                      const id = f.id;
                      setActiveRoles((s) => toggleInSet(s, id));
                    }}
                    className={chipClass(isActive)}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className="grid gap-1.5 p-3"
            style={{
              gridTemplateColumns: "repeat(auto-fill, minmax(136px, 1fr))",
            }}
          >
            {visiblePresets.map((preset) => (
              <PresetCard
                key={preset.id}
                preset={preset}
                onClick={() => addPreset(preset)}
                onMouseEnter={() =>
                  setPresetPreview(
                    presetToPreviewConfig(preset, compositionWidth),
                  )
                }
                onMouseLeave={() => setPresetPreview(null)}
                fontsLoaded={fontsLoaded}
              />
            ))}
          </div>
          {visiblePresets.length === 0 && (
            <div className="py-6 text-center text-[11px] text-ink-3">
              No presets match this filter.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
