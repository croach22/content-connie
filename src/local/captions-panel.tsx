// Captions tab: Styles (your saved looks + presets),
// Current (the style builder for the captions on the video) and Pages (per-page text). Generates
// captions from the local transcripts; saved looks live in the local brand guide.
import type { PlayerRef } from "@remotion/player";
import { RotateCcw } from "lucide-react";
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { PreviewCard, type PreviewConfig } from "@/components/nle-editor/editor/canvas/caption-preview-card";
import type { CaptionsItem } from "@/components/nle-editor/editor/items/captions/captions-item-type";
import {
  brandStyleToComposer,
  composerToStyle,
  DEFAULT_STATE,
  presetToState,
  sameColor,
  type ComposerState,
} from "@/components/nle-editor/editor/items/captions/caption-composer-style";
import { CaptionStyleBuilder } from "@/components/nle-editor/editor/items/captions/caption-style-builder";
import { type CaptionPreset } from "@/components/nle-editor/editor/items/captions/caption-preset-manifest";
import { buildPreviewConfig } from "@/components/nle-editor/editor/items/captions/caption-preset-cards";
import { CaptionPresetGallery } from "@/components/nle-editor/editor/items/captions/caption-preset-gallery";
import { useStyleSource } from "@/components/nle-editor/editor/items/style-sub-tabs";
import { subscribeCaptionStyles, takePendingCaptionStyles } from "@/components/nle-editor/editor/captioning/open-caption-styles";
import { useCaptionAllItems } from "@/components/nle-editor/editor/captioning/caption-full-video";
import { DEFAULT_LINES_PER_PAGE, DEFAULT_MAX_CHARS_PER_LINE } from "@/components/nle-editor/editor/items/captions/create-context-aware-captions";
import { CaptionPreviewContext } from "@/components/nle-editor/editor/caption-preview-context";
import { useAllItems, useDimensions, useSelectedItems } from "@/components/nle-editor/editor/utils/use-context";
import { useTimelinePosition } from "@/components/nle-editor/editor/utils/use-timeline-position";
import { cn } from "@/lib/utils";
import { sortBrandStyles, type BrandCaptionStyle } from "@/types/brand-guide";
import brandGuideService from "./brand-guide";
import { CaptionPagesPanel } from "./caption-pages-panel";
import { ConfirmDialog, SaveToBrandGuideDialog, type SaveBrandStyleValues } from "./style-dialogs";

