import React, { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { SpriteSheet, sheetForTime } from "@/utils/trickplay";

interface KeyframeTileProps {
  sheets: SpriteSheet[];
  time: number;
  className?: string;
  style?: React.CSSProperties;
  preserveTileAspect?: boolean;
  /**
   * Aspect ratio of the source video, when the caller knows it.
   *
   * Trickplay tiles are a fixed box and the frame is fit inside preserving
   * aspect, so whenever the two shapes disagree the tile carries black bars.
   * This is not hypothetical: 16:9 podcast sources in this codebase ship
   * 512x910 tiles whose picture occupies only the middle 292 rows, i.e. 34%
   * padding top and bottom. Drawing the tile as-is spends a third of the box on
   * black and squashes the picture into what is left.
   *
   * Given this, the bars are cropped away and the picture fills the box. Omit
   * it and the whole tile is drawn exactly as before.
   */
  sourceAspectRatio?: number;
}

/** Where the picture sits inside a tile, as fractions of the tile. */
const pictureBox = (
  tileAspect: number | null,
  sourceAspectRatio: number | undefined,
) => {
  const identity = { widthFrac: 1, heightFrac: 1, leftFrac: 0, topFrac: 0 };

  if (
    tileAspect === null ||
    !Number.isFinite(tileAspect) ||
    tileAspect <= 0 ||
    sourceAspectRatio === undefined ||
    !Number.isFinite(sourceAspectRatio) ||
    sourceAspectRatio <= 0
  ) {
    return identity;
  }

  // Wider than its tile → letterboxed. Narrower → pillarboxed. Bars are
  // symmetric, so the offset is half of whatever is left over.
  const widthFrac =
    sourceAspectRatio < tileAspect ? sourceAspectRatio / tileAspect : 1;
  const heightFrac =
    sourceAspectRatio > tileAspect ? tileAspect / sourceAspectRatio : 1;

  return {
    widthFrac,
    heightFrac,
    leftFrac: (1 - widthFrac) / 2,
    topFrac: (1 - heightFrac) / 2,
  };
};

export default function KeyframeTile({
  sheets,
  time,
  className,
  style,
  preserveTileAspect = false,
  sourceAspectRatio,
}: KeyframeTileProps) {
  /* pick the correct sheet for this timestamp */
  const { sheet, idx } = sheetForTime(time, sheets);

  const col = idx % sheet.cols;
  const row = Math.floor(idx / sheet.cols);
  const stepX = 100 / (sheet.cols - 1);
  const stepY = 100 / (sheet.rows - 1);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [forcedWidth, setForcedWidth] = useState<number | null>(null);

  const tileAspect = useMemo(() => {
    if (!sheet.h) {
      return null;
    }
    return sheet.w / sheet.h;
  }, [sheet.h, sheet.w]);

  const picture = useMemo(
    () => pictureBox(tileAspect, sourceAspectRatio),
    [tileAspect, sourceAspectRatio],
  );

  // Once the bars are cropped the visible shape is the source's, not the tile's.
  const frameAspect = sourceAspectRatio ?? tileAspect ?? 1;

  useEffect(() => {
    if (!preserveTileAspect) {
      return;
    }

    const element = wrapperRef.current;
    if (!element || typeof ResizeObserver === "undefined") {
      return;
    }

    const updateWidth = () => {
      if (!wrapperRef.current) return;
      const height = wrapperRef.current.clientHeight;
      if (!height) return;
      const calculatedWidth = height * frameAspect;
      setForcedWidth((prev) =>
        prev && Math.abs(prev - calculatedWidth) < 0.5 ? prev : calculatedWidth,
      );
    };

    updateWidth();
    const observer = new ResizeObserver(() => updateWidth());
    observer.observe(element);

    return () => observer.disconnect();
  }, [frameAspect, preserveTileAspect]);

  const combinedStyle = useMemo(() => {
    const base: React.CSSProperties = {
      ...style,
      position: "relative",
      overflow: "hidden",
    };

    if (preserveTileAspect && forcedWidth !== null) {
      base.width = forcedWidth;
      base.flex = "0 0 auto";
    }

    return base;
  }, [style, preserveTileAspect, forcedWidth]);

  // Scale the tile up so its picture is the size of the box, then push the
  // bars outside it, where the wrapper's overflow hides them. With no
  // sourceAspectRatio all four of these are the identity.
  const imageStyle = useMemo((): React.CSSProperties => {
    return {
      backgroundImage: `url("${sheet.url}")`,
      backgroundSize: `${sheet.cols * 100}% ${sheet.rows * 100}%`,
      backgroundPosition: `${col * stepX}% ${row * stepY}%`,
      backgroundRepeat: "no-repeat",
      position: "absolute",
      width: `${100 / picture.widthFrac}%`,
      height: `${100 / picture.heightFrac}%`,
      left: `${-(picture.leftFrac / picture.widthFrac) * 100}%`,
      top: `${-(picture.topFrac / picture.heightFrac) * 100}%`,
    };
  }, [sheet.url, sheet.cols, sheet.rows, col, row, stepX, stepY, picture]);

  return (
    <div
      ref={wrapperRef}
      className={cn("relative overflow-hidden", className)}
      style={combinedStyle}
    >
      <div style={imageStyle} />
    </div>
  );
}
