import React, { useEffect, useMemo, useState } from "react";
import { useSpriteSheets } from "@/hooks/use-sprites";
import KeyframeTile from "@/components/keyframe-tile";
import { useAssetIfApplicable } from "../../utils/use-context";
import { VideoItem } from "../../items/video/video-item-type";
import { VideoAsset } from "../../assets/assets";

function calculateKeyframeTimes({
  fromSeconds,
  toSeconds,
  aspectRatio,
  pxPerSecond,
  height,
  durationOfAssetInSeconds,
}: {
  fromSeconds: number;
  toSeconds: number;
  aspectRatio: number;
  pxPerSecond: number;
  height: number;
  durationOfAssetInSeconds: number;
}): { times: number[]; firstIndex: number } {
  const widthOfOneFrame = Math.round(height * aspectRatio);
  const width = (toSeconds - fromSeconds) * pxPerSecond;
  const framesFitInWidth = Math.ceil(width / widthOfOneFrame + 0.5) + 1;

  const durationOfOneImage = widthOfOneFrame / pxPerSecond;

  const fixRounding = (value: number) => {
    if (value % 1 >= 0.49999999) {
      return Math.ceil(value);
    }
    return Math.floor(value);
  };

  // Tiles sit on a grid aligned to source t=0, so trimming a clip doesn't make
  // its frames jump. `firstIndex` is the grid index of the first slot DRAWN —
  // one before the clip's own start, so the slot straddling the left edge is
  // covered rather than leaving a gap.
  const firstIndex = fixRounding(fromSeconds / durationOfOneImage) - 1;

  // ...so the TIMES have to start at that same index. They used to start at
  // `fromSeconds`, i.e. one slot later than the position they were drawn at,
  // which shifted every frame in the strip one slot to the right. That is
  // `durationOfOneImage` of source per slot — about 4.7s at default zoom, and
  // easily a different shot on a podcast that cuts between cameras. It hid at
  // high zoom, where a slot is a fraction of a second.
  const getTarget = (i: number) => {
    return fromSeconds + durationOfOneImage * (i - 1);
  };

  const times: number[] = [];
  // Calculate how many frames we need to visually cover from fromSeconds to toSeconds
  // Each frame covers approximately durationOfOneImage, so we need enough frames
  const visualDuration = toSeconds - fromSeconds;
  const framesNeededForDuration = Math.ceil(
    visualDuration / durationOfOneImage,
  );
  // +1 because the grid now starts a slot earlier (see `getTarget`), so one
  // more tile is needed to still reach the end of the clip.
  const numFrames =
    Math.max(framesFitInWidth + 1, framesNeededForDuration + 1, 3) + 1;

  // Clamp toSeconds to not exceed the actual video duration
  const clampedToSeconds = Math.min(toSeconds, durationOfAssetInSeconds);

  for (let i = 0; i < numFrames; i++) {
    const target = getTarget(i);
    const snappedToDuration =
      fixRounding(target / durationOfOneImage) * durationOfOneImage;
    // Center the timestamp within the frame slot (matching WebCodecs: + 0.5 * durationOfOneImage)
    const time = snappedToDuration + 0.5 * durationOfOneImage;

    const clampedTime = Math.max(0, Math.min(time, durationOfAssetInSeconds));

    if (times.length === 0 || clampedTime > times[times.length - 1]) {
      times.push(clampedTime);
    }
  }

  const currentLastTime = times[times.length - 1];
  const lastFrameCoversUpTo = currentLastTime + 0.5 * durationOfOneImage;

  if (
    lastFrameCoversUpTo < clampedToSeconds &&
    currentLastTime < durationOfAssetInSeconds
  ) {
    const idealEndTime = clampedToSeconds - 0.5 * durationOfOneImage;
    const nextFrameTime = Math.max(
      idealEndTime,
      currentLastTime + durationOfOneImage * 0.5,
    );
    const clampedNextFrameTime = Math.min(
      nextFrameTime,
      durationOfAssetInSeconds,
    );

    if (clampedNextFrameTime > currentLastTime) {
      times.push(clampedNextFrameTime);
    }
  }
  return { times, firstIndex };
}

// The clip's own video asset if it has a sprite sheet, else null (no strip).
// Null rather than throw: a multicam angle's asset can be missing from state.
export const useFilmStripAsset = (item: VideoItem): VideoAsset | null => {
  const asset = useAssetIfApplicable(item);
  return asset?.type === "video" && asset.trickplayUrl ? asset : null;
};

