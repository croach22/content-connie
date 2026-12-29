// Director's player bar, like a review player: a seek track with a marker at each timed comment, then play, time,
// sound and fullscreen. A marker's click seeks there and points the chat at that comment.
import type { PlayerRef } from "@remotion/player";
import React, { useRef, useState } from "react";
import { FullscreenButton } from "@/components/nle-editor/editor/playback-controls/fullscreen-button";
import { MuteButton } from "@/components/nle-editor/editor/playback-controls/mute-button";
import { clock } from "../ui/format";
import { PlayButton } from "./director-view";

export type Marker = { key: string; frame: number; text: string; sent: boolean };

const firstWords = (s: string) => (s.length > 64 ? `${s.slice(0, 64).replace(/\s+\S*$/, "")}…` : s);

export const DirectorScrub: React.FC<{
  playerRef: React.RefObject<PlayerRef | null>;
  ready: boolean;
  frame: number;
  total: number;
  fps: number;
  markers: Marker[];
  lit: string | null;
  onMarker: (m: Marker) => void;
}> = ({ playerRef, ready, frame, total, fps, markers, lit, onMarker }) => {
  const track = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<Marker | null>(null);
  const last = Math.max(1, total - 1);
  const pct = (f: number) => `${(Math.max(0, Math.min(f, last)) / last) * 100}%`;
  const frameAt = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    return Math.round(Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * last);
  };
  const seek = (f: number) => playerRef.current?.seekTo(f);
  const down = (e: React.PointerEvent) => {
    seek(frameAt(e.clientX));
    const move = (ev: PointerEvent) => seek(frameAt(ev.clientX));
    const up = () => (window.removeEventListener("pointermove", move), window.removeEventListener("pointerup", up));
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <div data-testid="director-bar" className="w-full select-none">
      <div className="relative h-4">
        {markers.map((m) => (
          <button
            key={m.key}
            type="button"
            aria-label={`Comment at ${clock(m.frame / fps)}: ${m.text}`}
            onPointerEnter={() => setHover(m)}
            onPointerLeave={() => setHover((h) => (h?.key === m.key ? null : h))}
            onClick={() => onMarker(m)}
            className={`absolute top-[3px] z-[2] size-2.5 -translate-x-1/2 rounded-full ring-2 ring-white ${lit === m.key ? "scale-[1.4] bg-app-accent" : m.sent ? "bg-ink-3 hover:bg-ink-2" : "bg-app-accent"}`}
            style={{ left: pct(m.frame) }}
          />
        ))}
        {hover && (
          <span
            className="pointer-events-none absolute bottom-full z-[5] mb-1.5 w-max max-w-[260px] -translate-x-1/2 rounded-[10px] bg-ink px-2.5 py-1.5 text-[12px] leading-[1.35] text-white shadow-lg"
            style={{ left: `clamp(130px, ${pct(hover.frame)}, calc(100% - 130px))` }}
          >
            <span className="mr-1.5 tabular-nums text-white/60">{clock(hover.frame / fps)}</span>
            {firstWords(hover.text)}
          </span>
        )}
      </div>
      <div ref={track} onPointerDown={down} className="group relative flex h-4 cursor-pointer items-center">
        <div className="relative h-1 w-full overflow-hidden rounded-full bg-black/[0.08] transition-[height] group-hover:h-1.5">
          <div className="absolute inset-y-0 left-0 bg-app-accent" style={{ width: pct(frame) }} />
        </div>
        <span className="pointer-events-none absolute size-3 -translate-x-1/2 rounded-full bg-app-accent shadow ring-2 ring-white" style={{ left: pct(frame) }} />
      </div>
      <div className="mt-1.5 flex items-center gap-3 text-[13.5px] tabular-nums">
        {ready && <PlayButton playerRef={playerRef} />}
        <span className="font-medium">{clock(frame / fps)}</span>
        <span className="-ml-1.5 text-ink-3">/ {clock(total / fps)}</span>
        <span className="ml-auto flex items-center">
          {ready && <MuteButton playerRef={playerRef} />}
          {ready && <FullscreenButton playerRef={playerRef} />}
        </span>
      </div>
    </div>
  );
};
