import { PicturePins } from "@/local/picture-pins";
import { PlayerRef } from "@remotion/player";
import { Loader2 } from "lucide-react";
import { useContext, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { StateInitializedContext } from "../context-provider";
import { DropHandler } from "../drop-handler";
import { PreviewSizeContext } from "../preview-size";
import { calculateCanvasTransformation } from "../utils/calculate-canvas-transformation";
import { CanvasTransformationContext } from "../utils/canvas-transformation-context";
import { Rect } from "../utils/fit-element-size-in-container";
import { EmptyCanvasContextMenuTrigger } from "./empty-canvas-context-menu-trigger";
import { RemotionPlayer } from "./player";
import { VideoOverlay } from "./video-overlay";
import { usePlayerScrubContext } from "../context/player-scrub-context";
import { useMediaProblems } from "../utils/find-asset-by-id";

const containerStyle = (options: {
  scale: number;
  xCorrection: number;
  yCorrection: number;
  width: number;
  height: number;
}): React.CSSProperties => {
  return {
    transform: `scale(${options.scale})`,
    marginLeft: options.xCorrection,
    marginTop: options.yCorrection,
    width: options.width,
    height: options.height,
    display: "flex",
    position: "absolute",
  };
};

// Spinner over the preview while the Player is buffering (4K seeks show black for seconds).
// Sits outside the scaled box so it stays the same size at any zoom; waits 250 ms so blips don't flash.
const BufferingSpinner = ({ playerRef }: { playerRef: React.RefObject<PlayerRef | null> }) => {
  const [waiting, setWaiting] = useState(false);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let p: PlayerRef | null = null;
    let poll: ReturnType<typeof setInterval> | undefined;
    const onWait = () => setWaiting(true);
    const onResume = () => setWaiting(false);
    const attach = () => {
      p = playerRef.current;
      if (!p) return false;
      p.addEventListener("waiting", onWait);
      p.addEventListener("resume", onResume);
      return true;
    };
    if (!attach()) poll = setInterval(() => attach() && clearInterval(poll), 200);
    return () => {
      clearInterval(poll);
      p?.removeEventListener("waiting", onWait);
      p?.removeEventListener("resume", onResume);
    };
  }, [playerRef]);
  useEffect(() => {
    if (!waiting) return setShown(false);
    const t = setTimeout(() => setShown(true), 250);
    return () => clearTimeout(t);
  }, [waiting]);
  if (!shown) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-[110] grid place-items-center">
      <div className="rounded-full bg-black/55 p-3">
        <Loader2 className="size-8 animate-spin text-white" />
      </div>
    </div>
  );
};

// Covers the picture until its first frame has loaded, so nobody watches black or half-drawn frames, and
// pauses any play until then. Lifts on the Player's first "resume"; if nothing starts buffering within a
// second the frame was already cached. Never stays longer than a minute. Listens from a layout effect so
// it is attached before the video layers start buffering.
const LoadingCover = ({ playerRef }: { playerRef: React.RefObject<PlayerRef | null> }) => {
  const [loaded, setLoaded] = useState(false);
  useLayoutEffect(() => {
    if (loaded) return;
    let p: PlayerRef | null = null;
    let poll: ReturnType<typeof setInterval> | undefined;
    let waited = false;
    const done = () => setLoaded(true);
    const onWait = () => (waited = true);
    const onPlay = () => playerRef.current?.pause();
    const attach = () => {
      p = playerRef.current;
      if (!p) return false;
      p.addEventListener("waiting", onWait);
      p.addEventListener("resume", done);
      p.addEventListener("play", onPlay);
      if (p.isPlaying()) p.pause();
      return true;
    };
    if (!attach()) poll = setInterval(() => attach() && clearInterval(poll), 100);
    const quiet = setTimeout(() => !waited && done(), 1000);
    const cap = setTimeout(done, 60000);
    return () => {
      clearInterval(poll);
      clearTimeout(quiet);
      clearTimeout(cap);
      p?.removeEventListener("waiting", onWait);
      p?.removeEventListener("resume", done);
      p?.removeEventListener("play", onPlay);
    };
  }, [playerRef, loaded]);
  if (loaded) return null;
  return (
    <div className="absolute inset-0 z-[111] grid place-items-center bg-[#151515]" role="status" aria-label="Loading assets">
      <div className="flex flex-col items-center gap-3 text-white/80">
        <Loader2 className="size-7 animate-spin" />
        <span className="text-[13px] font-medium">Loading assets</span>
      </div>
    </div>
  );
};

