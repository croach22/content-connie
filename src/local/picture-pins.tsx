// Comments pinned to a spot on the picture, in fractions of the frame, so they hold at any preview size.
// `PinPlacer` drops them anywhere; `itemsAt` lists what's under the spot for the agent, and is never shown.
import type { PlayerRef } from "@remotion/player";
import { MessageSquare } from "lucide-react";
import React from "react";
import type { ReviewComment, UndoableState } from "@/components/nle-editor/editor/state/types";
import { useFps } from "@/components/nle-editor/editor/utils/use-context";
import { useTimelinePosition } from "@/components/nle-editor/editor/utils/use-timeline-position";
import { openComments, useComments } from "./comments";

export type Point = { x: number; y: number };

const describe = (s: UndoableState, id: string): string => {
  const it = s.items[id];
  const asset = "assetId" in it ? s.assets[it.assetId] : undefined;
  const file = asset?.filename.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ") ?? "";
  if (it.type === "captions") {
    const words = asset && "captions" in asset ? asset.captions.map((c) => c.text).join("").trim() : "";
    return words ? `Caption "${words.slice(0, 60)}"` : "Caption";
  }
  if (it.type === "text") return `Text "${it.text.trim().slice(0, 60)}"`;
  if (it.type === "solid") return "Background colour";
  if (it.type === "video") return s.tracks.find((t) => t.kind === "a-roll")?.items.includes(id) ? "Main footage" : `Video "${file}"`;
  return `Picture "${file}"`;
};

// Everything under a point at this frame, topmost first: tracks run in the order the canvas stacks them.
export const itemsAt = (s: UndoableState, frame: number, { x, y }: Point): NonNullable<ReviewComment["under"]> => {
  const found: NonNullable<ReviewComment["under"]> = [];
  const px = x * s.compositionWidth;
  const py = y * s.compositionHeight;
  for (const t of s.tracks) {
    if (t.hidden) continue;
    for (const id of t.items) {
      const it = s.items[id];
      if (!it || it.type === "audio" || it.opacity === 0 || frame < it.from || frame >= it.from + it.durationInFrames) continue;
      if (px < it.left || py < it.top || px > it.left + it.width || py > it.top + it.height) continue;
      found.push({ id, type: it.type, name: describe(s, id) });
    }
  }
  return found;
};

const pct = (n: number) => `${n * 100}%`;

export const PicturePins: React.FC<{ playerRef: React.RefObject<PlayerRef | null> }> = ({ playerRef }) => {
  const { comments } = useComments();
  const { fps } = useFps();
  const frame = useTimelinePosition({ playerRef });
  const near = comments.filter((c) => c.point && !c.resolved && Math.abs(c.frame - frame) <= fps / 2);
  return (
    <>
      {near.map((c) => (
        <button
          key={c.id}
          type="button"
          data-testid="picture-pin"
          aria-label={`Comment here: ${c.text}`}
          onClick={() => openComments({ id: c.id })}
          className="absolute z-[105]"
          style={{ left: pct(c.point!.x), top: pct(c.point!.y) }}
        >
          <span className={`absolute grid size-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white shadow-[0_1px_4px_rgba(0,0,0,0.25)] ${c.sentAt ? "bg-ink-3" : "bg-app-accent"}`}>
            <MessageSquare className="size-2.5 text-white" />
          </span>
          <span className={`absolute top-0 w-max max-w-[150px] -translate-y-1/2 truncate rounded-app bg-black/80 px-1.5 py-0.5 text-[11px] text-white ${c.point!.x > 0.55 ? "right-3.5" : "left-3.5"}`}>{c.text}</span>
        </button>
      ))}
    </>
  );
};

// Laid over the preview while commenting is on: a click on the picture drops a pin there. `pending` is the
// pin whose note is being written, in window pixels. Clicks on the black around the picture go to `onOutside`.
export const PinPlacer: React.FC<{ pending: Point | null; onDrop: (at: Point, e: React.PointerEvent) => void; onOutside: () => void }> = ({ pending, onDrop, onOutside }) => {
  const spot = (e: React.MouseEvent): Point | null => {
    const r = document.querySelector("[data-picture]")?.getBoundingClientRect();
    if (!r) return null;
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    return x < 0 || y < 0 || x > 1 || y > 1 ? null : { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 };
  };
  return (
    <div
      data-testid="pin-placer"
      className="absolute inset-0 z-20 cursor-crosshair"
      onMouseDown={(e) => e.preventDefault()} // keeps focus in the note box
      onPointerDown={(e) => {
        const at = e.button === 0 ? spot(e) : null;
        if (at) onDrop(at, e);
      }}
      onClick={(e) => !spot(e) && onOutside()}
    >
      {pending && (
        <span className="pointer-events-none fixed grid size-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white bg-app-accent shadow-[0_1px_4px_rgba(0,0,0,0.25)]" style={{ left: pending.x, top: pending.y }}>
          <MessageSquare className="size-2.5 text-white" />
        </span>
      )}
    </div>
  );
};
