// Review player: one video, a scrubber with note markers and ranges, and the review keyboard.
// useTransport and Scrubber are exported because CompareView runs two videos on the same clock;
// only one transport may be mounted at a time, since it listens for keys on the window.
import { Pause, Play, Repeat, X } from "lucide-react";
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { tc } from "./format";

export type PlayerHandle = { seek: (s: number) => void; time: () => number; pause: () => void; play: () => void; focus: () => void };
export type Marker = { id: string; at: number; end?: number; label: string; tone: "client" | "editor" | "internal" };
export type Span = [number, number];
export type TransportProps = {
  fps?: number;
  loop?: Span | null; // plays just this stretch, over and over
  mark?: { in: number | null; out: number | null }; // the range being marked for the next note
  onMarkIn?: (s: number) => void;
  onMarkOut?: (s: number) => void;
  onClear?: () => void; // Esc: drop the loop and the marked range
  onFocusNote?: () => void; // C or M
  onTime?: (s: number) => void;
};

export const SHORTCUTS = "Space or K play · J / L back and forward 5s · ← → one frame · Shift ← → ten frames · I / O mark a range · C or M write a note · Esc clear";
const TONE = { client: "bg-teal-400 text-black", editor: "bg-app-accent text-white", internal: "bg-amber-400 text-black" };
const BAR = { client: "bg-teal-400/50", editor: "bg-app-accent/50", internal: "bg-amber-400/50" };

// One clock for one or two videos. The first registered video is the master: time is read from it,
// and the others are pulled back to it when they drift.
export const useTransport = (key: string, duration: number, p: TransportProps) => {
  const els = useRef<(HTMLVideoElement | null)[]>([]);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const props = useRef(p);
  props.current = p;
  const all = () => els.current.filter(Boolean) as HTMLVideoElement[];
  const total = Math.max(duration, ...all().map((v) => v.duration || 0)) || 1;
  const seek = useCallback((s: number) => all().forEach((v) => (v.currentTime = Math.max(0, Math.min(s, v.duration || s)))), []);
  const time = useCallback(() => all()[0]?.currentTime ?? 0, []);
  const pause = useCallback(() => all().forEach((v) => v.pause()), []);
  const play = useCallback(() => {
    const [lead, ...rest] = all();
    if (!lead) return;
    rest.forEach((v) => (v.currentTime = Math.min(lead.currentTime, v.duration || lead.currentTime)));
    all().forEach((v) => void v.play().catch(() => {}));
  }, []);
  const toggle = useCallback(() => (all()[0]?.paused ? play() : pause()), [play, pause]);

  useEffect(() => {
    const [lead, ...rest] = all();
    if (!lead) return;
    const tick = () => {
      const loop = props.current.loop;
      if (loop && (lead.currentTime >= loop[1] || lead.currentTime < loop[0] - 0.25)) seek(loop[0]);
      for (const v of rest) if (!lead.paused && Math.abs(v.currentTime - lead.currentTime) > 0.2 && lead.currentTime < (v.duration || Infinity)) v.currentTime = lead.currentTime;
      setT(lead.currentTime);
      props.current.onTime?.(lead.currentTime);
    };
    const on = () => setPlaying(true);
    const off = () => (setPlaying(false), rest.forEach((v) => v.pause()));
    lead.addEventListener("timeupdate", tick);
    lead.addEventListener("seeked", tick);
    lead.addEventListener("play", on);
    lead.addEventListener("pause", off);
    return () => (lead.removeEventListener("timeupdate", tick), lead.removeEventListener("seeked", tick), lead.removeEventListener("play", on), lead.removeEventListener("pause", off));
  }, [key, seek]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("input, textarea, select, [contenteditable]")) return;
      const now = time();
      const frame = 1 / (props.current.fps || 30);
      const step = (d: number) => (pause(), seek(now + d));
      const k = e.key.toLowerCase();
      if (e.code === "Space" || k === "k") toggle();
      else if (k === "j") seek(now - 5);
      else if (k === "l") seek(now + 5);
      else if (e.key === "ArrowLeft") step(-(e.shiftKey ? 10 : 1) * frame);
      else if (e.key === "ArrowRight") step((e.shiftKey ? 10 : 1) * frame);
      else if (k === "i" && props.current.onMarkIn) props.current.onMarkIn(now);
      else if (k === "o" && props.current.onMarkOut) props.current.onMarkOut(now);
      else if ((k === "c" || k === "m") && props.current.onFocusNote) (pause(), props.current.onFocusNote());
      else if (e.key === "Escape" && props.current.onClear) props.current.onClear();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pause, seek, time, toggle]);

  const bind = (i: number) => (el: HTMLVideoElement | null) => void (els.current[i] = el);
  return { bind, t, total, playing, seek, time, pause, play, toggle };
};

