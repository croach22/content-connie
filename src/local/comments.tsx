// Review comments: notes pinned to a timeline frame, typed in the right panel's Comments tab (M opens
// it at the playhead) or dropped in Director, and shown as pins on the ruler. Stored in the project file's
// state.comments, so Claude reads them from the JSON; the renderer and Premiere export never look at them.
import type { PlayerRef } from "@remotion/player";
import { Check, MessageSquare, RotateCcw, Trash2 } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TIMELINE_HORIZONTAL_PADDING } from "@/components/nle-editor/editor/constants";
import type { ReviewComment, UndoableState } from "@/components/nle-editor/editor/state/types";
import { getItemLeftOffset } from "@/components/nle-editor/editor/utils/position-utils";
import { TICKS_HEIGHT } from "@/components/nle-editor/editor/timeline/ticks/constants";
import { useFps, useFullState, useWriteContext } from "@/components/nle-editor/editor/utils/use-context";
import { useTimelinePosition } from "@/components/nle-editor/editor/utils/use-timeline-position";
import { Z_INDEX_TICKS } from "@/components/nle-editor/editor/z-indices";
import { StatusLine, useDirector } from "./director/provider";

const EVENT = "local-editor:comments";
type Request = { focusInput?: boolean; id?: string };
// The pane may not be mounted when a pin is clicked; it picks the request up on mount.
let pending: Request | null = null;
export const openComments = (req: Request) => {
  pending = req;
  window.dispatchEvent(new CustomEvent(EVENT, { detail: req }));
};
export const onOpenComments = (fn: (req: Request) => void) => {
  const h = (e: Event) => fn((e as CustomEvent<Request>).detail);
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
};

