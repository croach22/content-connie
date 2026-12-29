// Director: the view for someone who steers by watching and talking. Transcript and the player with its bar on
// the left; Connie's steps and the conversation on the right. It never changes the timeline: every
// request is a comment that goes to Connie as a round.
import type { PlayerRef } from "@remotion/player";
import { Pause, Play, Plus } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas } from "@/components/nle-editor/editor/canvas/canvas";
import { useIsPlaying } from "@/components/nle-editor/editor/playback-controls/use-is-playing";
import type { UndoableState } from "@/components/nle-editor/editor/state/types";
import { useFps, useFullState, useTimelineContext, useWriteContext } from "@/components/nle-editor/editor/utils/use-context";
import type { Beat } from "../../../server/director";
import { useComments } from "../comments";
import { NoteBox } from "../note-box";
import { AgentPanel, type AgentHandle } from "../paper/agent-panel";
import { itemsAt, PinPlacer, type Point } from "../picture-pins";
import { getProjectPath } from "../project-api";
import { clock } from "../ui/format";
import { CutPanel } from "./cut-panel";
import { useDirector } from "./provider";
import { DirectorScrub, type Marker } from "./scrub";

// Without the compiler's segments (or once the timeline no longer matches them), one beat per main-track clip.
const clipBeats = (s: UndoableState): Beat[] => {
  const main = s.tracks.find((t) => t.kind === "a-roll");
  return (main?.items ?? [])
    .map((id) => s.items[id])
    .filter(Boolean)
    .sort((a, b) => a.from - b.from)
    .map((it, i) => ({ role: `Piece ${i + 1}`, title: "", from: it.from, to: it.from + it.durationInFrames }));
};

export const useFrame = (playerRef: React.RefObject<PlayerRef | null>, ready: boolean) => {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    const player = playerRef.current;
    if (!ready || !player) return;
    const on = (e: { detail: { frame: number } }) => setFrame(e.detail.frame);
    setFrame(player.getCurrentFrame());
    player.addEventListener("frameupdate", on);
    return () => player.removeEventListener("frameupdate", on);
  }, [playerRef, ready]);
  return frame;
};

export const usePlayerReady = (playerRef: React.RefObject<PlayerRef | null>) => {
  const [ready, setReady] = useState(false);
  // The player mounts only once the canvas has been measured.
  useEffect(() => {
    let raf = 0;
    const look = () => (playerRef.current ? setReady(true) : (raf = requestAnimationFrame(look)));
    look();
    return () => cancelAnimationFrame(raf);
  }, [playerRef]);
  return ready;
};

export const PlayButton: React.FC<{ playerRef: React.RefObject<PlayerRef | null> }> = ({ playerRef }) => {
  const playing = useIsPlaying(playerRef);
  return (
    <button
      type="button"
      onClick={() => playerRef.current?.toggle()}
      aria-label={playing ? "Pause" : "Play"}
      title="Space"
      className="grid size-9 shrink-0 place-items-center rounded-full border border-app-hairline bg-white text-ink shadow-[0_1px_2px_rgba(0,0,0,0.06)] hover:border-app-hairline-strong"
    >
      {playing ? <Pause className="size-4 fill-current" /> : <Play className="ml-0.5 size-4 fill-current" />}
    </button>
  );
};

