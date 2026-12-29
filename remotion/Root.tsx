// One composition, "Main". Size, fps and length come from the project passed as input props,
// so a 29.97 project renders at 29.97 (a fixed 30 would round it).
import React from "react";
import { Composition } from "remotion";
import { CompositionWithContexts, type CompositionWithContextsProps } from "@/components/nle-editor/remotion/main";
import { getCompositionDuration } from "@/components/nle-editor/editor/utils/get-composition-duration";

export type RenderProps = CompositionWithContextsProps & { fps: number };

export const Root: React.FC = () => (
  <Composition
    id="Main"
    component={CompositionWithContexts as unknown as React.FC<RenderProps>}
    width={1080}
    height={1920}
    fps={30}
    durationInFrames={1}
    defaultProps={{ tracks: [], assets: {}, items: {}, compositionWidth: 1080, compositionHeight: 1920, fontInfos: {}, fps: 30 } as RenderProps}
    calculateMetadata={({ props }) => ({
      width: props.compositionWidth,
      height: props.compositionHeight,
      fps: props.fps,
      durationInFrames: Math.max(1, getCompositionDuration(Object.values(props.items))),
    })}
  />
);