// Same seconds.frames display as the playback controls (00:10.27 = 10 s 27 frames).
const fmt = (frame: number, fps: number) => {
  const s = Math.floor(frame / fps);
  const ff = Math.floor((frame / fps - s) * Math.round(fps));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}.${pad(ff)}`;
};

// The V1 clip under `frame`, as its file name and the second within that file.
const sourceAt = (state: UndoableState, frame: number): ReviewComment["source"] => {
  const v1 = state.tracks.find((t) => t.kind === "a-roll");
  for (const id of v1?.items ?? []) {
    const it = state.items[id];
    if (!it || frame < it.from || frame >= it.from + it.durationInFrames || it.type !== "video") continue;
    const asset = state.assets[it.assetId];
    const seconds = it.videoStartFromInSeconds + ((frame - it.from) / state.fps) * (it.playbackRate ?? 1);
    return { file: asset?.filename ?? it.assetId, seconds: Math.round(seconds * 100) / 100 };
  }
  return undefined;
};

export const useComments = () => {
  const { undoableState } = useFullState();
  const { setState } = useWriteContext();
  const comments = useMemo(() => [...(undoableState.comments ?? [])].sort((a, b) => a.frame - b.frame), [undoableState.comments]);
  const write = useCallback(
    (fn: (c: ReviewComment[], s: UndoableState) => ReviewComment[]) =>
      setState({
        commitToUndoStack: true,
        update: (s) => ({ ...s, undoableState: { ...s.undoableState, comments: fn(s.undoableState.comments ?? [], s.undoableState) } }),
      }),
    [setState],
  );
  // `frame` null is a note about the whole cut.
  const addNote = useCallback(
    (text: string, frame: number | null, about?: string, pin?: Pick<ReviewComment, "point" | "under">) => {
      const id = `c-${Date.now().toString(36)}`;
      write((c, s) => [
        ...c,
        { id, frame: frame ?? 0, text, createdAt: new Date().toISOString(), ...(about ? { about } : {}), ...pin, ...(frame === null ? { general: true } : { source: sourceAt(s, frame) }) },
      ]);
      return id;
    },
    [write],
  );
  return { comments, write, addNote };
};

export const CommentsPanel: React.FC<{ playerRef: React.RefObject<PlayerRef | null> }> = ({ playerRef }) => {
  const { comments, write, addNote } = useComments();
  const { drafts } = useDirector();
  const { fps } = useFps();
  const frame = useTimelinePosition({ playerRef });
  const [text, setText] = useState("");
  const [active, setActive] = useState<string | null>(null);
  const [showResolved, setShowResolved] = useState(true);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const handle = (req: Request) => {
      if (req.focusInput) setTimeout(() => input.current?.focus(), 0);
      if (req.id) {
        setActive(req.id);
        document.getElementById(`comment-${req.id}`)?.scrollIntoView({ block: "nearest" });
      }
      pending = null;
    };
    if (pending) handle(pending);
    return onOpenComments(handle);
  }, []);

  const add = () => {
    const body = text.trim();
    if (!body) return;
    const at = playerRef.current?.getCurrentFrame() ?? frame;
    setText("");
    setActive(addNote(body, at));
  };

  const jump = (c: ReviewComment) => {
    playerRef.current?.pause();
    if (!c.general) playerRef.current?.seekTo(c.frame);
    setActive(c.id);
  };

  const open = comments.filter((c) => !c.resolved).length;
  const shown = showResolved ? comments : comments.filter((c) => !c.resolved);

  return (
    <div className="flex h-full min-h-0 flex-col text-[12px]">
      <div className="shrink-0 space-y-2 border-b border-app-hairline p-3">
        <div className="flex items-center justify-between text-[11px] text-ink-3">
          <span>
            At <span className="tabular-nums text-ink">{fmt(frame, fps)}</span>
          </span>
          <span>Enter to add · Shift+Enter for a new line</span>
        </div>
        <textarea
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation(); // keep Space, arrows and Backspace out of the editor's shortcuts
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              add();
            }
            if (e.key === "Escape") input.current?.blur();
          }}
          rows={3}
          placeholder="Note for this moment, e.g. wrong take, use the one before"
          className="le-input h-auto resize-none py-1.5 leading-5"
        />
        <button className="le-btn-primary h-7 w-full" disabled={!text.trim()} onClick={add}>
          <MessageSquare className="size-3.5" />
          Add comment
        </button>
      </div>
      <div className="shrink-0 space-y-1.5 border-b border-app-hairline px-3 py-2 empty:hidden">
        {drafts.length > 0 && <div className="text-[11px] text-ink-2">Going to Connie in a moment…</div>}
        <StatusLine />
      </div>
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-app-hairline px-3 text-[11px] text-ink-3">
        <span>
          {open} open{comments.length > open ? `, ${comments.length - open} resolved` : ""}
        </span>
        {comments.length > open && (
          <button className="hover:text-ink" onClick={() => setShowResolved((v) => !v)}>
            {showResolved ? "Hide resolved" : "Show resolved"}
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {shown.length === 0 && (
          <div className="px-4 py-8 text-center text-ink-3">
            No comments yet. Pause where something's off, press M, type, Enter.
          </div>
        )}
        {shown.map((c) => (
          <div
            key={c.id}
            id={`comment-${c.id}`}
            onClick={() => jump(c)}
            className={`group mx-1.5 cursor-pointer rounded-app px-2.5 py-2 transition-colors ${
              active === c.id ? "bg-app-raised" : "hover:bg-black/[0.04]"
            } ${c.resolved ? "opacity-50" : ""}`}
          >
            <div className="mb-0.5 flex items-center gap-2 text-[11px]">
              <span className="font-medium tabular-nums text-app-accent">{c.general ? "Whole cut" : fmt(c.frame, fps)}</span>
              {c.sentAt && !c.resolved && <span className="text-ink-3">Sent</span>}
              {c.source && (
                <span className="truncate text-ink-3" title={`${c.source.file} at ${c.source.seconds} s`}>
                  {c.source.file.replace(/\.[^.]+$/, "")} @ {c.source.seconds.toFixed(1)} s
                </span>
              )}
              <span className="ml-auto flex shrink-0 gap-0.5 opacity-0 group-hover:opacity-100">
                <button
                  title={c.resolved ? "Reopen" : "Resolve"}
                  className="grid size-5 place-items-center rounded text-ink-2 hover:bg-black/10 hover:text-ink"
                  onClick={(e) => {
                    e.stopPropagation();
                    write((all) => all.map((x) => (x.id === c.id ? { ...x, resolved: !x.resolved } : x)));
                  }}
                >
                  {c.resolved ? <RotateCcw className="size-3" /> : <Check className="size-3" />}
                </button>
                <button
                  title="Delete"
                  className="grid size-5 place-items-center rounded text-ink-2 hover:bg-black/10 hover:text-red-600"
                  onClick={(e) => {
                    e.stopPropagation();
                    write((all) => all.filter((x) => x.id !== c.id));
                  }}
                >
                  <Trash2 className="size-3" />
                </button>
              </span>
            </div>
            {c.point && <div className="text-[11px] text-ink-3">On the video</div>}
            <div className={`whitespace-pre-wrap leading-5 text-ink ${c.resolved ? "line-through" : ""}`}>{c.text}</div>
          </div>
        ))}
      </div>
    </div>
  );
};

// The ruler's top strip: one pin per comment. Only the pins take the mouse, so the rest of the ruler scrubs;
// commenting by hovering is Director's. Sticks with the ruler when tracks scroll.
const STRIP = 14;
export const CommentPins: React.FC<{
  playerRef: React.RefObject<PlayerRef | null>;
  visibleFrames: number;
  timelineWidth: number;
}> = ({ playerRef, visibleFrames, timelineWidth }) => {
  const { comments } = useComments();
  const leftOf = (frame: number) => getItemLeftOffset({ from: frame, totalDurationInFrames: visibleFrames, timelineWidth }) + TIMELINE_HORIZONTAL_PADDING;
  return (
    <div className="pointer-events-none sticky h-0" style={{ top: TICKS_HEIGHT, zIndex: Z_INDEX_TICKS + 1 }}>
      <div className="absolute left-0" style={{ top: -TICKS_HEIGHT, height: STRIP, width: timelineWidth + TIMELINE_HORIZONTAL_PADDING * 2 }}>
        {comments.filter((c) => !c.general).map((c) => (
          <button
            key={c.id}
            title={c.text}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              playerRef.current?.pause();
              playerRef.current?.seekTo(c.frame);
              openComments({ id: c.id });
            }}
            className={`pointer-events-auto absolute top-[3px] z-[2] grid size-4 -translate-x-1/2 place-items-center rounded-full border border-white shadow ${
              c.resolved || c.sentAt ? "bg-ink-3" : "bg-app-accent hover:brightness-110"
            }`}
            style={{ left: leftOf(c.frame) }}
          >
            <MessageSquare className="size-2.5 text-white" />
          </button>
        ))}
      </div>
    </div>
  );
};

// Plain M only (Shift+M is the snapping toggle): pause and open the Comments pane with the cursor in the box, as Premiere's marker key.
export const CommentShortcut: React.FC<{ playerRef: React.RefObject<PlayerRef | null> }> = ({ playerRef }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "m" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      e.preventDefault();
      playerRef.current?.pause();
      openComments({ focusInput: true });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [playerRef]);
  return null;
};
