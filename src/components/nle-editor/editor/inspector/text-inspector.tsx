import React, { useCallback, useMemo } from "react";
import {
  FEATURE_COLOR_CONTROL,
  FEATURE_DIMENSIONS_CONTROL,
  FEATURE_FONT_FAMILY_CONTROL,
  FEATURE_OPACITY_CONTROL,
  FEATURE_POSITION_CONTROL,
  FEATURE_ROTATION_CONTROL,
  FEATURE_TEXT_ALIGNMENT_CONTROL,
  FEATURE_TEXT_DIRECTION_CONTROL,
  FEATURE_TEXT_FONT_SIZE_CONTROL,
  FEATURE_TEXT_VALUE_CONTROL,
} from "../flags";
import { TextItem } from "../items/text/text-item-type";
import { ColorInspector } from "./color-inspector";
import { InspectorField, InspectorFields } from "./components/inspector-field";
import { InspectorGroup } from "./components/inspector-group";
import { InspectorLabel } from "./components/inspector-label";
import {
  InspectorDivider,
  InspectorSection,
} from "./components/inspector-section";
import { AlignmentControls } from "./controls/alignment-controls";
import { BackgroundControls } from "./controls/background-controls";
import { BorderRadiusControl } from "./controls/border-radius-controls";
import { DimensionsControls } from "./controls/dimensions-controls";
import { FontFamilyControl } from "./controls/font-family-controls/font-family-controls";
import { FontSizeControls } from "./controls/font-size-controls";
import { FontStyleControls } from "./controls/font-style-controls/font-style-controls";
import { LetterSpacingControls } from "./controls/letter-spacing-controls";
import { LineHeightControls } from "./controls/line-height-controls";
import { OpacityControls } from "./controls/opacity-controls";
import { PaddingControl } from "./controls/padding-controls";
import { PositionControl } from "./controls/position-control";
import { RotationControl } from "./controls/rotation-controls";
import { ShadowControls } from "./controls/shadow-controls";
import { StrokeWidthControls } from "./controls/stroke-width-controls";
import { TextAlignmentControls } from "./controls/text-alignment-controls";
import { TextAnimationControls } from "./controls/text-animation-controls";
import { TextDirectionControls } from "./controls/text-direction-controls";
import { TextValueControls } from "./controls/text-value-controls/text-value-controls";
import { useWriteContext } from "../utils/use-context";
import { changeItems } from "../state/actions/change-items";

const SHADOW_PRESETS = [
  {
    value: "none",
    label: "None",
    props: {
      shadowOpacity: 0,
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
    },
  },
  {
    value: "soft",
    label: "Soft",
    props: {
      shadowOpacity: 0.6,
      shadowBlur: 12,
      shadowOffsetX: 2,
      shadowOffsetY: 2,
    },
  },
  {
    value: "hard",
    label: "Hard",
    props: {
      shadowOpacity: 0.85,
      shadowBlur: 0,
      shadowOffsetX: 4,
      shadowOffsetY: 4,
    },
  },
] as const;

function getShadowMode(item: TextItem): "none" | "soft" | "hard" {
  if (!item.shadowOpacity || item.shadowOpacity <= 0) return "none";
  if (item.shadowBlur === 0) return "hard";
  return "soft";
}

/** An effect row: a switch in the header, its settings only while it's on. */
const StyleToggle: React.FC<{
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
  children: React.ReactNode;
}> = ({ label, on, onChange, children }) => {
  return (
    <div>
      <div className="flex h-[26px] items-center justify-between">
        <span className="text-[11px] text-ink-2">{label}</span>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={label}
          onClick={() => onChange(!on)}
          className={`relative h-4 w-7 rounded-full transition-colors ${
            on ? "bg-editor-starter-accent" : "bg-black/15"
          }`}
        >
          <span
            className={`absolute top-0.5 size-3 rounded-full bg-white transition-[left] ${
              on ? "left-[14px]" : "left-0.5"
            }`}
          />
        </button>
      </div>
      {on && (
        <div className="mt-1.5 flex flex-col gap-1.5 border-l border-black/[0.08] pl-2">
          {children}
        </div>
      )}
    </div>
  );
};

