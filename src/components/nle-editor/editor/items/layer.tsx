import React, { useContext, useMemo } from "react";
import { Sequence, useVideoConfig } from "remotion";
import { ItemSelectedForCropContext } from "../context-provider";
import { FEATURE_CROP_BACKGROUNDS } from "../flags";
import { useAssetIfApplicable, useItem } from "../utils/use-context";
import { InnerLayer } from "./inner-layer";

export const Layer: React.FC<{
  itemId: string;
  trackMuted: boolean;
}> = ({ itemId, trackMuted }) => {
  const { fps } = useVideoConfig();
  const item = useItem(itemId);
  const asset = useAssetIfApplicable(item);
  const itemSelectedForCrop = useContext(ItemSelectedForCropContext);
  const itemIsBeingCropped = item.id === itemSelectedForCrop;

  // Video streams on demand, so it gets extra time to fetch and decode before going live. Audio must stay
  // under 2 s: the audio player puts off anything further ahead, and with no other sound playing (a muted
  // voice track, say) it never comes back to it and playback freezes.
  const premountSeconds = asset?.type === "video" ? 5 : 1.5;

  const sequenceStyle: React.CSSProperties = useMemo(
    () => ({
      display: "contents",
      opacity: item.opacity,
    }),
    [item.opacity],
  );

  const styleWhilePremounted: React.CSSProperties = useMemo(
    () => ({
      display: "block",
    }),
    [],
  );

  return (
    <>
      <Sequence
        key={item.id}
        from={item.from}
        style={sequenceStyle}
        durationInFrames={item.durationInFrames}
        styleWhilePremounted={styleWhilePremounted}
        premountFor={premountSeconds * fps}
      >
        {itemIsBeingCropped && FEATURE_CROP_BACKGROUNDS ? (
          // https://www.remotion.dev/docs/editor-starter/cropping#crop-backgrounds
          <InnerLayer cropBackground={true} item={item} trackMuted />
        ) : null}
        <InnerLayer
          cropBackground={false}
          item={item}
          trackMuted={trackMuted}
        />
      </Sequence>
    </>
  );
};