// Names the files the preview couldn't open (find-asset-by-id.ts); their items show nothing instead of loading forever.
const MediaProblems = () => {
  const problems = useMediaProblems();
  if (!problems.length) return null;
  const name = (url: string) => {
    const u = new URL(url, window.location.origin);
    return decodeURIComponent(u.searchParams.get("path") ?? u.pathname).split("/").pop();
  };
  return (
    <div className="absolute inset-x-3 top-3 z-[112] rounded-lg bg-black/75 px-3 py-2 text-[12.5px] leading-snug text-white" role="alert">
      {problems.slice(0, 3).map((p) => (
        <div key={p.url}>
          Can't open {name(p.url)}: {p.why}.
        </div>
      ))}
      {problems.length > 3 && <div>and {problems.length - 3} more.</div>}
    </div>
  );
};

export const ScaledPlayer = ({
  compositionHeight,
  compositionWidth,
  loop,
  playerRef,
  fps,
  canvasSize,
  framesShownInTimeline,
  canvasRef,
}: {
  compositionHeight: number;
  compositionWidth: number;
  loop: boolean;
  playerRef: React.RefObject<PlayerRef | null>;
  fps: number;
  canvasSize: Rect | null;
  framesShownInTimeline: number;
  canvasRef: React.RefObject<HTMLDivElement | null>;
}) => {
  const { size: previewSize } = useContext(PreviewSizeContext);

  const canvasTransformation = useMemo(() => {
    if (!canvasSize) {
      return {
        scale: 1,
        xCorrection: 0,
        yCorrection: 0,
        centerX: 0,
        centerY: 0,
      };
    }

    return calculateCanvasTransformation({
      canvasSize,
      compositionHeight: compositionHeight,
      compositionWidth: compositionWidth,
      previewSize: previewSize.size,
    });
  }, [canvasSize, compositionHeight, compositionWidth, previewSize.size]);

  const hasCanvasSize = useMemo(() => {
    return !!canvasSize;
  }, [canvasSize]);

  const initialized = useContext(StateInitializedContext);

  const playerScrubContext = usePlayerScrubContext();

  const outer: React.CSSProperties = useMemo(() => {
    return {
      width: compositionWidth * canvasTransformation.scale,
      height: compositionHeight * canvasTransformation.scale,
      display: "flex",
      flexDirection: "column",
      position: "absolute",
      left: canvasTransformation.centerX - previewSize.translation.x,
      top: canvasTransformation.centerY - previewSize.translation.y,
      justifyContent: "flex-start",
      alignItems: "normal",
      backgroundColor: "black",
      opacity: hasCanvasSize && initialized ? 1 : 0,
    };
  }, [
    canvasTransformation,
    compositionHeight,
    compositionWidth,
    previewSize,
    hasCanvasSize,
    initialized,
  ]);

  const style = useMemo(() => {
    return containerStyle({
      scale: canvasTransformation.scale,
      xCorrection: canvasTransformation.xCorrection,
      yCorrection: canvasTransformation.yCorrection,
      width: compositionWidth,
      height: compositionHeight,
    });
  }, [canvasTransformation, compositionWidth, compositionHeight]);

  return (
    <EmptyCanvasContextMenuTrigger
      playerRef={playerRef}
      canvasTransformation={canvasTransformation}
      previewSize={previewSize}
      canvasRef={canvasRef}
    >
      <DropHandler
        playerRef={playerRef}
        compositionHeight={compositionHeight}
        compositionWidth={compositionWidth}
        context="timeline"
      >
        <CanvasTransformationContext.Provider value={canvasTransformation}>
          <div style={outer} data-picture>
            <div style={style}>
              <RemotionPlayer
                compositionHeight={compositionHeight}
                compositionWidth={compositionWidth}
                loop={loop}
                playerRef={playerRef}
                durationInFrames={framesShownInTimeline}
                fps={fps}
              />
              {/* Video overlay positioned at the same level as RemotionPlayer */}
              {playerScrubContext.overlayState.isVisible &&
                !playerScrubContext.overlayState.itemId && (
                  <VideoOverlay
                    trickplayUrl={playerScrubContext.overlayState.trickplayUrl}
                    currentTime={playerScrubContext.overlayState.currentTime}
                    isVisible={playerScrubContext.overlayState.isVisible}
                    durationInSeconds={
                      playerScrubContext.overlayState.trickplayDurationInSeconds
                    }
                  />
                )}
            </div>
            <BufferingSpinner playerRef={playerRef} />
            <LoadingCover playerRef={playerRef} />
            <MediaProblems />
            <PicturePins playerRef={playerRef} />
          </div>
        </CanvasTransformationContext.Provider>
      </DropHandler>
    </EmptyCanvasContextMenuTrigger>
  );
};
