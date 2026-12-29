// A clip thumbnail that shows it is loading. Thumbnails are made one at a time with ffmpeg, so on a
// busy drive a grid can take a while: a shimmer, then a spinner after 300 ms, then the image.
import { ImageOff, Loader2 } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";

export const Thumb: React.FC<{ src: string; fit?: "cover" | "contain" }> = ({ src, fit = "cover" }) => {
  const [state, setState] = useState<"loading" | "slow" | "done" | "failed">("loading");
  const img = useRef<HTMLImageElement>(null);
  useEffect(() => {
    // A cached image can finish loading before this effect runs; don't put it back to "loading".
    if (img.current?.complete && img.current.naturalWidth) return setState("done");
    setState("loading");
    const t = setTimeout(() => setState((s) => (s === "loading" ? "slow" : s)), 300);
    return () => clearTimeout(t);
  }, [src]);
  return (
    <>
      {(state === "loading" || state === "slow") && (
        <span className="le-skeleton absolute inset-0 grid place-items-center">
          {state === "slow" && <Loader2 className="size-4 animate-spin text-ink-3" />}
        </span>
      )}
      {state === "failed" && (
        <span className="absolute inset-0 grid place-items-center text-ink-3" title="No preview for this file">
          <ImageOff className="size-4" />
        </span>
      )}
      <img
        ref={img}
        loading="lazy"
        src={src}
        onLoad={() => setState("done")}
        onError={() => setState("failed")}
        className={`h-full w-full ${fit === "cover" ? "object-cover object-[50%_22%]" : "object-contain"} transition-opacity duration-150 ${state === "done" ? "opacity-100" : "opacity-0"}`}
      />
    </>
  );
};