const pct = (s: number, total: number) => `${Math.max(0, Math.min(100, (s / total) * 100))}%`;

export const Scrubber: React.FC<{ t: number; total: number; onSeek: (s: number) => void; markers?: Marker[]; onMarker?: (m: Marker) => void; mark?: TransportProps["mark"]; loop?: Span | null }> = ({
  t, total, onSeek, markers = [], onMarker, mark, loop,
}) => {
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const go = (x: number) => onSeek(Math.max(0, Math.min(1, (x - r.left) / r.width)) * total);
    go(e.clientX);
    const move = (ev: PointerEvent) => go(ev.clientX);
    const up = () => (window.removeEventListener("pointermove", move), window.removeEventListener("pointerup", up));
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const band = (a: number, b: number, cls: string) => <div className={`absolute top-1 h-3 rounded-[2px] ${cls}`} style={{ left: pct(a, total), width: `calc(${pct(b, total)} - ${pct(a, total)})` }} />;
  return (
    <>
      <div className="relative h-5 cursor-pointer" onPointerDown={drag}>
        <div className="absolute inset-x-0 top-2 h-1 rounded bg-black/10" />
        {loop && band(loop[0], loop[1], "bg-amber-400/30")}
        {mark?.in != null && mark.out != null && band(mark.in, mark.out, "bg-app-accent/40")}
        {mark?.in != null && <div className="absolute top-0 h-5 w-0.5 bg-app-accent" style={{ left: pct(mark.in, total) }} title={`In ${tc(mark.in)}`} />}
        {mark?.out != null && <div className="absolute top-0 h-5 w-0.5 bg-app-accent" style={{ left: pct(mark.out, total) }} title={`Out ${tc(mark.out)}`} />}
        <div className="absolute left-0 top-2 h-1 rounded bg-white/70" style={{ width: pct(t, total) }} />
        <div className="absolute top-0.5 size-4 -translate-x-1/2 rounded-full border-2 border-white bg-app-well" style={{ left: pct(t, total) }} />
      </div>
      <div className="relative h-5">
        {markers.filter((m) => m.end != null).map((m) => (
          <div key={`${m.id}-range`} className={`absolute top-2 h-1 rounded ${BAR[m.tone]}`} style={{ left: pct(m.at, total), width: `calc(${pct(m.end!, total)} - ${pct(m.at, total)})` }} />
        ))}
        {markers.map((m) => (
          <button
            key={m.id}
            type="button"
            title={`${tc(m.at)}${m.end != null ? `–${tc(m.end)}` : ""} · ${m.label}`}
            onClick={() => onMarker?.(m)}
            className={`absolute top-0.5 grid size-4 -translate-x-1/2 place-items-center rounded-full text-[9px] font-bold ${TONE[m.tone]}`}
            style={{ left: pct(m.at, total) }}
          >
            {m.label.slice(0, 1).toUpperCase()}
          </button>
        ))}
      </div>
    </>
  );
};

