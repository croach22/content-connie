import React from "react";
import { InspectorField, InspectorFields } from "./components/inspector-field";
import { ChevronRight, Palette } from "lucide-react";
import { requestCaptionStyles } from "../captioning/open-caption-styles";
import {
  FEATURE_CAPTIONS_HIGHLIGHT_COLOR_CONTROL,
  FEATURE_CAPTIONS_PAGE_DURATION_CONTROL,
  FEATURE_COLOR_CONTROL,
  FEATURE_DIMENSIONS_CONTROL,
  FEATURE_FONT_FAMILY_CONTROL,
  FEATURE_FONT_STYLE_CONTROL,
  FEATURE_OPACITY_CONTROL,
  FEATURE_POSITION_CONTROL,
  FEATURE_ROTATION_CONTROL,
  FEATURE_TEXT_ALIGNMENT_CONTROL,
  FEATURE_TEXT_BACKGROUND_CONTROL,
  FEATURE_TEXT_DIRECTION_CONTROL,
  FEATURE_TEXT_FONT_SIZE_CONTROL,
  FEATURE_TEXT_LETTER_SPACING_CONTROL,
  FEATURE_TEXT_LINE_HEIGHT_CONTROL,
  FEATURE_TEXT_MAX_LINES_CONTROL,
  FEATURE_TEXT_SHADOW_CONTROL,
  FEATURE_TEXT_STROKE_COLOR_CONTROL,
  FEATURE_TEXT_STROKE_WIDTH_CONTROL,
} from "../flags";
import { CaptionsItem } from "../items/captions/captions-item-type";
import { ColorInspector } from "./color-inspector";
import { InspectorLabel } from "./components/inspector-label";
import {
  InspectorDivider,
  InspectorSection,
} from "./components/inspector-section";
import { AlignmentControls } from "./controls/alignment-controls";
import { BackgroundControls } from "./controls/background-controls";
import { PageDurationControls } from "./controls/caption-controls/page-duration-controls";
import { HighlightModeControls } from "./controls/caption-controls/highlight-mode-controls";
import { DimensionsControls } from "./controls/dimensions-controls";
import { FontFamilyControl } from "./controls/font-family-controls/font-family-controls";
import { FontSizeControls } from "./controls/font-size-controls";
import { FontStyleControls } from "./controls/font-style-controls/font-style-controls";
import { LetterSpacingControls } from "./controls/letter-spacing-controls";
import { LineHeightControls } from "./controls/line-height-controls";
import { MaxLinesControls } from "./controls/max-lines-controls";
import { OpacityControls } from "./controls/opacity-controls";
import { PositionControl } from "./controls/position-control";
import { RotationControl } from "./controls/rotation-controls";
import { ShadowControls } from "./controls/shadow-controls";
import { StrokeWidthControls } from "./controls/stroke-width-controls";
import { TextAlignmentControls } from "./controls/text-alignment-controls";
import { TextDirectionControls } from "./controls/text-direction-controls";

