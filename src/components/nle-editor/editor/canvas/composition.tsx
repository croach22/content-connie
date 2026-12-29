import { PlayerRef } from "@remotion/player";
import { useContext } from "react";
import { AbsoluteFill, getRemotionEnvironment, useVideoConfig } from "remotion";
import { CaptionPreviewContext } from "../caption-preview-context";
import { TextPresetPreviewContext } from "../text-preset-preview-context";
import { EditModeContext } from "../edit-mode";
import { SortedOutlines } from "../selection-border/sorted-outlines";
import { isTimelineEmpty } from "../utils/is-timeline-empty";
import { useTracks } from "../utils/use-context";
import { CaptionPreviewOverlay } from "./caption-preview-overlay";
import { TextPresetPreviewOverlay } from "./text-preset-preview-overlay";
import { EmptyCanvasPlaceholder } from "./empty-canvas-placeholder";
import { Layers } from "./layers";
import { SolidDrawingTool } from "./solid-drawing-tool";
import { TextInsertionTool } from "./text-insertion-tool";

export type MainCompositionProps = {
  playerRef: React.RefObject<PlayerRef | null> | null;
};

export const MainComposition: React.FC<MainCompositionProps> = ({
  playerRef,
}) => {
  const { editMode } = useContext(EditModeContext);
  const { tracks } = useTracks();
  const { config: captionPreview } = useContext(CaptionPreviewContext);
  const { config: textPresetPreview } = useContext(TextPresetPreviewContext);
  const { width, height } = useVideoConfig();

  return (
    <AbsoluteFill>
      <Layers tracks={tracks} />
      {captionPreview ? (
        // Spread the config — field names are shared (CaptionBasicStyle), so a
        // newly-added style field can't be dropped from this canvas preview.
        <CaptionPreviewOverlay
          {...captionPreview}
          compositionWidth={width}
          compositionHeight={height}
        />
      ) : null}
      {textPresetPreview ? (
        <TextPresetPreviewOverlay
          lines={textPresetPreview.lines}
          compositionWidth={width}
          compositionHeight={height}
        />
      ) : null}
      {getRemotionEnvironment().isPlayer ? <SortedOutlines /> : null}
      {isTimelineEmpty(tracks) ? <EmptyCanvasPlaceholder /> : null}
      {editMode === "draw-solid" && playerRef ? (
        <SolidDrawingTool playerRef={playerRef} />
      ) : null}
      {editMode === "create-text" && playerRef ? (
        <TextInsertionTool playerRef={playerRef} />
      ) : null}
    </AbsoluteFill>
  );
};
