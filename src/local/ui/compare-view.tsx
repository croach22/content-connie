// Two versions of a clip side by side on one transport. The right side is the master clock and the
// version notes belong to; the left follows it. Same handle as ReviewPlayer, so a screen can swap them.
import { Volume2 } from "lucide-react";
import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Scrubber, TransportRow, useTransport, type Marker, type PlayerHandle, type TransportProps } from "./review-player";

export type CompareVersion = { id: string; label: string; src: string; duration: number };

export const CompareView = forwardRef<
  PlayerHandle,
  TransportProps & { versions: CompareVersion[]; left: string; right: string; onPick: (side: "left" | "right", id: string) => void; markers?: Marker[]; onMarker?: (m: Marker) => void; footer?: React.ReactNode }
>(({ versions, left, right, onPick, markers, onMarker, footer, ...p }, ref) => {
  const a = versions.find((v) => v.id === left) ?? versions[0];
  const b = versions.find((v) => v.id === right) ?? versions.at(-1)!;
  const tr = useTransport(`${b.src}|${a.src}`, Math.max(a.duration, b.duration), p);
  const [sound, setSound] = useState<"left" | "right">("right");
  const stage = useRef<HTMLDivElement>(null);
  const vids = useRef<{ left: HTMLVideoElement | null; right: HTMLVideoElement | null }>({ left: null, right: null });
  useImperativeHandle(ref, () => ({ seek: tr.seek, time: tr.time, pause: tr.pause, play: tr.play, focus: () => stage.current?.focus() }));
  useEffect(() => {
    if (vids.current.left) vids.current.left.muted = sound !== "left";
    if (vids.current.right) vids.current.right.muted = sound !== "right";
  }, [sound, a.src, b.src]);

  const side = (which: "left" | "right", v: CompareVersion, index: number) => (
    <figure className="relative flex min-h-0 min-w-0 flex-col bg-black">
      <figcaption className="flex h-8 shrink-0 items-center gap-2 border-b border-app-hairline bg-app-well px-2 text-[11px] text-ink-2">
        <select className="h-6 rounded-app border border-app-hairline bg-app-surface px-1.5 text-[11px] text-ink" value={v.id} onChange={(e) => onPick(which, e.target.value)} aria-label={`${which} version`}>
          {versions.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
        {which === "right" && <span>Notes are on this version</span>}
        <span className="flex-1" />
        <button type="button" onClick={() => setSound(which)} aria-pressed={sound === which} className={`inline-flex h-6 items-center gap-1 rounded-app px-1.5 ${sound === which ? "bg-app-raised text-ink" : "hover:text-ink"}`} title="Hear this side">
          <Volume2 className="size-3" />
          {sound === which ? "Sound on" : "Sound"}
        </button>
      </figcaption>
      <div className="flex min-h-0 flex-1 items-center justify-center" onClick={tr.toggle}>
        <video
          ref={(el) => {
            tr.bind(index)(el);
            vids.current[which] = el;
          }}
          src={v.src}
          className="max-h-full max-w-full"
          preload="metadata"
          playsInline
        />
      </div>
    </figure>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={stage} tabIndex={-1} className="grid min-h-0 flex-1 grid-cols-2 gap-px bg-app-hairline outline-none">
        {side("left", a, 1)}
        {side("right", b, 0)}
      </div>
      <div className="shrink-0 border-t border-app-hairline bg-app-well px-4 pb-2 pt-3">
        <Scrubber t={tr.t} total={tr.total} onSeek={tr.seek} markers={markers} onMarker={(m) => (tr.seek(m.at), onMarker?.(m))} mark={p.mark} loop={p.loop} />
        <TransportRow tr={tr} p={p}>
          {footer}
        </TransportRow>
      </div>
    </div>
  );
});
CompareView.displayName = "CompareView";
