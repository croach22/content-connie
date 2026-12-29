// Director's Transcript: the cut as beats with the words said in each, read like a page. Click a line to go
// there, or its plus to comment on it. Words come from the A-roll transcripts, placed by the clips on the main
// track; "Show cut words" adds, struck through, what was cut between two pieces of the same take.
import { ChevronLeft, Plus } from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import type { ReviewComment, UndoableState } from "@/components/nle-editor/editor/state/types";
import type { Beat } from "../../../server/director";
import { NoteBox } from "../note-box";
import { useARollTranscripts } from "../transcripts";
import { clock } from "../ui/format";

const ROLE: Record<string, string> = { HOOK: "Hook", INTRO: "Intro", NAME: "Name", OUTRO: "Verdict" };
export const beatName = (b: Beat) => ROLE[b.role] ?? b.role.replace(/^Q(\d)/, "Question $1");

type Line = { from: number; to: number; text: string; cut?: boolean };

// A new line starts with each beat, speaker, finished sentence or pause. Loose transcripts have no punctuation,
// so a line also ends at MAX_WORDS.
const MAX_WORDS = 16;
const MAX_GAP_S = 45; // a longer jump inside one take is a re-order, not a trim
const useLines = (state: UndoableState, beats: Beat[]): Line[] => {
  const { files } = useARollTranscripts();
  return useMemo(() => {
    const byPath = new Map(files.map((f) => [f.path, f.state?.status === "ready" ? f.state.words : []]));
    const lines: (Line & { speaker?: string; words: number })[] = [];
    const main = state.tracks.find((t) => t.kind === "a-roll");
    const clips = (main?.items ?? []).map((id) => state.items[id]).filter(Boolean).sort((a, b) => a.from - b.from);
    let prev: { path: string; endS: number } | null = null;
    // A word whose stamp spans a closed pause plays in both pieces; it counts once, in the first. Only the piece just
    // before is checked, so a line the cut uses twice (a hook said again later) still shows twice.
    let counted = new Set<string>();
    for (const it of clips) {
      if (it.type !== "video") continue;
      const rate = it.playbackRate ?? 1;
      const path = (state.assets[it.assetId] as { path?: string })?.path ?? "";
      const words = byPath.get(path) ?? [];
      const startS = it.videoStartFromInSeconds;
      if (prev && prev.path === path && startS > prev.endS && startS - prev.endS < MAX_GAP_S) {
        const gap = words.filter((w) => w.startMs / 1000 >= prev!.endS - 0.05 && w.endMs / 1000 <= startS + 0.05).map((w) => w.text);
        if (gap.length) lines.push({ from: it.from, to: it.from, text: gap.join(" "), cut: true, words: gap.length });
      }
      const before = prev?.path === path ? counted : new Set<string>();
      counted = new Set<string>();
      prev = { path, endS: startS + (it.durationInFrames / state.fps) * rate };
      const at = (ms: number) => it.from + ((ms / 1000 - startS) / rate) * state.fps;
      const end = it.from + it.durationInFrames;
      for (const w of words) {
        // A word's stamp can include the pause before it, so count it when enough of it plays, not by its middle.
        const plays = Math.min(end, at(w.endMs)) - Math.max(it.from, at(w.startMs));
        if (plays < Math.min(0.1 * state.fps, (at(w.endMs) - at(w.startMs)) / 2) || at(w.endMs) <= it.from || at(w.startMs) >= end) continue;
        const key = `${w.startMs}-${w.endMs}`;
        counted.add(key);
        if (before.has(key)) continue;
        const from = Math.max(it.from, Math.round(at(w.startMs)));
        const to = Math.min(end, Math.round(at(w.endMs)));
        const last = lines.at(-1);
        const fresh =
          !last ||
          last.cut ||
          last.speaker !== w.speaker ||
          last.words >= MAX_WORDS ||
          from - last.to > 0.35 * state.fps ||
          /[.?!]["”]?$/.test(last.text) ||
          beats.some((b) => b.from > last.from && b.from <= from);
        if (fresh) lines.push({ from, to, text: w.text, speaker: w.speaker, words: 1 });
        else ((last.text += ` ${w.text}`), (last.to = to), last.words++);
      }
    }
    return lines;
  }, [beats, files, state.assets, state.fps, state.items, state.tracks]);
};

// Zero-width, so showing it on hover never reflows the paragraph.
const CommentButton: React.FC<{ label: string; onClick: (e: React.MouseEvent) => void }> = ({ label, onClick }) => (
  <span className="relative inline-block w-0 align-middle">
    <button
      type="button"
      title="Comment on this"
      aria-label={label}
      onClick={onClick}
      className="absolute -top-2.5 left-1 grid size-5 place-items-center rounded-full bg-app-primary text-white opacity-0 shadow-sm focus-visible:opacity-100 group-hover:opacity-100"
    >
      <Plus className="size-3" />
    </button>
  </span>
);

export const CutPanel: React.FC<{
  state: UndoableState;
  beats: Beat[];
  drafts: ReviewComment[];
  frame: number;
  fps: number;
  /** The timeline's length, so the total here matches the player's. */
  durationInFrames: number;
  playing: () => boolean;
  onSeek: (frame: number) => void;
  onNote?: (frame: number, text: string, about: string) => void; // absent: a viewer, no comment buttons
  onFold: () => void;
}> = ({ state, beats, drafts, frame, fps, durationInFrames, playing, onSeek, onNote, onFold }) => {
  const lines = useLines(state, beats);
  const [showCut, setShowCut] = useState(false);
  const [writing, setWriting] = useState<{ x: number; y: number; frame: number; about: string } | null>(null);
  const write = (e: React.MouseEvent, at: number, about: string) => {
    const r = e.currentTarget.getBoundingClientRect();
    onSeek(at);
    setWriting({ x: r.left, y: r.top, frame: at, about });
  };
  const kept = lines.filter((l) => !l.cut);
  const words = kept.reduce((n, l) => n + l.text.split(/\s+/).length, 0);
  const hasCut = lines.some((l) => l.cut);
  // Keeps up with playback, and leaves the scroll alone while paused.
  const here = kept.findLast((l) => l.from <= frame)?.from;
  const current = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (playing()) void current.current?.scrollIntoView({ block: "nearest" });
  }, [here, playing]);
  // Without the compiler's beats, the whole cut is one section.
  const sections = beats.length ? beats : [{ role: "", title: "", from: 0, to: Number.MAX_SAFE_INTEGER }];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-14 shrink-0 items-center gap-2 px-5">
        <h2 className="text-[16px] font-semibold">Transcript</h2>
        <button type="button" onClick={onFold} aria-label="Fold the transcript" className="ml-auto grid size-7 place-items-center rounded-app text-ink-3 hover:bg-black/[0.05] hover:text-ink">
          <ChevronLeft className="size-4" />
        </button>
      </div>
      <div className="flex shrink-0 items-center gap-2 px-5 pb-2 text-[12.5px] text-ink-2">
        <span>
          <span className="font-semibold text-ink">{clock(durationInFrames / fps)}</span> · {words} words
        </span>
        {hasCut && (
          <button type="button" aria-pressed={showCut} onClick={() => setShowCut((v) => !v)} className="le-btn ml-auto h-7 rounded-[8px] px-2.5 text-[12px]">
            {showCut ? "Hide cut words" : "Show cut words"}
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-1">
        {lines.length === 0 && <p className="text-[13px] text-ink-3">The words show here once the A-roll's transcripts are ready.</p>}
        {sections.map((b) => {
          const on = frame >= b.from && frame < b.to;
          const notes = drafts.filter((c) => !c.general && c.frame >= b.from && c.frame < b.to);
          const inBeat = lines.filter((l) => l.from >= b.from && l.from < b.to && (showCut || !l.cut));
          return (
            <section key={b.from} className="mb-4">
              {b.role && (
                <div className="group mb-1 flex items-center gap-2">
                  <button type="button" onClick={() => onSeek(b.from)} className={`text-left text-[11px] font-semibold uppercase tracking-[0.06em] ${on ? "text-ink" : "text-ink-3"} hover:text-ink`}>
                    {beatName(b)}
                  </button>
                  {onNote && <CommentButton label={`Comment on ${beatName(b)}`} onClick={(e) => write(e, b.from, `all of ${beatName(b)}`)} />}
                  {notes.length > 0 && <span className="ml-auto h-4 rounded-full bg-app-accent px-1.5 text-[10px] font-semibold leading-4 text-white">{notes.length}</span>}
                </div>
              )}
              <p className="text-[15px] leading-[1.65] text-ink">
                {inBeat.map((l) =>
                  l.cut ? (
                    <span key={`cut-${l.from}-${l.text.length}`} className="text-ink-3 line-through decoration-ink-3/60">
                      {l.text}{" "}
                    </span>
                  ) : (
                    <span key={l.from} className="group">
                      <span
                        ref={l.from === here ? current : undefined}
                        role="button"
                        tabIndex={0}
                        onClick={() => onSeek(l.from)}
                        onKeyDown={(e) => e.key === "Enter" && onSeek(l.from)}
                        className={`cursor-pointer rounded-[4px] decoration-app-accent decoration-2 underline-offset-[3px] hover:bg-app-accent/[0.08] ${l.from === here ? "bg-app-accent/[0.12]" : ""} ${
                          notes.some((c) => c.frame >= l.from && c.frame < Math.max(l.to, l.from + 1) && !c.about?.startsWith("all of ")) ? "underline" : ""
                        }`}
                      >
                        {l.text}
                      </span>
                      {onNote && <CommentButton label={`Comment on “${l.text}”`} onClick={(e) => write(e, l.from, `“${l.text}”`)} />}{" "}
                    </span>
                  ),
                )}
              </p>
            </section>
          );
        })}
      </div>
      {writing && <NoteBox x={writing.x} y={writing.y} label={clock(writing.frame / fps)} onAdd={(t) => onNote?.(writing.frame, t, writing.about)} onClose={() => setWriting(null)} />}
    </div>
  );
};