const CaptionsInspectorUnmemoized: React.FC<{
  displayItem: CaptionsItem;
  items: CaptionsItem[];
  selectedItemIds: string[];
}> = ({ displayItem, items, selectedItemIds }) => {
  const itemIds =
    selectedItemIds.length > 0 ? selectedItemIds : [displayItem.id];
  // Styled templates are gone — every caption is the basic (default) template.
  const isStyledTemplate = false;
  // Style lives on Captions → Current and applies to every page; these controls
  // edit only the selected page, so they're folded away and say so. Not
  // remembered open: a per-page editor showing by default is the confusion.
  const [overrideOpen, setOverrideOpen] = React.useState(false);
  const pageNumber =
    [...items]
      .sort((a, b) => a.from - b.from)
      .findIndex((i) => i.id === displayItem.id) + 1;

  return (
    <div>
      <div className="space-y-2 border-b border-black/[0.06] px-3 py-3">
        <p className="text-[11px] text-ink-2">
          {itemIds.length > 1
            ? `${itemIds.length} caption pages selected`
            : `Page ${pageNumber} of ${items.length}`}
        </p>
        <button
          type="button"
          onClick={requestCaptionStyles}
          className="flex h-8 w-full items-center justify-center gap-1.5 rounded-[var(--editor-control-radius)] bg-editor-starter-accent text-[12px] font-medium text-ink transition-[filter] hover:brightness-110"
        >
          <Palette className="size-3.5" />
          Style all captions
        </button>
        <p className="text-[10px] leading-snug text-ink-3">
          Font, colors and highlight for every page live in Captions → Current.
        </p>
      </div>
      <button
        type="button"
        onClick={() => setOverrideOpen((v) => !v)}
        aria-expanded={overrideOpen}
        className="flex h-8 w-full items-center gap-1 border-b border-black/[0.06] px-3 text-left text-[11px] font-semibold text-ink-2 hover:text-ink"
      >
        <ChevronRight
          className={`size-3 text-ink-3 transition-transform duration-150 ${
            overrideOpen ? "rotate-90" : ""
          }`}
        />
        Override {itemIds.length > 1 ? "the selected pages" : "this page"} only
      </button>
      {overrideOpen ? (
        <>
          {/* Caption TEXT, layout mode, and animation all live in the Pages editor,
          not here — one source of truth. This panel is styling only. */}
          {!isStyledTemplate && (
            <>
              <InspectorSection>
                <InspectorLabel>Typography</InspectorLabel>
                <InspectorFields>
                  {FEATURE_FONT_FAMILY_CONTROL && (
                    <FontFamilyControl
                      fontFamily={displayItem.fontFamily}
                      itemId={displayItem.id}
                      itemIds={itemIds}
                    />
                  )}
                  {FEATURE_FONT_STYLE_CONTROL && (
                    <InspectorField label="Weight">
                      <FontStyleControls
                        fontFamily={displayItem.fontFamily}
                        fontStyle={displayItem.fontStyle}
                        itemId={displayItem.id}
                        itemIds={itemIds}
                      />
                    </InspectorField>
                  )}
                  {FEATURE_TEXT_FONT_SIZE_CONTROL && (
                    <FontSizeControls
                      fontSize={displayItem.fontSize}
                      itemIds={itemIds}
                      itemType="captions"
                    />
                  )}
                  {FEATURE_COLOR_CONTROL && (
                    <ColorInspector
                      color={displayItem.color}
                      itemIds={itemIds}
                      colorType="color"
                      accessibilityLabel="Fill color"
                    />
                  )}
                  {FEATURE_TEXT_LINE_HEIGHT_CONTROL && (
                    <LineHeightControls
                      lineHeight={displayItem.lineHeight}
                      itemIds={itemIds}
                    />
                  )}
                  {FEATURE_TEXT_LETTER_SPACING_CONTROL && (
                    <LetterSpacingControls
                      letterSpacing={displayItem.letterSpacing}
                      itemIds={itemIds}
                    />
                  )}
                  {FEATURE_TEXT_ALIGNMENT_CONTROL && (
                    <TextAlignmentControls
                      align={displayItem.align}
                      itemIds={itemIds}
                    />
                  )}
                  {FEATURE_TEXT_DIRECTION_CONTROL && (
                    <TextDirectionControls
                      direction={displayItem.direction}
                      itemIds={itemIds}
                    />
                  )}
                </InspectorFields>
              </InspectorSection>
              <InspectorDivider />
              {FEATURE_CAPTIONS_HIGHLIGHT_COLOR_CONTROL && (
                <>
                  <InspectorSection>
                    <InspectorLabel>Highlight</InspectorLabel>
                    <InspectorFields>
                      <HighlightModeControls
                        highlightBackgroundEnabled={
                          displayItem.highlightBackgroundEnabled ?? false
                        }
                        itemIds={itemIds}
                      />
                      {FEATURE_COLOR_CONTROL && (
                        <ColorInspector
                          color={displayItem.highlightColor}
                          itemIds={itemIds}
                          colorType="highlightColor"
                          accessibilityLabel="Highlight color"
                          label="Color"
                        />
                      )}
                      {FEATURE_COLOR_CONTROL &&
                        displayItem.highlightBackgroundEnabled && (
                          <ColorInspector
                            color={
                              displayItem.highlightBackgroundColor ??
                              displayItem.highlightColor
                            }
                            itemIds={itemIds}
                            colorType="highlightBackgroundColor"
                            accessibilityLabel="Highlight background color"
                            label="Background"
                          />
                        )}
                    </InspectorFields>
                  </InspectorSection>
                  <InspectorDivider />
                </>
              )}
              <InspectorSection>
                <InspectorLabel>Stroke</InspectorLabel>
                <InspectorFields>
                  {FEATURE_TEXT_STROKE_COLOR_CONTROL && (
                    <ColorInspector
                      color={displayItem.strokeColor}
                      itemIds={itemIds}
                      colorType="strokeColor"
                      accessibilityLabel="Stroke color"
                      label="Color"
                    />
                  )}
                  {FEATURE_TEXT_STROKE_WIDTH_CONTROL && (
                    <StrokeWidthControls
                      strokeWidth={displayItem.strokeWidth}
                      itemIds={itemIds}
                    />
                  )}
                </InspectorFields>
              </InspectorSection>
              <InspectorDivider />
              {FEATURE_TEXT_BACKGROUND_CONTROL && (
                <>
                  <InspectorSection>
                    <InspectorLabel>Background</InspectorLabel>
                    <BackgroundControls
                      backgroundColor={displayItem.backgroundColor ?? "#000000"}
                      backgroundOpacity={displayItem.backgroundOpacity ?? 0}
                      itemIds={itemIds}
                    />
                  </InspectorSection>
                  <InspectorDivider />
                </>
              )}
              {FEATURE_TEXT_SHADOW_CONTROL && (
                <>
                  <InspectorSection>
                    <InspectorLabel>Shadow</InspectorLabel>
                    <ShadowControls
                      shadowColor={displayItem.shadowColor ?? "#000000"}
                      shadowOpacity={displayItem.shadowOpacity ?? 0}
                      shadowBlur={displayItem.shadowBlur ?? 0}
                      shadowOffsetX={displayItem.shadowOffsetX ?? 0}
                      shadowOffsetY={displayItem.shadowOffsetY ?? 0}
                      itemIds={itemIds}
                    />
                  </InspectorSection>
                  <InspectorDivider />
                </>
              )}
              <InspectorSection>
                <InspectorLabel>Captions</InspectorLabel>
                <InspectorFields>
                  {FEATURE_CAPTIONS_PAGE_DURATION_CONTROL && (
                    <PageDurationControls
                      pageDurationInMilliseconds={
                        displayItem.pageDurationInMilliseconds
                      }
                      itemIds={itemIds}
                    />
                  )}
                  {FEATURE_TEXT_MAX_LINES_CONTROL && (
                    <MaxLinesControls
                      maxLines={displayItem.maxLines}
                      itemIds={itemIds}
                    />
                  )}
                </InspectorFields>
              </InspectorSection>
              <InspectorDivider />
            </>
          )}
          <InspectorSection>
            <InspectorLabel>Layout</InspectorLabel>
            <InspectorFields>
              <AlignmentControls itemIds={itemIds} />
              {FEATURE_POSITION_CONTROL && (
                <PositionControl
                  left={displayItem.left}
                  top={displayItem.top}
                  itemIds={itemIds}
                />
              )}
              {FEATURE_DIMENSIONS_CONTROL && (
                <DimensionsControls
                  itemIds={itemIds}
                  height={displayItem.height}
                  width={displayItem.width}
                />
              )}
              {FEATURE_ROTATION_CONTROL && (
                <RotationControl
                  rotation={displayItem.rotation}
                  itemIds={itemIds}
                />
              )}
              {FEATURE_OPACITY_CONTROL && (
                <OpacityControls
                  opacity={displayItem.opacity}
                  itemIds={itemIds}
                />
              )}
            </InspectorFields>
          </InspectorSection>
        </>
      ) : null}
    </div>
  );
};

export const CaptionsInspector = React.memo(CaptionsInspectorUnmemoized);