// An existing caption item → the composer's shape, to hydrate the builder from a selected or
// on-screen caption. Returns only fields the item carries; the caller spreads it over the
// current state. compositionHeight inverts the item's absolute `top` into the composer Y %.
function styleToComposer(item: CaptionsItem, compositionHeight: number): Partial<ComposerState> {
  const boxed = item.highlightBackgroundEnabled === true;
  // "none" emphasis = active word tinted the same as the base color.
  const noneHighlight = !boxed && item.highlightColor != null && item.color != null && sameColor(item.highlightColor, item.color);
  const denom = compositionHeight - (item.height ?? 0);
  const composerY = denom > 0 ? Math.round(Math.max(0, Math.min(100, (item.top / denom) * 100))) : 50;
  const hasBg = (item.backgroundOpacity ?? 0) > 0;

  const out: Partial<ComposerState> = {
    positionY: composerY,
    scale: item.captionScale ?? 100,
    highlightModality: boxed ? "background" : noneHighlight ? "none" : "fill",
    containerBgEnabled: hasBg,
    textCase: item.textTransform ?? "none",
  };
  if (item.bodyMode != null) out.format = item.bodyMode;
  if (item.fontFamily != null) out.fontFamily = item.fontFamily;
  if (item.fontStyle?.weight != null) out.fontWeight = item.fontStyle.weight;
  if (item.color != null) out.baseColor = item.color;
  const emph = boxed ? item.highlightBackgroundColor : noneHighlight ? undefined : item.highlightColor;
  if (emph != null) out.emphasisColor = emph;
  if (item.lineHeight != null) out.lineSpacing = item.lineHeight;
  if (item.letterSpacing != null) out.letterSpacing = item.letterSpacing;
  if (item.strokeWidth != null) out.strokeWidth = item.strokeWidth;
  if (item.strokeColor != null) out.strokeColor = item.strokeColor;
  if (item.shadowColor != null) out.shadowColor = item.shadowColor;
  if (item.shadowBlur != null) out.shadowBlur = item.shadowBlur;
  if (item.shadowOffsetX != null) out.shadowOffsetX = item.shadowOffsetX;
  if (item.shadowOffsetY != null) out.shadowOffsetY = item.shadowOffsetY;
  if (item.shadowOpacity != null) out.shadowOpacity = Math.round(item.shadowOpacity * 100);
  if (item.emphasisStrokeWidth != null) {
    out.emphasisStrokeEnabled = true;
    out.emphasisStrokeWidth = item.emphasisStrokeWidth;
  }
  if (item.emphasisStrokeColor != null) out.emphasisStrokeColor = item.emphasisStrokeColor;
  out.emphasisShadowMode = item.emphasisShadowMode ?? "inherit";
  if (item.highlightCornerRadius != null) out.highlightCornerRadius = item.highlightCornerRadius;
  if (item.highlightPadding != null) out.highlightPadding = item.highlightPadding;
  if (hasBg) {
    if (item.backgroundColor != null) out.containerBgColor = item.backgroundColor;
    out.containerBgOpacity = Math.round((item.backgroundOpacity ?? 0) * 100);
    if (item.backgroundCornerRadius != null) out.containerBgRadius = item.backgroundCornerRadius;
    if (item.backgroundPadding != null) out.containerBgPadding = item.backgroundPadding;
  }
  if (item.animationType != null) out.animationType = item.animationType;
  if (item.stripPunctuation != null) out.stripPunctuation = item.stripPunctuation;
  out.maxCharsPerLine = item.maxCharsPerLine ?? DEFAULT_MAX_CHARS_PER_LINE;
  out.linesPerPage = item.linesPerPage ?? DEFAULT_LINES_PER_PAGE;
  return out;
}

const SparkleIcon: React.FC = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 2l1.9 5.1L19 9l-5.1 1.9L12 16l-1.9-5.1L5 9l5.1-1.9L12 2z" />
    <path d="M19 14l.7 1.9L21.5 16.5l-1.8.6L19 19l-.7-1.9L16.5 16.5l1.8-.6L19 14z" opacity="0.7" />
  </svg>
);

// Yours and Presets share one card size so switching never reflows: 2 columns at 320px, 3 at ~480px.
const STYLE_CARD_MIN_WIDTH = 136;

// A saved caption style as an apply-on-click card. The card centers the caption (positionY 50)
// so a low position isn't cropped; the player scrub uses the style's real position.
const SavedStyleCard: React.FC<{
  style: BrandCaptionStyle;
  onApply: () => void;
  onScrub: (progress: number) => void;
  onLeave: () => void;
}> = ({ style, onApply, onScrub, onLeave }) => {
  const config: PreviewConfig = { ...style.style, template: "default", captionMode: "body", positionY: 50 };
  return (
    <div className="group relative" title={style.whenToUse ? `${style.name} — ${style.whenToUse}` : style.name}>
      <PreviewCard config={config} selected={false} hideLabel aspect="16 / 5" onSelect={onApply} onScrub={onScrub} onLeave={onLeave} />
      {style.isDefault && (
        <span className="pointer-events-none absolute right-1 top-1 rounded-[3px] bg-app-accent px-1 py-px text-[9px] font-medium text-white">Default</span>
      )}
      <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate rounded-b-app bg-gradient-to-t from-black/80 to-transparent px-1.5 pb-0.5 pt-2 text-[10px] text-neutral-100 opacity-0 transition-opacity group-hover:opacity-100">
        {style.name}
      </span>
    </div>
  );
};