export const DirectorView: React.FC<{ playerRef: React.RefObject<PlayerRef | null> }> = ({ playerRef }) => {
  const { undoableState } = useFullState();
  const { durationInFrames } = useTimelineContext();
  const { setState } = useWriteContext();
  const { fps } = useFps();
  const { addNote } = useComments();
  const director = useDirector();
  const ready = usePlayerReady(playerRef);
  const frame = useFrame(playerRef, ready);
  const [folded, setFolded] = useState(() => localStorage.getItem("connie:transcript") === "folded");
  useEffect(() => localStorage.setItem("connie:transcript", folded ? "folded" : "open"), [folded]);
  const [writing, setWriting] = useState<{ x: number; y: number; point: Point; frame: number } | null>(null);
  const [hoverAt, setHoverAt] = useState<{ x: number; y: number } | null>(null);

  // Nothing is selectable here, so a selection left over from Editor would be a stuck outline.
  useEffect(() => setState({ commitToUndoStack: false, update: (s) => (s.selectedItems.length ? { ...s, selectedItems: [] } : s) }), [setState]);

  const beats = useMemo(() => {
    const clips = clipBeats(undoableState);
    const end = clips.at(-1)?.to ?? 0;
    const matches = director.beats.length > 0 && Math.abs((director.beats.at(-1)?.to ?? 0) - end) <= 3;
    return matches ? director.beats : [];
  }, [director.beats, undoableState]);

  const seek = useCallback((f: number) => playerRef.current?.seekTo(f), [playerRef]);
  const pauseSeek = useCallback((f: number) => (playerRef.current?.pause(), seek(f)), [playerRef, seek]);
  const playing = useCallback(() => playerRef.current?.isPlaying() ?? false, [playerRef]);
  const agentRef = useRef<AgentHandle>(null);
  const [lit, setLit] = useState<string | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const player = playerRef.current;
      if (!player || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("input, textarea, select, [contenteditable]")) return;
      const k = e.key.toLowerCase();
      const jump = (frames: number) => seek(Math.max(0, Math.min(durationInFrames - 1, player.getCurrentFrame() + frames)));
      if (e.code === "Space" || k === "k") player.toggle();
      else if (k === "j") jump(-5 * fps);
      else if (k === "l") jump(5 * fps);
      else if (e.key === "ArrowLeft") jump(e.shiftKey ? -10 : -1);
      else if (e.key === "ArrowRight") jump(e.shiftKey ? 10 : 1);
      else if (k === "m") (player.pause(), agentRef.current?.focus());
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [durationInFrames, fps, playerRef, seek]);

  // A version that arrives while this one is open replaces it, unless that would strand unsent comments.
  const opened = useRef<string | null>(null);
  const path = getProjectPath();
  const { current, drafts, messages, openVersion, polish } = director;
  useEffect(() => {
    if (!messages.length) return;
    if (opened.current === null) opened.current = current;
    else if (opened.current !== current) {
      opened.current = current;
      if (current !== path && !drafts.length) void openVersion(current);
    }
  }, [current, drafts.length, messages.length, openVersion, path]);

  // Stepping back to an earlier step isn't being behind, so only a newer version of the same step counts.
  const stop = polish.stops.find((s) => s.id === polish.here);
  const newer = stop ? (stop.project !== path ? stop.project : null) : messages.length > 0 && current !== path ? current : null;
  const card = "rounded-[16px] border border-app-hairline bg-white";

  // A marker for each timed comment on this version: sent ones from the chat, then those not sent yet.
  const markers = useMemo<Marker[]>(() => {
    const sent = messages.filter((m) => m.by === "director" && m.project === path).flatMap((m) => (m.edits ?? []).flatMap((e, i) => (e.frame == null ? [] : [{ key: `${m.id}:${i}`, frame: e.frame, text: e.text, sent: true }])));
    const waiting = drafts.filter((c) => !c.general).map((c) => ({ key: `draft:${c.id}`, frame: c.frame, text: c.text, sent: false }));
    return [...sent, ...waiting].sort((a, b) => a.frame - b.frame);
  }, [drafts, messages, path]);

  return (
    <div className="flex min-h-0 w-full flex-1 gap-3 px-3 pb-3">
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex min-h-0 flex-1 gap-3">
          {folded ? (
            <button type="button" onClick={() => setFolded(false)} className={`${card} flex w-11 shrink-0 items-start justify-center pt-4 text-[12px] font-medium text-ink-2 hover:text-ink`}>
              <span className="[writing-mode:vertical-rl]">Transcript</span>
            </button>
          ) : (
            <div className={`${card} w-[min(440px,38%)] shrink-0 overflow-hidden`}>
              <CutPanel state={undoableState} beats={beats} drafts={drafts} frame={frame} fps={fps} durationInFrames={durationInFrames} playing={playing} onSeek={pauseSeek} onNote={(f, text, about) => addNote(text, f, about)} onFold={() => setFolded(true)} />
            </div>
          )}
          <div className="flex min-w-0 flex-1 flex-col">
            {newer && (
              <div className="mx-auto mb-2 flex items-center gap-3 rounded-full border border-app-hairline bg-white py-1 pl-4 pr-1 text-[12.5px] text-ink-2">
                There's a newer version.
                <button type="button" className="le-btn-primary h-7 rounded-full" onClick={() => void openVersion(newer)}>
                  Open it
                </button>
              </div>
            )}
            {/* The cover keeps the canvas from being edited; a click on the picture leaves a comment there. */}
            <div className="relative flex min-h-0 flex-1" onPointerMove={(e) => setHoverAt({ x: e.clientX, y: e.clientY })} onPointerLeave={() => setHoverAt(null)}>
              <Canvas playerRef={playerRef} loop={false} />
              <div className="absolute inset-0 z-10" />
              <PinPlacer
                pending={writing}
                onOutside={() => playerRef.current?.toggle()}
                onDrop={(point, e) => {
                  const player = playerRef.current;
                  player?.pause();
                  setWriting({ x: e.clientX, y: e.clientY, point, frame: player?.getCurrentFrame() ?? frame });
                }}
              />
              {hoverAt && !writing && <HoverChip at={hoverAt} />}
              {writing && (
                <NoteBox
                  x={writing.x}
                  y={writing.y}
                  label={clock(writing.frame / fps)}
                  onAdd={(text) => addNote(text, writing.frame, undefined, { point: writing.point, under: itemsAt(undoableState, writing.frame, writing.point) })}
                  onClose={() => setWriting(null)}
                />
              )}
            </div>
            <div className="shrink-0 pt-2">
              <DirectorScrub
                playerRef={playerRef}
                ready={ready}
                frame={frame}
                total={durationInFrames}
                fps={fps}
                markers={markers}
                lit={lit}
                onMarker={(m) => (pauseSeek(m.frame), setLit(m.key), agentRef.current?.show(m.key))}
              />
            </div>
          </div>
        </div>
      </div>
      <aside className={`${card} w-[392px] shrink-0 overflow-hidden`}><AgentPanel ref={agentRef} frame={frame} fps={fps} onSeek={pauseSeek} lit={lit} /></aside>
    </div>
  );
};

// "+ Add comment" follows the pointer while it is over the picture itself.
const HoverChip: React.FC<{ at: { x: number; y: number } }> = ({ at }) => {
  const r = document.querySelector("[data-picture]")?.getBoundingClientRect();
  if (!r || at.x < r.left || at.x > r.right || at.y < r.top || at.y > r.bottom) return null;
  return (
    <span className="pointer-events-none fixed z-30 flex h-6 items-center gap-1 rounded-full bg-app-primary px-2.5 text-[12px] font-medium text-white shadow" style={{ left: at.x + 12, top: at.y + 12 }}>
      <Plus className="size-3" /> Add comment
    </span>
  );
};