const TextInspectorUnmemoized: React.FC<{
  item: TextItem;
  selectedItemIds: string[];
}> = ({ item, selectedItemIds }) => {
  const { setState } = useWriteContext();
  const itemIds = useMemo(
    () => (selectedItemIds.length > 0 ? selectedItemIds : [item.id]),
    [selectedItemIds, item.id],
  );

  const shadowMode = getShadowMode(item);
  const isUppercase = item.textTransform === "uppercase";

  const setShadowMode = useCallback(
    (mode: "none" | "soft" | "hard") => {
      const preset = SHADOW_PRESETS.find((p) => p.value === mode)!;
      setState({
        update: (state) =>
          changeItems(state, itemIds, (i) => ({ ...i, ...preset.props })),
        commitToUndoStack: true,
      });
    },
    [setState, itemIds],
  );

  // Switching an effect off zeroes the one field that draws it; on restores a
  // visible default. Colors and other settings are left as they were.
  const setStyle = useCallback(
    (props: Partial<Pick<TextItem, "strokeWidth" | "backgroundOpacity">>) => {
      setState({
        update: (state) =>
          changeItems(state, itemIds, (i) => ({ ...i, ...props })),
        commitToUndoStack: true,
      });
    },
    [setState, itemIds],
  );

  const toggleUppercase = useCallback(() => {
    setState({
      update: (state) =>
        changeItems(state, itemIds, (i) => ({
          ...i,
          textTransform: isUppercase
            ? ("none" as const)
            : ("uppercase" as const),
        })),
      commitToUndoStack: true,
    });
  }, [setState, itemIds, isUppercase]);

  return (
    <div>
      {FEATURE_TEXT_VALUE_CONTROL && (
        <>
          <InspectorSection>
            <InspectorLabel>Text</InspectorLabel>
            <TextValueControls
              text={item.text}
              itemId={item.id}
              direction={item.direction}
              align={item.align}
            />
          </InspectorSection>
          <InspectorDivider />
        </>
      )}

      {/* Typography first, layout last: what you change most sits highest. */}
      <InspectorGroup id="text.typography" title="Typography">
        <InspectorFields>
          {FEATURE_FONT_FAMILY_CONTROL && (
            <FontFamilyControl fontFamily={item.fontFamily} itemId={item.id} />
          )}
          {FEATURE_TEXT_FONT_SIZE_CONTROL && (
            <FontSizeControls
              fontSize={item.fontSize}
              itemIds={itemIds}
              itemType="text"
            />
          )}
          <InspectorField label="Weight">
            <div className="flex items-center gap-1">
              {FEATURE_FONT_FAMILY_CONTROL && (
                <FontStyleControls
                  fontFamily={item.fontFamily}
                  fontStyle={item.fontStyle}
                  itemId={item.id}
                  itemIds={itemIds}
                />
              )}
              <button
                type="button"
                onClick={toggleUppercase}
                aria-pressed={isUppercase}
                className={`h-[26px] shrink-0 rounded-[var(--editor-control-radius)] px-2 text-[10px] font-bold transition-colors ${
                  isUppercase
                    ? "bg-blue-600 text-white"
                    : "bg-editor-control text-ink-2 hover:text-ink"
                }`}
                title="All Caps"
              >
                AA
              </button>
            </div>
          </InspectorField>
          {FEATURE_COLOR_CONTROL && (
            <ColorInspector
              color={item.color}
              itemIds={itemIds}
              colorType="color"
              accessibilityLabel="Text color"
            />
          )}
          <LineHeightControls lineHeight={item.lineHeight} itemIds={itemIds} />
          <LetterSpacingControls
            letterSpacing={item.letterSpacing}
            itemIds={itemIds}
          />
          {FEATURE_TEXT_ALIGNMENT_CONTROL && (
            <TextAlignmentControls align={item.align} itemIds={itemIds} />
          )}
          {FEATURE_TEXT_DIRECTION_CONTROL && (
            <TextDirectionControls
              direction={item.direction}
              itemIds={itemIds}
            />
          )}
        </InspectorFields>
      </InspectorGroup>

      <InspectorGroup id="text.style" title="Style">
        <div className="flex flex-col gap-2">
          <StyleToggle
            label="Stroke"
            on={item.strokeWidth > 0}
            onChange={(on) => setStyle({ strokeWidth: on ? 4 : 0 })}
          >
            <ColorInspector
              color={item.strokeColor}
              itemIds={itemIds}
              colorType="strokeColor"
              accessibilityLabel="Stroke color"
              label="Color"
            />
            <StrokeWidthControls
              strokeWidth={item.strokeWidth}
              itemIds={itemIds}
            />
          </StyleToggle>
          <StyleToggle
            label="Background"
            on={item.backgroundOpacity > 0}
            onChange={(on) => setStyle({ backgroundOpacity: on ? 0.6 : 0 })}
          >
            <BackgroundControls
              backgroundColor={item.backgroundColor}
              backgroundOpacity={item.backgroundOpacity}
              itemIds={itemIds}
            />
            <BorderRadiusControl
              borderRadius={item.borderRadius ?? 0}
              itemId={item.id}
            />
            <PaddingControl padding={item.padding ?? 0} itemId={item.id} />
          </StyleToggle>
          <StyleToggle
            label="Shadow"
            on={shadowMode !== "none"}
            onChange={(on) => setShadowMode(on ? "soft" : "none")}
          >
            <InspectorField label="Preset">
              <div className="inline-flex gap-1">
                {SHADOW_PRESETS.filter((p) => p.value !== "none").map(
                  (preset) => (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => setShadowMode(preset.value)}
                      className={`cursor-pointer rounded px-3 py-1 text-[10px] font-medium transition-colors ${
                        shadowMode === preset.value
                          ? "bg-blue-600 text-white"
                          : "bg-black/5 text-ink-2 hover:bg-black/10 hover:text-ink"
                      }`}
                    >
                      {preset.label}
                    </button>
                  ),
                )}
              </div>
            </InspectorField>
            <ShadowControls
              shadowColor={item.shadowColor}
              shadowOpacity={item.shadowOpacity}
              shadowBlur={item.shadowBlur}
              shadowOffsetX={item.shadowOffsetX}
              shadowOffsetY={item.shadowOffsetY}
              itemIds={itemIds}
            />
          </StyleToggle>
        </div>
      </InspectorGroup>

      <InspectorGroup id="text.animation" title="Animation" defaultOpen={false}>
        <TextAnimationControls
          animationType={item.animationType}
          itemIds={itemIds}
        />
      </InspectorGroup>

      <InspectorGroup id="text.layout" title="Layout" defaultOpen={false}>
        <InspectorFields>
          <AlignmentControls itemIds={itemIds} />
          {FEATURE_POSITION_CONTROL && (
            <PositionControl
              left={item.left}
              top={item.top}
              itemIds={itemIds}
            />
          )}
          {FEATURE_DIMENSIONS_CONTROL && (
            <DimensionsControls
              itemIds={itemIds}
              height={item.height}
              width={item.width}
            />
          )}
          {FEATURE_ROTATION_CONTROL && (
            <RotationControl rotation={item.rotation} itemIds={itemIds} />
          )}
          {FEATURE_OPACITY_CONTROL && (
            <OpacityControls opacity={item.opacity} itemIds={itemIds} />
          )}
        </InspectorFields>
      </InspectorGroup>
    </div>
  );
};

export const TextInspector = React.memo(TextInspectorUnmemoized);
