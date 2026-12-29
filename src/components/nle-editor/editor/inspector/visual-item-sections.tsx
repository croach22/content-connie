import React from "react";
import {
  FEATURE_ALIGNMENT_CONTROL,
  FEATURE_BORDER_RADIUS_CONTROL,
  FEATURE_CROP_CONTROL,
  FEATURE_CROPPING,
  FEATURE_DIMENSIONS_CONTROL,
  FEATURE_OPACITY_CONTROL,
  FEATURE_POSITION_CONTROL,
  FEATURE_ROTATION_CONTROL,
  FEATURE_VISUAL_FADE_CONTROL,
} from "../flags";
import { GifItem } from "../items/gif/gif-item-type";
import { ImageItem } from "../items/image/image-item-type";
import { VideoItem } from "../items/video/video-item-type";
import { InspectorFields } from "./components/inspector-field";
import { InspectorGroup } from "./components/inspector-group";
import { AlignmentControls } from "./controls/alignment-controls";
import { BorderRadiusControl } from "./controls/border-radius-controls";
import { CropControls } from "./controls/crop-controls";
import { PlaceControls, TimingAndLink } from "./controls/graphic-controls";
import { DimensionsControls } from "./controls/dimensions-controls";
import { FadeControls } from "./controls/fade-controls";
import { OpacityControls } from "./controls/opacity-controls";
import { PositionControl } from "./controls/position-control";
import { RotationControl } from "./controls/rotation-controls";

/**
 * The main pane for anything with pixels — video, image, GIF: where it sits,
 * how it looks, how it's cut down. One component so the three inspectors can't
 * drift apart. Video passes the box under the playhead (`box`/`timelineFrame`),
 * since a reframed clip is edited per chapter, not on the item's own box.
 */
export const VisualItemSections: React.FC<{
  item: VideoItem | ImageItem | GifItem;
  itemIds: string[];
  box?: { left: number; top: number; width: number; height: number };
  timelineFrame?: number;
  /** Replaces the position and size rows, e.g. on a split-layout chapter. */
  layoutNote?: React.ReactNode;
  appearanceExtra?: React.ReactNode;
  /** An A-roll piece: position and scale only, no align, size, rotation or appearance. */
  basic?: boolean;
  /** A graphic: place by preset plus scale, its appearance, and its timing. */
  graphic?: boolean;
}> = ({
  item,
  itemIds,
  box = item,
  timelineFrame,
  layoutNote,
  appearanceExtra,
  basic,
  graphic,
}) => {
  const scope = item.type;
  if (basic)
    return (
      <InspectorGroup id={`${scope}.position`} title="Position & scale">
        <InspectorFields>
          {layoutNote ?? (
            <>
              <PositionControl
                left={box.left}
                top={box.top}
                itemId={item.id}
                itemIds={itemIds}
                timelineFrame={timelineFrame}
              />
              <DimensionsControls
                itemIds={itemIds}
                height={box.height}
                width={box.width}
                timelineFrame={timelineFrame}
                scaleOnly
              />
            </>
          )}
          <p className="text-[11px] text-ink-3">
            Reframe frames this piece; these move it on top of that.
          </p>
        </InspectorFields>
      </InspectorGroup>
    );
  return (
    <>
      <InspectorGroup
        id={`${scope}.transform`}
        title={graphic ? "Position & scale" : "Transform"}
      >
        <InspectorFields>
          {graphic && !layoutNote ? (
            <>
              <PlaceControls item={{ ...item, ...box }} itemIds={itemIds} />
              <PositionControl
                left={box.left}
                top={box.top}
                itemId={item.id}
                itemIds={itemIds}
                timelineFrame={timelineFrame}
              />
              <DimensionsControls
                itemIds={itemIds}
                height={box.height}
                width={box.width}
                timelineFrame={timelineFrame}
                scaleOnly
              />
            </>
          ) : (
            (layoutNote ?? (
              <>
                {FEATURE_ALIGNMENT_CONTROL && (
                  <AlignmentControls
                    itemIds={itemIds}
                    timelineFrame={timelineFrame}
                  />
                )}
                {FEATURE_POSITION_CONTROL && (
                  <PositionControl
                    left={box.left}
                    top={box.top}
                    itemId={item.id}
                    itemIds={itemIds}
                    timelineFrame={timelineFrame}
                  />
                )}
                {FEATURE_DIMENSIONS_CONTROL && (
                  <DimensionsControls
                    itemIds={itemIds}
                    height={box.height}
                    width={box.width}
                    timelineFrame={timelineFrame}
                  />
                )}
              </>
            ))
          )}
          {FEATURE_ROTATION_CONTROL && !graphic && (
            <RotationControl rotation={item.rotation} itemIds={itemIds} />
          )}
        </InspectorFields>
      </InspectorGroup>

      {/* Fades belong here, not with speed: fading is how a clip looks. */}
      <InspectorGroup id={`${scope}.appearance`} title="Appearance">
        <InspectorFields>
          {FEATURE_OPACITY_CONTROL && (
            <OpacityControls opacity={item.opacity} itemId={item.id} />
          )}
          {FEATURE_BORDER_RADIUS_CONTROL && (
            <BorderRadiusControl
              borderRadius={item.borderRadius}
              itemId={item.id}
            />
          )}
          {FEATURE_VISUAL_FADE_CONTROL && (
            <FadeControls
              fadeInDuration={item.fadeInDurationInSeconds}
              fadeOutDuration={item.fadeOutDurationInSeconds}
              itemId={item.id}
              durationInFrames={item.durationInFrames}
            />
          )}
          {appearanceExtra}
        </InspectorFields>
      </InspectorGroup>

      {graphic && (
        <InspectorGroup id={`${scope}.timing`} title="Timing">
          <InspectorFields>
            <TimingAndLink item={item} />
          </InspectorFields>
        </InspectorGroup>
      )}

      {FEATURE_CROPPING && FEATURE_CROP_CONTROL && (
        <InspectorGroup id={`${scope}.crop`} title="Crop" defaultOpen={false}>
          <CropControls itemId={item.id} />
        </InspectorGroup>
      )}
    </>
  );
};
