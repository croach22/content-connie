import React, { useMemo } from "react";
import { Video } from "@remotion/media";
import { useVideoConfig } from "remotion";

/**
 * Blur radius as a fraction of the composition's shorter edge, so the effect
 * reads the same on a 1080x1920 reel as on a 1920x1080 landscape canvas.
 */
const BLUR_RATIO = 0.04;

/**
 * The background is scaled past the canvas edge so the blur's own transparent
 * falloff never reaches a visible border.
 */
const OVERSCAN = 1.12;

/**
 * The background is decoded and blurred at 1/Nth of canvas resolution, then
 * scaled back up. A large-radius blur is the expensive part of this effect and
 * its cost scales with surface area; the detail lost is detail the blur was
 * about to destroy anyway.
 */
const DOWNSCALE = 4;

export const BackgroundBlurLayer: React.FC<{
  src: string;
  trimBefore: number;
  trimAfter: number;
  playbackRate: number;
  opacity: number;
  isBlob: boolean;
}> = ({ src, trimBefore, trimAfter, playbackRate, opacity, isBlob }) => {
  const { width, height } = useVideoConfig();

  const outerStyle: React.CSSProperties = useMemo(
    () => ({
      position: "absolute",
      left: 0,
      top: 0,
      width,
      height,
      overflow: "hidden",
      opacity,
    }),
    [width, height, opacity],
  );

  const innerStyle: React.CSSProperties = useMemo(() => {
    const totalScale = DOWNSCALE * OVERSCAN;
    // The blur is applied before the scale-up, so divide by the total scale to
    // land on BLUR_RATIO of the shorter edge once the element is enlarged.
    const blurPx = (Math.min(width, height) * BLUR_RATIO) / totalScale;

    return {
      position: "absolute",
      left: "50%",
      top: "50%",
      width: width / DOWNSCALE,
      height: height / DOWNSCALE,
      maxWidth: "unset",
      objectFit: "cover",
      transformOrigin: "center center",
      transform: `translate(-50%, -50%) scale(${totalScale})`,
      filter: `blur(${blurPx}px)`,
    };
  }, [width, height]);

  return (
    <div style={outerStyle}>
      <Video
        src={src}
        trimBefore={trimBefore}
        trimAfter={trimAfter}
        muted
        volume={0}
        playbackRate={playbackRate}
        style={innerStyle}
        objectFit="cover"
        fallbackOffthreadVideoProps={{
          acceptableTimeShiftInSeconds: 3.5,
          pauseWhenBuffering: true,
          crossOrigin: isBlob ? undefined : "anonymous",
        }}
      />
    </div>
  );
};