// Play button, clock, range buttons and the loop notice: the row under every scrubber.
export const TransportRow: React.FC<{ tr: ReturnType<typeof useTransport>; p: TransportProps; children?: React.ReactNode }> = ({ tr, p, children }) => (
  <div className="mt-1 flex items-center gap-3 text-[12px] text-ink-2">
    <button type="button" onClick={tr.toggle} className="grid size-7 shrink-0 place-items-center rounded-full bg-white text-black" aria-label={tr.playing ? "Pause" : "Play"} title="Space or K">
      {tr.playing ? <Pause className="size-3.5" /> : <Play className="ml-0.5 size-3.5" />}
    </button>
    <span className="font-mono tabular-nums text-ink">{tc(tr.t)}</span>
    <span className="font-mono tabular-nums text-ink-3">/ {tc(tr.total)}</span>
    {p.onMarkIn && p.onMarkOut && (
      <span className="flex items-center gap-1">
        <button type="button" className="le-btn-ghost h-6 px-1.5 text-[11px]" onClick={() => p.onMarkIn!(tr.time())} title="Start a range note here (I)">
          In
        </button>
        <button type="button" className="le-btn-ghost h-6 px-1.5 text-[11px]" onClick={() => p.onMarkOut!(tr.time())} title="End the range here (O)">
          Out
        </button>
      </span>
    )}
    {p.loop && (
      <button type="button" onClick={p.onClear} className="inline-flex h-6 items-center gap-1 rounded-app bg-amber-400/15 px-1.5 text-[11px] text-amber-600 hover:bg-amber-400/25" title="Stop looping (Esc)">
        <Repeat className="size-3" />
        Looping {tc(p.loop[0])}–{tc(p.loop[1])}
        <X className="size-3" />
      </button>
    )}
    <span className="flex-1" />
    {children}
    <span className="cursor-help text-[11px] text-ink-3" title={SHORTCUTS}>
      Shortcuts
    </span>
  </div>
);

export const ReviewPlayer = forwardRef<PlayerHandle, TransportProps & { src: string; duration: number; markers: Marker[]; onMarker?: (m: Marker) => void; footer?: React.ReactNode }>(
  ({ src, duration, markers, onMarker, footer, ...p }, ref) => {
    const tr = useTransport(src, duration, p);
    const stage = useRef<HTMLDivElement>(null);
    useImperativeHandle(ref, () => ({ seek: tr.seek, time: tr.time, pause: tr.pause, play: tr.play, focus: () => stage.current?.focus() }));
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div ref={stage} tabIndex={-1} className="relative flex min-h-0 flex-1 items-center justify-center bg-black outline-none" onClick={tr.toggle}>
          <video ref={tr.bind(0)} src={src} className="max-h-full max-w-full" preload="metadata" playsInline />
        </div>
        <div className="shrink-0 border-t border-app-hairline bg-app-well px-4 pb-2 pt-3">
          <Scrubber t={tr.t} total={tr.total} onSeek={tr.seek} markers={markers} onMarker={(m) => (tr.seek(m.at), onMarker?.(m))} mark={p.mark} loop={p.loop} />
          <TransportRow tr={tr} p={p}>
            {footer}
          </TransportRow>
        </div>
      </div>
    );
  },
);
ReviewPlayer.displayName = "ReviewPlayer";

// A timecode, or a range when `end` is set. Clicking a range is expected to loop it.
export const TimeChip: React.FC<{ s: number; end?: number; onClick?: () => void }> = ({ s, end, onClick }) => (
  <button type="button" onClick={onClick} className="inline-flex items-center gap-1 rounded bg-amber-400/15 px-1.5 py-px font-mono text-[11px] tabular-nums text-amber-600 hover:bg-amber-400/25" title={end != null ? "Loop this range" : "Jump here"}>
    {end != null && <Repeat className="size-2.5" />}
    {tc(s)}
    {end != null && `–${tc(end)}`}
  </button>
);
