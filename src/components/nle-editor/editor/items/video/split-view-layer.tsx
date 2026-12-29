import React, { useMemo } from "react";
import { Video } from "@remotion/media";
import { useVideoConfig, type VolumeProp } from "remotion";
import type { SplitDivider } from "./video-item-type";

type Window = { x: number; y: number; w: number; h: number };

/**
 * One half of a split: a clipped pane, with the whole source scaled inside it so
 * that `win` — a fraction of the source — is what the pane shows.
 *
 * Everything is derived from the fractions, so no source pixel size is needed:
 * a window covering half the width means the source is drawn twice the pane's
 * width, and the offset follows from where the window starts.
 */
const Pane: React.FC<{
  src: string;
  win: Window;
  top: number;
  height: number;
  width: number;
  trimBefore: number;
  trimAfter: number;
  playbackRate: number;
  volume: VolumeProp;
  muted: boolean;
  isBlob: boolean;
}> = ({
  src,
  win,
  top,
  height,
  width,
  trimBefore,
  trimAfter,
  playbackRate,
  volume,
  muted,
  isBlob,
}) => {
  const outerStyle: React.CSSProperties = useMemo(
    () => ({
      position: "absolute",
      left: 0,
      top,
      width,
      height,
      overflow: "hidden",
    }),
    [top, width, height],
  );

  const innerStyle: React.CSSProperties = useMemo(() => {
    const projectedWidth = win.w > 0 ? width / win.w : width;
    const projectedHeight = win.h > 0 ? height / win.h : height;
    return {
      position: "absolute",
      left: -win.x * projectedWidth,
      top: -win.y * projectedHeight,
      width: projectedWidth,
      height: projectedHeight,
      maxWidth: "unset",
    };
  }, [win.x, win.y, win.w, win.h, width, height]);

  return (
    <div style={outerStyle}>
      <Video
        src={src}
        trimBefore={trimBefore}
        trimAfter={trimAfter}
        volume={volume}
        muted={muted}
        playbackRate={playbackRate}
        style={innerStyle}
        // The element is already sized to the source's own proportions, so the
        // scale is uniform and "fill" simply honours that box. "cover" would
        // re-fit it and undo the crop.
        objectFit="fill"
        fallbackOffthreadVideoProps={{
          acceptableTimeShiftInSeconds: 3.5,
          pauseWhenBuffering: true,
          crossOrigin: isBlob ? undefined : "anonymous",
        }}
      />
    </div>
  );
};

type PaneSource = { src: string; trimBefore: number; trimAfter: number };

export const SplitViewLayer: React.FC<{
  src: string;
  split: { top: Window; bottom: Window; divider?: SplitDivider };
  /** Per-pane source override — a multicam pane showing another camera. */
  topSource?: PaneSource;
  bottomSource?: PaneSource;
  trimBefore: number;
  trimAfter: number;
  playbackRate: number;
  volume: VolumeProp;
  muted: boolean;
  opacity: number;
  isBlob: boolean;
}> = ({
  src,
  split,
  topSource,
  bottomSource,
  trimBefore,
  trimAfter,
  playbackRate,
  volume,
  muted,
  opacity,
  isBlob,
}) => {
  const { width, height } = useVideoConfig();
  const paneHeight = height / 2;

  const style: React.CSSProperties = useMemo(
    () => ({
      position: "absolute",
      left: 0,
      top: 0,
      width,
      height,
      opacity,
    }),
    [width, height, opacity],
  );

  const shared = {
    src,
    width,
    height: paneHeight,
    trimBefore,
    trimAfter,
    playbackRate,
    isBlob,
  };

  return (
    <div style={style}>
      {/* Both panes decode the same source. Only one may carry the audio, or
          the clip plays twice over itself. */}
      <Pane
        {...shared}
        {...topSource}
        win={split.top}
        top={0}
        volume={volume}
        muted={muted}
      />
      <Pane
        {...shared}
        {...bottomSource}
        win={split.bottom}
        top={paneHeight}
        volume={0}
        muted
      />
      {split.divider && <Divider divider={split.divider} y={paneHeight} width={width} />}
    </div>
  );
};

/** The seam line, drawn over both panes, with its tag centred on it. */
const Divider: React.FC<{ divider: SplitDivider; y: number; width: number }> = ({ divider, y, width }) => {
  const { color, px, tag } = divider;
  return (
    <>
      <div style={{ position: "absolute", left: 0, top: y - px / 2, width, height: px, backgroundColor: color }} />
      {tag && (
        <div
          style={{
            position: "absolute",
            left: "50%",
            top: y,
            transform: "translate(-50%, -50%)",
            padding: `${Math.round(px * 1.2)}px ${Math.round(px * 3)}px`,
            backgroundColor: tag.background,
            color: tag.color,
            fontFamily: "'Poppins', sans-serif",
            fontWeight: 800,
            fontStyle: "italic",
            fontSize: Math.max(18, px * 5),
            letterSpacing: 1,
            lineHeight: 1,
            whiteSpace: "nowrap",
          }}
        >
          {tag.text}
        </div>
      )}
    </>
  );
};