// Sheet images are decoded before a strip shows, so tiles never pop in one by one. The first time a source's
// thumbnails arrive, strips wipe in left to right (delayed by their place on the timeline); later mounts from
// scrolling or zooming just draw.
const firstShown = new Map<string, number>();
const REVEAL_WINDOW_MS = 1500;
const useDecodedSheets = (sheets: { url: string }[] | null) => {
  const key = sheets?.map((x) => x.url).join("|") ?? "";
  const [decoded, setDecoded] = useState<string | null>(null);
  useEffect(() => {
    if (!sheets?.length) return;
    let live = true;
    void Promise.all(
      sheets.map((x) => {
        const img = new Image();
        img.src = x.url;
        return img.decode().catch(() => {});
      }),
    ).then(() => live && setDecoded(key));
    return () => {
      live = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return !!key && decoded === key;
};

export const TrickplayFilmStrip: React.FC<{
  readonly aspectRatio: number;
  readonly pxPerSecond: number;
  readonly fromSeconds: number;
  readonly toSeconds: number;
  readonly roundedDifference: number;
  readonly height: number;
  readonly trickAsset: VideoAsset;
  /** Where the clip starts on the timeline, 0–1, to stagger the first reveal left to right. */
  readonly revealAt?: number;
}> = ({
  aspectRatio,
  pxPerSecond,
  fromSeconds,
  toSeconds,
  roundedDifference,
  height,
  trickAsset,
  revealAt = 0,
}) => {
  const durationOfAssetInSeconds = trickAsset.durationInSeconds;

  const { data: sheets, status } = useSpriteSheets(
    trickAsset.trickplayUrl || undefined,
    durationOfAssetInSeconds,
  );

  const widthOfOneFrame = Math.round(height * aspectRatio);
  const pxOffset = pxPerSecond * fromSeconds;

  const { times: keyframeTimes, firstIndex } = useMemo(() => {
    return calculateKeyframeTimes({
      fromSeconds,
      toSeconds,
      aspectRatio,
      pxPerSecond,
      height,
      durationOfAssetInSeconds,
    });
  }, [
    fromSeconds,
    toSeconds,
    aspectRatio,
    pxPerSecond,
    height,
    durationOfAssetInSeconds,
  ]);

  // Calculate the total width needed for all frames
  const visualizationWidth = widthOfOneFrame * keyframeTimes.length;

  // Calculate positioning to match WebCodecs implementation
  const virtualOffset = firstIndex * widthOfOneFrame;
  const xOfFirstSlot = virtualOffset - pxOffset - roundedDifference;

  const containerStyle: React.CSSProperties = useMemo(
    () => ({
      height,
      position: "absolute",
      top: 0,
      left: 0,
      width: `${visualizationWidth}px`,
      userSelect: "none",
      pointerEvents: "none",
      marginLeft: xOfFirstSlot,
      display: "flex",
      gap: 0,
    }),
    [height, xOfFirstSlot, visualizationWidth],
  );

  const decoded = useDecodedSheets(status === "ready" ? sheets : null);
  const url = trickAsset.trickplayUrl ?? "";
  const [reveal] = useState(() => {
    const at = firstShown.get(url);
    return at === undefined || Date.now() - at < REVEAL_WINDOW_MS;
  });
  useEffect(() => {
    if (decoded && !firstShown.has(url)) firstShown.set(url, Date.now());
  }, [decoded, url]);

  // Local server builds sprites one clip at a time; pulse until this clip's sheet arrives and is decoded.
  if (status === "loading" || (status === "ready" && !decoded)) {
    return (
      <div style={containerStyle}>
        <div
          className="animate-pulse bg-black/[0.07]"
          style={{ width: widthOfOneFrame * keyframeTimes.length, height }}
        />
      </div>
    );
  }

  if (status === "error" || !sheets || keyframeTimes.length === 0) {
    return null;
  }

  return (
    <>
      {/* The wipe runs on a box the clip's own size (the strip overhangs it), over the placeholder. */}
      {reveal && <div style={containerStyle} className="bg-black/[0.07]" />}
      <div
        className={
          reveal
            ? "le-strip-reveal absolute inset-x-0 top-0"
            : "absolute inset-x-0 top-0"
        }
        style={{
          height,
          animationDelay: reveal
            ? `${Math.round(Math.min(1, Math.max(0, revealAt)) * 700)}ms`
            : undefined,
        }}
      >
        <div style={containerStyle}>
          {keyframeTimes.map((time, idx) => (
            <KeyframeTile
              key={`${time}-${idx}`}
              sheets={sheets}
              time={time}
              className="h-full"
              // Trickplay tiles are a fixed box with the frame fit inside, so a
              // 16:9 source ships in a 9:16 tile with ~34% black bars top and
              // bottom. Handing KeyframeTile the source's aspect lets it crop the
              // bars away, so the picture fills the slot instead of being squashed
              // into a ~15px band inside it. Identity when the shapes agree.
              sourceAspectRatio={aspectRatio}
              style={{
                width: widthOfOneFrame,
                minWidth: widthOfOneFrame,
                maxWidth: widthOfOneFrame,
                height,
              }}
            />
          ))}
        </div>
      </div>
    </>
  );
};