export function CaptionsPanel({ playerRef }: { playerRef: React.RefObject<PlayerRef | null> }) {
  const [s, setS] = useState<ComposerState>(DEFAULT_STATE);
  // Dirty = a look is loaded or edited that isn't on the timeline yet; the player previews it
  // until the playhead moves.
  const [isDirty, setIsDirty] = useState(false);
  // The applied preset, for the card highlight; cleared on any manual edit.
  const [appliedPresetId, setAppliedPresetId] = useState<string | null>(null);
  const set = useCallback(<K extends keyof ComposerState>(key: K, value: ComposerState[K]) => {
    setS((prev) => ({ ...prev, [key]: value }));
    setIsDirty(true);
    setAppliedPresetId(null);
  }, []);

  // Style holds the looks (templates) and the builder (customizer); Pages edits per-page text.
  const [activeTab, setActiveTab] = useState<"style" | "pages">("style");
  const [styleView, setStyleView] = useState<"templates" | "customizer">("templates");

  const applyPreset = useCallback((p: CaptionPreset) => {
    setS((prev) => ({ ...prev, ...presetToState(p) }));
    setIsDirty(true);
    setAppliedPresetId(p.id);
    setEditingSavedStyle(null);
    setActiveTab("style");
    setStyleView("customizer");
  }, []);

  const { setConfig: setPreview } = useContext(CaptionPreviewContext);
  const { items } = useAllItems();
  const { selectedItems } = useSelectedItems();
  const { compositionHeight } = useDimensions();

  // Saved caption styles (the "Yours" list), loaded when Style first opens and after a save.
  const [savedStyles, setSavedStyles] = useState<BrandCaptionStyle[] | null>(null);
  const [savedLoading, setSavedLoading] = useState(false);
  const { value: templateSource, setValue: setTemplateSource } = useStyleSource(savedStyles?.length ?? null);
  const loadSavedStyles = useCallback(async () => {
    setSavedLoading(true);
    try {
      setSavedStyles((await brandGuideService.getBrandGuide()).captionStyles);
    } catch {
      setSavedStyles([]);
    } finally {
      setSavedLoading(false);
    }
  }, []);

  const [brandSaveOpen, setBrandSaveOpen] = useState(false);
  // The saved style being edited (opened from Yours), so Save updates it instead of duplicating.
  const [editingSavedStyle, setEditingSavedStyle] = useState<BrandCaptionStyle | null>(null);
  const handleSaveBrandStyle = useCallback(
    async (values: SaveBrandStyleValues) => {
      await brandGuideService.upsertCaptionStyle({
        id: editingSavedStyle?.id,
        name: values.name,
        whenToUse: values.whenToUse,
        isDefault: values.isDefault,
        style: composerToStyle(s),
      });
      setEditingSavedStyle(null);
      void loadSavedStyles();
    },
    [s, loadSavedStyles, editingSavedStyle],
  );

  // Clicking a saved style loads it into the builder in edit mode (Save updates that style).
  const applySavedStyle = useCallback((saved: BrandCaptionStyle) => {
    setS((prev) => ({ ...prev, ...brandStyleToComposer(saved.style) }));
    setIsDirty(true);
    setEditingSavedStyle(saved);
    setActiveTab("style");
    setStyleView("customizer");
  }, []);

  useEffect(() => {
    if (activeTab === "style" && savedStyles === null) void loadSavedStyles();
  }, [activeTab, savedStyles, loadSavedStyles]);

  // Selecting a new caption jumps to Pages (also on mount), since Pages is where caption text is edited.
  const navigatedForCaptionRef = useRef<string | null>(null);
  useEffect(() => {
    const captionId = selectedItems.find((id) => items[id]?.type === "captions");
    if (!captionId) {
      navigatedForCaptionRef.current = null;
      return;
    }
    if (navigatedForCaptionRef.current === captionId) return;
    navigatedForCaptionRef.current = captionId;
    setActiveTab("pages");
  }, [selectedItems, items]);

  const [isDragging, setIsDragging] = useState(false);

  // Selecting a caption loads its style into the builder and clears dirty, so the player shows
  // the real captions again. Wins over unsaved builder edits.
  const hydratedForRef = useRef<string | null>(null);
  useEffect(() => {
    const captionId = selectedItems.find((id) => items[id]?.type === "captions");
    if (!captionId || hydratedForRef.current === captionId) return;
    hydratedForRef.current = captionId;
    const item = items[captionId] as CaptionsItem;
    setS((prev) => ({ ...prev, ...styleToComposer(item, compositionHeight) }));
    setEditingSavedStyle(null);
    setIsDirty(false);
  }, [selectedItems, items, compositionHeight]);

  const showStyle = activeTab === "style";
  const showPages = activeTab === "pages";

  const previewConfig = useMemo(() => buildPreviewConfig(s, { showContainerBounds: isDragging }), [s, isDragging]);

  const captionItems = useMemo(() => Object.values(items).filter((item) => item.type === "captions") as CaptionsItem[], [items]);
  const hasCaptions = captionItems.length > 0;

  // The player previews the builder look while dirty or before any captions exist; never on
  // Pages. Card hovers preview transiently and restore on leave.
  const showComposerPreview = !showPages && (!hasCaptions || isDirty);
  const restorePreview = useCallback(() => {
    setPreview(showComposerPreview ? previewConfig : null);
  }, [showComposerPreview, previewConfig, setPreview]);

  useEffect(() => {
    restorePreview();
    return () => setPreview(null);
  }, [restorePreview, setPreview]);

  // Any playhead move (click, scrub, playback) drops the preview back to the real captions.
  const currentFrame = useTimelinePosition({ playerRef });
  useEffect(() => {
    setIsDirty(false);
  }, [currentFrame]);

  // Opening Style points the builder at the caption under the playhead. Guarded on isDirty so
  // switching tabs never discards unsaved builder edits.
  const hydratedFromScreenRef = useRef<string | null>(null);
  useEffect(() => {
    if (activeTab !== "style" || isDirty) return;
    const onScreen = Object.values(items).find(
      (item): item is CaptionsItem => item.type === "captions" && currentFrame >= item.from && currentFrame < item.from + item.durationInFrames,
    );
    if (!onScreen || hydratedFromScreenRef.current === onScreen.id) return;
    hydratedFromScreenRef.current = onScreen.id;
    setS((prev) => ({ ...prev, ...styleToComposer(onScreen, compositionHeight) }));
  }, [activeTab, isDirty, items, currentFrame, compositionHeight]);

  // With captions on the video, entering Style lands on Current once per entry.
  const autoOpenedCustomizerRef = useRef(false);
  useEffect(() => {
    if (activeTab !== "style") {
      autoOpenedCustomizerRef.current = false;
      return;
    }
    if (autoOpenedCustomizerRef.current || !hasCaptions) return;
    autoOpenedCustomizerRef.current = true;
    setStyleView("customizer");
  }, [activeTab, hasCaptions]);

  // The caption Current speaks for: under the playhead, else the first on the timeline.
  const onScreenCaption = useMemo(() => {
    const under = captionItems.find((i) => currentFrame >= i.from && currentFrame < i.from + i.durationInFrames);
    return under ?? captionItems[0] ?? null;
  }, [captionItems, currentFrame]);

  // Forced re-point at what's on screen: after loading a preset the builder holds that preset.
  const customizeCurrent = useCallback(() => {
    if (!onScreenCaption) return;
    hydratedFromScreenRef.current = onScreenCaption.id;
    setS((prev) => ({ ...prev, ...styleToComposer(onScreenCaption, compositionHeight) }));
    setIsDirty(false);
    setEditingSavedStyle(null);
    setStyleView("customizer");
  }, [onScreenCaption, compositionHeight]);

  // Hovering a font in the menu shows it on the player without committing.
  const previewFont = useCallback(
    (fontFamily: string | null) => {
      if (fontFamily === null) return restorePreview();
      setPreview(buildPreviewConfig({ ...s, fontFamily }));
    },
    [s, restorePreview, setPreview],
  );

  const openStyles = useCallback(() => {
    autoOpenedCustomizerRef.current = true;
    setActiveTab("style");
    setStyleView("templates");
  }, []);
  // From Pages, return to the builder as it was; within Style, re-point at the on-screen caption.
  const openCurrent = useCallback(() => {
    if (activeTab !== "style") {
      autoOpenedCustomizerRef.current = true;
      setActiveTab("style");
      setStyleView("customizer");
      return;
    }
    if (hasCaptions) customizeCurrent();
  }, [activeTab, hasCaptions, customizeCurrent]);

  // A caption's Details can ask for this panel's Current view (checked on mount too).
  useEffect(() => {
    const open = () => {
      if (!takePendingCaptionStyles()) return;
      autoOpenedCustomizerRef.current = true;
      setActiveTab("style");
      setStyleView("customizer");
    };
    open();
    return subscribeCaptionStyles(open);
  }, []);

  // Generation path fed the builder style. The hook's opts use the item's container-bg names.
  const captionOpts = useMemo(() => {
    const style = composerToStyle(s);
    return {
      ...style,
      template: "default" as const,
      captionMode: "body" as const,
      backgroundColor: style.containerBackgroundColor,
      backgroundOpacity: style.containerBackgroundOpacity ?? 0,
    };
  }, [s]);
  const { allMediaItems, captionAllItems, restyleExistingCaptions, hasAnyCaptioningInProgress } = useCaptionAllItems(captionOpts);

  // No captions → generate from the transcript. Captions → restyle the existing pages in place,
  // so text fixes and retimed pages survive.
  const applyLabel = hasAnyCaptioningInProgress ? "Generating…" : hasCaptions ? "Update style" : "Generate captions";
  // Pages that disagree on layout or animation carry per-page overrides an Update would flatten.
  const hasPerPageOverrides = useMemo(() => {
    if (captionItems.length < 2) return false;
    return new Set(captionItems.map((i) => i.bodyMode)).size > 1 || new Set(captionItems.map((i) => i.animationType)).size > 1;
  }, [captionItems]);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [confirmRegenOpen, setConfirmRegenOpen] = useState(false);

  const doApply = useCallback(() => {
    if (hasCaptions) restyleExistingCaptions();
    else captionAllItems();
    setIsDirty(false);
  }, [hasCaptions, restyleExistingCaptions, captionAllItems]);

  // Pages' "Regenerate pages" always rebuilds from the transcript, for when pagination is wrong.
  const regeneratePages = useCallback(() => {
    captionAllItems();
    setIsDirty(false);
  }, [captionAllItems]);

  const applyOnClick = useCallback(() => {
    if (hasCaptions && hasPerPageOverrides) return setConfirmResetOpen(true);
    doApply();
  }, [hasCaptions, hasPerPageOverrides, doApply]);
  const applyDisabled = hasAnyCaptioningInProgress || allMediaItems.length === 0;

  const tabs = [
    { key: "styles", title: "Styles", on: showStyle && styleView === "templates", onClick: openStyles, disabled: false },
    { key: "current", title: "Current", on: showStyle && styleView === "customizer", onClick: openCurrent, disabled: !hasCaptions && styleView !== "customizer" },
    { key: "pages", title: "Pages", on: showPages, onClick: () => setActiveTab("pages"), disabled: false },
  ];

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-app-bg">
      <ConfirmDialog
        open={confirmResetOpen}
        onOpenChange={setConfirmResetOpen}
        title="Reset per-page styles?"
        description="Some pages have their own layout or animation set in Pages. Updating the caption style resets every page to this style. Your text edits and timing are kept."
        confirmLabel="Update all pages"
        onConfirm={doApply}
      />
      <ConfirmDialog
        open={confirmRegenOpen}
        onOpenChange={setConfirmRegenOpen}
        title="Regenerate all pages?"
        description="Every page is rebuilt from the transcript at the current style. Text you have fixed here, and any per-page layout or animation changes, are discarded."
        confirmLabel="Regenerate"
        onConfirm={regeneratePages}
      />
      <SaveToBrandGuideDialog
        open={brandSaveOpen}
        onOpenChange={setBrandSaveOpen}
        kind="caption"
        mode={editingSavedStyle ? "update" : "create"}
        initialValues={
          editingSavedStyle
            ? { name: editingSavedStyle.name, whenToUse: editingSavedStyle.whenToUse, isDefault: editingSavedStyle.isDefault }
            : undefined
        }
        onSave={handleSaveBrandStyle}
      />

      <div role="tablist" className="flex h-8 shrink-0 items-stretch gap-4 border-b border-app-hairline px-3">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={tab.on}
            disabled={tab.disabled}
            title={tab.disabled ? "No captions on the video yet" : undefined}
            onClick={tab.onClick}
            className={cn(
              "relative flex items-center text-[12px] font-medium transition-colors",
              tab.on ? "text-ink" : "text-ink-3 hover:text-ink-2",
              tab.disabled && "cursor-not-allowed opacity-40",
            )}
          >
            {tab.title}
            {tab.on && <span className="absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-app-accent" />}
          </button>
        ))}
      </div>
      {showStyle && styleView === "templates" && (
        <div className="flex shrink-0 items-center gap-2 border-b border-app-hairline px-3 py-2">
          <div className="flex rounded-app bg-app-well p-0.5">
            {(
              [
                { v: "saved", label: `Yours (${savedStyles?.length ?? 0})` },
                { v: "presets", label: "Presets" },
              ] as const
            ).map((o) => (
              <button
                key={o.v}
                type="button"
                aria-pressed={templateSource === o.v}
                onClick={() => setTemplateSource(o.v)}
                className={cn(
                  "h-6 rounded-[3px] px-2.5 text-[11px] font-medium transition-colors",
                  templateSource === o.v ? "bg-app-raised text-ink" : "text-ink-2 hover:text-ink",
                )}
              >
                {o.label}
              </button>
            ))}
          </div>
          <span className="ml-auto truncate text-[11px] text-ink-3">Scrub to preview</span>
        </div>
      )}

      {showPages ? (
        <CaptionPagesPanel playerRef={playerRef} />
      ) : (
        <div className="min-h-0 min-w-0 flex-1 overflow-auto [scrollbar-gutter:stable]">
          <div className={styleView === "customizer" ? "" : "p-3"}>
            {styleView === "templates" ? (
              templateSource === "saved" ? (
                savedLoading && savedStyles === null ? (
                  <p className="py-10 text-center text-[11px] text-ink-3">Loading saved styles…</p>
                ) : !savedStyles || savedStyles.length === 0 ? (
                  <p className="py-10 text-center text-[11px] text-ink-3">No saved styles yet. Build a look in Current and save it.</p>
                ) : (
                  <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${STYLE_CARD_MIN_WIDTH}px, 1fr))` }}>
                    {sortBrandStyles(savedStyles).map((saved) => {
                      const scrubCfg: PreviewConfig = { ...saved.style, template: "default", captionMode: "body" };
                      return (
                        <SavedStyleCard
                          key={saved.id}
                          style={saved}
                          onApply={() => applySavedStyle(saved)}
                          onScrub={(p) => setPreview({ ...scrubCfg, scrubProgress: p })}
                          onLeave={restorePreview}
                        />
                      );
                    })}
                  </div>
                )
              ) : (
                <CaptionPresetGallery
                  minCardWidth={STYLE_CARD_MIN_WIDTH}
                  aspect="16 / 5"
                  selectedPresetId={appliedPresetId}
                  onSelect={(preset) => applyPreset(preset)}
                  onScrub={(card, prog) => setPreview({ ...card.scrubCfg, scrubProgress: prog })}
                  onLeave={restorePreview}
                />
              )
            ) : (
              <CaptionStyleBuilder state={s} set={set} onDraggingChange={setIsDragging} onFontHover={previewFont} />
            )}
          </div>
        </div>
      )}

      <div className="flex h-11 shrink-0 items-center gap-2 border-t border-app-hairline px-3">
        {showPages ? (
          <button
            type="button"
            className="le-btn-primary w-full"
            onClick={() => setConfirmRegenOpen(true)}
            disabled={hasAnyCaptioningInProgress || !hasCaptions}
          >
            <RotateCcw className={cn("size-3.5", hasAnyCaptioningInProgress && "animate-spin")} />
            {hasAnyCaptioningInProgress ? "Regenerating…" : "Regenerate pages"}
          </button>
        ) : (
          <>
            <span className="min-w-0 flex-1 truncate text-[11px] text-ink-3">
              {hasCaptions ? `Applies to all ${captionItems.length} ${captionItems.length === 1 ? "caption" : "captions"}` : "New captions use this style"}
            </span>
            {styleView === "customizer" && (
              <button type="button" onClick={() => setBrandSaveOpen(true)} className="le-btn-ghost">
                {editingSavedStyle ? "Update saved style" : "Save style"}
              </button>
            )}
            <button
              type="button"
              className="le-btn-primary"
              onClick={applyOnClick}
              disabled={applyDisabled}
              title={allMediaItems.length === 0 ? "Add a clip with speech to V1 first" : undefined}
            >
              {!hasCaptions && <SparkleIcon />}
              {applyLabel}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
